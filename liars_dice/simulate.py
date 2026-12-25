"""Play many games between two computer players and check every move against the rules.

Example: python -m liars_dice.simulate --games 10000 --players careful random
"""

import argparse
import random
import sys
import time
from functools import lru_cache

from .game import LIAR, Bid, Game, IllegalMove
from .players import CarefulPlayer, RandomPlayer

PLAYER_NAMES = ("random", "careful")


def play_game(players, game, before_move=None):
    """Play to the end and return the winner. players[0] sits in seat 0.

    `before_move(game, move)`, if given, is called just before each move is played.
    """
    while game.winner is None:
        seat = game.current_player
        move = players[seat].choose(game.observation(seat))
        if before_move:
            before_move(game, move)
        game.play(move)
    return game.winner


@lru_cache(maxsize=None)
def moves_by_the_rules(total_dice, current_bid):
    """Work out the legal moves again, straight from the written rules.

    This deliberately shares no code with Game. If both used the same function,
    a mistake in it would never show up.
    """
    moves = set()
    for quantity in range(1, total_dice + 1):
        for face in range(1, 7):
            if (
                current_bid is None
                or quantity > current_bid.quantity
                or (quantity == current_bid.quantity and face > current_bid.face)
            ):
                moves.add(Bid(quantity, face))
    if current_bid is not None:
        moves.add(LIAR)
    return frozenset(moves)


class Referee:
    """Counts illegal moves, and turns where Game.legal_moves() disagrees with the rules."""

    def __init__(self):
        self.moves_checked = 0
        self.illegal_moves = 0
        self.wrong_move_lists = 0

    def check(self, game, move):
        allowed = moves_by_the_rules(sum(game.dice_counts), game.current_bid)
        listed = game.legal_moves()
        self.moves_checked += 1
        try:
            legal = move in allowed
        except TypeError:  # something like a list, which can't be looked up in a set
            legal = False
        if not legal:
            self.illegal_moves += 1
        # Comparing lengths too catches a move that is listed twice.
        if len(listed) != len(allowed) or set(listed) != allowed:
            self.wrong_move_lists += 1


def make_player(name, rng):
    return RandomPlayer(rng) if name == "random" else CarefulPlayer()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Play many games of Liar's Dice and check them.")
    parser.add_argument("--games", type=int, default=10_000)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--small", action="store_true", help="2 dice each, one round")
    parser.add_argument(
        "--players", nargs=2, choices=PLAYER_NAMES, default=["random", "random"], metavar=("A", "B"),
        help="who plays: random or careful",
    )
    args = parser.parse_args(argv)
    if args.games < 1:
        parser.error("--games must be at least 1")

    # One seed gives the same games every time. Each player has its own random numbers.
    dice_rng = random.Random(args.seed)
    player_a, player_b = (
        make_player(name, random.Random(f"{args.seed} {label}"))
        for name, label in zip(args.players, "AB")
    )
    new_game = Game.small if args.small else Game
    referee = Referee()
    wins = [0, 0]  # for A and B, whichever seat they had
    finished = rounds = 0
    start = time.perf_counter()

    for number in range(args.games):
        # A sits in seat 0 in even games and seat 1 in odd games, so neither gets an edge.
        a_seat = number % 2
        seats = (player_b, player_a) if a_seat else (player_a, player_b)
        game = new_game(rng=dice_rng)
        try:
            winner = play_game(seats, game, referee.check)
        except IllegalMove as error:
            print(f"Game {number + 1} stopped: {error}")
            continue
        wins[0 if winner == a_seat else 1] += 1
        finished += 1
        rounds += len(game.history)

    seconds = time.perf_counter() - start
    print(f"Games finished:     {finished:,} of {args.games:,} ({seconds:.1f} seconds)")
    print(f"Moves checked:      {referee.moves_checked:,}")
    print(f"Illegal moves:      {referee.illegal_moves:,}")
    print(f"Wrong move lists:   {referee.wrong_move_lists:,}")
    if finished:
        for label, name, won in zip("AB", args.players, wins):
            print(f"{f'{label} ({name}) won:':<19} {won / finished:.1%}")
        print(f"Average rounds:     {rounds / finished:.2f}")

    clean = finished == args.games and not referee.illegal_moves and not referee.wrong_move_lists
    return 0 if clean else 1


if __name__ == "__main__":
    sys.exit(main())
