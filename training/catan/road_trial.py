"""Summarize paired Longest Road replay outcomes from a local cache."""
import argparse
import json
from pathlib import Path

import numpy as np

from .source import digest

ROAD = 'longest-road'
SPLITS = ('selection', 'confirmation')


def compare(rows, seed=4202026):
    boards = list(rows.values())
    if not boards:
        return None
    data = np.asarray(boards, dtype=int)
    wins = data[:, :2].sum(axis=0).tolist()
    count = int(data[:, 2].sum())
    rng = np.random.default_rng(seed)
    samples = data[rng.integers(len(data), size=(10000, len(data)))].sum(axis=1)
    valid = samples[:, 2] > 0
    diff = 100 * (samples[valid, 0] - samples[valid, 1]) / samples[valid, 2]
    return dict(boards=len(boards), paired_worlds=count, road_wins=wins[0], alternative_wins=wins[1],
                different_first_actions=int(data[:, 3].sum()), road_plan_builds=int(data[:, 4].sum()),
                road_holds_award=int(data[:, 5].sum()), alternative_holds_award=int(data[:, 6].sum()),
                capped_pairs=int(data[:, 7].sum()),
                gain_pp=100 * (wins[0] - wins[1]) / count if count else None,
                paired_board_interval_pp=np.percentile(diff, [2.5, 97.5]).tolist() if count else None)


def evaluate(cache):
    manifest_path = cache / 'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    dataset = json.loads((cache / 'dataset.json').read_text())
    if not manifest['longest_road_trial'] or dataset['manifest_sha256'] != digest(manifest_path):
        raise ValueError('Expected a complete Longest Road comparison cache.')
    summary = {}
    seen = set()
    for example in dataset['examples']:
        seed = example['seed']
        if seed in seen:
            raise ValueError(f'Duplicate board {seed}.')
        seen.add(seed)
        options = example['goals']
        road = next(g for g in options if g['kind'] == ROAD)
        report = json.loads((cache / 'labels' / f'{seed}.json').read_text())
        if report['position_sha256'] != digest(cache / 'positions' / f'{seed}.json'):
            raise ValueError(f'Position checksum mismatch for board {seed}.')
        for index, option in enumerate(options):
            if option['key'] == road['key']:
                continue
            comparator = 'adaptive' if index == 0 else option['kind']
            for split in SPLITS:
                entries = [r for r in report['rollouts'] if r['split'] == split]
                matched = {
                    key: {r['repeat']: r for r in entries if r['goal'] == key}
                    for key in (road['key'], option['key'])
                }
                road_rows, other_rows = matched.values()
                if road_rows.keys() != other_rows.keys() or len(road_rows) != manifest['worlds_per_split']:
                    raise ValueError(f'Incomplete matched continuations on board {seed}.')
                pairs = [(r, other_rows[i]) for i, r in road_rows.items() if r['ended'] and other_rows[i]['ended']]
                counts = [sum(r['win'] for r, _ in pairs), sum(o['win'] for _, o in pairs), len(pairs),
                          sum(r['first_action_index'] != o['first_action_index'] for r, o in pairs),
                          sum(r['roads_built_on_plan'] for r, _ in pairs),
                          sum(r['holds_longest_road'] for r, _ in pairs),
                          sum(o['holds_longest_road'] for _, o in pairs), len(road_rows) - len(pairs)]
                summary.setdefault((comparator, split, 'all'), {})[seed] = counts
                summary.setdefault((comparator, split, road['mode']), {})[seed] = counts
    return {'positions': len(seen), 'comparisons': [
        dict(comparator=comparator, worlds=split, road_mode=mode, **compare(boards))
        for (comparator, split, mode), boards in sorted(summary.items())
    ]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    print(json.dumps(evaluate(args.cache), indent=2))


if __name__ == '__main__':
    main()
