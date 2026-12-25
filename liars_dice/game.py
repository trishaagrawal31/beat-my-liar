"""The rules of two-player Liar's Dice. Nothing here decides how to play well."""

import random
from dataclasses import dataclass
from enum import Enum
from functools import lru_cache
from typing import NamedTuple

FACES = (1, 2, 3, 4, 5, 6)


class Bid(NamedTuple):
    """A claim that at least `quantity` dice, across both hands, show `face`."""

    quantity: int
    face: int


class _Call(Enum):
    LIAR = "Liar!"

    def __repr__(self):
        return "LIAR"


# Not a plain string, so that text typed by a person can never pass as a move.
LIAR = _Call.LIAR


class IllegalMove(ValueError):
    """The move is not allowed right now. The game has not changed."""


@dataclass(frozen=True)
class RoundResult:
    """Everything both players learn when a round ends."""

    caller: int
    bidder: int
    bid: Bid
    actual_count: int
    bid_was_true: bool
    loser: int
    hands: tuple
    bids: tuple


@dataclass(frozen=True)
class Observation:
    """What one player is allowed to know.

    It holds only immutable copies and no link to the game, so a player has no
    way to reach the opponent's hidden dice through it.
    """

    player: int
    my_dice: tuple
    opponent_dice_count: int
    current_bid: Bid | None
    bids: tuple
    history: tuple
    legal_moves: tuple


@lru_cache(maxsize=None)
def _all_bids(total_dice):
    """Every possible bid from lowest to highest: 1 one, 1 two, ... 1 six, 2 ones, ..."""
    return [Bid(q, f) for q in range(1, total_dice + 1) for f in FACES]


class Game:
    """One game. Read its attributes freely, but change it only through `play`."""

    def __init__(self, dice_per_player=5, one_round=False, rng=None, starter=None, hands=None):
        if type(dice_per_player) is not int or dice_per_player < 1:
            raise ValueError("dice_per_player must be a whole number, 1 or more")
        if rng is not None and not isinstance(rng, random.Random):
            raise ValueError("rng must be a random.Random")
        if starter is not None:
            _check_player(starter)
        if hands is not None:
            _check_hands(hands, dice_per_player)

        self._rng = rng or random.Random()
        self._one_round = one_round
        self.dice_counts = [dice_per_player, dice_per_player]
        self.current_player = self._rng.randrange(2) if starter is None else starter
        self.hands = self._roll() if hands is None else [list(hand) for hand in hands]
        self.bids = []
        self.history = []
        self.winner = None

    @classmethod
    def small(cls, **kwargs):
        """Small mode: 2 dice each, and one round decides the game."""
        return cls(dice_per_player=2, one_round=True, **kwargs)

    @property
    def current_bid(self):
        """The bid to beat, or None if nobody has bid this round."""
        return self.bids[-1][1] if self.bids else None

    def legal_moves(self):
        """Every allowed move: bids from lowest to highest, then LIAR if there is a bid."""
        if self.winner is not None:
            return []
        bids = _all_bids(sum(self.dice_counts))
        if not self.bids:
            return bids[:]
        # The list is in raising order, so the legal raises are everything after the
        # current bid, which sits at position (quantity - 1) * 6 + (face - 1).
        quantity, face = self.current_bid
        return bids[(quantity - 1) * 6 + face :] + [LIAR]

    def play(self, move):
        """Play a move for the current player. Returns a RoundResult if it ended the round."""
        # All checks come before any change, so an illegal move leaves the game as it was.
        if self.winner is not None:
            raise IllegalMove("the game is over")
        if move is LIAR:
            if not self.bids:
                raise IllegalMove("there is no bid to call yet")
            return self._end_round()
        bid = self._check_bid(move)
        self.bids.append((self.current_player, bid))
        self.current_player = 1 - self.current_player
        return None

    def observation(self, player):
        """The game as seen by one player."""
        _check_player(player)
        my_turn = player == self.current_player
        return Observation(
            player=player,
            my_dice=tuple(self.hands[player]),
            opponent_dice_count=self.dice_counts[1 - player],
            current_bid=self.current_bid,
            bids=tuple(self.bids),
            history=tuple(self.history),
            legal_moves=tuple(self.legal_moves()) if my_turn else (),
        )

    def _check_bid(self, move):
        """Return the move as a Bid, or raise IllegalMove."""
        # `type(...) is int` also turns away True and False, which Python counts as ints.
        if not (isinstance(move, tuple) and len(move) == 2 and all(type(n) is int for n in move)):
            raise IllegalMove("a move is a Bid(quantity, face) or LIAR")
        bid = Bid(*move)
        total = sum(self.dice_counts)
        if bid.face not in FACES:
            raise IllegalMove("the face must be from 1 to 6")
        if not 1 <= bid.quantity <= total:
            raise IllegalMove(f"the quantity must be from 1 to {total}")
        # Tuples compare quantity first and then face, which is exactly the raise rule.
        if self.bids and bid <= self.current_bid:
            raise IllegalMove("a raise needs a higher quantity, or the same quantity of a higher face")
        return bid

    def _end_round(self):
        """Reveal the dice, take one from the loser, then set up the next round."""
        caller = self.current_player
        bidder, bid = self.bids[-1]
        actual_count = sum(hand.count(bid.face) for hand in self.hands)
        bid_was_true = actual_count >= bid.quantity
        loser = caller if bid_was_true else bidder
        result = RoundResult(
            caller=caller,
            bidder=bidder,
            bid=bid,
            actual_count=actual_count,
            bid_was_true=bid_was_true,
            loser=loser,
            hands=tuple(tuple(hand) for hand in self.hands),
            bids=tuple(self.bids),
        )
        self.history.append(result)
        self.dice_counts[loser] -= 1
        if self._one_round or self.dice_counts[loser] == 0:
            self.winner = 1 - loser
        else:
            self.current_player = loser
            self.hands = self._roll()
            self.bids = []
        return result

    def _roll(self):
        return [[self._rng.randint(1, 6) for _ in range(count)] for count in self.dice_counts]


def _check_player(player):
    if type(player) is not int or player not in (0, 1):
        raise ValueError("a player is 0 or 1")


def _check_hands(hands, dice_per_player):
    if not isinstance(hands, (list, tuple)) or len(hands) != 2:
        raise ValueError("hands must hold two hands")
    for hand in hands:
        if not isinstance(hand, (list, tuple)) or len(hand) != dice_per_player:
            raise ValueError(f"each hand must hold {dice_per_player} dice")
        if any(type(die) is not int or die not in FACES for die in hand):
            raise ValueError("each die must be a whole number from 1 to 6")
