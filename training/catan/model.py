"""Same candidate actor/critic architecture as the first standalone notebook."""
import copy
import numpy as np
import torch
from torch import nn


class CandidatePolicy(nn.Module):
    def __init__(self, obs_dim, action_dim, hidden=128, trade_head=False):
        super().__init__()
        self.encoder = nn.Sequential(nn.Linear(obs_dim, hidden), nn.Tanh(),
                                     nn.Linear(hidden, hidden), nn.Tanh())
        self.actor = nn.Sequential(nn.Linear(hidden + action_dim, hidden), nn.Tanh(), nn.Linear(hidden, 1))
        self.critic = nn.Linear(hidden, 1)
        self.trade_actor = copy.deepcopy(self.actor) if trade_head else None
        if self.trade_actor is not None:
            nn.init.zeros_(self.trade_actor[-1].weight)
            nn.init.zeros_(self.trade_actor[-1].bias)

    def forward(self, obs, candidates, mask):
        encoded = self.encoder(obs)
        context = encoded.unsqueeze(1).expand(-1, candidates.shape[1], -1)
        inputs = torch.cat([context, candidates], dim=-1)
        logits = self.actor(inputs).squeeze(-1)
        if self.trade_actor is not None:
            # BANK_TRADE is slot 3 in the shared action-type prefix.
            logits = logits + candidates[..., 3] * self.trade_actor(inputs).squeeze(-1)
        return logits.masked_fill(~mask, -1e9), self.critic(encoded).squeeze(-1)

    def value(self, obs):
        return self.critic(self.encoder(obs)).squeeze(-1)


def pack(states, action_dim, device):
    count = max(len(s['features']) for s in states)
    obs = np.asarray([s['obs'] for s in states], dtype=np.float32)
    candidates = np.zeros((len(states), count, action_dim), dtype=np.float32)
    masks = np.zeros((len(states), count), dtype=bool)
    for i, state in enumerate(states):
        length = len(state['features'])
        if not length:
            raise ValueError('Empty candidate set')
        candidates[i, :length] = state['features']
        masks[i, :length] = True
    return tuple(torch.as_tensor(x, device=device) for x in (obs, candidates, masks))
