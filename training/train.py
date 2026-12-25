"""Teach the network by letting it play itself.

    python -m training.train small      # 2 dice each
    python -m training.train full --start-from models/small.pt      # 1 to 5 dice each

Practice is on single rounds, not whole games. Exactly one player loses each round,
and what follows depends only on who lost. So winning the most rounds is the same as
winning the most games, and the network finds out sooner which moves worked. (This needs
winning a round to always leave you better off than losing it, which it does.)

It never practises against the careful player. That one is kept for testing.
"""

import argparse
import copy
import random
import time

import torch
from torch.nn import functional as F

from .fast_rounds import FastRounds
from .network import LiarNet, load_network, mask_illegal

ROUNDS_PER_STEP = 2048
OLD_VERSION_SHARE = 0.3  # part of each batch that is played against an older version
SAVE_OLD_EVERY = 100
MAX_OLD_VERSIONS = 30
SETTINGS = {
    # entropy: the bonus at the start and at the end
    "small": dict(steps=3000, lr=1e-3, entropy=(0.15, 0.03)),
    "full": dict(steps=6000, lr=1e-3, entropy=(0.08, 0.02)),
}


def deal_counts(mode, n):
    if mode == "small":
        return torch.full((n, 2), 2)
    return torch.randint(1, 6, (n, 2))


def play_batch(net, old_net, mode):
    """Play rounds to the end and return what the current network saw and did."""
    rounds = FastRounds(deal_counts(mode, ROUNDS_PER_STEP))
    # In some rounds one seat is played by an older version. -1 means neither seat is.
    old_seat = torch.randint(0, 2, (ROUNDS_PER_STEP,))
    old_seat[torch.rand(ROUNDS_PER_STEP) >= OLD_VERSION_SHARE] = -1

    seen = []
    while len(rows := rounds.running()):
        x, legal = rounds.encode(rows), rounds.legal(rows)
        mine = rounds.seat[rows] != old_seat[rows]
        with torch.no_grad():
            scores = net(x)[0]
            if (~mine).any():
                scores[~mine] = old_net(x[~mine])[0]
            moves = torch.multinomial(mask_illegal(scores, legal).softmax(-1), 1).squeeze(1)
        has_bid = rounds.bid[rows] >= 0
        false = torch.zeros(len(rows))
        false[has_bid] = rounds.bid_is_false(rows[has_bid]).float()
        seen.append([t[mine] for t in (x, legal, moves, has_bid, false, rows, rounds.seat[rows])])
        rounds.play(rows, moves)

    x, legal, moves, has_bid, false, rows, seats = (torch.cat(t) for t in zip(*seen))
    reward = torch.where(rounds.winner[rows] == seats, 1.0, -1.0)
    return x, legal, moves, has_bid, false, reward


def loss_for(net, batch, entropy_bonus):
    x, legal, moves, has_bid, false, reward = batch
    scores, value, doubt = net(x)
    log_chance = mask_illegal(scores, legal).log_softmax(-1)
    # Policy gradient: make a move likelier if it did better than the value baseline
    # expected, and less likely if it did worse.
    better_than_expected = reward - value.detach()
    chosen = log_chance.gather(1, moves.unsqueeze(1)).squeeze(1)
    policy_loss = -(chosen * better_than_expected).mean()
    value_loss = F.mse_loss(value, reward)
    # The entropy bonus rewards staying unpredictable, which bluffing depends on.
    entropy = -(log_chance.exp() * log_chance.clamp(min=-50)).sum(-1).mean()
    doubt_loss = F.binary_cross_entropy_with_logits(doubt[has_bid], false[has_bid])
    loss = policy_loss + 0.5 * value_loss + 0.25 * doubt_loss - entropy_bonus * entropy
    return loss, (value_loss.item(), doubt_loss.item(), entropy.item())


def train(mode, start_from=None, steps=None, seed=0, out=None, entropy=None):
    torch.manual_seed(seed)
    random.seed(seed)
    torch.set_num_threads(2)  # more than this is slower for a network this small
    steps = steps or SETTINGS[mode]["steps"]
    entropy = entropy or SETTINGS[mode]["entropy"]
    out = out or f"models/{mode}.pt"
    net = load_network(start_from).train() if start_from else LiarNet()
    optimizer = torch.optim.Adam(net.parameters(), lr=SETTINGS[mode]["lr"])
    old_versions = [copy.deepcopy(net)]
    start = time.time()

    for step in range(steps):
        progress = step / steps
        entropy_bonus = entropy[0] + (entropy[1] - entropy[0]) * progress
        for group in optimizer.param_groups:
            group["lr"] = SETTINGS[mode]["lr"] * (1 - 0.95 * progress)

        batch = play_batch(net, random.choice(old_versions), mode)
        loss, (value_loss, doubt_loss, spread) = loss_for(net, batch, entropy_bonus)
        optimizer.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        optimizer.step()

        if (step + 1) % SAVE_OLD_EVERY == 0:
            old_versions.append(copy.deepcopy(net))
            if len(old_versions) > MAX_OLD_VERSIONS:
                # Drop a random one, not the oldest, so that some early versions stay.
                old_versions.pop(random.randrange(len(old_versions) - 1))
        if (step + 1) % 500 == 0 or step + 1 == steps:
            torch.save(net.state_dict(), out)
            print(
                f"step {step + 1:6}/{steps}  value loss {value_loss:.3f}  doubt loss "
                f"{doubt_loss:.3f}  entropy {spread:.2f}  {time.time() - start:.0f}s",
                flush=True,
            )
    return net


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train the bluffing AI by self-play.")
    parser.add_argument("mode", choices=SETTINGS)
    parser.add_argument("--start-from", help="saved network to continue from")
    parser.add_argument("--steps", type=int)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--out", help="where to save the network")
    parser.add_argument("--entropy", type=float, nargs=2, metavar=("START", "END"))
    args = parser.parse_args()
    train(args.mode, args.start_from, args.steps, args.seed, args.out, args.entropy)
