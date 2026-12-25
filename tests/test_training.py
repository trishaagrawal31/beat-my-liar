"""Tests for the training code. Skipped if PyTorch is not installed."""

import random
import unittest

try:
    import torch
except ImportError:
    raise unittest.SkipTest("PyTorch is not installed")

from liars_dice.game import LIAR, Game
from training.fast_rounds import FastRounds, roll
from training.network import (
    LiarNet, NeuralPlayer, encode, move_to_number, number_to_move, think,
)
from training.train import loss_for, play_batch


def game_and_fast_copy(rng):
    """The same random deal in the real game and in the fast version."""
    dice = rng.randint(1, 5)
    game = Game(dice_per_player=dice, rng=rng, starter=0)
    fast = FastRounds(torch.tensor([[dice, dice]]))
    for seat in (0, 1):
        for face in range(1, 7):
            fast.hands[0, seat, face - 1] = game.hands[seat].count(face)
    return game, fast


torch.set_num_threads(1)  # quicker for this many tiny calculations


class FastRoundsMatchTheRealGame(unittest.TestCase):
    def test_same_inputs_legal_moves_and_winner_in_every_position(self):
        rng = random.Random(5)
        row = torch.tensor([0])
        for _ in range(600):
            game, fast = game_and_fast_copy(rng)
            result = None
            while result is None:
                view = game.observation(game.current_player)
                self.assertEqual(game.current_player, fast.seat[0].item())
                torch.testing.assert_close(fast.encode(row)[0], torch.tensor(encode(view)))
                legal = fast.legal(row)[0].nonzero().squeeze(1).tolist()
                self.assertEqual(legal, sorted(move_to_number(m) for m in view.legal_moves))
                if view.current_bid:
                    count = sum(h.count(view.current_bid.face) for h in game.hands)
                    false = count < view.current_bid.quantity
                    self.assertEqual(fast.bid_is_false(row).item(), false)
                # Small steps up the bids make rounds long enough to be interesting.
                move = rng.choice(view.legal_moves[:8] + view.legal_moves[-1:])
                result = game.play(move)
                fast.play(row, torch.tensor([move_to_number(move)]))
            self.assertEqual(fast.winner[0].item(), 1 - result.loser)

    def test_uneven_hands_are_encoded_the_same_way(self):
        rng = random.Random(6)
        for _ in range(100):
            game = Game(rng=rng)
            while game.winner is None:
                seat = game.current_player
                if not game.bids:
                    fast = FastRounds(torch.tensor([[game.dice_counts[seat], game.dice_counts[1 - seat]]]))
                    for s, hand in enumerate((game.hands[seat], game.hands[1 - seat])):
                        fast.hands[0, s] = torch.tensor([hand.count(f) for f in range(1, 7)])
                    row = torch.tensor([0])
                view = game.observation(seat)
                torch.testing.assert_close(fast.encode(row)[0], torch.tensor(encode(view)))
                self.assertEqual(fast.legal(row).sum().item(), len(view.legal_moves))
                move = rng.choice(view.legal_moves)
                game.play(move)
                fast.play(row, torch.tensor([move_to_number(move)]))

    def test_fast_dice_are_fair_and_the_right_number(self):
        torch.manual_seed(0)
        counts = torch.randint(1, 6, (50_000, 2))
        hands = roll(counts)
        self.assertTrue(torch.equal(hands.sum(-1), counts.float()))
        share = hands.sum((0, 1)) / hands.sum()
        self.assertLess((share - 1 / 6).abs().max().item(), 0.005)


class NetworkTests(unittest.TestCase):
    def test_every_move_has_its_own_number(self):
        self.assertEqual([move_to_number(number_to_move(n)) for n in range(61)], list(range(61)))
        self.assertIs(number_to_move(60), LIAR)

    def test_inputs_do_not_change_with_the_opponents_hidden_dice(self):
        one = Game.small(starter=0, hands=[[1, 2], [3, 4]])
        two = Game.small(starter=0, hands=[[1, 2], [6, 6]])
        self.assertEqual(encode(one.observation(0)), encode(two.observation(0)))

    def test_illegal_moves_get_no_chance(self):
        torch.manual_seed(0)
        game = Game()
        game.play(number_to_move(20))
        chances, _ = think(LiarNet(), [game.observation(game.current_player)])
        self.assertEqual(chances[0, :21].sum().item(), 0)
        self.assertAlmostEqual(chances.sum().item(), 1, places=5)

    def test_neural_player_always_plays_legal_moves(self):
        torch.manual_seed(0)
        player = NeuralPlayer(LiarNet(), random.Random(0))
        for seed in range(20):
            game = Game(rng=random.Random(seed))
            while game.winner is None:
                game.play(player.choose(game.observation(game.current_player)))


class LearningTests(unittest.TestCase):
    def test_a_move_that_won_becomes_likelier_and_one_that_lost_less_likely(self):
        torch.manual_seed(0)
        legal = torch.ones(1, 61, dtype=torch.bool)
        x = torch.rand(1, 44)
        for reward, direction in ((1.0, 1), (-1.0, -1)):
            net = LiarNet()
            batch = (x, legal, torch.tensor([7]), torch.tensor([True]), torch.zeros(1), torch.tensor([reward]))
            before = net(x)[0].softmax(-1)[0, 7].item()
            loss_for(net, batch, 0.0)[0].backward()
            with torch.no_grad():
                for p in net.parameters():
                    p -= 0.01 * p.grad
            after = net(x)[0].softmax(-1)[0, 7].item()
            self.assertGreater((after - before) * direction, 0)

    def test_training_records_only_legal_moves_and_win_or_lose_rewards(self):
        torch.manual_seed(0)
        _, legal, moves, _, _, reward = play_batch(LiarNet(), LiarNet(), "full")
        self.assertTrue(legal.gather(1, moves.unsqueeze(1)).all())
        self.assertEqual(set(reward.tolist()), {1.0, -1.0})


if __name__ == "__main__":
    unittest.main()
