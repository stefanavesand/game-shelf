"""Train and export a goal-ranking head using cached Catan rollout labels."""
import argparse
import copy
import json
from pathlib import Path
import tempfile

import numpy as np
import onnx
import onnxruntime as ort
import torch
from torch import nn
from torch.nn import functional as F

from .goal_replay import DEFAULT_CACHE, MODEL_HASH, SCHEMA, load_v3_encoder
from .source import HERE, digest, source_identity, write_json

KINDS = ('city', 'settlement', 'development')
RESOURCES = ('brick', 'lumber', 'wool', 'grain', 'ore')
GOAL_DIM = 19
SEED = 4202026


def goal_features(goal, is_baseline):
    eta = goal['eta']
    return [*(float(goal['kind'] == kind) for kind in KINDS), float(is_baseline),
            len(goal['route']) / 15,
            *(goal['cost'].get(resource, 0) / 19 for resource in RESOURCES),
            *(goal['missing'].get(resource, 0) / 19 for resource in RESOURCES),
            np.tanh(goal['gain'] / 4), np.tanh(goal['value'] / 4),
            min(1.0, eta / 40) if eta is not None else 1.0, float(eta is None)]


class GoalRanker(nn.Module):
    def __init__(self, encoder, width):
        super().__init__()
        self.encoder = encoder
        self.head = nn.Sequential(nn.Linear(128 + GOAL_DIM, width), nn.Tanh(), nn.Linear(width, 1))

    def forward(self, observation, goals):
        context = self.encoder(observation).unsqueeze(1).expand(-1, goals.size(1), -1)
        return self.head(torch.cat((context, goals), dim=-1)).squeeze(-1)


def load_dataset(cache):
    dataset_path = cache / 'dataset.json'
    data = json.loads(dataset_path.read_text())
    manifest_path = cache / 'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    if (data['schema'] != SCHEMA or data['manifest_sha256'] != digest(manifest_path)
            or manifest['frozen_model_sha256'] != MODEL_HASH):
        raise ValueError(f'Incompatible cached goals in {cache}.')
    if manifest.get('longest_road_trial'):
        raise ValueError('This goal head supports city, settlement, and development goals. '
                         'The Longest Road cache requires a head with an award-goal feature.')
    return data['examples'], manifest


def pack(examples):
    count = max(len(example['goals']) for example in examples)
    goals = torch.zeros(len(examples), count, GOAL_DIM)
    wins = torch.zeros(len(examples), count)
    completed = torch.zeros_like(wins)
    for i, example in enumerate(examples):
        for j, (goal, labels) in enumerate(zip(example['goals'], example['labels'], strict=True)):
            goals[i, j] = torch.tensor(goal_features(goal, j == 0))
            wins[i, j] = sum(label['wins'] for label in labels.values())
            completed[i, j] = sum(label['completed'] for label in labels.values())
    observation = torch.tensor([example['observation'] for example in examples])
    return observation, goals, wins, completed


def loss_for(logits, wins, completed):
    log_likelihood = wins * F.logsigmoid(logits) + (completed - wins) * F.logsigmoid(-logits)
    return -log_likelihood.sum() / completed.sum()


def train(cache, examples, width, epochs):
    torch.manual_seed(SEED)
    torch.set_num_threads(1)
    model = GoalRanker(load_v3_encoder(cache / 'frozen-v3.onnx'), width)
    optimizer = torch.optim.AdamW(model.head.parameters(), lr=0.003, weight_decay=0.01)
    training = pack([row for row in examples if row['partition'] == 'training'])
    validation = pack([row for row in examples if row['partition'] == 'validation'])
    if not training[-1].sum() or not validation[-1].sum():
        raise ValueError('Both dataset partitions need completed rollouts.')
    best = None
    for epoch in range(1, epochs + 1):
        optimizer.zero_grad()
        training_loss = loss_for(model(*training[:2]), *training[2:])
        training_loss.backward()
        optimizer.step()
        with torch.no_grad():
            validation_loss = float(loss_for(model(*validation[:2]), *validation[2:]))
        if best is None or validation_loss < best['validation_log_loss']:
            best = dict(epoch=epoch, validation_log_loss=validation_loss, state=copy.deepcopy(model.head.state_dict()))
    model.head.load_state_dict(best.pop('state'))
    return model.eval(), best


def paired_results(cache, examples, model, margin):
    rows = []
    for example in examples:
        goal_rows = example['goals']
        observation = torch.tensor([example['observation']], dtype=torch.float32)
        features = torch.tensor([[goal_features(goal, index == 0) for index, goal in enumerate(goal_rows)]],
                                dtype=torch.float32)
        with torch.no_grad():
            probabilities = model(observation, features)[0].sigmoid().tolist()
        best = int(np.argmax(probabilities))
        selected = best if probabilities[best] - probabilities[0] >= margin else 0
        data = json.loads((cache / 'labels' / f"{example['seed']}.json").read_text())
        if digest(cache / 'positions' / f"{example['seed']}.json") != data['position_sha256']:
            raise ValueError('Held-out position differs from its rollout label.')
        by_goal = [{row['repeat']: row for row in data['rollouts']
                    if row['goal'] == goal_rows[index]['key'] and row['split'] == 'confirmation'}
                   for index in (0, selected)]
        if by_goal[0].keys() != by_goal[1].keys():
            raise ValueError('Held-out worlds are unpaired.')
        pairs = [(old, by_goal[1][repeat]) for repeat, old in by_goal[0].items()
                 if old['ended'] and by_goal[1][repeat]['ended']]
        rows.append(dict(seed=example['seed'], seat=example['seat'], baseline_goal=goal_rows[0]['key'],
                         selected_goal=goal_rows[selected]['key'], probabilities=probabilities,
                         completed_pairs=len(pairs), capped_pairs=len(by_goal[0]) - len(pairs),
                         baseline_wins=sum(old['win'] for old, _ in pairs),
                         ranker_wins=sum(new['win'] for _, new in pairs)))
    pairs = sum(row['completed_pairs'] for row in rows)
    differences = np.array([row['ranker_wins'] - row['baseline_wins'] for row in rows])
    counts = np.array([row['completed_pairs'] for row in rows])
    rng = np.random.default_rng(SEED)
    indices = rng.integers(0, len(rows), size=(10000, len(rows)))
    denominators = counts[indices].sum(axis=1)
    valid = denominators > 0
    interval = np.percentile(differences[indices[valid]].sum(axis=1) / denominators[valid], [2.5, 97.5]) if pairs else None
    return dict(margin=margin, positions=len(rows), switched=sum(row['baseline_goal'] != row['selected_goal'] for row in rows),
                completed_pairs=pairs, capped_pairs=sum(row['capped_pairs'] for row in rows),
                baseline_wins=sum(row['baseline_wins'] for row in rows),
                ranker_wins=sum(row['ranker_wins'] for row in rows),
                paired_board_bootstrap_interval=interval.tolist() if interval is not None else None, rows=rows)


def export(output, model, examples, manifest, evaluation):
    with tempfile.TemporaryDirectory(prefix='.goal-ranker-', dir=output.parent) as temp:
        staged = Path(temp)
        fixtures = []
        sample = pack(examples[:2])[:2]
        model_file = staged / 'model.onnx'
        torch.onnx.export(model, sample, str(model_file), dynamo=False, opset_version=17,
                          input_names=['observation', 'goals'], output_names=['logits'],
                          dynamic_axes={'observation': {0: 'batch'}, 'goals': {0: 'batch', 1: 'goals'},
                                        'logits': {0: 'batch', 1: 'goals'}})
        onnx.checker.check_model(onnx.load(model_file))
        runtime = ort.InferenceSession(str(model_file), providers=['CPUExecutionProvider'])
        for batch in (sample, (sample[0][:1], sample[1][:1, :1]), pack(examples[-1:])[:2]):
            with torch.no_grad():
                logits = model(*batch).numpy()
            feeds = dict(observation=batch[0].numpy(), goals=batch[1].numpy())
            np.testing.assert_allclose(runtime.run(None, feeds)[0], logits, rtol=2e-4, atol=2e-4)
            fixtures.append(dict(observation=feeds['observation'].tolist(), goals=feeds['goals'].tolist(),
                                 logits=logits.tolist()))
        write_json(staged / 'parity-fixtures.json', fixtures)
        write_json(staged / 'evaluation.json', dict(evaluation, model_sha256=digest(model_file)))
        write_json(staged / 'manifest.json', dict(manifest, parity_status='passed',
            files={path.name: digest(path) for path in staged.iterdir()}))
        staged.rename(output)


def verify_bundle(folder):
    manifest = json.loads((folder / 'manifest.json').read_text())
    required = {'model.onnx', 'parity-fixtures.json', 'evaluation.json'}
    if manifest['schema'] != 'goal-ranker-v1' or set(manifest['files']) != required:
        raise ValueError('Unexpected goal-ranker artifact schema.')
    for name, expected in manifest['files'].items():
        if digest(folder / name) != expected:
            raise ValueError(f'Goal-ranker artifact hash mismatch: {name}')
    evaluation = json.loads((folder / 'evaluation.json').read_text())
    if evaluation['model_sha256'] != manifest['files']['model.onnx']:
        raise ValueError('Evaluation belongs to another goal ranker.')
    runtime = ort.InferenceSession(str(folder / 'model.onnx'), providers=['CPUExecutionProvider'])
    fixtures = json.loads((folder / 'parity-fixtures.json').read_text())
    for fixture in fixtures:
        inputs = {key: np.asarray(fixture[key], dtype=np.float32) for key in ('observation', 'goals')}
        np.testing.assert_allclose(runtime.run(None, inputs)[0], fixture['logits'], rtol=2e-4, atol=2e-4)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=DEFAULT_CACHE)
    parser.add_argument('--held-out', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=HERE / 'models/goal-ranker')
    parser.add_argument('--width', type=int, default=32)
    parser.add_argument('--epochs', type=int, default=200)
    parser.add_argument('--margin', type=float, default=0.05)
    args = parser.parse_args()
    if args.width < 1 or args.epochs < 1 or not 0 <= args.margin < 1:
        parser.error('Width and epochs must be positive, and margin must be in [0, 1).')
    output = args.output.resolve()
    if output.parent != HERE / 'models' or output.name == 'candidate':
        parser.error('Choose a separate goal-ranker directory under training/catan/models.')
    if output.exists():
        parser.error('Choose a new output directory to preserve the existing export.')
    train_rows, training_manifest = load_dataset(args.cache)
    test_rows, test_manifest = load_dataset(args.held_out)
    if training_manifest != test_manifest or {x['seed'] for x in train_rows} & {x['seed'] for x in test_rows}:
        raise ValueError('Use disjoint boards generated with the same rollout settings.')
    if len(test_rows) < 2:
        raise ValueError('Need at least two held-out positions for evaluation.')
    model, metrics = train(args.cache, train_rows, args.width, args.epochs)
    evaluation = paired_results(args.held_out, test_rows, model, args.margin)
    manifest = dict(schema='goal-ranker-v1', promotion_status='experimental_not_promoted', width=args.width,
        seed=SEED, max_epochs=args.epochs, observation_features=945, goal_features=GOAL_DIM,
        encoder_model_sha256=MODEL_HASH, encoder_frozen=True, source=source_identity('economic-goal-candidates-v2'),
        ranker_source_sha256=digest(__file__), rollout_manifest=training_manifest,
        training_dataset_sha256=digest(args.cache / 'dataset.json'),
        held_out_dataset_sha256=digest(args.held_out / 'dataset.json'),
        partitions={key: sum(row['partition'] == key for row in train_rows) for key in ('training', 'validation')},
        training_metrics=metrics)
    export(output, model, test_rows, manifest, evaluation)
    print(json.dumps(dict(metrics, **{key: value for key, value in evaluation.items() if key != 'rows'}), indent=2))


if __name__ == '__main__':
    main()
