"""Evaluate a trusted local checkpoint across independent CPU processes."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from time import perf_counter

from .run import summarize
from .source import digest, write_json


def evaluate_block(work_dir, settings, seeds, options):
    import torch

    from .trainer import TrainingRun

    run = TrainingRun(work_dir, settings)
    try:
        torch.set_num_threads(1)
        run.load()
        if not options['include_imitation'] and not run.history:
            raise ValueError('PPO-only evaluation requires a checkpoint with PPO updates.')
        return run.evaluate(seeds, **options)
    finally:
        run.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run-dir', required=True, type=Path)
    parser.add_argument('--seed-start', required=True, type=int)
    parser.add_argument('--seed-count', required=True, type=int)
    parser.add_argument('--workers', required=True, type=int)
    parser.add_argument('--opponents', choices=['standard', 'v2'], default='standard')
    parser.add_argument('--include-guarded-parent', action='store_true')
    parser.add_argument('--ppo-only', action='store_true', help='Evaluate the PPO checkpoint without baseline policy rows')
    parser.add_argument('--player-count', type=int, choices=[3, 4])
    parser.add_argument('--random-board', action=argparse.BooleanOptionalAction)
    parser.add_argument('--output', type=Path, help='Default is evaluation.json in the run directory')
    args = parser.parse_args()
    if min(args.seed_start, args.seed_count, args.workers) < 1:
        parser.error('Seed start, seed count and worker count must be positive.')
    workers = min(args.workers, args.seed_count)
    started = perf_counter()
    checkpoint = args.run_dir / 'latest.pt'
    output = args.output or args.run_dir / 'evaluation.json'
    if output.resolve() in {checkpoint.resolve(), (args.run_dir / 'run.json').resolve()}:
        parser.error('Choose an output path distinct from the checkpoint and run metadata.')
    settings = json.loads((args.run_dir / 'run.json').read_text())['config']
    seeds = range(args.seed_start, args.seed_start + args.seed_count)
    options = dict(opponents=args.opponents, include_guarded_parent=args.include_guarded_parent,
                   player_count=args.player_count, random_board=args.random_board,
                   include_imitation=not args.ppo_only, include_standard=not args.ppo_only)
    with TemporaryDirectory(prefix='catan-evaluation-') as temporary:
        root = Path(temporary)
        snapshot = root / 'latest.pt'
        shutil.copyfile(checkpoint, snapshot)
        checkpoint_hash = digest(snapshot)
        directories = []
        for worker in range(workers):
            directory = root / str(worker)
            directory.mkdir()
            (directory / 'latest.pt').hardlink_to(snapshot)
            directories.append(directory)
        with ProcessPoolExecutor(max_workers=workers) as pool:
            jobs = [pool.submit(evaluate_block, directory, settings, seeds[worker::workers], options)
                    for worker, directory in enumerate(directories)]
            reports = [job.result() for job in jobs]
    if digest(checkpoint) != checkpoint_hash:
        raise RuntimeError('Checkpoint changed during evaluation. No report was written.')
    report = reports[0]
    for part in reports:
        if (part['checkpoint_sha256'], part['source_sha256']) != (checkpoint_hash, report['source_sha256']):
            raise RuntimeError('Evaluation workers used inconsistent checkpoint or source identities.')
    rows = sorted((row for part in reports for row in part['rows']), key=lambda row: row['seed'])
    report = dict(report, seed_blocks=len(seeds), rows=rows)
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='.catan-report-', dir=output.parent) as temporary:
        staged_report = Path(temporary) / 'evaluation.json'
        write_json(staged_report, report)
        staged_report.replace(output)
    print(json.dumps(summarize(rows), indent=2))
    print(f'Evaluated {len(rows)} games with {workers} workers in {perf_counter() - started:.1f}s.')
    print(f'Report saved to {output}')


if __name__ == '__main__':
    main()
