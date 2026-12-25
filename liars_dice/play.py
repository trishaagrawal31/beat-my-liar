"""Play Liar's Dice in the terminal against the careful player.

Run: python -m liars_dice.play [--small] [--seed N]
"""

import argparse
import random
import sys

from .game import LIAR, Bid, Game, IllegalMove
from .players import CarefulPlayer

YOU, THEM = 0, 1
FACE_NAMES = ("one", "two", "three", "four", "five", "six")
HELP = 'Type a bid like "3 5" (three fives), or "liar", or "quit".'


class Quit(Exception):
    """The player asked to stop."""


def describe(quantity, face):
    """Bid(3, 6) becomes '3 sixes'."""
    name = FACE_NAMES[face - 1]
    if quantity != 1:
        name += "es" if name == "six" else "s"
    return f"{quantity} {name}"


def show(dice):
    return " ".join(str(die) for die in sorted(dice))


def parse_move(text):
    """Turn typed text into a move, or raise ValueError. The game checks if it is legal."""
    words = text.lower().split()
    if words in (["liar"], ["liar!"]):
        return LIAR
    quantity, face = words
    if not (quantity.isdecimal() and face.isdecimal()):  # int() alone would accept "1_0"
        raise ValueError("a bid is two whole numbers")
    return Bid(int(quantity), int(face))


def ask_for_move(game):
    """Ask until the move is legal, and play it."""
    while True:
        text = input("Your move: ")
        if text.strip().lower() in ("quit", "exit", "q"):
            raise Quit
        try:
            move = parse_move(text)
        except ValueError:
            print(f"  Sorry, I didn't get that. {HELP}")
            continue
        try:
            return game.play(move)
        except IllegalMove as error:
            print(f"  Not allowed: {error}.")


def computer_move(game, computer):
    move = computer.choose(game.observation(THEM))
    print('Computer: "Liar!"' if move is LIAR else f"Computer bids {describe(*move)}.")
    return game.play(move)


def show_round_start(game):
    mine, theirs = game.dice_counts
    print(f"\n--- Round {len(game.history) + 1} ---")
    print(f"Dice left: you {mine}, computer {theirs}")
    print(f"Your dice: {show(game.hands[YOU])}")
    print("You start." if game.current_player == YOU else "The computer starts.")


def show_round_end(result):
    print(f"\n  Your dice:       {show(result.hands[YOU])}")
    print(f"  Computer's dice: {show(result.hands[THEM])}")
    truth = "true" if result.bid_was_true else "false"
    print(
        f"  The bid was {describe(*result.bid)}. "
        f"The real count was {result.actual_count}, so the bid was {truth}."
    )
    print("  You lose a die." if result.loser == YOU else "  The computer loses a die.")


def play(game):
    computer = CarefulPlayer()
    print("LIAR'S DICE")
    print("Bid on how many dice, in both hands together, show a face.")
    print(HELP)
    show_round_start(game)
    while game.winner is None:
        if game.current_player == YOU:
            result = ask_for_move(game)
        else:
            result = computer_move(game, computer)
        if result:
            show_round_end(result)
            if game.winner is None:
                show_round_start(game)
    print("\nYou win!" if game.winner == YOU else "\nThe computer wins.")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Play Liar's Dice against the careful player.")
    parser.add_argument("--small", action="store_true", help="2 dice each, one round")
    parser.add_argument("--seed", type=int, help="replay the same dice")
    args = parser.parse_args(argv)
    new_game = Game.small if args.small else Game
    try:
        play(new_game(rng=random.Random(args.seed)))
    except (Quit, EOFError, KeyboardInterrupt):
        print("\nThanks for playing!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
