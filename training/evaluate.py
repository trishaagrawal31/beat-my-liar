"""Measure a trained network over 10,000 real games, and describe how it bluffs.

    python -m training.evaluate small random
    python -m training.evaluate full careful

This uses the real Game from step 1, not the fast training version.
"""

import argparse
import random

import torch

from liars_dice.game import LIAR, Game
from liars_dice.players import CarefulPlayer, RandomPlayer, probability_bid_true

from .network import NeuralPlayer, load_network, think


def is_bluff(observation, bid):
    """A bluff is a bid more likely false than true, given the bidder's own dice."""
    return probability_bid_true(observation.my_dice, observation.opponent_dice_count, bid) < 0.5


def play_games(net, opponent, small, games, seed):
    """Play many games side by side. The network has seat 0 in half of them."""
    dice = random.Random(seed)
    ai = NeuralPlayer(net, random.Random(seed + 1))
    make_game = Game.small if small else Game
    table = [(make_game(rng=dice), number % 2) for number in range(games)]
    stats = dict(wins=0, rounds=0, rounds_won=0, bids=0, bluffs=0, needless=0, caught=0, got_away=0)
    stats.update(answers=0, doubt_error=0.0, odds_error=0.0)

    playing = table
    while playing:
        ai_turn = [(g, s) for g, s in playing if g.current_player == s]
        others = [(g, s) for g, s in playing if g.current_player != s]
        if ai_turn:
            views = [g.observation(s) for g, s in ai_turn]
            score_doubt(net, ai_turn, views, stats)
            for (game, seat), view, move in zip(ai_turn, views, ai.choose_many(views)):
                if move is not LIAR:
                    stats["bids"] += 1
                    if is_bluff(view, move):
                        stats["bluffs"] += 1
                        # "Needless": a bid that was probably true was also available.
                        stats["needless"] += any(
                            m is not LIAR and not is_bluff(view, m) for m in view.legal_moves
                        )
                game.play(move)
        if others:
            views = [g.observation(1 - s) for g, s in others]
            if isinstance(opponent, NeuralPlayer):
                moves = opponent.choose_many(views)
            else:
                moves = [opponent.choose(view) for view in views]
            for (game, _), move in zip(others, moves):
                game.play(move)
        playing = [(g, s) for g, s in playing if g.winner is None]

    for game, seat in table:
        stats["wins"] += game.winner == seat
        stats["rounds"] += len(game.history)
        for result in game.history:
            stats["rounds_won"] += result.loser != seat
            for player, bid in result.bids:
                if player != seat:
                    continue
                own = result.hands[seat]
                if probability_bid_true(own, len(result.hands[1 - seat]), bid) < 0.5:
                    called = result.bidder == seat and result.bid == bid
                    stats["caught"] += called and not result.bid_was_true
                    stats["got_away"] += not called
    return stats


def score_doubt(net, ai_turn, views, stats):
    """Compare the network's doubt, and plain odds, with whether each bid was really false."""
    _, doubts = think(net, views)
    for (game, _), view, doubt in zip(ai_turn, views, doubts.tolist()):
        if not view.current_bid:
            continue
        quantity, face = view.current_bid
        false = sum(hand.count(face) for hand in game.hands) < quantity
        odds = 1 - probability_bid_true(view.my_dice, view.opponent_dice_count, view.current_bid)
        stats["answers"] += 1
        stats["doubt_error"] += (doubt - false) ** 2
        stats["odds_error"] += (odds - false) ** 2


def report(name, stats, games):
    share = stats["wins"] / games
    margin = 1.96 * (share * (1 - share) / games) ** 0.5
    print(f"{name}")
    print(f"  games won:          {share:.1%} of {games:,} (give or take {margin:.1%})")
    print(f"  rounds won:         {stats['rounds_won'] / stats['rounds']:.1%}")
    print(f"  bids that bluff:    {stats['bluffs'] / stats['bids']:.1%}")
    print(f"  needless bluffs:    {stats['needless'] / stats['bids']:.1%} of bids")
    if stats["bluffs"]:
        print(f"  bluffs not called:  {stats['got_away'] / stats['bluffs']:.1%}")
        print(f"  bluffs caught:      {stats['caught'] / stats['bluffs']:.1%}")
    print(f"  suspicion error:    {stats['doubt_error'] / stats['answers']:.3f} "
          f"(plain odds: {stats['odds_error'] / stats['answers']:.3f}, lower is better)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Test a trained network over many real games.")
    parser.add_argument("mode", choices=["small", "full"])
    parser.add_argument("opponent", help="random, careful, itself, or a saved network")
    parser.add_argument("--games", type=int, default=10_000)
    parser.add_argument("--seed", type=int, default=1000)
    parser.add_argument("--model", help="defaults to models/<mode>.pt")
    args = parser.parse_args()
    torch.set_num_threads(2)
    net = load_network(args.model or f"models/{args.mode}.pt")
    rng = random.Random(args.seed + 2)
    if args.opponent == "random":
        opponent = RandomPlayer(rng)
    elif args.opponent == "careful":
        opponent = CarefulPlayer()
    else:
        opponent = NeuralPlayer(net if args.opponent == "itself" else load_network(args.opponent), rng)
    result = play_games(net, opponent, args.mode == "small", args.games, args.seed)
    report(f"{args.mode} network against {args.opponent}", result, args.games)
