"""Export/verify a small, Git-tracked candidate bundle. Not a production promotion."""
import copy
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

from .source import ROOT, HERE, FEATURE_SCHEMAS, canonical, digest, source_identity, write_json

REQUIRED = {'model.onnx', 'evaluation.json', 'parity-fixtures.json'}
MAX_BYTES = 20 * 1024 * 1024


def archived_source(directory, source):
    """Verify historical provenance only for an unchanged upstream bundle."""
    relative = str(directory.relative_to(ROOT))
    commit = source.get('commit') or ''
    if not re.fullmatch(r'[0-9a-f]{40,64}', commit):
        return False
    try:
        upstream = subprocess.check_output(['git', 'rev-parse', '--verify', '@{upstream}'], cwd=ROOT, stderr=subprocess.DEVNULL, text=True).strip()
        commands = [
            ['merge-base', '--is-ancestor', commit, upstream],
            ['diff', '--quiet', upstream, 'HEAD', '--', relative],
            ['diff', '--quiet', 'HEAD', '--', relative],
        ]
        if any(subprocess.run(['git', *command], cwd=ROOT).returncode for command in commands):
            return False
        files = source['files']
        if not files or hashlib.sha256(canonical(files).encode()).hexdigest() != source['sha256']:
            return False
        for name, checksum in files.items():
            blob = subprocess.check_output(['git', 'show', f'{commit}:{name}'], cwd=ROOT, stderr=subprocess.DEVNULL)
            if hashlib.sha256(blob).hexdigest() != checksum:
                return False
    except (OSError, subprocess.CalledProcessError):
        return False
    return True


def verify_bundle(directory, committed=False, runtime=False, allow_archived=False):
    directory = Path(directory).resolve()
    manifest_path = directory / 'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    if manifest.get('schema_version') != 1 or manifest.get('feature_schema') not in FEATURE_SCHEMAS:
        raise ValueError('Unsupported model/feature manifest')
    if manifest.get('promotion_status') != 'experimental_not_promoted':
        raise ValueError('Training export must not declare itself production-promoted')
    if set(manifest['files']) != REQUIRED:
        raise ValueError('Missing or unexpected bundle file')
    if {p.name for p in directory.iterdir()} != REQUIRED | {'manifest.json'}:
        raise ValueError('Unexpected files in candidate bundle')
    total = 0
    for name in REQUIRED:
        path = directory / name
        if path.is_symlink() or not path.is_file() or digest(path) != manifest['files'][name]['sha256']:
            raise ValueError('Model bundle checksum mismatch: '+name)
        size = path.stat().st_size
        if size != manifest['files'][name]['bytes'] or size < 1:
            raise ValueError('Model bundle size mismatch: '+name)
        total += size
    if total > MAX_BYTES:
        raise ValueError('Candidate exceeds 20 MiB; review before adding a larger model to Git')
    identity = source_identity(manifest['feature_schema'])
    matches_current = all(manifest['source'][k] == identity[k] for k in ('sha256', 'files'))
    archived = not matches_current and allow_archived and committed and archived_source(directory, manifest['source'])
    if not (matches_current or archived):
        raise ValueError('Training/encoder/rule source changed since model export')
    if manifest['parity'].get('status') != 'passed' or manifest['parity'].get('positions', 0) < 2:
        raise ValueError('No completed desktop ONNX parity verification')
    if not archived and manifest['source']['files'].get('training/catan/features.js') != digest(HERE / 'features.js'):
        raise ValueError('Feature encoder mismatch')
    evaluation = json.loads((directory / 'evaluation.json').read_text())
    if evaluation['checkpoint_sha256'] != manifest['checkpoint_sha256']:
        raise ValueError('Evaluation belongs to another checkpoint')
    # Reject stale exports after another local update; absent checkpoints are normal after a fresh pull.
    run_relative = manifest.get('run_directory')
    if run_relative:
        local_run = (ROOT / run_relative).resolve()
        local_run.relative_to(HERE / 'runs')
        checkpoint = local_run / 'latest.pt'
        if checkpoint.exists() and digest(checkpoint) != manifest['checkpoint_sha256']:
            raise ValueError('Local checkpoint is newer/different; run publish again')
    if runtime:
        import numpy as np
        import onnx
        import onnxruntime as ort
        onnx.checker.check_model(onnx.load(str(directory / 'model.onnx')))
        session = ort.InferenceSession(str(directory / 'model.onnx'), providers=['CPUExecutionProvider'])
        fixtures = json.loads((directory / 'parity-fixtures.json').read_text())
        for fixture in fixtures:
            actual = session.run(None, dict(observation=np.asarray([fixture['obs']], dtype=np.float32),
                candidates=np.asarray([fixture['features']], dtype=np.float32),
                mask=np.ones((1, len(fixture['features'])), dtype=bool)))
            np.testing.assert_allclose(actual[0][0], fixture['logits'], rtol=2e-4, atol=2e-4)
            np.testing.assert_allclose(actual[1][0], fixture['value'], rtol=2e-4, atol=2e-4)
    if committed:
        paths = [str((directory / n).relative_to(ROOT)) for n in REQUIRED | {'manifest.json'}]
        subprocess.run(['git', 'ls-files', '--error-unmatch', '--', *paths], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['git', 'diff', '--exit-code', 'HEAD', '--', *paths], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        for name in REQUIRED | {'manifest.json'}:
            relative = str((directory / name).relative_to(ROOT))
            data = subprocess.check_output(['git', 'show', 'HEAD:'+relative], cwd=ROOT)
            if data != (directory / name).read_bytes():
                raise ValueError('Bundle is not committed: '+relative)
    return manifest


def export_bundle(run, directory=None):
    # Dependencies are required, not optional: success means a real ONNX was exported and verified.
    import numpy as np
    import onnx
    import onnxruntime as ort
    import torch
    from .model import pack
    from .simulator import Simulator
    from .trainer import runtime_versions

    run.load()  # Export the last saved checkpoint, never unsaved/in-flight parameters.
    checkpoint = run.run_dir / 'latest.pt'
    checkpoint_sha = digest(checkpoint)
    destination = Path(directory or HERE / 'models/candidate').resolve()
    destination.relative_to(HERE / 'models')
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and {p.name for p in destination.iterdir()} - (REQUIRED | {'manifest.json'}):
        raise ValueError('Refusing to overwrite unexpected files in model destination')
    fixture_sim = Simulator(run.cfg, run.run_dir)
    fixtures = []
    try:
        for seed in (5_000_001, 5_000_002):
            state = fixture_sim.reset(seed, guardedSeats=[0] if (run.ppo_inputs or {}).get('policy_gate') else [])
            for _ in range(6):
                if state['done']:
                    break
                fixtures.append(fixture_sim.call(op='fixture'))
                state = fixture_sim.step(state['teacher'])
    finally:
        fixture_sim.close()
    if len(fixtures) < 2:
        raise RuntimeError('Insufficient export parity positions')
    cpu = torch.device('cpu')
    model = copy.deepcopy(run.model).to(cpu).eval()
    with tempfile.TemporaryDirectory(prefix='.export-', dir=destination.parent) as temp:
        folder = Path(temp)
        inputs = pack([fixtures[0]], run.action_dim, cpu)
        torch.onnx.export(model, inputs, str(folder / 'model.onnx'), dynamo=False, opset_version=17,
            input_names=['observation', 'candidates', 'mask'], output_names=['logits', 'value'],
            dynamic_axes={'observation': {0: 'batch'}, 'candidates': {0: 'batch', 1: 'choices'},
                          'mask': {0: 'batch', 1: 'choices'}, 'logits': {0: 'batch', 1: 'choices'},
                          'value': {0: 'batch'}})
        onnx.checker.check_model(onnx.load(str(folder / 'model.onnx')))
        session = ort.InferenceSession(str(folder / 'model.onnx'), providers=['CPUExecutionProvider'])
        for batch in [[f] for f in fixtures] + [fixtures[:2]]:
            tensors = pack(batch, run.action_dim, cpu)
            with torch.no_grad():
                expected = model(*tensors)
            actual = session.run(None, dict(zip(['observation', 'candidates', 'mask'], [x.numpy() for x in tensors])))
            for first, second in zip(expected, actual):
                np.testing.assert_allclose(first.numpy(), second, rtol=2e-4, atol=2e-4)
        published_fixtures = []
        for fixture in fixtures:
            with torch.no_grad():
                logits, value = model(*pack([fixture], run.action_dim, cpu))
            published_fixtures.append({**fixture, 'logits': logits[0].tolist(), 'value': float(value[0])})
        write_json(folder / 'parity-fixtures.json', published_fixtures)
        evaluation_path = run.run_dir / 'evaluation.json'
        evaluation = json.loads(evaluation_path.read_text()) if evaluation_path.exists() else {}
        if evaluation.get('checkpoint_sha256') != checkpoint_sha:
            evaluation = dict(status='not_evaluated_for_this_checkpoint', rows=[], checkpoint_sha256=checkpoint_sha,
                note='Run evaluate for strength evidence. Historical or stale results are not attached to new weights.')
        write_json(folder / 'evaluation.json', evaluation)
        try:
            relative_run = str(run.run_dir.relative_to(ROOT))
            run.run_dir.relative_to(HERE / 'runs')
        except ValueError:
            relative_run = None
        manifest = dict(schema_version=1, feature_schema=run.cfg['feature_schema'],
            architecture='candidate-policy-trade-residual-v1' if run.cfg['trade_head'] else 'candidate-policy-v1', obs_dim=run.obs_dim, action_dim=run.action_dim,
            config=run.cfg, source=run.source, checkpoint_sha256=checkpoint_sha,
            run_directory=relative_run, runtime_versions=runtime_versions(),
            promotion_status='experimental_not_promoted',
            parity=dict(status='passed', positions=len(fixtures), batched=True, backend='onnxruntime/CPU',
                        tolerance=dict(rtol=2e-4, atol=2e-4), browser_verified=False),
            policy_gate='Standard handles non-economic actions first; network ranks economic candidates',
            fallback='Standard: experiments/bots/strategy-on.json',
            training_summary=dict(updates=len(run.history), completed_games=len(run.completed_games),
                truncations=sum(g['truncated'] for g in run.completed_games), learned_actions=dict(run.action_counts)),
            files={name: dict(sha256=digest(folder / name), bytes=(folder / name).stat().st_size) for name in sorted(REQUIRED)})
        if run.ppo_inputs is not None:
            manifest['ppo_inputs'] = run.ppo_inputs
            if run.ppo_inputs.get('policy_gate') == 'immediate-economic-win-v3':
                manifest['policy_gate'] = 'Take an immediate winning build; otherwise use the inherited Standard economic gate.'
                manifest['training_summary']['games_with_snapshot_opponents'] = sum(bool(g['snapshot_opponents']) for g in run.completed_games)
                manifest['training_summary']['winning_builds'] = sum(g['winning_builds'] for g in run.completed_games)
            summary = manifest['training_summary']
            summary['frozen_opponent_decisions'] = run.frozen_actions
            summary['games_by_frozen_opponent_count'] = {}
            for game in run.completed_games:
                key = str(game['frozen_opponents'])
                summary['games_by_frozen_opponent_count'][key] = summary['games_by_frozen_opponent_count'].get(key, 0) + 1
            if run.history:
                summary['last_update'] = run.history[-1]
        if run.imitation_inputs is not None:
            manifest['imitation_inputs'] = run.imitation_inputs
        write_json(folder / 'manifest.json', manifest)
        verify_bundle(folder, runtime=True)
        # All files passed validation before replacing the previous experimental candidate.
        destination.mkdir(exist_ok=True)
        for name in sorted(REQUIRED | {'manifest.json'}):
            (folder / name).replace(destination / name)
    verify_bundle(destination, runtime=True)
    return destination


def publish(directory, push=False):
    directory = Path(directory).resolve()
    directory.relative_to(HERE / 'models')
    verify_bundle(directory, runtime=True)
    # The remote must receive the exact encoder/training sources referenced by this model.
    import hashlib
    manifest = json.loads((directory / 'manifest.json').read_text())
    for relative, expected in manifest['source']['files'].items():
        committed_source = subprocess.check_output(['git', 'show', 'HEAD:'+relative], cwd=ROOT)
        if hashlib.sha256(committed_source).hexdigest() != expected:
            raise ValueError('Commit source changes before publishing: '+relative)
    branch = subprocess.check_output(['git', 'symbolic-ref', '--short', 'HEAD'], cwd=ROOT, text=True).strip()
    if not branch:
        raise RuntimeError('Check out a branch before publishing')
    paths = [str((directory / name).relative_to(ROOT)) for name in sorted(REQUIRED | {'manifest.json'})]
    subprocess.run(['git', 'add', '--', *paths], cwd=ROOT, check=True)
    change = subprocess.run(['git', 'diff', '--cached', '--quiet', '--', *paths], cwd=ROOT)
    if change.returncode == 1:
        # --only leaves unrelated staged work out of this model commit.
        subprocess.run(['git', 'commit', '--only', '-m', 'Export experimental Catan policy and evaluation', '--', *paths], cwd=ROOT, check=True)
    elif change.returncode != 0:
        raise RuntimeError('Could not inspect staged model files')
    verify_bundle(directory, committed=True, runtime=True)
    if push:
        subprocess.run(['git', 'push', '-u', 'origin', 'HEAD'], cwd=ROOT, check=True)
    return branch
