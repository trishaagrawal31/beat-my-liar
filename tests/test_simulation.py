"""Play thousands of whole games while a separate referee checks every move.

The referee was written from docs/RULES.md alone. It keeps its own score and never
trusts the game's legal_moves(), so a mistake in the game can't hide itself.
"""

import random
import unittest

from liars_dice.game import LIAR, Game
from liars_dice.players import CarefulPlayer, RandomPlayer
from liars_dice.simulate import play_game
from tests import count_face, is_legal


class Referee:
    """Follows one game and works out what should happen after every move."""

    def __init__(self, game, one_round):
        self.game = game
        self.one_round = one_round
        self.dice_counts = list(game.dice_counts)
        self.player = game.current_player
        self.winner = None
        self.start_round()

    def start_round(self):
        self.bid = None
        self.moves_this_round = 0
        self.hands = [list(hand) for hand in self.game.hands]
        if [len(hand) for hand in self.hands] != self.dice_counts:
            raise AssertionError(f"wrong hand sizes: {self.hands} for {self.dice_counts}")

    def check_and_play(self, move):
        total = sum(self.dice_counts)
        if not is_legal(move, self.bid, total):
            raise AssertionError(f"illegal move {move} after {self.bid}, {total} dice")
        self.moves_this_round += 1
        # Each bid must be higher than the last, so a round can't outlast every bid.
        if self.moves_this_round > 6 * total + 1:
            raise AssertionError("round went on for too long")

        result = self.game.play(move)

        if move != LIAR:
            if result is not None:
                raise AssertionError("a bid ended the round")
            self.bid = move
            self.player = 1 - self.player
        else:
            bid_was_true = count_face(self.hands, self.bid[1]) >= self.bid[0]
            loser = self.player if bid_was_true else 1 - self.player
            if result is None or result.loser != loser:
                raise AssertionError(f"player {loser} should have lost, got {result}")
            self.dice_counts[loser] -= 1
            if self.one_round or self.dice_counts[loser] == 0:
                self.winner = 1 - loser
            else:
                self.player = loser
                self.start_round()
        self.check_game_agrees()

    def check_game_agrees(self):
        game = self.game
        if game.winner != self.winner:
            raise AssertionError(f"winner is {game.winner}, expected {self.winner}")
        if self.winner is None:
            actual = (list(game.dice_counts), game.current_player, game.current_bid)
            expected = (self.dice_counts, self.player, self.bid)
            if actual != expected:
                raise AssertionError(f"game says {actual}, referee says {expected}")


def play_refereed_game(players, game, one_round=False):
    referee = Referee(game, one_round)
    while referee.winner is None:
        player = referee.player
        referee.check_and_play(players[player].choose(game.observation(player)))
    return referee.winner


class RefereedGameTests(unittest.TestCase):
    def test_ten_thousand_random_games_finish_with_no_illegal_moves(self):
        rng = random.Random(2024)
        players = (RandomPlayer(rng), RandomPlayer(rng))
        wins = [0, 0]
        for _ in range(10_000):
            wins[play_refereed_game(players, Game(rng=rng))] += 1
        self.assertEqual(sum(wins), 10_000)
        # Identical players should win about half each. 300 is 6 standard deviations.
        self.assertAlmostEqual(wins[0], 5000, delta=300)

    def test_small_mode_random_games_finish_with_no_illegal_moves(self):
        rng = random.Random(2025)
        players = (RandomPlayer(rng), RandomPlayer(rng))
        for _ in range(5000):
            game = Game.small(rng=rng)
            play_refereed_game(players, game, one_round=True)
            self.assertEqual(len(game.history), 1)

    def test_careful_player_games_finish_with_no_illegal_moves(self):
        rng = random.Random(2026)
        pairs = {
            "careful v careful": (CarefulPlayer(), CarefulPlayer()),
            "careful v random": (CarefulPlayer(), RandomPlayer(rng)),
            "random v careful": (RandomPlayer(rng), CarefulPlayer()),
        }
        for name, players in pairs.items():
            with self.subTest(name):
                for _ in range(200):
                    play_refereed_game(players, Game(rng=rng))
                    play_refereed_game(players, Game.small(rng=rng), one_round=True)


class SeatCheckingPlayer:
    """Plays at random, and notes which seat it was asked to play for."""

    def __init__(self, rng):
        self.random_player = RandomPlayer(rng)
        self.seats = set()

    def choose(self, observation):
        self.seats.add(observation.player)
        return self.random_player.choose(observation)


class PlayGameTests(unittest.TestCase):
    def test_play_game_finishes_and_returns_the_winner(self):
        rng = random.Random(1)
        players = (RandomPlayer(rng), CarefulPlayer())
        for make_game in (Game, Game.small):
            for _ in range(200):
                game = make_game(rng=rng)
                winner = play_game(players, game)
                self.assertIn(winner, (0, 1))
                self.assertEqual(winner, game.winner)

    def test_each_player_keeps_their_own_seat(self):
        rng = random.Random(1)
        players = (SeatCheckingPlayer(rng), SeatCheckingPlayer(rng))
        for _ in range(20):
            play_game(players, Game(rng=rng))
        self.assertEqual(players[0].seats, {0})
        self.assertEqual(players[1].seats, {1})


if __name__ == "__main__":
    unittest.main()
