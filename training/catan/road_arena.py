"""Paired full-game evaluation for the explicit Longest Road intervention."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import subprocess

from .goal_replay import MODEL_COMMIT, MODEL_HASH, Replay
from .road_trial import compare
from .source import HERE, ROOT, digest, source_identity, write_json

V2_COMMIT = 'a455393'
V2_HASH = '13dfe811fe669d5d03094e0f2b998b107450f4c915cd2dacc1699706a5934eca'


def evaluate_board(folder, seed):
    report = folder / 'boards' / f'{seed}.json'
    if report.exists():
        return json.loads(report.read_text())
    replay = Replay(folder / 'v3.onnx', folder / 'v2.onnx')
    rows = []
    try:
        for opponents in ('standard', 'v2'):
            for seat in range(3):
                for road in (False, True):
                    state = replay.call(op='reset', seed=seed, seat=seat, opponents=opponents,
                                        useRoad=road, fullGame=True)
                    while not state.get('done'):
                        state = replay.call(op='step', index=replay.action(state))
                    rows.append(dict(seed=seed, seat=seat, opponents=opponents, road=road, **state))
    finally:
        replay.close()
    write_json(report, rows)
    return rows


def summary(boards):
    totals = {'standard': {}, 'v2': {}, 'combined': {}}
    interventions = 0
    for rows in boards:
        seed = rows[0]['seed']
        combined = [0] * 8
        for opponents in ('standard', 'v2'):
            cohort = {(r['seat'], r['road']): r for r in rows if r['opponents'] == opponents}
            interventions += sum(cohort[(seat, True)]['road_intervention'] for seat in range(3))
            pairs = [(cohort[(seat, True)], cohort[(seat, False)]) for seat in range(3)
                     if cohort[(seat, True)]['ended'] and cohort[(seat, False)]['ended']]
            if any(not x['road_intervention'] and
                   [x['win'], x['score'], x['holds_longest_road']] != [y['win'], y['score'], y['holds_longest_road']]
                   for x, y in pairs):
                raise ValueError(f'Unchanged policies diverged on {seed}.')
            counts = [sum(x['win'] for x, _ in pairs), sum(y['win'] for _, y in pairs),
                      len(pairs), 0, sum(x['roads_built_on_plan'] for x, _ in pairs),
                      sum(x['holds_longest_road'] for x, _ in pairs),
                      sum(y['holds_longest_road'] for _, y in pairs), 3 - len(pairs)]
            totals[opponents][seed] = counts
            combined = [a + b for a, b in zip(combined, counts)]
        totals['combined'][seed] = combined
    result = {key: compare(value) for key, value in totals.items()}
    for stats in result.values():
        stats.pop('different_first_actions')
    result['interventions'] = interventions
    pooled = result['combined']
    result['release_gate_passed'] = (
        pooled['capped_pairs'] == 0 and pooled['paired_board_interval_pp'][0] > 0
        and all(result[name]['gain_pp'] >= 0 for name in ('standard', 'v2'))
    )
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run-dir', required=True, type=Path)
    parser.add_argument('--seed-start', type=int, default=3_003_000)
    parser.add_argument('--seed-count', type=int, default=48)
    parser.add_argument('--workers', type=int, default=12)
    args = parser.parse_args()
    folder = args.run_dir.resolve()
    if not folder.is_relative_to(HERE / 'runs') or min(args.seed_start, args.seed_count, args.workers) < 1:
        parser.error('Choose a local run directory under training/catan/runs and positive counts and seeds.')
    folder.mkdir(parents=True, exist_ok=True)
    manifest = dict(seed_start=args.seed_start, seed_count=args.seed_count, v3=MODEL_HASH, v2=V2_HASH,
                    source=source_identity('economic-goal-candidates-v2'),
                    arena_files={name: digest(HERE / name) for name in ('road_arena.py', 'goal_replay.mjs',
                                                                       'goal_replay.py', 'road-goal.mjs', 'road_trial.py')},
                    threshold='Pooled paired board-bootstrap lower 95% bound above zero, nonnegative per lineup, no cutoffs')
    if (folder / 'manifest.json').exists() and json.loads((folder / 'manifest.json').read_text()) != manifest:
        raise ValueError('Arena sources or settings changed. Use a new run directory.')
    write_json(folder / 'manifest.json', manifest)
    for name, commit, expected in (('v3', MODEL_COMMIT, MODEL_HASH), ('v2', V2_COMMIT, V2_HASH)):
        path = folder / f'{name}.onnx'
        if not path.exists():
            path.write_bytes(subprocess.check_output(
                ['git', 'show', f'{commit}:training/catan/models/candidate/model.onnx'], cwd=ROOT))
        if digest(path) != expected:
            raise ValueError(f'Pinned model hash mismatch for {name}.')
    seeds = range(args.seed_start, args.seed_start + args.seed_count)
    with ProcessPoolExecutor(max_workers=min(args.workers, args.seed_count)) as pool:
        jobs = [pool.submit(evaluate_board, folder, seed) for seed in seeds]
        boards = [job.result() for job in jobs]
    result = summary(boards)
    write_json(folder / 'summary.json', result)
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
