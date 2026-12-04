"""Local imitation/PPO experiment; CLI and notebook use this one implementation."""
import copy
import json
import os
from pathlib import Path
import random
import time
from collections import Counter

import numpy as np
import torch
from torch import nn
from torch.distributions import Categorical
from tqdm.auto import tqdm, trange

from .config import configuration
from .model import CandidatePolicy, pack
from .simulator import Simulator
from .source import HERE, digest, source_identity, write_json


class TrainingRun:
    def __init__(self, run_dir, cfg=None, device='cpu'):
        self.cfg = configuration(cfg)
        self.run_dir = Path(run_dir).resolve()
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.source = source_identity(self.cfg['feature_schema'])
        if device == 'mps' and not torch.backends.mps.is_available():
            raise RuntimeError('MPS unavailable; use --device cpu')
        self.device = torch.device(device)
        torch.set_num_threads(min(4, os.cpu_count() or 1))
        random.seed(self.cfg['seed'])
        torch.manual_seed(self.cfg['seed'])
        self.rng = np.random.default_rng(self.cfg['seed'])
        self.sim = Simulator(self.cfg, self.run_dir)
        try:
            sample = self.sim.reset(101)
            if sample['done']:
                raise RuntimeError('No initial economic decision')
            if not all(self.sim.call(op='privacy').values()):
                raise RuntimeError('Observation privacy check failed')
            self.obs_dim = len(sample['obs'])
            self.action_dim = len(sample['features'][0])
            self.model = CandidatePolicy(self.obs_dim, self.action_dim, self.cfg['hidden'], self.cfg['trade_head']).to(self.device)
            self.optimizer = torch.optim.Adam(self.model.parameters(), lr=self.cfg['lr'])
            self.bc_model_state = copy.deepcopy(self.model.state_dict())
            self.training_game = 0
            self.state = None
            self.history, self.bc_history, self.completed_games = [], [], []
            self.action_counts = Counter()
            self.imitation_inputs = None
            self.ppo_inputs = None
            self.frozen_model = None
            self.snapshots = {}
            self.snapshot_models = {}
            self.opponent_updates = {}
            self.frozen_actions = 0
            self.frozen_seats = []
            self.learner_seat = 0
        except BaseException:
            self.sim.close()
            raise

    def close(self):
        self.sim.close()

    def batch(self, states):
        return pack(states, self.action_dim, self.device)

    @torch.no_grad()
    def choose(self, state, greedy=False):
        logits, values = self.model(*self.batch([state]))
        probabilities = torch.softmax(logits[0], -1).cpu().numpy().astype(np.float64)
        probabilities /= probabilities.sum()
        index = int(probabilities.argmax()) if greedy else int(self.rng.choice(len(probabilities), p=probabilities))
        return index, float(torch.log_softmax(logits[0], -1)[index].cpu()), float(values[0].cpu())

    @torch.no_grad()
    def value_of(self, state):
        if state['terminated']:
            return 0.0
        obs = state['bootstrapObs'] if state['truncated'] else state['obs']
        return float(self.model.value(torch.tensor([obs], dtype=torch.float32, device=self.device))[0].cpu())

    def demonstrations(self, count, seed_start):
        rows = []
        for game in tqdm(range(count), desc='Standard demonstrations'):
            state = self.sim.reset(seed_start+game, game % self.cfg['player_count'])
            game_rows = []
            while not state['done']:
                game_rows.append({k: state[k] for k in ('obs', 'features', 'teacher', 'actions')})
                state = self.sim.step(state['teacher'])
            if state['truncated']:
                raise RuntimeError(f'Demonstration {seed_start+game} hit the action cap')
            rows.extend(game_rows)
        return rows

    @torch.no_grad()
    def imitation_metrics(self, rows):
        correct = total = nontrivial_correct = nontrivial_total = 0
        for start in range(0, len(rows), self.cfg['minibatch']):
            batch = rows[start:start+self.cfg['minibatch']]
            logits, _ = self.model(*self.batch(batch))
            labels = torch.tensor([r['teacher'] for r in batch], device=self.device)
            match = (logits.argmax(-1) == labels).cpu().numpy()
            difficult = np.asarray([len(r['features']) > 1 for r in batch])
            correct += int(match.sum())
            total += len(batch)
            nontrivial_correct += int(match[difficult].sum())
            nontrivial_total += int(difficult.sum())
        return dict(accuracy=correct/max(1, total), decisions=total,
                    nontrivial_accuracy=nontrivial_correct/max(1, nontrivial_total),
                    nontrivial_decisions=nontrivial_total)

    def _reuse_demonstrations(self, run_dir):
        checkpoint = run_dir / 'imitation.pt'
        dataset = run_dir / 'demonstrations.pt'
        # Both inputs are trusted local files. Only training and export implementation
        # may change between runs; rules, labels, feature bytes and model must match.
        weights = torch.load(checkpoint, map_location='cpu', weights_only=False)
        saved = torch.load(dataset, map_location='cpu', weights_only=False)
        training_files = {f'training/catan/{name}.py' for name in ('trainer', 'run', 'artifacts')}
        expected_files = {k: v for k, v in self.source['files'].items() if k not in training_files}

        def compatible(source):
            return (source['feature_schema'] == self.source['feature_schema']
                    and {k: v for k, v in source['files'].items() if k not in training_files} == expected_files)
        if (weights.get('schema_version') != 2 or not compatible(weights['source'])
                or saved['source']['sha256'] != weights['source']['sha256']):
            raise ValueError('Demonstrations and checkpoint must share compatible rules, features and architecture.')
        settings = ('demo_games', 'demo_validation_games', 'max_actions', 'player_count',
                    'random_board', 'friendly_robber', 'hidden')
        if any(configuration(weights['config'])[key] != self.cfg[key] for key in (*settings, 'trade_head')):
            raise ValueError('Demonstration settings or model shape mismatch.')
        if (weights['obs_dim'], weights['action_dim']) != (self.obs_dim, self.action_dim):
            raise ValueError('Checkpoint feature shape mismatch.')
        self.model.load_state_dict(weights['model'])
        provenance = dict(checkpoint_sha256=digest(checkpoint), demonstrations_sha256=digest(dataset),
                          source_sha256=weights['source']['sha256'], source_commit=weights['source']['commit'])
        return saved['training'], saved['validation'], provenance

    def imitate(self, reuse_run=None, bank_trade_weight=0, demonstrations_from=None):
        if (self.run_dir / 'latest.pt').exists():
            raise FileExistsError('Run already has a checkpoint; resume it or choose a new run directory')
        if reuse_run is not None:
            data, validation, provenance = self._reuse_demonstrations(Path(reuse_run))
            self.imitation_inputs = {**provenance, 'bank_trade_weight': bank_trade_weight}
        elif demonstrations_from is not None:
            saved = torch.load(demonstrations_from, map_location='cpu', weights_only=False)
            keys = ('feature_schema', 'demo_games', 'demo_validation_games', 'player_count', 'random_board',
                    'friendly_robber', 'max_actions')
            if (saved['source']['sha256'] != self.source['sha256']
                    or any(saved['config'][key] != self.cfg[key] for key in keys)):
                raise ValueError('Cached demonstrations must match the encoder, simulator and game settings.')
            self.imitation_inputs = {'demonstrations_sha256': digest(demonstrations_from)}
            data, validation = saved['training'], saved['validation']
        else:
            data = self.demonstrations(self.cfg['demo_games'], 10_000)
            validation = self.demonstrations(self.cfg['demo_validation_games'], 20_000)
        if not data or not validation:
            raise RuntimeError('No demonstration decisions')
        torch.save(dict(source=self.source, config=self.cfg, training=data, validation=validation), self.run_dir / 'demonstrations.pt')
        for epoch in trange(self.cfg['bc_epochs'], desc='Imitation learning'):
            losses = []
            order = self.rng.permutation(len(data))
            for start in range(0, len(order), self.cfg['minibatch']):
                batch = [data[int(i)] for i in order[start:start+self.cfg['minibatch']]]
                logits, _ = self.model(*self.batch(batch))
                labels = torch.tensor([r['teacher'] for r in batch], device=self.device)
                loss = nn.functional.cross_entropy(logits, labels)
                if bank_trade_weight:
                    trade_rows = [i for i, row in enumerate(batch) if row['actions'][row['teacher']]['type'] == 'BANK_TRADE']
                    if trade_rows:
                        trade_mask = torch.zeros_like(logits[trade_rows], dtype=torch.bool)
                        for i, row_index in enumerate(trade_rows):
                            for j, action in enumerate(batch[row_index]['actions']):
                                trade_mask[i, j] = action['type'] == 'BANK_TRADE'
                        trade_logits = logits[trade_rows].masked_fill(~trade_mask, -1e9)
                        loss = loss + bank_trade_weight * nn.functional.cross_entropy(trade_logits, labels[trade_rows])
                self.optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(self.model.parameters(), self.cfg['max_grad_norm'])
                self.optimizer.step()
                losses.append(float(loss.detach().cpu()))
            train, val = self.imitation_metrics(data), self.imitation_metrics(validation)
            self.bc_history.append(dict(epoch=epoch+1, loss=float(np.mean(losses)),
                train_accuracy=train['accuracy'], validation_accuracy=val['accuracy'],
                train_nontrivial_accuracy=train['nontrivial_accuracy'],
                validation_nontrivial_accuracy=val['nontrivial_accuracy'],
                train_nontrivial_decisions=train['nontrivial_decisions'],
                validation_nontrivial_decisions=val['nontrivial_decisions']))
        self.bc_model_state = copy.deepcopy(self.model.state_dict())
        self.optimizer = torch.optim.Adam(self.model.parameters(), lr=self.cfg['lr'])
        self.save('imitation.pt')
        self.save()
        write_json(self.run_dir / 'imitation-metrics.json', self.bc_history)
        return self.bc_history

    def fork_self_play(self, checkpoint, *, standard_only=False, board_seed_start=1_000_000, opponents=None):
        # This migration adds opponent routing. The projected encoder, action gate
        # and parameter layout retain their meanings for the recorded parent.
        if not 1_000_000 <= board_seed_start < 2_000_000:
            raise ValueError('Training board seed must be in the reserved PPO range.')
        data = torch.load(checkpoint, map_location='cpu', weights_only=False)
        source = data['source']
        previous_bridge = '94e1f9c2645f1f6e5d07defe540a3f20dec8630d1205dd2108b9bad66508ca23'
        changed = {path for path in source['files'].keys() | self.source['files'].keys()
                   if source['files'].get(path) != self.source['files'].get(path)}
        allowed = {f'training/catan/{name}' for name in ('bridge.mjs', 'run.py', 'trainer.py', 'artifacts.py', 'winning-action.js')}
        bridge_compatible = ('training/catan/bridge.mjs' not in changed
                             or source['files'].get('training/catan/bridge.mjs') == previous_bridge)
        if (data.get('schema_version') != 2 or data['history'] or not bridge_compatible
                or changed - allowed or source['feature_schema'] != self.cfg['feature_schema']):
            raise ValueError('Expected an imitation checkpoint with the same model, rules and candidate contract.')
        if (any(data['config'][key] != self.cfg[key] for key in ('hidden', 'trade_head'))
                or (data['obs_dim'], data['action_dim']) != (self.obs_dim, self.action_dim)):
            raise ValueError('Parent model settings or feature shape mismatch.')
        self.model.load_state_dict(data['model'])
        self.bc_model_state = copy.deepcopy(self.model.state_dict())
        lineup = opponents or ('standard-only' if standard_only else 'rotate-0-to-all-frozen')
        self.ppo_inputs = dict(checkpoint_sha256=digest(checkpoint), source_sha256=source['sha256'],
                               source_commit=source['commit'], board_seed_start=board_seed_start,
                               opponent_schedule=lineup)
        if opponents:
            self.ppo_inputs['policy_gate'] = 'immediate-economic-win-v3'
        self.imitation_inputs = data.get('imitation_inputs')
        self.bc_history = data.get('bc_history', [])
        self.save()

    def frozen_policy(self):
        if self.frozen_model is None:
            self.frozen_model = copy.deepcopy(self.model).eval().requires_grad_(False)
            self.frozen_model.load_state_dict(self.bc_model_state)
        return self.frozen_model

    def fork_v3_trial(self, checkpoint, board_seed_start, *, weight=None, standard_mix=None):
        if (weight is None) == (standard_mix is None):
            raise ValueError('Choose a reward or an opponent trial.')
        if weight is not None and (not np.isfinite(weight) or not 0 <= weight <= 0.1):
            raise ValueError('VP potential weight must be between 0 and 0.1.')
        if not 1_000_000 <= board_seed_start < 2_000_000:
            raise ValueError('Training board seed must be in the reserved PPO range.')
        data = torch.load(checkpoint, map_location='cpu', weights_only=False)
        source = data['source']
        allowed = {'training/catan/run.py', 'training/catan/trainer.py'}
        bridge = 'training/catan/bridge.mjs'
        if source['files'].get(bridge) == '3beb34a978d73ea8d5afc1161e053d1dbb096a31048dd86e6b58d1e4e35fbd95':
            allowed.add(bridge)  # The bridge revision adds terminal diagnostics only.
        changed = {path for path in source['files'].keys() | self.source['files'].keys()
                   if source['files'].get(path) != self.source['files'].get(path)}
        inputs = data['ppo_inputs'] or {}
        if (data.get('schema_version') != 2 or changed - allowed
                or configuration(data['config']) != self.cfg
                or (data['obs_dim'], data['action_dim']) != (self.obs_dim, self.action_dim)
                or inputs.get('policy_gate') != 'immediate-economic-win-v3'
                or inputs.get('opponent_schedule') != 'snapshot-pool' or not data['snapshots']):
            raise ValueError('Expected a compatible v3 snapshot-pool checkpoint.')
        self._restore(data)
        self.training_game = 0
        metadata = dict(
            parent_checkpoint_sha256=digest(checkpoint), parent_source_sha256=source['sha256'],
            parent_source_commit=source['commit'], parent_updates=len(self.history),
            opponent_updates=sorted(self.snapshots))
        self.ppo_inputs = dict(inputs, board_seed_start=board_seed_start)
        self.ppo_inputs.pop('reward_trial', None)
        self.ppo_inputs.pop('opponent_trial', None)
        if weight is not None:
            self.ppo_inputs['reward_trial'] = dict(metadata, vp_potential_weight=weight)
        else:
            self.ppo_inputs['opponent_trial'] = dict(metadata, standard_mix=standard_mix)
        self.save()

    def opponent_policy(self, actor):
        update = self.opponent_updates.get(int(actor[1:]))
        if update is None:
            return self.frozen_policy()
        if update not in self.snapshot_models:
            model = copy.deepcopy(self.frozen_policy())
            model.load_state_dict(self.snapshots[update])
            self.snapshot_models[update] = model
        return self.snapshot_models[update]

    @torch.no_grad()
    def advance_frozen(self, state):
        while not state['done'] and state['actor'] != f'p{self.learner_seat}':
            logits, _ = self.opponent_policy(state['actor'])(*self.batch([state]))
            self.frozen_actions += 1
            state = self.sim.step(int(logits[0].argmax()))
        return state

    def next_game(self):
        game = self.training_game
        self.training_game += 1
        count = self.cfg['player_count']
        self.learner_seat = game % count
        opponents = [(self.learner_seat + offset) % count for offset in range(1, count)]
        inputs = self.ppo_inputs or {}
        lineup = inputs.get('opponent_schedule')
        guarded = 'policy_gate' in inputs
        frozen_count = count-1 if guarded else (game // count) % count if lineup == 'rotate-0-to-all-frozen' else 0
        # Alternate clockwise and counterclockwise when only part of the lineup is frozen.
        if (game // (count * count)) % 2:
            opponents.reverse()
        self.frozen_seats = opponents[:frozen_count]
        self.opponent_updates = {}
        if lineup == 'snapshot-pool' and self.snapshots:
            trial = inputs.get('opponent_trial') or inputs.get('reward_trial')
            updates = trial['opponent_updates'] if trial else sorted(self.snapshots)
            # Use a recent or older snapshot in one seat and keep the rest on shipped v2.
            snapshot = updates[-1] if (game // count) % 2 == 0 else updates[0]
            self.opponent_updates[opponents[0]] = snapshot
            if (inputs.get('opponent_trial', {}).get('standard_mix')
                    and (game // (2 * count)) % 2 == 1):
                self.frozen_seats.remove(opponents[1])
        board_seed = inputs.get('board_seed_start', 1_000_000) + game
        if board_seed >= 2_000_000:
            raise ValueError('PPO exhausted its reserved board seed range.')
        guarded_seats = [self.learner_seat, *self.opponent_updates] if guarded else []
        state = self.sim.reset(board_seed, self.learner_seat, frozenSeats=self.frozen_seats, guardedSeats=guarded_seats)
        return self.advance_frozen(state)

    def record_game(self, state):
        self.completed_games.append({**{k: state[k] for k in ('reward', 'terminated', 'truncated', 'score', 'steps')},
                                     'frozen_opponents': len(self.frozen_seats),
                                     'snapshot_opponents': dict(self.opponent_updates),
                                     'winning_builds': state['winningBuilds'],
                                     'diagnostics': state['diagnostics']})

    def train(self, updates=None):
        cfg = self.cfg
        weight = (self.ppo_inputs or {}).get('reward_trial', {}).get('vp_potential_weight', 0)
        for _ in trange(cfg['ppo_updates'] if updates is None else updates, desc='PPO updates'):
            started = time.perf_counter()
            if self.state is None:
                self.state = self.next_game()
            transitions = []
            for step in range(cfg['rollout_steps']):
                while self.state['done']:
                    self.record_game(self.state)
                    self.state = self.next_game()
                index, logp, value = self.choose(self.state)
                self.action_counts[self.state['actions'][index]['type']] += 1
                nxt = self.advance_frozen(self.sim.step(index))
                transitions.append(dict(obs=self.state['obs'], features=self.state['features'],
                    action=index, old_logp=logp, value=value, reward=transition_reward(self.state, nxt, cfg['gamma'], weight),
                    next_value=self.value_of(nxt), done=nxt['done']))
                self.state = nxt
                if nxt['done']:
                    self.record_game(nxt)
                    self.state = None
                    if step+1 < cfg['rollout_steps']:
                        self.state = self.next_game()
            advantages = advantages_for(transitions, cfg['gamma'], cfg['gae_lambda'])
            returns = advantages + np.asarray([r['value'] for r in transitions], dtype=np.float32)
            advantages = (advantages-advantages.mean())/(advantages.std()+1e-8)
            progress = min(1.0, len(self.history)/max(1, cfg['ppo_updates']-1))
            entropy_coef = cfg['entropy_start']+progress*(cfg['entropy_end']-cfg['entropy_start'])
            metrics = []
            for epoch in range(cfg['ppo_epochs']):
                order = self.rng.permutation(len(transitions))
                for start in range(0, len(order), cfg['minibatch']):
                    ix = order[start:start+cfg['minibatch']]
                    batch = [transitions[int(i)] for i in ix]
                    logits, values = self.model(*self.batch(batch))
                    distribution = Categorical(logits=logits)
                    actions = torch.tensor([r['action'] for r in batch], device=self.device)
                    old_logp = torch.tensor([r['old_logp'] for r in batch], device=self.device)
                    adv = torch.as_tensor(advantages[ix], device=self.device)
                    targets = torch.as_tensor(returns[ix], device=self.device)
                    logp = distribution.log_prob(actions)
                    ratio = (logp-old_logp).exp()
                    policy_loss = -torch.minimum(ratio*adv, ratio.clamp(1-cfg['clip'], 1+cfg['clip'])*adv).mean()
                    value_loss = nn.functional.mse_loss(values, targets)
                    entropy = distribution.entropy().mean()
                    loss = policy_loss+cfg['value_coef']*value_loss-entropy_coef*entropy
                    if not torch.isfinite(loss):
                        raise RuntimeError('Non-finite PPO loss')
                    self.optimizer.zero_grad(set_to_none=True)
                    loss.backward()
                    nn.utils.clip_grad_norm_(self.model.parameters(), cfg['max_grad_norm'])
                    self.optimizer.step()
                    with torch.no_grad():
                        kl = ((ratio-1)-(logp-old_logp)).mean()
                        clipped = ((ratio-1).abs() > cfg['clip']).float().mean()
                    metrics.append([float(x.detach().cpu()) for x in (loss, entropy, value_loss, kl, clipped)])
            elapsed = time.perf_counter()-started
            mean = np.mean(metrics, axis=0)
            self.history.append(dict(update=len(self.history)+1, loss=mean[0], entropy=mean[1],
                value_loss=mean[2], approx_kl=mean[3], clip_fraction=mean[4], entropy_coef=entropy_coef,
                decisions_per_second=len(transitions)/elapsed, completed_games=len(self.completed_games),
                truncations=sum(g['truncated'] for g in self.completed_games)))
            if self.ppo_inputs:
                with torch.no_grad():
                    inputs = self.batch(transitions)
                    logits, _ = self.model(*inputs)
                    parent, _ = self.frozen_policy()(*inputs)
                    self.history[-1]['kl_from_parent'] = float(torch.distributions.kl_divergence(
                        Categorical(logits=parent), Categorical(logits=logits)).mean())
            if self.ppo_inputs and 'policy_gate' in self.ppo_inputs and len(self.history) % 4 == 0:
                update = len(self.history)
                if self.ppo_inputs['opponent_schedule'] == 'snapshot-pool':
                    self.snapshots[update] = {name: tensor.detach().cpu().clone() for name, tensor in self.model.state_dict().items()}
                self.save(f'update-{update}.pt')
            self.save()
            write_json(self.run_dir / 'training-metrics.json', self.history)
        return self.history

    def save(self, name='latest.pt'):
        if self.source['sha256'] != source_identity(self.cfg['feature_schema'])['sha256']:
            raise RuntimeError('Training sources changed during run; checkpoint not relabeled')
        payload = dict(schema_version=2, config=self.cfg, source=self.source,
            obs_dim=self.obs_dim, action_dim=self.action_dim, model=self.model.state_dict(),
            optimizer=self.optimizer.state_dict(), bc_model_state=self.bc_model_state,
            history=self.history, bc_history=self.bc_history, completed_games=self.completed_games,
            imitation_inputs=self.imitation_inputs, ppo_inputs=self.ppo_inputs, frozen_actions=self.frozen_actions, snapshots=self.snapshots,
            training_game=self.training_game, action_counts=dict(self.action_counts),
            numpy_rng=self.rng.bit_generator.state, torch_rng=torch.get_rng_state(), python_rng=random.getstate())
        temp = self.run_dir / (name+'.tmp')
        torch.save(payload, temp)
        temp.replace(self.run_dir / name)
        write_json(self.run_dir / 'run.json', dict(config=self.cfg, source=self.source,
            obs_dim=self.obs_dim, action_dim=self.action_dim, checkpoint=name,
            training_updates=len(self.history), runtime_versions=runtime_versions()))

    def load(self, path=None):
        # Only trusted local checkpoints: pickle can execute arbitrary Python.
        data = torch.load(path or self.run_dir / 'latest.pt', map_location='cpu', weights_only=False)
        if data.get('schema_version') != 2 or data['source']['sha256'] != self.source['sha256']:
            raise ValueError('Checkpoint source mismatch; use explicit import-legacy for the original notebook')
        if configuration(data['config']) != self.cfg or data['obs_dim'] != self.obs_dim or data['action_dim'] != self.action_dim:
            raise ValueError('Checkpoint settings/shape mismatch')
        self._restore(data)
        return self

    def _restore(self, data):
        self.model.load_state_dict(data['model'])
        self.optimizer.load_state_dict(data['optimizer'])
        self.bc_model_state = data['bc_model_state']
        self.history = data['history']
        self.bc_history = data.get('bc_history', [])
        self.imitation_inputs = data.get('imitation_inputs')
        self.ppo_inputs = data.get('ppo_inputs')
        self.frozen_actions = data.get('frozen_actions', 0)
        self.frozen_model = None
        self.snapshots = data.get('snapshots', {})
        self.snapshot_models = {}
        self.completed_games = data['completed_games']
        self.training_game = data['training_game']
        self.action_counts = Counter(data.get('action_counts', {}))
        self.rng.bit_generator.state = data['numpy_rng']
        torch.set_rng_state(data['torch_rng'])
        random.setstate(data['python_rng'])
        self.state = None  # Resume from a new game, not a fictional saved trajectory.

    def import_legacy(self, path):
        data = torch.load(path, map_location='cpu', weights_only=False)
        legacy = json.loads((HERE / 'legacy-v1.json').read_text())
        if data.get('schema_version') != 1 or data.get('source_sha256') != legacy['notebook_source_sha256']:
            raise ValueError('Not the verified original notebook checkpoint format')
        for relative, expected in legacy['upstream_sha256'].items():
            from .source import ROOT
            if digest(ROOT / relative) != expected:
                raise ValueError('Legacy rules/policy changed: '+relative)
        if digest(HERE / 'features.js') != legacy['feature_file_sha256'] or digest(HERE / 'bridge.mjs') != legacy['bridge_file_sha256']:
            raise ValueError('Legacy adapter/feature contract changed; explicit migration required')
        if configuration(data['config']) != self.cfg or data['obs_dim'] != 945 or data['action_dim'] != 153:
            raise ValueError('Legacy config/shape mismatch')
        self._restore(data)
        current = copy.deepcopy(self.model.state_dict())
        self.model.load_state_dict(self.bc_model_state)
        self.save('imitation.pt')
        self.model.load_state_dict(current)
        self.save()
        write_json(self.run_dir / 'legacy-import.json', dict(checkpoint_sha256=digest(path), source=str(path),
            note='Imported model/optimizer/RNG; historical CSV evaluation has no model hash and is not certified.'))

    def evaluate(self, seeds, include_imitation=True, include_standard=True, *, opponents='standard', include_guarded_parent=False, player_count=None, random_board=None):
        if (self.run_dir / 'latest.pt').exists() is False:
            raise FileNotFoundError('Save a checkpoint before evaluation')
        trained = copy.deepcopy(self.model.state_dict())
        if opponents not in ('standard', 'v2'):
            raise ValueError('Unsupported evaluation opponents.')
        count = player_count or self.cfg['player_count']
        evaluation = Simulator(self.cfg, self.run_dir)
        parent = self.frozen_policy() if opponents == 'v2' else None
        rows = []
        policies = ['standard'] if include_standard else []
        if include_imitation or not self.history:
            policies.append('imitation')
        if include_guarded_parent:
            policies.append('guarded-parent')
        if self.history:
            policies.append('ppo')
        try:
            for seed in tqdm(seeds, desc='Held-out seed blocks'):
                for seat in range(count):
                    for policy in policies:
                        if policy != 'standard':
                            self.model.load_state_dict(self.bc_model_state if policy in ('imitation', 'guarded-parent') else trained)
                        guarded = policy == 'guarded-parent' or (policy == 'ppo' and 'policy_gate' in (self.ppo_inputs or {}))
                        frozen = [i for i in range(count) if i != seat] if parent is not None else []
                        state = evaluation.reset(seed, seat, playerCount=count, frozenSeats=frozen,
                                                 guardedSeats=[seat] if guarded else [],
                                                 **({'randomBoard': random_board} if random_board is not None else {}))
                        counts = Counter()
                        while not state['done']:
                            if state['actor'] != f'p{seat}':
                                with torch.no_grad():
                                    logits, _ = parent(*self.batch([state]))
                                state = evaluation.step(int(logits[0].argmax()))
                                continue
                            index = state['teacher'] if policy == 'standard' else self.choose(state, greedy=True)[0]
                            counts[state['actions'][index]['type']] += 1
                            state = evaluation.step(index)
                        rows.append(dict(seed=int(seed), seat=seat, policy=policy,
                            terminated=state['terminated'], truncated=state['truncated'],
                            win=int(state['reward']==1), score=state['score'], steps=state['steps'],
                            actions=dict(counts), winning_builds=state['winningBuilds'],
                            diagnostics=state['diagnostics']))
        finally:
            self.model.load_state_dict(trained)
            evaluation.close()
        report = dict(schema_version=1, checkpoint_sha256=digest(self.run_dir / 'latest.pt'),
            source_sha256=self.source['sha256'], seed_blocks=len(list(seeds)), opponents=opponents,
            status='evaluated', promotion_status='experimental_not_promoted', rows=rows)
        write_json(self.run_dir / 'evaluation.json', report)
        return report


def transition_reward(previous, current, gamma, vp_weight):
    if not vp_weight:
        return current['reward']
    next_score = 0 if current['terminated'] else current['score']
    return current['reward'] + vp_weight * (gamma * next_score - previous['score'])


def advantages_for(rows, gamma, gae_lambda):
    advantages = np.zeros(len(rows), dtype=np.float32)
    carry = 0.0
    for i in reversed(range(len(rows))):
        row = rows[i]
        delta = row['reward']+gamma*row['next_value']-row['value']
        carry = delta+gamma*gae_lambda*(not row['done'])*carry
        advantages[i] = carry
    return advantages


def runtime_versions():
    import platform
    import subprocess
    return dict(python=platform.python_version(), architecture=platform.machine(),
        torch=str(torch.__version__), numpy=np.__version__,
        node=subprocess.check_output(['node', '--version'], text=True).strip())
