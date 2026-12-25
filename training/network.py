"""The AI: what it sees, the network, and a player that uses it.

Moves are numbered. Move 0 is "one 1", move 1 is "one 2", ... move 59 is "ten 6s",
in raising order, and move 60 is "Liar!". So every legal raise has a higher number
than the bid it beats.
"""

import random

import torch
from torch import nn

from liars_dice.game import LIAR, Bid

MAX_DICE = 5
BIDS = 2 * MAX_DICE * 6
LIAR_MOVE = BIDS
MOVES = BIDS + 1
INPUTS = 44
HIDDEN = 128


def move_to_number(move):
    return LIAR_MOVE if move is LIAR else (move.quantity - 1) * 6 + move.face - 1


def number_to_move(number):
    return LIAR if number == LIAR_MOVE else Bid(number // 6 + 1, number % 6 + 1)


def encode(observation):
    """Turn what one player can see into the network's 44 input numbers.

    It is given an Observation, which never contains the opponent's hidden dice.
    """
    x = [observation.my_dice.count(face) / MAX_DICE for face in range(1, 7)]  # 0-5: my dice
    x += [float(len(observation.my_dice) == n) for n in range(1, 6)]  # 6-10: how many I have
    x += [float(observation.opponent_dice_count == n) for n in range(1, 6)]  # 11-15: they have
    quantity, face = observation.current_bid or (0, 0)
    x += [float(quantity == q) for q in range(1, 11)]  # 16-25: the bid to beat (all 0 if none)
    x += [float(face == f) for f in range(1, 7)]  # 26-31
    # 32-37: the highest quantity I bid on each face this round. 38-43: the same for them.
    highest = [[0] * 6, [0] * 6]
    for player, bid in observation.bids:
        highest[player != observation.player][bid.face - 1] = bid.quantity
    return x + [q / (2 * MAX_DICE) for side in highest for q in side]


class LiarNet(nn.Module):
    """Two hidden layers, then three answers.

    - policy: a score for each of the 61 moves
    - value: how well this round should go, from -1 (sure to lose) to 1 (sure to win)
    - doubt: the chance that the last bid is false (before the sigmoid)
    """

    def __init__(self):
        super().__init__()
        self.layer1 = nn.Linear(INPUTS, HIDDEN)
        self.layer2 = nn.Linear(HIDDEN, HIDDEN)
        self.policy = nn.Linear(HIDDEN, MOVES)
        self.value = nn.Linear(HIDDEN, 1)
        self.doubt = nn.Linear(HIDDEN, 1)

    def forward(self, x):
        x = torch.relu(self.layer1(x))
        x = torch.relu(self.layer2(x))
        return self.policy(x), self.value(x).squeeze(-1), self.doubt(x).squeeze(-1)


def mask_illegal(scores, legal):
    """Give illegal moves a score so low that softmax makes their chance zero."""
    return scores.masked_fill(~legal, -1e9)


def load_network(path):
    net = LiarNet()
    net.load_state_dict(torch.load(path, weights_only=True))
    return net.eval()


@torch.no_grad()
def think(net, observations):
    """Move chances and doubt for many observations at once."""
    legal = torch.zeros(len(observations), MOVES, dtype=torch.bool)
    for row, observation in enumerate(observations):
        legal[row, [move_to_number(m) for m in observation.legal_moves]] = True
    scores, _, doubt = net(torch.tensor([encode(o) for o in observations]))
    return mask_illegal(scores, legal).softmax(-1), torch.sigmoid(doubt)


class NeuralPlayer:
    """Plays by drawing a random move from the network's move chances."""

    def __init__(self, net, rng=None):
        self._net = net
        self._rng = rng or random.Random()

    def choose(self, observation):
        return self.choose_many([observation])[0]

    def choose_many(self, observations):
        """The same as `choose`, but much faster for many games at once."""
        chances, _ = think(self._net, observations)
        moves = []
        for observation, row in zip(observations, chances.tolist()):
            weights = [row[move_to_number(m)] for m in observation.legal_moves]
            moves.append(self._rng.choices(observation.legal_moves, weights)[0])
        return moves
