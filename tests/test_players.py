"""Tests for the random and careful players, written from docs/RULES.md alone."""

import itertools
import random
import unittest
from collections import Counter
from fractions import Fraction
from functools import cache

from liars_dice.game import LIAR, Bid, Game, Observation
from liars_dice.players import CarefulPlayer, RandomPlayer, probability_bid_true
from tests import FACES, all_legal_moves


def observe(my_dice, opponent_dice_count, current_bid=None):
    """What player 0 sees on their turn, with whatever dice and bid we want to test."""
    total = len(my_dice) + opponent_dice_count
    return Observation(
        player=0,
        my_dice=tuple(my_dice),
        opponent_dice_count=opponent_dice_count,
        current_bid=current_bid,
        bids=() if current_bid is None else ((1, current_bid),),
        history=(),
        legal_moves=tuple(sorted(all_legal_moves(current_bid, total), key=str)),
    )


@cache
def chance_of_at_least(needed, dice):
    """Exact chance that at least `needed` of `dice` fair dice show one chosen face.

    Worked out one die at a time: it matches (1 in 6), or it does not (5 in 6).
    """
    if needed <= 0:
        return Fraction(1)
    if dice == 0:
        return Fraction(0)
    return (Fraction(1, 6) * chance_of_at_least(needed - 1, dice - 1)
            + Fraction(5, 6) * chance_of_at_least(needed, dice - 1))


def chance_true(my_dice, opponent_dice_count, bid):
    quantity, face = bid
    return chance_of_at_least(quantity - my_dice.count(face), opponent_dice_count)


def careful_move(my_dice, opponent_dice_count, current_bid):
    """Our own version of the careful player, using exact fractions."""
    total = len(my_dice) + opponent_dice_count
    raises = [m for m in all_legal_moves(current_bid, total) if m != LIAR]
    if not raises:
        return LIAR

    def quality(bid):
        return chance_true(my_dice, opponent_dice_count, bid), bid.quantity, bid.face

    best = max(raises, key=quality)
    if current_bid is not None:
        chance_false = 1 - chance_true(my_dice, opponent_dice_count, current_bid)
        if chance_false >= quality(best)[0]:
            return LIAR
    return best


class ProbabilityTests(unittest.TestCase):
    def assert_probability(self, my_dice, opponent_dice_count, bid, expected):
        actual = probability_bid_true(tuple(my_dice), opponent_dice_count, bid)
        self.assertAlmostEqual(float(actual), float(expected), places=12)

    def test_values_worked_out_by_hand(self):
        examples = [
            # my dice, opponent's dice, bid, chance
            ([6, 6], 2, Bid(2, 6), 1),                    # I already hold enough
            ([6, 6], 2, Bid(1, 6), 1),                    # more than enough
            ([1, 2], 2, Bid(3, 6), 0),                    # they can't hold three
            ([1, 2], 1, Bid(1, 6), Fraction(1, 6)),       # their one die must match
            ([1, 2], 2, Bid(1, 6), Fraction(11, 36)),     # 1 - (5/6)^2
            ([1, 2], 2, Bid(2, 6), Fraction(1, 36)),      # (1/6)^2
            ([6, 2], 2, Bid(2, 6), Fraction(11, 36)),     # one is mine, need one more
            ([1, 2, 3, 4, 5], 5, Bid(1, 6), Fraction(4651, 7776)),  # 1 - (5/6)^5
            ([1, 2, 3, 4, 5], 5, Bid(2, 6), Fraction(1526, 7776)),
            ([1, 2, 3, 4, 5], 5, Bid(3, 6), Fraction(276, 7776)),
            ([1, 2, 3, 4, 5], 5, Bid(5, 6), Fraction(1, 7776)),
            ([1, 2, 3, 4, 5], 5, Bid(6, 6), 0),
        ]
        for my_dice, opponent_dice_count, bid, expected in examples:
            with self.subTest(my_dice=my_dice, bid=bid):
                self.assert_probability(my_dice, opponent_dice_count, bid, expected)

    def test_ones_are_not_wild(self):
        self.assert_probability([1, 1], 2, Bid(2, 6), Fraction(1, 36))

    def test_matches_counting_every_possible_opponent_hand(self):
        my_dice = (1, 2, 2, 5, 5)
        for opponent_dice_count in range(1, 6):
            hands = list(itertools.product(FACES, repeat=opponent_dice_count))
            for face in FACES:
                totals = [my_dice.count(face) + hand.count(face) for hand in hands]
                for quantity in range(1, 5 + opponent_dice_count + 1):
                    true_hands = sum(total >= quantity for total in totals)
                    with self.subTest(dice=opponent_dice_count, bid=(quantity, face)):
                        self.assert_probability(
                            my_dice, opponent_dice_count, Bid(quantity, face),
                            Fraction(true_hands, len(hands)),
                        )


class RandomPlayerTests(unittest.TestCase):
    def assert_roughly_uniform(self, observation, draws_per_move=1000):
        player = RandomPlayer(random.Random(7))
        moves = observation.legal_moves
        counts = Counter(player.choose(observation)
                         for _ in range(draws_per_move * len(moves)))
        self.assertEqual(set(counts), set(moves))
        # 200 is more than 6 standard deviations when each move is expected 1,000 times.
        for move in moves:
            self.assertAlmostEqual(counts[move], draws_per_move, delta=200)

    def test_every_opening_is_equally_likely(self):
        self.assert_roughly_uniform(Game.small(starter=0).observation(0))

    def test_liar_is_as_likely_as_any_raise(self):
        game = Game.small(starter=0)
        game.play(Bid(4, 4))
        observation = game.observation(1)
        self.assertEqual(set(observation.legal_moves), {LIAR, Bid(4, 5), Bid(4, 6)})
        self.assert_roughly_uniform(observation)

    def test_choices_are_always_legal(self):
        player = RandomPlayer()
        for quantity in range(1, 11):
            for face in FACES:
                bid = Bid(quantity, face)
                choice = player.choose(observe([1, 2, 3, 4, 5], 5, bid))
                self.assertIn(choice, all_legal_moves(bid, 10))

    def test_same_seed_makes_the_same_choices(self):
        observation = observe([1, 2], 2)
        first, second = RandomPlayer(random.Random(3)), RandomPlayer(random.Random(3))
        for _ in range(50):
            self.assertEqual(first.choose(observation), second.choose(observation))


class CarefulPlayerTests(unittest.TestCase):
    def assert_choice(self, my_dice, opponent_dice_count, current_bid, expected):
        actual = CarefulPlayer().choose(observe(my_dice, opponent_dice_count, current_bid))
        self.assertEqual(actual, expected)

    def test_opens_with_the_highest_quantity_it_is_sure_of(self):
        # One 6 and two 6s are both certain, so quantity breaks the tie.
        self.assert_choice([6, 6], 2, None, Bid(2, 6))
        self.assert_choice([3, 3, 3, 6, 6], 5, None, Bid(3, 3))

    def test_opens_with_the_highest_face_when_quantity_is_tied(self):
        self.assert_choice([2, 5], 2, None, Bid(1, 5))
        self.assert_choice([2, 2, 4, 4, 6], 5, None, Bid(2, 4))

    def test_calls_a_bid_that_is_probably_false(self):
        # Two 6s is false 35 times in 36. The best raise (three 2s) is true once in 36.
        self.assert_choice([1, 2], 2, Bid(2, 6), LIAR)

    def test_raises_when_it_has_a_sure_bid(self):
        # One 3 is false 25 times in 36, but two 4s is certain.
        self.assert_choice([4, 4], 2, Bid(1, 3), Bid(2, 4))

    def test_compares_with_its_best_raise_rather_than_one_half(self):
        # One 1 is false 25 times in 36 (69%), but one 2 is certain, so it raises.
        self.assert_choice([2, 3], 2, Bid(1, 1), Bid(1, 3))
        # Two 6s is also false 25 times in 36, but here every raise needs at least two
        # matching dice from the opponent (1 in 36), so it calls.
        self.assert_choice([6, 1], 2, Bid(2, 6), LIAR)

    def test_calls_when_calling_and_raising_are_equally_good(self):
        # Four 3s is certainly false: it holds none and the opponent has three dice.
        # Raising to four or five 4s is certainly true. A tie means call.
        self.assert_choice([4, 4, 4, 4, 4], 3, Bid(4, 3), LIAR)

    def test_calls_the_highest_bid_even_when_it_might_be_true(self):
        # No raise is possible, so calling is the only legal move.
        self.assert_choice([6, 6], 2, Bid(4, 6), LIAR)
        self.assert_choice([6, 6, 6, 6, 6], 1, Bid(6, 6), LIAR)

    def test_always_opens_with_a_bid(self):
        for my_count in range(1, 6):
            for opponent_count in range(1, 6):
                for hand in itertools.combinations_with_replacement(FACES, my_count):
                    choice = CarefulPlayer().choose(observe(hand, opponent_count))
                    self.assertNotEqual(choice, LIAR)
                    self.assertEqual(choice, careful_move(hand, opponent_count, None))

    def test_matches_the_rules_in_every_small_position(self):
        """Every hand and bid when each player has one, two or three dice."""
        player = CarefulPlayer()
        for my_count, opponent_count in itertools.product((1, 2, 3), repeat=2):
            for hand in itertools.combinations_with_replacement(FACES, my_count):
                for quantity in range(1, my_count + opponent_count + 1):
                    for face in FACES:
                        bid = Bid(quantity, face)
                        choice = player.choose(observe(hand, opponent_count, bid))
                        self.assertEqual(
                            choice, careful_move(hand, opponent_count, bid),
                            f"hand {hand}, opponent has {opponent_count} dice, bid {bid}",
                        )

    def test_matches_the_rules_in_random_larger_positions(self):
        rng = random.Random(11)
        player = CarefulPlayer()
        for _ in range(3000):
            hand = tuple(rng.randint(1, 6) for _ in range(rng.randint(3, 5)))
            opponent_count = rng.randint(3, 5)
            bid = Bid(rng.randint(1, len(hand) + opponent_count), rng.randint(1, 6))
            choice = player.choose(observe(hand, opponent_count, bid))
            self.assertEqual(
                choice, careful_move(hand, opponent_count, bid),
                f"hand {hand}, opponent has {opponent_count} dice, bid {bid}",
            )


if __name__ == "__main__":
    unittest.main()
