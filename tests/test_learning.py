"""Tests that the AI learns from the right things. Skipped if PyTorch is not installed.

A training bug rarely crashes. The AI just learns the wrong lesson, so these tests use
tiny made-up players whose results can be worked out by hand.
"""

import contextlib
import io
import random
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

try:
    import torch
except ImportError:
    raise unittest.SkipTest("PyTorch is not installed")

from liars_dice.game import LIAR, Bid, Game
from liars_dice.players import RandomPlayer
from training import evaluate, train
from training.network import LIAR_MOVE, LiarNet, NeuralPlayer, encode, think

torch.set_num_threads(1)
FOUR_SIXES = 23  # the highest bid in small mode: true once in 1,296 deals


def favourite(*moves):
    """A stand-in network that plays the first of these moves that is legal."""

    def answer(x):
        scores = torch.full((len(x), 61), -1000.0)
        for rank, move in enumerate(moves):
            scores[:, move] = 1000.0 - 100 * rank
        return scores, torch.zeros(len(x)), torch.zeros(len(x))

    return answer


class LessonTests(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(0)

    def test_the_liar_is_punished_and_the_caller_rewarded(self):
        liar = favourite(FOUR_SIXES)
        _, _, moves, has_bid, false, reward = train.play_batch(liar, liar, "small")
        self.assertTrue((moves[~has_bid] == FOUR_SIXES).all())
        self.assertTrue((moves[has_bid] == LIAR_MOVE).all())
        self.assertLess(reward[~has_bid].mean().item(), -0.95)
        self.assertGreater(reward[has_bid].mean().item(), 0.95)
        self.assertGreater(false[has_bid].mean().item(), 0.95)

    def test_older_versions_play_but_their_moves_are_not_learned_from(self):
        new, old = favourite(LIAR_MOVE, 0), favourite(LIAR_MOVE, FOUR_SIXES)
        x, _, moves, has_bid, _, _ = train.play_batch(new, old, "small")
        self.assertFalse((moves == FOUR_SIXES).any())
        faced_old = (x[has_bid, 16 + 3] == 1).float().mean().item()  # a bid of four of something
        self.assertAlmostEqual(faced_old, train.OLD_VERSION_SHARE / 2, delta=0.05)

    def test_five_dice_practice_covers_every_number_of_dice(self):
        self.assertEqual(set(train.deal_counts("full", 1000).flatten().tolist()), {1, 2, 3, 4, 5})
        self.assertEqual(set(train.deal_counts("small", 10).flatten().tolist()), {2})


class LossTests(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(0)
        self.net = LiarNet()
        self.x = torch.rand(4, 44)
        self.legal = torch.ones(4, 61, dtype=torch.bool)
        self.legal[:, 40:] = False
        self.moves = torch.tensor([1, 2, 3, 4])

    def gradients(self, reward, entropy_bonus=0.0):
        """Run one loss where every value guess is exactly 1."""
        with torch.no_grad():
            self.net.value.weight.zero_()
            self.net.value.bias.fill_(1.0)
        batch = (self.x, self.legal, self.moves, torch.ones(4, dtype=torch.bool),
                 torch.zeros(4), torch.full((4,), reward))
        self.net.zero_grad()
        train.loss_for(self.net, batch, entropy_bonus)[0].backward()

    def test_a_result_the_baseline_expected_teaches_the_policy_nothing(self):
        self.gradients(reward=1.0)
        self.assertEqual(self.net.policy.bias.grad.abs().max().item(), 0)

    def test_the_policy_lesson_does_not_change_the_value_guess(self):
        self.gradients(reward=-1.0)
        # 0.5 x the slope of (1 - -1) squared is 2. Any extra came from the policy.
        self.assertAlmostEqual(self.net.value.bias.grad.item(), 2.0, places=5)

    def test_illegal_moves_are_left_out_of_learning(self):
        self.gradients(reward=-1.0)
        self.assertEqual(self.net.policy.bias.grad[40:].abs().max().item(), 0)
        self.assertGreater(self.net.policy.bias.grad[:40].abs().max().item(), 0)

    def test_the_entropy_bonus_makes_play_less_predictable(self):
        def spread():
            scores = self.net(self.x)[0].masked_fill(~self.legal, -1e9)
            return torch.distributions.Categorical(logits=scores).entropy().mean().item()

        before = spread()
        self.gradients(reward=1.0, entropy_bonus=1.0)
        with torch.no_grad():
            for p in self.net.parameters():
                p -= 0.01 * p.grad
        self.assertGreater(spread(), before)


class TrainingLoopTests(unittest.TestCase):
    def test_short_training_improves_play_against_random(self):
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()):
            with patch.object(train, "ROUNDS_PER_STEP", 512):
                net = train.train("small", steps=80, out=str(Path(folder) / "net.pt"))
        torch.set_num_threads(1)
        torch.manual_seed(0)
        after = evaluate.play_games(net, RandomPlayer(random.Random(1)), True, 1000, 2)["wins"]
        before = evaluate.play_games(LiarNet(), RandomPlayer(random.Random(1)), True, 1000, 2)["wins"]
        self.assertGreater(after, before + 100)

    def test_opponents_include_saved_versions_that_stay_frozen(self):
        opponents = []

        def spy(net, old_net, mode):
            opponents.append((old_net is net, old_net.policy.bias.sum().item()))
            return play_batch(net, old_net, mode)

        play_batch = train.play_batch
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()):
            with patch.multiple(train, ROUNDS_PER_STEP=16, SAVE_OLD_EVERY=1, play_batch=spy):
                train.train("small", steps=12, out=str(Path(folder) / "net.pt"))
        torch.set_num_threads(1)
        self.assertFalse(any(same for same, _ in opponents))
        self.assertGreater(len({total for _, total in opponents}), 2)


class EvaluationTests(unittest.TestCase):
    class AlwaysLies:
        def __init__(self):
            self.seats = set()

        def choose(self, observation):
            self.seats.add(observation.player)
            bids = [m for m in observation.legal_moves if m is not LIAR]
            return bids[-1] if bids else LIAR

    def test_counts_the_networks_wins_and_not_the_opponents(self):
        opponent = self.AlwaysLies()
        stats = evaluate.play_games(favourite(LIAR_MOVE, 0), opponent, False, 100, 0)
        self.assertEqual(stats["wins"], 100)
        self.assertGreater(stats["rounds_won"] / stats["rounds"], 0.95)
        self.assertEqual(opponent.seats, {0, 1})

    def test_a_bluff_is_a_bid_more_likely_false_than_true(self):
        view = Game.small(starter=0, hands=[[1, 1], [2, 2]]).observation(0)
        self.assertFalse(evaluate.is_bluff(view, Bid(2, 1)))
        self.assertTrue(evaluate.is_bluff(view, Bid(3, 1)))  # true 11 times in 36

    def test_the_player_mixes_its_moves(self):
        torch.manual_seed(0)
        player = NeuralPlayer(LiarNet(), random.Random(0))
        view = Game(starter=0).observation(0)
        self.assertGreater(len({player.choose(view) for _ in range(50)}), 10)

    def test_doubt_is_the_chance_the_bid_is_false(self):
        net = LiarNet()
        view = Game(starter=0).observation(0)
        raw = net(torch.tensor([encode(view)]))[2]
        self.assertAlmostEqual(think(net, [view])[1].item(), torch.sigmoid(raw).item(), places=6)


if __name__ == "__main__":
    unittest.main()
