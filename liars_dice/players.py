"""Two simple players to measure the AI against. Neither one learns."""

import random
from functools import lru_cache
from math import comb

from .game import LIAR


@lru_cache(maxsize=None)
def _ways_at_least(needed, dice):
    """How many of the 6**dice possible rolls show a chosen face at least `needed` times."""
    # For exactly k hits: choose which k dice hit; each other die has 5 ways to miss.
    return sum(comb(dice, k) * 5 ** (dice - k) for k in range(max(needed, 0), dice + 1))


def _ways_bid_true(my_dice, opponent_dice_count, bid):
    """How many of the opponent's possible rolls make the bid true."""
    return _ways_at_least(bid.quantity - my_dice.count(bid.face), opponent_dice_count)


def probability_bid_true(my_dice, opponent_dice_count, bid):
    """The exact chance the bid is true, given only my own dice."""
    return _ways_bid_true(my_dice, opponent_dice_count, bid) / 6**opponent_dice_count


class RandomPlayer:
    """Picks any legal move, all equally likely."""

    def __init__(self, rng=None):
        self._rng = rng or random.Random()

    def choose(self, observation):
        return self._rng.choice(observation.legal_moves)


class CarefulPlayer:
    """Plays by probability only, and never tries to read the opponent.

    It doesn't set out to bluff, but it will make an unlikely bid when calling
    "Liar!" looks even worse.
    """

    def choose(self, observation):
        dice = observation.my_dice
        opponent = observation.opponent_dice_count

        # Count rolls instead of comparing decimals, so that ties are exact.
        def ways_true(bid):
            return _ways_bid_true(dice, opponent, bid)

        raises = [move for move in observation.legal_moves if move is not LIAR]
        if not raises:
            return LIAR
        # On equal chances, max() moves on to compare the bids: quantity, then face.
        best = max(raises, key=lambda bid: (ways_true(bid), bid))

        if observation.current_bid is not None:
            ways_false = 6**opponent - ways_true(observation.current_bid)
            if ways_false >= ways_true(best):
                return LIAR
        return best
