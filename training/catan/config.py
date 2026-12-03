"""Shared defaults for CLI/notebook. Smoke settings do not demonstrate strength."""
from .source import FEATURE_SCHEMA, FEATURE_SCHEMAS, GOAL_FEATURE_SCHEMA

DEFAULTS = dict(
    feature_schema=FEATURE_SCHEMA, trade_head=False,
    seed=20261202, player_count=3, random_board=True, friendly_robber=True,
    max_actions=2500, demo_games=4, demo_validation_games=1, bc_epochs=5,
    ppo_updates=4, rollout_steps=64, ppo_epochs=4, minibatch=32,
    hidden=128, lr=3e-4, gamma=0.995, gae_lambda=0.95, clip=0.2,
    value_coef=0.5, entropy_start=0.02, entropy_end=0.005, max_grad_norm=0.5,
)


def configuration(overrides=None):
    cfg = {**DEFAULTS, **(overrides or {})}
    if set(cfg) != set(DEFAULTS):
        raise ValueError(f"Unknown config keys: {set(cfg)-set(DEFAULTS)}")
    for key in ('seed', 'max_actions', 'demo_games', 'demo_validation_games', 'bc_epochs',
                'ppo_updates', 'rollout_steps', 'ppo_epochs', 'minibatch', 'hidden'):
        if type(cfg[key]) is not int or cfg[key] < 1:
            raise ValueError(f'Positive integer required: {key}')
    if cfg['feature_schema'] not in FEATURE_SCHEMAS or type(cfg['trade_head']) is not bool:
        raise ValueError('Unsupported feature schema or trade head')
    if cfg['trade_head'] and cfg['feature_schema'] != GOAL_FEATURE_SCHEMA:
        raise ValueError('The trade head requires the goal-conditioned feature schema')
    if cfg['player_count'] not in (3, 4):
        raise ValueError('player_count must be 3 or 4')
    for key in ('random_board', 'friendly_robber'):
        if type(cfg[key]) is not bool:
            raise ValueError(f'Boolean required: {key}')
    import math
    for key in ('lr', 'gamma', 'gae_lambda', 'clip', 'value_coef', 'entropy_start',
                'entropy_end', 'max_grad_norm'):
        if not isinstance(cfg[key], (int, float)) or not math.isfinite(cfg[key]) or cfg[key] < 0:
            raise ValueError(f'Finite nonnegative number required: {key}')
    if not 0 < cfg['lr'] or not 0 <= cfg['gamma'] <= 1 or not 0 <= cfg['gae_lambda'] <= 1:
        raise ValueError('Invalid learning rate/discount')
    return cfg
