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

    def test_terminal_vs_truncation_bootstrap_and_reset(self):
        from training.catan.trainer import advantages_for
        # First episode truncated: retain its bootstrap, but do not leak the next episode's reward.
        rows = [dict(reward=0, value=.2, next_value=.4, done=True),
                dict(reward=1, value=.3, next_value=0., done=True)]
        values = advantages_for(rows, .9, .95)
        self.assertAlmostEqual(float(values[0]), .16, places=6)
        self.assertAlmostEqual(float(values[1]), .7, places=6)


if __name__ == '__main__':
    unittest.main()
