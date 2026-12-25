"""Record games and network answers from Python, so the JavaScript copy can be checked.

    python -m training.make_cases

Writes tests_js/cases.json. The JavaScript tests replay it and must get the same results.
"""

import json
import random
from collections import defaultdict

from liars_dice.game import Bid, Game
from liars_dice.players import CarefulPlayer, RandomPlayer, probability_bid_true

from .export import ROOT
from .network import NeuralPlayer, encode, load_network, move_to_number, think

SEED = 2024
SMALL_GAMES = 300
FULL_GAMES = 700
SMALL_POSITIONS = 500
POSITIONS_PER_DICE_COUNT = 60  # for each of the 25 pairs from 1-1 to 5-5


def digits(hands):
    return ["".join(map(str, hand)) for hand in hands]


def record_game(game, small, players, legal_lists):
    """Play one game. Returns its record and what the player to move saw before each move."""
    starter = game.current_player
    moves, legal, seen = [], [], []
    while game.winner is None:
        observation = game.observation(game.current_player)
        numbers = tuple(move_to_number(m) for m in observation.legal_moves)
        # The same few hundred lists come up again and again, so store each one once
        # and let every move point to its list.
        legal.append(legal_lists.setdefault(numbers, len(legal_lists)))
        move = players[game.current_player].choose(observation)
        moves.append(move_to_number(move))
        seen.append(observation)
        game.play(move)
    record = {
        "small": small,
        "starter": starter,
        "hands": [digits(result.hands) for result in game.history],
        "moves": moves,
        "legal": legal,
        # caller, bidder, bid, actual count, was it true, loser
        "results": [
            [r.caller, r.bidder, move_to_number(r.bid), r.actual_count, int(r.bid_was_true), r.loser]
            for r in game.history
        ],
        "finalDice": game.dice_counts,
        "winner": game.winner,
    }
    return record, seen


def record_games(rng, networks):
    """A mix of players, so that both wild and sensible positions come up."""
    games, positions, legal_lists = [], [], {}
    for index in range(SMALL_GAMES + FULL_GAMES):
        small = index < SMALL_GAMES
        network = NeuralPlayer(networks["small" if small else "full"], rng)
        pairs = [
            (network, network),
            (network, RandomPlayer(rng)),
            (CarefulPlayer(), network),
            (RandomPlayer(rng), RandomPlayer(rng)),
        ]
        game = Game.small(rng=rng) if small else Game(rng=rng)
        record, seen = record_game(game, small, pairs[index % len(pairs)], legal_lists)
        games.append(record)
        positions += [(index, step, observation) for step, observation in enumerate(seen)]
    return games, positions, [list(numbers) for numbers in legal_lists]


def pick_positions(rng, positions):
    """Different positions only, with every pair of dice counts equally common."""
    groups = defaultdict(dict)
    for index, step, observation in positions:
        small = index < SMALL_GAMES
        dice = (small, len(observation.my_dice), observation.opponent_dice_count)
        groups[dice].setdefault(tuple(encode(observation)), (index, step, observation))
    picked = []
    for (small, *_), group in sorted(groups.items()):
        wanted = SMALL_POSITIONS if small else POSITIONS_PER_DICE_COUNT
        picked += rng.sample(list(group.values()), min(wanted, len(group)))
    return picked


def record_answers(networks, picked):
    """What the original PyTorch network says at each picked position."""
    answers = []
    for index, step, observation in picked:
        name = "small" if index < SMALL_GAMES else "full"
        chances, doubt = think(networks[name], [observation])
        row = chances[0].tolist()
        answers.append({
            "network": name,
            "game": index,
            "step": step,
            # Every input is a multiple of 0.1, so ten times it is a short whole number.
            "inputsTimes10": [round(x * 10) for x in encode(observation)],
            "legalChances": [round(row[move_to_number(m)], 8) for m in observation.legal_moves],
            "doubt": round(doubt.item(), 8),
        })
    return answers


def record_probabilities(rng, count=300):
    """Hand, opponent's dice, quantity, face, and the exact chance the bid is true."""
    rows = []
    for _ in range(count):
        dice = [rng.randint(1, 6) for _ in range(rng.randint(1, 5))]
        opponent = rng.randint(1, 5)
        bid = Bid(rng.randint(1, len(dice) + opponent), rng.randint(1, 6))
        rows.append([dice, opponent, *bid, probability_bid_true(dice, opponent, bid)])
    return rows


def main():
    rng = random.Random(SEED)
    networks = {name: load_network(ROOT / "models" / f"{name}.pt") for name in ("small", "full")}
    games, positions, legal_lists = record_games(rng, networks)
    cases = {
        "legalLists": legal_lists,
        "games": games,
        "answers": record_answers(networks, pick_positions(rng, positions)),
        "probabilities": record_probabilities(rng),
    }

    def lines(rows):
        return "[\n" + ",\n".join(json.dumps(row, separators=(",", ":")) for row in rows) + "\n]"

    # One record per line, so the file can still be read and compared by eye.
    text = "{\n" + ",\n".join(f'"{key}": {lines(rows)}' for key, rows in cases.items()) + "\n}\n"
    path = ROOT / "tests_js" / "cases.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    for key, rows in cases.items():
        print(f"{key}: {len(rows):,}")
    print(f"moves: {len(positions):,}")
    print(f"{path.relative_to(ROOT).as_posix()}: {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
