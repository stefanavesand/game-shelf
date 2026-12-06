"""Run from the repository root: python -m training.catan.run --help."""
import argparse
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys

from .config import configuration
from .source import HERE, ROOT


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    trials = ('fork-reward-trial', 'fork-opponent-trial')
    for name in ('train', 'fork-self-play', *trials, 'resume', 'evaluate', 'export', 'publish', 'import-legacy'):
        command = commands.add_parser(name)
        command.add_argument('--run-dir', type=Path, default=HERE / 'runs/local')
        command.add_argument('--device', choices=['cpu', 'mps'], default='cpu')
        if name == 'train':
            command.add_argument('--config', type=Path, default=HERE / 'smoke.json')
            inputs = command.add_mutually_exclusive_group()
            inputs.add_argument('--reuse-run', type=Path, help='Warm-start from a trusted local imitation checkpoint and its demonstrations')
            inputs.add_argument('--demonstrations-from', type=Path, help='Use a matching trusted demonstration file with fresh weights')
            command.add_argument('--bank-trade-weight', type=float, default=0, help='Additional within-bank-trade ranking loss when reusing demonstrations')
            command.add_argument('--imitation-only', action='store_true')
        if name == 'fork-self-play':
            command.add_argument('--config', type=Path, required=True)
            command.add_argument('--checkpoint', type=Path, required=True, help='Trusted parent imitation checkpoint')
            lineup = command.add_mutually_exclusive_group()
            lineup.add_argument('--standard-only', action='store_true', help='Use Standard at every opponent seat')
            lineup.add_argument('--opponents', choices=['fixed-v2', 'snapshot-pool'], help='Use the v3 winning-build gate and alternate opponent policy')
            command.add_argument('--board-seed-start', type=int, default=1_000_000)
            command.add_argument('--bundle-dir', type=Path, help='Separate export directory under training/catan/models')
        if name in trials:
            command.add_argument('--checkpoint', type=Path, required=True, help='Trusted parent v3 checkpoint')
            command.add_argument('--board-seed-start', type=int, required=True)
            command.add_argument('--bundle-dir', type=Path, required=True)
            if name == 'fork-reward-trial':
                command.add_argument('--vp-weight', type=float, required=True)
            else:
                command.add_argument('--standard-mix', action='store_true')
        if name in ('train', 'fork-self-play', *trials, 'resume'):
            command.add_argument('--updates', type=int)
        if name == 'evaluate':
            command.add_argument('--seed-start', type=int, default=3_000_000)
            command.add_argument('--seed-count', type=int, default=2)
        if name == 'import-legacy':
            command.add_argument('--checkpoint', type=Path, required=True)
        if name == 'publish':
            command.add_argument('--push', action='store_true', help='Push current branch after committing only the model bundle')
    check = commands.add_parser('check-model')
    check.add_argument('--committed', action='store_true')
    check.add_argument('--runtime', action='store_true', help='Also execute ONNX Runtime parity (requires dependencies)')
    check.add_argument('--if-present', action='store_true')
    commands.add_parser('install-hook')
    args = parser.parse_args(argv)
    if args.command == 'install-hook':
        install_hook()
        return
    if args.command == 'check-model':
        from .artifacts import verify_bundle
        directory = HERE / 'models/candidate'
        if args.if_present and not (directory / 'manifest.json').exists():
            if any((HERE / 'runs').glob('**/latest.pt')):
                raise RuntimeError('A training checkpoint exists but no model bundle is committed. Run publish.')
            print('No candidate model yet; training source can be pushed normally.')
            return
        manifest = verify_bundle(directory, committed=args.committed, runtime=args.runtime,
                                 allow_archived=args.if_present)
        print('Model bundle verified:', manifest['files']['model.onnx']['sha256'])
        return
    # Fail before a long training run if mandatory export dependencies are missing.
    import onnx
    import onnxruntime
    import torch
    from .trainer import TrainingRun
    from .artifacts import export_bundle, publish
    run_dir = args.run_dir.resolve()
    if args.command in ('train', 'fork-self-play'):
        cfg = configuration(json.loads(args.config.read_text()))
        if (run_dir / 'latest.pt').exists():
            raise FileExistsError('Run already exists. Use resume or another --run-dir.')
    elif args.command == 'import-legacy':
        if (run_dir / 'latest.pt').exists():
            raise FileExistsError('Choose an empty run directory for legacy import.')
        # Trusted local pickle only; see README.
        data = torch.load(args.checkpoint, map_location='cpu', weights_only=False)
        cfg = configuration(data['config'])
    elif args.command in trials:
        if (run_dir / 'latest.pt').exists():
            raise FileExistsError('Run already exists. Use resume or another --run-dir.')
        cfg = configuration(json.loads(args.checkpoint.with_name('run.json').read_text())['config'])
    else:
        cfg = configuration(json.loads((run_dir / 'run.json').read_text())['config'])
    if getattr(args, 'updates', None) is not None and args.updates < 1:
        raise ValueError('--updates must be positive')
    if args.command == 'evaluate' and (args.seed_count < 1 or args.seed_start < 1):
        raise ValueError('Positive evaluation seed range required')
    if args.command == 'train' and (not math.isfinite(args.bank_trade_weight) or args.bank_trade_weight < 0
            or (args.bank_trade_weight and not args.reuse_run)):
        raise ValueError('Bank-trade weight must be nonnegative and requires --reuse-run.')
    run = TrainingRun(run_dir, cfg, args.device)
    try:
        if args.command == 'train':
            run.imitate(args.reuse_run, args.bank_trade_weight, args.demonstrations_from)
            if not args.imitation_only:
                run.train(args.updates)
        elif args.command == 'fork-self-play':
            run.fork_self_play(args.checkpoint, standard_only=args.standard_only, board_seed_start=args.board_seed_start, opponents=args.opponents)
            run.train(args.updates)
        elif args.command == 'import-legacy':
            run.import_legacy(args.checkpoint)
        elif args.command in trials:
            run.fork_v3_trial(args.checkpoint, args.board_seed_start, weight=getattr(args, 'vp_weight', None),
                              standard_mix=getattr(args, 'standard_mix', None))
            run.train(args.updates)
        else:
            run.load()
            if args.command == 'resume':
                run.train(args.updates)
            elif args.command == 'evaluate':
                report = run.evaluate(range(args.seed_start, args.seed_start+args.seed_count))
                print(json.dumps(summarize(report['rows']), indent=2))
        directory = export_bundle(run, directory=getattr(args, 'bundle_dir', None))
        print('Exported and verified:', directory)
        if args.command == 'publish':
            branch = publish(directory, push=args.push)
            print('Candidate bundle committed on', branch, '(not promoted to the app)')
    except KeyboardInterrupt:
        print('Interrupted. Latest complete update is in latest.pt. Run export/publish before pushing.', file=sys.stderr)
        raise
    finally:
        run.close()


def summarize(rows):
    result = {}
    for name in sorted({r['policy'] for r in rows}):
        games = [r for r in rows if r['policy'] == name]
        ended = [r for r in games if r['terminated']]
        result[name] = dict(games=len(games), ended=len(ended), truncated=len(games)-len(ended),
            win_rate_ended=sum(r['win'] for r in ended)/len(ended) if ended else None,
            mean_score=sum(r['score'] for r in games)/len(games),
            learned_actions={key: sum(r['actions'].get(key, 0) for r in games)
                for key in sorted({k for r in games for k in r['actions']})})
    return result


def install_hook():
    destination = Path(subprocess.check_output(['git', 'rev-parse', '--git-path', 'hooks/pre-push'], cwd=ROOT, text=True).strip())
    if not destination.is_absolute():
        destination = ROOT / destination
    content = (HERE / 'hooks/pre-push').read_bytes()
    if destination.exists() and destination.read_bytes() != content:
        raise RuntimeError('An existing pre-push hook was preserved. Chain the check-model command manually; see README.')
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(content)
    destination.chmod(0o755)
    print('Installed model check at', destination)


if __name__ == '__main__':
    main()
