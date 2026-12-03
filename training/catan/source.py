"""Hash the actual rule, policy, feature and training sources; no embedded stale engine."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
FEATURE_SCHEMA = 'economic-candidates-v1'
GOAL_FEATURE_SCHEMA = 'economic-goal-candidates-v2'
FEATURE_SCHEMAS = (FEATURE_SCHEMA, GOAL_FEATURE_SCHEMA)


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True)


def source_identity(feature_schema=FEATURE_SCHEMA):
    pending = [HERE / 'bridge.mjs']
    found = set()
    while pending:
        path = pending.pop().resolve()
        if path in found:
            continue
        path.relative_to(ROOT)
        found.add(path)
        for name in re.findall(r"(?:from\s*|import\s*)['\"]([^'\"]+)['\"]", path.read_text()):
            if name.startswith('.'):
                pending.append(path.parent / name)
    found.add(ROOT / 'experiments/bots/strategy-on.json')
    found.update(HERE / name for name in ('model.py', 'trainer.py', 'config.py', 'source.py', 'artifacts.py', 'simulator.py', 'run.py'))
    files = {str(p.relative_to(ROOT)): digest(p) for p in sorted(found)}
    try:
        commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, stderr=subprocess.DEVNULL, text=True).strip()
    except (OSError, subprocess.CalledProcessError):
        commit = None
    return dict(feature_schema=feature_schema, files=files,
                sha256=hashlib.sha256(canonical(files).encode()).hexdigest(), commit=commit)


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_text(json.dumps(value, indent=2, allow_nan=False) + '\n')
    temp.replace(path)
