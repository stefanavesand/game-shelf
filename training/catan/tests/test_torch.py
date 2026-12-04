"""Fast model/GAE checks; optional when authoring without the training dependencies."""
import importlib.util
import unittest

HAS_TORCH = importlib.util.find_spec('torch') is not None


@unittest.skipUnless(HAS_TORCH, 'Install training/catan/requirements.txt for PyTorch checks')
class TorchTests(unittest.TestCase):
    def test_mask_gradient_and_state_dict_roundtrip(self):
        import io
        import torch
        from training.catan.model import CandidatePolicy
        torch.manual_seed(42)
        model = CandidatePolicy(8, 3, 16)
        inputs = (torch.randn(2, 8), torch.randn(2, 4, 3),
                  torch.tensor([[True, True, False, False], [True, True, True, True]]))
        before = model(*inputs)[0].detach().clone()
        self.assertTrue((before[0, 2:] < -1e8).all())
        optimizer = torch.optim.Adam(model.parameters(), lr=1e-3)
        logits, values = model(*inputs)
        loss = torch.nn.functional.cross_entropy(logits, torch.tensor([1, 2]))+values.square().mean()
        loss.backward()
        self.assertTrue(all(torch.isfinite(p.grad).all() for p in model.parameters() if p.grad is not None))
        optimizer.step()
        self.assertFalse(torch.equal(before, model(*inputs)[0]))
        checkpoint = io.BytesIO()
        torch.save(model.state_dict(), checkpoint)
        checkpoint.seek(0)
        restored = CandidatePolicy(8, 3, 16)
        restored.load_state_dict(torch.load(checkpoint, weights_only=True))
        torch.testing.assert_close(restored(*inputs)[0], model(*inputs)[0])

    def test_trade_head_changes_only_trade_candidates(self):
        import torch
        from training.catan.model import CandidatePolicy
        torch.manual_seed(42)
        single = CandidatePolicy(8, 6, 16)
        torch.manual_seed(42)
        split = CandidatePolicy(8, 6, 16, trade_head=True)
        actions = torch.zeros(1, 3, 6)
        actions[0, 1:, 3] = 1
        inputs = (torch.randn(1, 8), actions, torch.tensor([[True, True, False]]))
        expected, _ = single(*inputs)
        torch.testing.assert_close(split(*inputs)[0], expected)
        with torch.no_grad():
            split.trade_actor[-1].bias.fill_(2)
        actual, _ = split(*inputs)
        torch.testing.assert_close(actual - expected, torch.tensor([[0., 2., 0.]]))

    def test_terminal_vs_truncation_bootstrap_and_reset(self):
        from training.catan.trainer import advantages_for
        # First episode truncated: retain its bootstrap, but do not leak the next episode's reward.
        rows = [dict(reward=0, value=.2, next_value=.4, done=True),
                dict(reward=1, value=.3, next_value=0., done=True)]
        values = advantages_for(rows, .9, .95)
        self.assertAlmostEqual(float(values[0]), .16, places=6)
        self.assertAlmostEqual(float(values[1]), .7, places=6)


    def test_vp_reward_preserves_terminal_objective_and_bootstraps_cutoff(self):
        from training.catan.trainer import transition_reward
        start = dict(score=4)
        next_position = dict(score=5, reward=0, terminated=False, truncated=False)
        win = dict(score=10, reward=1, terminated=True, truncated=False)
        cutoff = dict(next_position, truncated=True)
        gamma, weight = .995, .02
        first = transition_reward(start, next_position, gamma, weight)
        last = transition_reward(next_position, win, gamma, weight)
        self.assertAlmostEqual(first + gamma * last, gamma - weight * start['score'])
        self.assertEqual(transition_reward(start, win, gamma, 0), 1)
        self.assertEqual(transition_reward(start, cutoff, gamma, weight), first)


if __name__ == '__main__':
    unittest.main()
