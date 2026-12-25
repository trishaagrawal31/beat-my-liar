"""Tests for the command-line tools and for safety checks inside the engine.

Unlike the other test files, these were written after reading the code. They cover
gaps found in a review: each one fails if the protection it names is removed.
"""

import io
import random
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

from liars_dice import play, simulate
from liars_dice.game import LIAR, Bid, Game, IllegalMove


def run_simulate(*args):
    """Run the simulator and return its exit code and what it printed."""
    output = io.StringIO()
    with redirect_stdout(output):
        code = simulate.main(list(args))
    return code, output.getvalue()


def run_play(game, typed):
    """Play the terminal game with these typed lines and return what it printed."""
    output = io.StringIO()
    with redirect_stdout(output), patch("builtins.input", side_effect=typed):
        play.play(game)
    return output.getvalue()


class RefereeTests(unittest.TestCase):
    def test_counts_an_illegal_move(self):
        referee = simulate.Referee()
        referee.check(Game(), LIAR)  # there is no bid to call yet
        self.assertEqual(referee.illegal_moves, 1)

    def test_a_list_counts_as_illegal_instead_of_crashing(self):
        referee = simulate.Referee()
        referee.check(Game(), [1, 2])
        self.assertEqual(referee.illegal_moves, 1)

    def test_a_legal_move_is_not_counted_as_illegal(self):
        referee = simulate.Referee()
        referee.check(Game(), Bid(1, 1))
        self.assertEqual((referee.moves_checked, referee.illegal_moves), (1, 0))

    def test_counts_a_wrong_move_list(self):
        game = Game()
        referee = simulate.Referee()
        with patch.object(game, "legal_moves", return_value=[Bid(1, 1)]):
            referee.check(game, Bid(1, 1))
        self.assertEqual(referee.wrong_move_lists, 1)


class SimulateTests(unittest.TestCase):
    def test_clean_run_checks_moves_and_exits_with_zero(self):
        code, output = run_simulate("--games", "20")
        self.assertEqual(code, 0)
        self.assertNotRegex(output, r"Moves checked: +0\n")

    def test_a_player_that_cheats_makes_the_run_fail(self):
        class Cheat:
            def choose(self, observation):
                return Bid(99, 1)

        with patch.object(simulate, "make_player", return_value=Cheat()):
            code, output = run_simulate("--games", "3")
        self.assertEqual(code, 1)
        self.assertRegex(output, r"Illegal moves: +3\n")

    def test_a_wrong_move_list_makes_the_run_fail(self):
        with patch.object(simulate, "moves_by_the_rules", return_value=frozenset()):
            code, _ = run_simulate("--games", "3")
        self.assertEqual(code, 1)

    def test_wins_are_credited_to_the_right_player(self):
        for names, winner in ((("careful", "random"), "A"), (("random", "careful"), "B")):
            _, output = run_simulate("--games", "100", "--players", *names)
            share = float(output.split(f"{winner} (careful) won:")[1].split("%")[0])
            self.assertGreater(share, 90)


class TerminalGameTests(unittest.TestCase):
    def test_typed_moves_are_understood(self):
        self.assertEqual(play.parse_move("3 5"), Bid(3, 5))
        for text in ("liar", "LIAR!", "  Liar "):
            self.assertIs(play.parse_move(text), LIAR)

    def test_junk_is_rejected(self):
        for text in ("", "3", "3 5 1", "three fives", "1_0 3", "-1 3", "2.0 3"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                play.parse_move(text)

    def test_shows_my_dice_but_hides_the_computers_until_the_round_ends(self):
        # I bid two sixes, holding none. The computer holds none either, so it calls.
        game = Game.small(starter=0, hands=[[1, 2], [3, 4]])
        output = run_play(game, ["2 6"])
        before, after = output.split('Computer: "Liar!"')
        self.assertIn("Your dice: 1 2", before)
        self.assertNotIn("3 4", before)
        self.assertIn("Computer's dice: 3 4", after)
        self.assertIn("You lose a die.", after)
        self.assertIn("The computer wins.", after)


class EngineSafetyTests(unittest.TestCase):
    def test_editing_the_returned_move_list_does_not_change_any_game(self):
        Game().legal_moves().clear()
        self.assertEqual(len(Game().legal_moves()), 60)

    def test_editing_the_hands_passed_in_does_not_change_the_game(self):
        hands = [[1, 2], [3, 4]]
        game = Game.small(hands=hands)
        hands[0][0] = 6
        self.assertEqual(sorted(game.hands[0]), [1, 2])

    def test_true_is_not_accepted_as_the_number_one(self):
        with self.assertRaises(IllegalMove):
            Game().play(Bid(True, 3))
        for setup in ({"starter": True}, {"dice_per_player": True}):
            with self.subTest(setup=setup), self.assertRaises(ValueError):
                Game(**setup)
        with self.assertRaises(ValueError):
            Game.small(hands=[[True, 2], [3, 4]])

    def test_the_text_liar_is_not_the_liar_move(self):
        game = Game()
        game.play(Bid(1, 1))
        for text in ("Liar!", "LIAR", "liar"):
            self.assertNotEqual(LIAR, text)
            with self.assertRaises(IllegalMove):
                game.play(text)

    def test_rng_must_be_a_random_generator(self):
        with self.assertRaises(ValueError):
            Game(rng=42)
        Game(rng=random.Random(42))


if __name__ == "__main__":
    unittest.main()
