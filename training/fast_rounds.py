"""Thousands of rounds played side by side, for training speed.

Playing one game at a time is too slow for training, so this repeats the round rules
as tensor operations. tests/test_training.py checks it against the real Game.
"""

import torch

from .network import BIDS, INPUTS, LIAR_MOVE, MAX_DICE, MOVES


class FastRounds:
    """A batch of rounds. Seat 0 bids first in every one of them."""

    def __init__(self, dice_counts):
        n = len(dice_counts)
        self.dice_counts = dice_counts  # (n, 2)
        self.hands = roll(dice_counts)  # (n, 2, 6): how many of each face
        self.bid = torch.full((n,), -1)  # number of the current bid, or -1
        self.highest = torch.zeros(n, 2, 6)  # highest quantity each seat bid on each face
        self.seat = torch.zeros(n, dtype=torch.long)
        self.winner = torch.full((n,), -1)

    def running(self):
        """Row numbers of the rounds still being played."""
        return (self.winner < 0).nonzero().squeeze(-1)

    def encode(self, rows):
        """The network inputs for whoever is to move, in the same order as network.encode."""
        me, them = self.seat[rows], 1 - self.seat[rows]
        bid = self.bid[rows]
        r = torch.arange(len(rows))
        has_bid = bid >= 0
        x = torch.zeros(len(rows), INPUTS)
        x[:, 0:6] = self.hands[rows, me] / MAX_DICE
        x[r, 5 + self.dice_counts[rows, me]] = 1
        x[r, 10 + self.dice_counts[rows, them]] = 1
        x[r[has_bid], 16 + bid[has_bid] // 6] = 1
        x[r[has_bid], 26 + bid[has_bid] % 6] = 1
        x[:, 32:38] = self.highest[rows, me] / (2 * MAX_DICE)
        x[:, 38:44] = self.highest[rows, them] / (2 * MAX_DICE)
        return x

    def legal(self, rows):
        """Which of the 61 moves are allowed, as True/False."""
        bid = self.bid[rows].unsqueeze(1)
        limit = self.dice_counts[rows].sum(1, keepdim=True) * 6
        numbers = torch.arange(MOVES).unsqueeze(0)
        legal = (numbers > bid) & (numbers < limit)
        legal[:, LIAR_MOVE] = bid.squeeze(1) >= 0
        return legal

    def bid_is_false(self, rows):
        """The truth, for teaching the doubt output. Never part of the inputs."""
        bid = self.bid[rows]
        return self.hands[rows].sum(1)[torch.arange(len(rows)), bid % 6] < bid // 6 + 1

    def play(self, rows, moves):
        """Play one move in each of these rounds."""
        seat = self.seat[rows]
        call = moves == LIAR_MOVE
        if call.any():
            called = rows[call]
            false = self.bid_is_false(called)
            self.winner[called] = torch.where(false, seat[call], 1 - seat[call])
        raised, moves, seat = rows[~call], moves[~call], seat[~call]
        self.bid[raised] = moves
        self.highest[raised, seat, moves % 6] = (moves // 6 + 1).float()
        self.seat[raised] = 1 - seat


def roll(dice_counts):
    """Fair dice for every hand, stored as how many of each face."""
    n = len(dice_counts)
    faces = torch.randint(0, 6, (n, 2, MAX_DICE))
    in_hand = torch.arange(MAX_DICE) < dice_counts.unsqueeze(-1)
    return torch.zeros(n, 2, 6).scatter_add_(2, faces, in_hand.float())
