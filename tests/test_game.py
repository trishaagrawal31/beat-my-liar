"""Tests for the rules of the game, written from docs/RULES.md alone."""

import dataclasses
import random
import unittest
from collections import Counter

from liars_dice.game import LIAR, Bid, Game, IllegalMove
from tests import (
    FACES,
    all_legal_moves,
    count_face,
    is_legal,
    play_round_lost_by,
)

# Across both hands: one 1, three 2s, two 3s, one 4, one 5, two 6s.
HANDS = [[1, 2, 2, 3, 6], [2, 3, 4, 5, 6]]


def rigged_game(starter=0, hands=HANDS, **kwargs):
    kwargs.setdefault("rng", random.Random(0))
    return Game(starter=starter, hands=[list(hand) for hand in hands], **kwargs)


def snapshot(game):
    """A copy of everything public about a game, to check that nothing changed."""
    return {
        "dice_counts": list(game.dice_counts),
        "hands": [list(hand) for hand in game.hands],
        "current_player": game.current_player,
        "current_bid": game.current_bid,
        "bids": list(game.bids),
        "history": list(game.history),
        "winner": game.winner,
        "legal_moves": list(game.legal_moves()),
        "observations": (game.observation(0), game.observation(1)),
    }


class SetupTests(unittest.TestCase):
    def test_each_player_starts_with_five_dice(self):
        game = Game()
        self.assertEqual(list(game.dice_counts), [5, 5])
        self.assertEqual([len(hand) for hand in game.hands], [5, 5])

    def test_new_game_has_no_bids_history_or_winner(self):
        game = Game()
        self.assertIsNone(game.current_bid)
        self.assertIsNone(game.winner)
        self.assertEqual(list(game.bids), [])
        self.assertEqual(list(game.history), [])

    def test_all_dice_show_one_to_six(self):
        for seed in range(200):
            for hand in Game(rng=random.Random(seed)).hands:
                for die in hand:
                    self.assertIn(die, FACES)

    def test_dice_are_fair(self):
        rng = random.Random(1)
        counts = Counter()
        for _ in range(2000):
            for hand in Game(rng=rng).hands:
                counts.update(hand)
        # 20,000 dice, so about 3,333 of each face. 250 is over 4 standard deviations.
        for face in FACES:
            self.assertAlmostEqual(counts[face], 20000 / 6, delta=250)

    def test_number_of_dice_can_be_changed(self):
        for dice in (1, 2, 3, 4):
            game = Game(dice_per_player=dice)
            self.assertEqual(list(game.dice_counts), [dice, dice])
            self.assertEqual([len(hand) for hand in game.hands], [dice, dice])

    def test_hands_and_starter_can_be_fixed(self):
        for starter in (0, 1):
            game = rigged_game(starter)
            self.assertEqual(game.current_player, starter)
            self.assertEqual([sorted(h) for h in game.hands], [sorted(h) for h in HANDS])

    def test_random_starter_can_be_either_player(self):
        starters = Counter(
            Game(rng=random.Random(seed)).current_player for seed in range(1000)
        )
        self.assertEqual(set(starters), {0, 1})
        # A fair coin gives about 500 each. 80 is about 5 standard deviations.
        self.assertAlmostEqual(starters[0], 500, delta=80)

    def test_invalid_setup_is_rejected(self):
        bad_setups = {
            "no dice": dict(dice_per_player=0),
            "negative dice": dict(dice_per_player=-1),
            "starter too high": dict(starter=2),
            "starter negative": dict(starter=-1),
            "face 0": dict(hands=[[0, 1, 1, 1, 1], [1, 1, 1, 1, 1]]),
            "face 7": dict(hands=[[1, 1, 1, 1, 1], [1, 1, 1, 1, 7]]),
            "hand too short": dict(hands=[[1, 1, 1, 1], [1, 1, 1, 1, 1]]),
            "hand too long": dict(hands=[[1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1]]),
            "only one hand": dict(hands=[[1, 1, 1, 1, 1]]),
            "three hands": dict(hands=[[1, 1, 1, 1, 1]] * 3),
        }
        for name, setup in bad_setups.items():
            with self.subTest(name), self.assertRaises(ValueError):
                Game(**setup)

    def test_same_seed_gives_the_same_game(self):
        def play(seed):
            game = Game(rng=random.Random(seed))
            chooser = random.Random(99)
            first_state = (game.current_player, [list(h) for h in game.hands])
            while game.winner is None:
                moves = sorted(all_legal_moves(game.current_bid, sum(game.dice_counts)),
                               key=str)
                game.play(chooser.choice(moves))
            return first_state, list(game.history), game.winner

        for seed in range(20):
            self.assertEqual(play(seed), play(seed))
        self.assertGreater(len({str(play(seed)[0]) for seed in range(20)}), 1)


class LegalMoveTests(unittest.TestCase):
    def assert_legal_moves(self, game, expected):
        moves = list(game.legal_moves())
        self.assertEqual(len(moves), len(set(moves)), "a move is listed twice")
        self.assertEqual(set(moves), expected)

    def test_opening_can_be_any_bid_but_not_liar(self):
        expected = {Bid(q, f) for q in range(1, 11) for f in range(1, 7)}
        self.assert_legal_moves(rigged_game(), expected)

    def test_small_mode_opening_can_be_any_bid_up_to_four_dice(self):
        expected = {Bid(q, f) for q in range(1, 5) for f in range(1, 7)}
        self.assert_legal_moves(Game.small(), expected)

    def test_worked_example_of_raises(self):
        # After "three 4s", with only four dice in play.
        game = Game.small(rng=random.Random(0))
        game.play(Bid(3, 4))
        self.assert_legal_moves(game, {
            LIAR,
            Bid(3, 5), Bid(3, 6),
            Bid(4, 1), Bid(4, 2), Bid(4, 3), Bid(4, 4), Bid(4, 5), Bid(4, 6),
        })

    def test_higher_quantity_may_use_a_lower_face(self):
        game = rigged_game()
        game.play(Bid(2, 6))
        game.play(Bid(3, 1))
        self.assertEqual(game.current_bid, Bid(3, 1))

    def test_same_quantity_needs_a_higher_face(self):
        for face in (1, 2, 3):
            game = rigged_game()
            game.play(Bid(2, 3))
            with self.assertRaises(IllegalMove):
                game.play(Bid(2, face))
            game.play(Bid(2, 4))

    def test_lower_quantity_is_never_a_raise(self):
        game = rigged_game()
        game.play(Bid(3, 1))
        with self.assertRaises(IllegalMove):
            game.play(Bid(2, 6))

    def test_only_liar_is_legal_after_the_highest_bid(self):
        game = rigged_game()
        game.play(Bid(10, 6))
        self.assertEqual(list(game.legal_moves()), [LIAR])

        small = Game.small()
        small.play(Bid(4, 6))
        self.assertEqual(list(small.legal_moves()), [LIAR])

    def test_legal_moves_for_every_bid_and_every_dice_count(self):
        """Dice are lost by really playing, so this also checks the shrinking cap."""
        def game_with_counts(mine, theirs):
            game = Game(rng=random.Random(5))
            while game.dice_counts[0] > mine:
                play_round_lost_by(game, 0)
            while game.dice_counts[1] > theirs:
                play_round_lost_by(game, 1)
            return game

        for mine in range(1, 6):
            for theirs in range(1, 6):
                total = mine + theirs
                game = game_with_counts(mine, theirs)
                self.assertEqual(list(game.dice_counts), [mine, theirs])
                self.assert_legal_moves(game, all_legal_moves(None, total))
                for quantity in range(1, total + 1):
                    for face in FACES:
                        bid = Bid(quantity, face)
                        with self.subTest(dice=(mine, theirs), bid=bid):
                            game = game_with_counts(mine, theirs)
                            game.play(bid)
                            self.assert_legal_moves(game, all_legal_moves(bid, total))

    def test_play_accepts_exactly_the_legal_moves(self):
        """Try every pair of bids, including ones just outside the allowed range."""
        attempts = [Bid(q, f) for q in range(0, 6) for f in range(0, 8)] + [LIAR]
        openings = [None] + [Bid(q, f) for q in range(1, 5) for f in FACES]
        for opening in openings:
            for move in attempts:
                with self.subTest(opening=opening, move=move):
                    game = Game.small(rng=random.Random(0))
                    if opening is not None:
                        game.play(opening)
                    if is_legal(move, opening, total_dice=4):
                        game.play(move)
                    else:
                        with self.assertRaises(IllegalMove):
                            game.play(move)


class BiddingTests(unittest.TestCase):
    def test_bids_pass_the_turn_and_are_recorded_in_order(self):
        game = rigged_game(starter=1)
        self.assertIsNone(game.play(Bid(1, 2)))
        self.assertEqual(game.current_player, 0)
        self.assertIsNone(game.play(Bid(2, 1)))
        self.assertEqual(game.current_player, 1)
        self.assertEqual(game.current_bid, Bid(2, 1))
        self.assertEqual(list(game.bids), [(1, Bid(1, 2)), (0, Bid(2, 1))])

    def test_bidding_does_not_change_the_dice(self):
        game = rigged_game()
        before = [list(hand) for hand in game.hands]
        game.play(Bid(1, 2))
        self.assertEqual([list(hand) for hand in game.hands], before)
        self.assertEqual(list(game.dice_counts), [5, 5])


class CallingLiarTests(unittest.TestCase):
    def call(self, bid, hands=HANDS, starter=0):
        game = rigged_game(starter, hands)
        game.play(bid)
        return game, game.play(LIAR)

    def test_caller_loses_a_die_when_there_are_more_than_the_bid(self):
        game, result = self.call(Bid(2, 2))  # there are three 2s
        self.assertEqual(result.actual_count, 3)
        self.assertTrue(result.bid_was_true)
        self.assertEqual(result.loser, 1)
        self.assertEqual(list(game.dice_counts), [5, 4])

    def test_caller_loses_a_die_when_the_bid_is_exactly_right(self):
        game, result = self.call(Bid(3, 2))
        self.assertEqual(result.actual_count, 3)
        self.assertTrue(result.bid_was_true)
        self.assertEqual(result.loser, 1)
        self.assertEqual(list(game.dice_counts), [5, 4])

    def test_bidder_loses_a_die_when_there_are_fewer_than_the_bid(self):
        game, result = self.call(Bid(4, 2))
        self.assertEqual(result.actual_count, 3)
        self.assertFalse(result.bid_was_true)
        self.assertEqual(result.loser, 0)
        self.assertEqual(list(game.dice_counts), [4, 5])

    def test_ones_are_not_wild(self):
        ones_and_a_six = [[1, 1, 1, 1, 1], [1, 1, 1, 1, 6]]
        _, result = self.call(Bid(2, 6), ones_and_a_six)
        self.assertEqual(result.actual_count, 1)
        self.assertFalse(result.bid_was_true)

        _, result = self.call(Bid(9, 1), ones_and_a_six)
        self.assertEqual(result.actual_count, 9)
        self.assertTrue(result.bid_was_true)

    def test_every_bid_is_judged_correctly_for_both_players(self):
        for starter in (0, 1):
            for quantity in range(1, 11):
                for face in FACES:
                    bid = Bid(quantity, face)
                    with self.subTest(starter=starter, bid=bid):
                        game, result = self.call(bid, starter=starter)
                        count = count_face(HANDS, face)
                        loser = 1 - starter if count >= quantity else starter
                        expected_dice = [5, 5]
                        expected_dice[loser] = 4
                        self.assertEqual(result.actual_count, count)
                        self.assertEqual(result.bid_was_true, count >= quantity)
                        self.assertEqual(result.loser, loser)
                        self.assertEqual(list(game.dice_counts), expected_dice)

    def test_only_the_last_bid_is_judged(self):
        game = rigged_game()
        game.play(Bid(3, 2))  # true
        game.play(Bid(4, 2))  # false, bid by player 1
        result = game.play(LIAR)
        self.assertEqual((result.caller, result.bidder), (0, 1))
        self.assertEqual(result.loser, 1)

    def test_round_result_describes_the_whole_round(self):
        game = rigged_game(starter=1)
        game.play(Bid(1, 5))
        game.play(Bid(2, 3))
        game.play(Bid(3, 3))
        result = game.play(LIAR)
        self.assertEqual(result.caller, 0)
        self.assertEqual(result.bidder, 1)
        self.assertEqual(result.bid, Bid(3, 3))
        self.assertEqual(result.actual_count, 2)
        self.assertIs(result.bid_was_true, False)
        self.assertEqual(result.loser, 1)
        self.assertEqual(result.bids, ((1, Bid(1, 5)), (0, Bid(2, 3)), (1, Bid(3, 3))))
        self.assertIsInstance(result.hands, tuple)
        for revealed, dealt in zip(result.hands, HANDS, strict=True):
            self.assertIsInstance(revealed, tuple)
            self.assertEqual(sorted(revealed), sorted(dealt))

    def test_round_result_cannot_be_changed(self):
        _, result = self.call(Bid(1, 1))
        with self.assertRaises(dataclasses.FrozenInstanceError):
            result.loser = 0


class NextRoundTests(unittest.TestCase):
    def test_loser_starts_the_next_round(self):
        for starter in (0, 1):
            for loser in (0, 1):
                with self.subTest(starter=starter, loser=loser):
                    game = rigged_game(starter)
                    result = play_round_lost_by(game, loser)
                    self.assertEqual(result.loser, loser)
                    self.assertEqual(game.current_player, loser)

    def test_bids_are_cleared_and_the_round_is_added_to_history(self):
        game = rigged_game()
        first = play_round_lost_by(game, 0)
        self.assertIsNone(game.current_bid)
        self.assertEqual(list(game.bids), [])
        self.assertNotIn(LIAR, game.legal_moves())
        self.assertEqual(list(game.history), [first])
        second = play_round_lost_by(game, 1)
        self.assertEqual(list(game.history), [first, second])

    def test_new_hands_match_the_dice_each_player_has_left(self):
        game = rigged_game()
        expected = [5, 5]
        for loser in (0, 1, 1, 0, 1, 1):
            play_round_lost_by(game, loser)
            expected[loser] -= 1
            self.assertEqual(list(game.dice_counts), expected)
            self.assertEqual([len(hand) for hand in game.hands], expected)
            for hand in game.hands:
                for die in hand:
                    self.assertIn(die, FACES)

    def test_dice_are_rolled_again_for_each_round(self):
        """The winner of a round keeps five dice, but they should be new ones."""
        new_hands = set()
        for seed in range(50):
            game = rigged_game(rng=random.Random(seed))
            play_round_lost_by(game, 0)
            new_hands.add(tuple(sorted(game.hands[1])))
        self.assertGreater(len(new_hands), 10)


class EndOfGameTests(unittest.TestCase):
    def test_last_player_with_dice_wins(self):
        for loser in (0, 1):
            game = rigged_game()
            for dice_left in (4, 3, 2, 1):
                play_round_lost_by(game, loser)
                self.assertEqual(game.dice_counts[loser], dice_left)
                self.assertIsNone(game.winner)
            result = play_round_lost_by(game, loser)
            self.assertEqual(result.loser, loser)
            self.assertEqual(game.dice_counts[loser], 0)
            self.assertEqual(game.dice_counts[1 - loser], 5)
            self.assertEqual(game.winner, 1 - loser)
            self.assertEqual(len(game.history), 5)

    def test_no_moves_are_possible_after_the_game_is_over(self):
        finished = Game(dice_per_player=1, rng=random.Random(0))
        play_round_lost_by(finished, 0)
        finished_small = Game.small(rng=random.Random(0))
        play_round_lost_by(finished_small, 0)

        for game in (finished, finished_small):
            self.assertEqual(game.winner, 1)
            self.assertEqual(list(game.legal_moves()), [])
            for player in (0, 1):
                self.assertEqual(game.observation(player).legal_moves, ())
            before = snapshot(game)
            for move in (LIAR, Bid(1, 1), Bid(2, 6)):
                with self.assertRaises(IllegalMove):
                    game.play(move)
            self.assertEqual(snapshot(game), before)


class SmallModeTests(unittest.TestCase):
    def test_each_player_has_two_dice(self):
        game = Game.small()
        self.assertEqual(list(game.dice_counts), [2, 2])
        self.assertEqual([len(hand) for hand in game.hands], [2, 2])

    def test_the_loser_of_the_single_round_loses_the_game(self):
        for starter in (0, 1):
            for loser in (0, 1):
                with self.subTest(starter=starter, loser=loser):
                    game = Game.small(starter=starter, hands=[[1, 2], [2, 3]])
                    self.assertIsNone(game.winner)
                    result = play_round_lost_by(game, loser)
                    self.assertEqual(result.loser, loser)
                    self.assertEqual(game.winner, 1 - loser)
                    self.assertEqual(list(game.history), [result])

    def test_one_round_option_works_with_five_dice(self):
        game = rigged_game(one_round=True)
        play_round_lost_by(game, 1)
        self.assertEqual(game.winner, 0)
        self.assertEqual(list(game.legal_moves()), [])

    def test_hands_must_have_two_dice(self):
        with self.assertRaises(ValueError):
            Game.small(hands=[[1, 2, 3], [1, 2, 3]])


class IllegalMoveTests(unittest.TestCase):
    BAD_MOVES = [
        Bid(0, 3), Bid(-1, 3), Bid(11, 3),       # impossible quantities
        Bid(5, 0), Bid(5, -1), Bid(5, 7),        # impossible faces
        Bid(2.5, 3), Bid(5, 3.5), Bid(float("nan"), 3),
        Bid("5", 3), Bid(5, "3"), Bid(None, 3), Bid(5, None), Bid([5], 3),
        None, 5, "not a move", (), (5,), (5, 3, 1), [], {}, object(),
    ]

    def assert_rejected_without_changes(self, game, rng, move):
        before, rng_before = snapshot(game), rng.getstate()
        with self.assertRaises(IllegalMove):
            game.play(move)
        self.assertEqual(snapshot(game), before)
        self.assertEqual(rng.getstate(), rng_before, "a rejected move used up randomness")

    def test_illegal_move_is_a_value_error(self):
        self.assertTrue(issubclass(IllegalMove, ValueError))

    def test_bad_opening_moves_change_nothing(self):
        for move in self.BAD_MOVES + [LIAR]:
            with self.subTest(move=move):
                rng = random.Random(0)
                self.assert_rejected_without_changes(rigged_game(rng=rng), rng, move)

    def test_bad_moves_later_in_a_game_change_nothing(self):
        for move in self.BAD_MOVES + [Bid(3, 4), Bid(3, 3), Bid(2, 6), Bid(10, 1)]:
            with self.subTest(move=move):
                rng = random.Random(0)
                game = rigged_game(rng=rng)
                play_round_lost_by(game, 0)  # nine dice left, so ten is too many
                game.play(Bid(1, 1))
                game.play(Bid(3, 4))
                self.assert_rejected_without_changes(game, rng, move)

    def test_game_can_continue_after_an_illegal_move(self):
        game = rigged_game()
        with self.assertRaises(IllegalMove):
            game.play(LIAR)
        game.play(Bid(3, 2))
        self.assertEqual(game.play(LIAR).loser, 1)


class ObservationTests(unittest.TestCase):
    def test_observation_shows_what_the_player_may_know(self):
        game = rigged_game()
        first_round = play_round_lost_by(game, 0)
        game.play(Bid(2, 3))
        for player in (0, 1):
            seen = game.observation(player)
            self.assertEqual(seen.player, player)
            self.assertIsInstance(seen.my_dice, tuple)
            self.assertEqual(sorted(seen.my_dice), sorted(game.hands[player]))
            self.assertEqual(seen.opponent_dice_count, game.dice_counts[1 - player])
            self.assertEqual(seen.current_bid, Bid(2, 3))
            self.assertEqual(seen.bids, ((0, Bid(2, 3)),))
            self.assertEqual(seen.history, (first_round,))

    def test_legal_moves_are_shown_only_on_your_turn(self):
        game = rigged_game()
        self.assertEqual(set(game.observation(0).legal_moves), all_legal_moves(None, 10))
        self.assertEqual(game.observation(1).legal_moves, ())
        game.play(Bid(4, 4))
        self.assertEqual(game.observation(0).legal_moves, ())
        self.assertEqual(set(game.observation(1).legal_moves),
                         all_legal_moves(Bid(4, 4), 10))

    def test_observation_has_only_the_documented_fields(self):
        fields = {field.name for field in dataclasses.fields(rigged_game().observation(0))}
        self.assertEqual(fields, {
            "player", "my_dice", "opponent_dice_count", "current_bid",
            "bids", "history", "legal_moves",
        })

    def test_opponents_dice_do_not_affect_what_you_see(self):
        """Two games that differ only in the opponent's dice must look identical."""
        mine = [1, 2, 2, 3, 6]
        for player in (0, 1):
            seen = []
            for theirs in ([1, 1, 1, 1, 1], [6, 6, 5, 4, 6]):
                hands = [mine, theirs] if player == 0 else [theirs, mine]
                game = rigged_game(hands=hands)
                views = [game.observation(player)]
                for bid in (Bid(1, 2), Bid(2, 5)):
                    game.play(bid)
                    views.append(game.observation(player))
                seen.append(views)
            self.assertEqual(seen[0], seen[1])
            self.assertEqual(repr(seen[0]), repr(seen[1]))

    def test_observation_cannot_be_changed(self):
        seen = rigged_game().observation(0)
        with self.assertRaises(dataclasses.FrozenInstanceError):
            seen.my_dice = (6, 6, 6, 6, 6)
        for name in ("my_dice", "bids", "history", "legal_moves"):
            self.assertIsInstance(getattr(seen, name), tuple)

    def test_old_observation_stays_the_same_as_the_game_goes_on(self):
        game = rigged_game()
        seen = game.observation(0)
        before = repr(seen)
        play_round_lost_by(game, 0)
        game.play(Bid(1, 1))
        self.assertEqual(repr(seen), before)


if __name__ == "__main__":
    unittest.main()
