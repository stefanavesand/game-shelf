"""Cache simulator-generated goal comparisons using the frozen original v3 actor."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import fcntl
import hashlib
import json
from pathlib import Path
import subprocess

from .source import HERE, ROOT, canonical, digest, source_identity, write_json

MODEL_COMMIT = 'cddcc56'
MODEL_HASH = '45499a591de1c5115de9158c76db102a4ca3500871b5bd4aa323ea00ef0e94fe'
DEFAULT_CACHE = HERE / 'runs/goal-replay'
SCHEMA = 'goal-rollouts-v1'


class Replay:
    def __init__(self, path, opponent_path=None):
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        self.model = ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])
        self.opponent = (ort.InferenceSession(str(opponent_path), options, providers=['CPUExecutionProvider'])
                         if opponent_path is not None else None)
        self.node = subprocess.Popen(['node', str(HERE / 'goal_replay.mjs')], cwd=ROOT,
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def call(self, **message):
        self.node.stdin.write(json.dumps(message, allow_nan=False) + '\n')
        self.node.stdin.flush()
        line = self.node.stdout.readline()
        if not line:
            raise RuntimeError('Goal replay simulator exited.')
        reply = json.loads(line)
        if not reply['ok']:
            raise RuntimeError(reply['error'])
        return reply['result']

    def action(self, state):
        import numpy as np

        if 'preferred_index' in state:
            return state['preferred_index']
        inputs = dict(observation=np.asarray([state['obs']], dtype=np.float32),
                      candidates=np.asarray([state['features']], dtype=np.float32),
                      mask=np.ones((1, len(state['features'])), dtype=bool))
        model = self.opponent if state.get('opponent') == 'v2' else self.model
        return int(model.run(['logits'], inputs)[0][0].argmax())

    def close(self):
        self.node.stdin.close()
        try:
            self.node.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.node.kill()
            self.node.wait()
        finally:
            self.node.stdout.close()


def process_board(cache, seed, seat, metadata):
    positions = cache / 'positions' / f'{seed}.json'
    private = cache / 'worlds' / f'{seed}.json'
    labels = cache / 'labels' / f'{seed}.json'
    if labels.exists():
        report = json.loads(labels.read_text())
        if report['status'] == 'labeled' and (report['position_sha256'] != digest(positions)
                or report['snapshot_sha256'] != digest(private)):
            raise ValueError(f'Corrupt position cache for board {seed}.')
        return report
    runner = Replay(cache / 'frozen-v3.onnx')
    try:
        if positions.exists() and private.exists():
            position = json.loads(positions.read_text())
            snapshot = json.loads(private.read_text())
        else:
            state = runner.call(op='reset', seed=seed, seat=seat)
            while not state.get('done'):
                position = runner.call(op='capture', requireRoad=metadata['longest_road_trial'])
                if position:
                    break
                state = runner.call(op='step', index=runner.action(state))
            if state.get('done'):
                report = {'seed': seed, 'status': 'no_eligible_position'}
                write_json(labels, report)
                return report
            snapshot = position.pop('snapshot')
            position.update(seed=seed, seat=seat)
            write_json(private, snapshot)
            write_json(positions, position)
        rollouts = []
        # The same world seed is used across goals; selection and confirmation seeds are disjoint.
        for repeat in range(2 * metadata['worlds_per_split']):
            world_key = hashlib.sha256(f'{seed}:{seat}:{repeat}'.encode()).digest()
            world_seed = int.from_bytes(world_key[:4], 'big') or 1
            split = 'selection' if repeat < metadata['worlds_per_split'] else 'confirmation'
            for index, goal in enumerate(position['goals']):
                state = runner.call(op='branch', snapshot=snapshot, seed=world_seed,
                                    goal=goal['key'], commitment=metadata['commitment'] if index else 0,
                                    roadTrial=metadata['longest_road_trial'],
                                    roadPlan=goal if goal['kind'] == 'longest-road' else None)
                first = None
                while not state.get('done'):
                    index = runner.action(state)
                    if first is None:
                        first = index
                    state = runner.call(op='step', index=index)
                rollouts.append(dict(goal=goal['key'], split=split, repeat=repeat,
                                     first_action_index=first, **state))
        report = dict(seed=seed, seat=seat, status='labeled', position_sha256=digest(positions),
                      snapshot_sha256=digest(private), rollouts=rollouts)
        write_json(labels, report)
        return report
    finally:
        runner.close()


def build(cache, seeds, workers, worlds, commitment, longest_road_trial):
    cache.mkdir(parents=True, exist_ok=True)
    identity = source_identity('economic-goal-candidates-v2')
    metadata = dict(schema=SCHEMA, frozen_model_sha256=MODEL_HASH, frozen_model_commit=MODEL_COMMIT,
                    simulator_source_sha256=identity['sha256'],
                    replay_source_sha256={name: digest(HERE / name) for name in
                                          ('goal_replay.py', 'goal_replay.mjs', 'road-goal.mjs')},
                    worlds_per_split=worlds, commitment=commitment, opponent_policy='standard',
                    player_count=3, scenario='random-island', friendly_robber=True,
                    longest_road_trial=longest_road_trial)
    manifest = cache / 'manifest.json'
    if manifest.exists() and canonical(json.loads(manifest.read_text())) != canonical(metadata):
        raise ValueError('Cache settings or sources changed. Choose a new cache directory.')
    write_json(manifest, metadata)
    model = cache / 'frozen-v3.onnx'
    if not model.exists():
        model.write_bytes(subprocess.check_output(
            ['git', 'show', f'{MODEL_COMMIT}:training/catan/models/candidate/model.onnx'], cwd=ROOT))
    if digest(model) != MODEL_HASH:
        raise ValueError('Frozen v3 model hash mismatch.')
    with ProcessPoolExecutor(max_workers=workers) as executor:
        futures = [executor.submit(process_board, cache, seed, seed % 3, metadata) for seed in seeds]
        return [future.result() for future in futures]


def summarize(results):
    labeled = [r for r in results if r['status'] == 'labeled']
    branches = [row for result in labeled for row in result['rollouts']]
    return dict(boards=len(results), positions=len(labeled), branches=len(branches),
                capped=sum(not row['ended'] for row in branches))


def export_dataset(cache, results):
    examples = []
    for result in results:
        if result['status'] != 'labeled':
            continue
        position = json.loads((cache / 'positions' / f"{result['seed']}.json").read_text())
        labels = []
        for goal in position['goals']:
            outcomes = {}
            for split in ('selection', 'confirmation'):
                rows = [r for r in result['rollouts'] if r['goal'] == goal['key'] and r['split'] == split]
                outcomes[split] = dict(wins=sum(r['win'] for r in rows), completed=sum(r['ended'] for r in rows),
                                       capped=sum(not r['ended'] for r in rows))
            labels.append(outcomes)
        partition = 'validation' if position['seed'] % 5 == 0 else 'training'
        examples.append(dict(position, partition=partition, labels=labels))
    write_json(cache / 'dataset.json', dict(schema=SCHEMA, manifest_sha256=digest(cache / 'manifest.json'),
                                            examples=examples))


def load_v3_encoder(onnx_path):
    """Create the exact reusable 945-to-128 observation encoder from the pinned export."""
    import onnx
    import torch
    from onnx import numpy_helper

    from .model import CandidatePolicy

    if digest(onnx_path) != MODEL_HASH:
        raise ValueError('Expected the pinned original v3 ONNX.')
    encoder = CandidatePolicy(945, 184, 128, True).encoder
    tensors = {tensor.name: torch.from_numpy(numpy_helper.to_array(tensor).copy())
               for tensor in onnx.load(onnx_path).graph.initializer if tensor.name.startswith('encoder.')}
    encoder.load_state_dict({name.removeprefix('encoder.'): tensor for name, tensor in tensors.items()})
    return encoder.eval().requires_grad_(False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=DEFAULT_CACHE)
    parser.add_argument('--seed-start', type=int, default=4_200_000)
    parser.add_argument('--seed-count', type=int, default=6)
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--worlds-per-split', type=int, default=4)
    parser.add_argument('--commitment', type=int, default=3, help='Learned decisions to condition on the trial goal')
    parser.add_argument('--longest-road-trial', action='store_true', help='Compare a two-road claim or defense with other plans')
    args = parser.parse_args()
    cache = args.cache.resolve()
    if not cache.is_relative_to(HERE / 'runs'):
        parser.error('Use a cache directory under training/catan/runs.')
    if min(args.seed_start, args.seed_count, args.workers, args.worlds_per_split, args.commitment) < 1:
        parser.error('Seed range, worker count, world count and commitment must be positive.')
    if args.seed_start + args.seed_count - 1 > 0xffffffff:
        parser.error('Board seed range exceeds the simulator limit.')
    cache.mkdir(parents=True, exist_ok=True)
    with (cache / '.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        results = build(cache, range(args.seed_start, args.seed_start + args.seed_count),
                        min(args.workers, args.seed_count), args.worlds_per_split, args.commitment,
                        args.longest_road_trial)
        cached = [json.loads(path.read_text()) for path in sorted((cache / 'labels').glob('*.json'))]
        export_dataset(cache, cached)
    print(json.dumps(summarize(results), indent=2))


if __name__ == '__main__':
    main()
