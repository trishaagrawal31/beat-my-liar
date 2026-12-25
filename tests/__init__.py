"""Helpers shared by the tests.

Everything here was written from docs/RULES.md alone, without seeing the game code.
That gives the tests their own opinion about what the rules mean.
"""

from liars_dice.game import LIAR, Bid

FACES = (1, 2, 3, 4, 5, 6)


def is_legal(move, current_bid, total_dice):
    """The rules' answer to: may this move be played now?"""
    if move == LIAR:
        return current_bid is not None
    quantity, face = move
    if not (1 <= quantity <= total_dice and 1 <= face <= 6):
        return False
    if current_bid is None:
        return True
    old_quantity, old_face = current_bid
    return quantity > old_quantity or (quantity == old_quantity and face > old_face)


def all_legal_moves(current_bid, total_dice):
    """Every legal move, found by trying every bid that could exist."""
    moves = {Bid(q, f) for q in range(1, total_dice + 1) for f in FACES}
    moves.add(LIAR)
    return {move for move in moves if is_legal(move, current_bid, total_dice)}


def count_face(hands, face):
    """How many dice show this face across both hands. Ones are not wild."""
    return list(hands[0]).count(face) + list(hands[1]).count(face)


def play_round_lost_by(game, loser):
    """Play one short round (a bid, then a call) that the given player loses."""
    opener = game.current_player
    if loser == opener:
        # Bid that every die shows one face, choosing a face for which that is false.
        total = sum(game.dice_counts)
        face = next(f for f in FACES if count_face(game.hands, f) < total)
        bid = Bid(total, face)
    else:
        # Bid one of a face the opener really holds.
        bid = Bid(1, game.hands[opener][0])
    game.play(bid)
    return game.play(LIAR)
