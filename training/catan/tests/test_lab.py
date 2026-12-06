"""Focused stdlib/Node checks. No long training job or production services."""
import ast
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from training.catan.config import configuration
from training.catan.simulator import Simulator
from training.catan.source import HERE, canonical, source_identity
from training.catan.artifacts import archived_source, verify_bundle, REQUIRED


def js_digest(value):
    data = subprocess.check_output(['node', '--input-type=module', '-e',
        "import fs from 'node:fs';process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(0,'utf8'))));"],
        input=json.dumps(value).encode())
    return hashlib.sha256(data).hexdigest()


class SourceTests(unittest.TestCase):
    def test_notebook_calls_shared_implementation(self):
        notebook = json.loads((HERE / 'train.ipynb').read_text())
        for cell in notebook['cells']:
            if cell['cell_type'] == 'code':
                ast.parse(cell['source'])
                self.assertNotIn('class CandidatePolicy', cell['source'])
        self.assertIn('TrainingRun', str(notebook))
        self.assertIn('export_bundle(run)', str(notebook))

    def test_config_and_source_identity(self):
        for overrides in ({'rollout_steps': 0}, {'unknown': 1}, {'random_board': 'yes'}, {'lr': float('nan')}):
            with self.assertRaises(ValueError):
                configuration(overrides)
        identity = source_identity()
        self.assertEqual(identity['feature_schema'], 'economic-candidates-v1')
        self.assertIn('training/catan/features.js', identity['files'])
        self.assertIn('play/catan/rules/projection.js', identity['files'])
        self.assertEqual(identity['sha256'], source_identity()['sha256'])

    def test_corrupt_bundle_rejected_before_any_runtime(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            # Synthetic bytes only exercise artifact integrity, not ONNX execution.
            files = {}
            for name in REQUIRED:
                payload = b'synthetic fixture'
                (folder / name).write_bytes(payload)
                files[name] = dict(sha256=hashlib.sha256(payload).hexdigest(), bytes=len(payload))
            (folder / 'manifest.json').write_text(json.dumps(dict(schema_version=1,
                feature_schema='economic-candidates-v1', promotion_status='experimental_not_promoted', files=files)))
            (folder / 'model.onnx').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
                verify_bundle(folder)

    def test_archived_source_requires_unchanged_upstream_bundle_and_exact_git_blobs(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            folder = root / 'candidate'
            folder.mkdir()
            (folder / 'manifest.json').write_text('upstream fixture')
            (root / 'rules.js').write_bytes(b'old rules')

            def git(*args):
                return subprocess.check_output(['git', *args], cwd=root, text=True, stderr=subprocess.DEVNULL).strip()

            git('init', '-b', 'app')
            git('add', '.')
            git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'fixture')
            git('branch', 'published')
            git('branch', '--set-upstream-to=published')
            files = {'rules.js': hashlib.sha256(b'old rules').hexdigest()}
            source = dict(commit=git('rev-parse', 'HEAD'), files=files,
                          sha256=hashlib.sha256(canonical(files).encode()).hexdigest())
            (root / 'rules.js').write_bytes(b'new rules')
            with patch('training.catan.artifacts.ROOT', root):
                self.assertTrue(archived_source(folder, source))
                self.assertFalse(archived_source(folder, {**source, 'sha256': 'incorrect'}))
                (folder / 'manifest.json').write_text('changed fixture')
                self.assertFalse(archived_source(folder, source))


class BridgeTests(unittest.TestCase):
    def test_legacy_feature_parity_privacy_and_illegal_index(self):
        fixtures = json.loads((HERE / 'tests/legacy-fixtures.json').read_text())
        with tempfile.TemporaryDirectory() as temp:
            sim = Simulator(configuration(), temp)
            try:
                for options in [dict(seed=42, seat=0, playerCount=3), dict(seed=37, seat=3, playerCount=4)]:
                    state = sim.reset(options['seed'], options['seat'], playerCount=options['playerCount'])
                    for i in range(2):
                        expected = next(f for f in fixtures if f['options'] == options and f['step'] == i)
                        actual = {k: state[k] for k in ('obs', 'features', 'actions', 'teacher')}
                        self.assertEqual(js_digest(actual), expected['sha256'])
                        self.assertTrue(all(sim.call(op='privacy').values()))
                        before = sim.call(op='snapshot')['revision']
                        with self.assertRaisesRegex(RuntimeError, 'Invalid candidate index'):
                            sim.step(1_000_000)
                        self.assertEqual(sim.call(op='snapshot')['revision'], before)
                        state = sim.step(state['teacher'])
            finally:
                sim.close()

    def test_goal_features_preserve_choices_and_observation_privacy(self):
        with tempfile.TemporaryDirectory() as temp:
            sim = Simulator(configuration(), temp)
            try:
                legacy = sim.reset(42)
                guided = sim.reset(42, featureSchema='economic-goal-candidates-v2')
                found_goal = False
                for _ in range(10):
                    fixture = sim.call(op='fixture')
                    self.assertTrue(all(sim.call(op='privacy').values()))
                    self.assertTrue(all(len(features) == 184 for features in guided['features']))
                    if fixture['goal']:
                        found_goal = True
                    guided = sim.step(guided['teacher'])
                self.assertTrue(found_goal)
                guided = sim.reset(42, featureSchema='economic-goal-candidates-v2')
                self.assertEqual(guided['obs'], legacy['obs'])
                self.assertEqual(guided['actions'], legacy['actions'])
                self.assertEqual(guided['teacher'], legacy['teacher'])
                self.assertEqual([row[:153] for row in guided['features']], legacy['features'])
            finally:
                sim.close()

    def test_multiple_policy_seats_get_only_their_own_projection(self):
        with tempfile.TemporaryDirectory() as temp:
            sim = Simulator(configuration(), temp)
            try:
                with self.assertRaisesRegex(RuntimeError, 'Invalid frozen opponent seats'):
                    sim.reset(42, frozenSeats=[0])
                state = sim.reset(42, frozenSeats=[1, 2])
                actors = set()
                for _ in range(40):
                    if state['done']:
                        break
                    actor = state['actor']
                    self.assertEqual(sim.call(op='fixture')['view']['you'], actor)
                    self.assertTrue(all(sim.call(op='privacy').values()))
                    actors.add(actor)
                    state = sim.step(state['teacher'])
                    if len(actors) == 3:
                        break
                self.assertEqual(actors, {'p0', 'p1', 'p2'})
                self.assertEqual(sim.reset(42)['actor'], 'p0')
            finally:
                sim.close()

    def test_cutoff_is_not_a_loss(self):
        with tempfile.TemporaryDirectory() as temp:
            sim = Simulator(configuration(), temp)
            try:
                state = sim.reset(17, maxActions=1)
                self.assertTrue(state['truncated'])
                self.assertFalse(state['terminated'])
                self.assertEqual(state['reward'], 0)
                self.assertEqual(len(state['bootstrapObs']), 945)
            finally:
                sim.close()

    def test_terminal_diagnostics_count_planner_goal_changes_and_discards(self):
        with tempfile.TemporaryDirectory() as temp:
            sim = Simulator(configuration(), temp)
            try:
                state = sim.reset(42, maxActions=140)
                while not state['done']:
                    state = sim.step(state['teacher'])
                metrics = state['diagnostics']
                self.assertEqual(metrics['goalSwitches'], 2)
                self.assertEqual(metrics['discards'], 1)
                self.assertEqual(metrics['cardsDiscarded'], 4)
            finally:
                sim.close()


if __name__ == '__main__':
    unittest.main()
