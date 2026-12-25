# Rules and interface

The game and its tests were written separately. This page is all they shared.

## Rules

- 2 players, 5 hidden dice each. A bid is a quantity and a face, counted across both hands.
- A raise must be a higher quantity of any face, or the same quantity of a higher face.
  No bid can exceed the total dice in play.
- Instead of raising, a player can call "Liar!". If the bid was true (at least that many
  dice show that face), the caller loses a die. If not, the bidder does.
- The last player with dice left wins.
- You can't call before there is a bid. The first starter is random, then the loser of
  each round starts the next. No wild ones.
- Small mode: 2 dice each, one round. Whoever loses the round loses the game.

## Interface

Standard library only. Players are numbered 0 and 1.

### `liars_dice.game`

- `Bid(quantity, face)`: a `NamedTuple`.
- `LIAR`: the constant used as the "Liar!" move. A move is a `Bid` or `LIAR`.
- `IllegalMove(ValueError)`
- `Game(dice_per_player=5, one_round=False, rng=None, starter=None, hands=None)`
  - `rng` is a `random.Random`; `starter` (0 or 1) and `hands` (two lists of faces,
    first round only) fix what would otherwise be random. Invalid setup raises `ValueError`.
  - `Game.small(**kwargs)`: small mode; takes the same `rng`, `starter`, `hands`.
  - `dice_counts`: `[int, int]`, dice each player has left
  - `hands`: `[list, list]`, the current hidden dice
  - `current_player`: 0 or 1
  - `current_bid`: `Bid` or `None`
  - `bids`: list of `(player, Bid)` this round, oldest first
  - `history`: list of `RoundResult`, oldest first
  - `winner`: `None`, 0 or 1
  - `legal_moves()`: list of moves; empty once the game is over
  - `play(move)`: plays for `current_player`. Returns a `RoundResult` if it ended a round,
    otherwise `None`. Raises `IllegalMove`, leaving the game unchanged, for any move not
    legal, including malformed ones and any move after the game is over. When a round ends
    and the game goes on, new hands are rolled straight away and `bids` is cleared.
  - `observation(player)`: an `Observation`
- `RoundResult`: frozen dataclass with `caller`, `bidder`, `bid`, `actual_count`,
  `bid_was_true`, `loser`, `hands` (both hands as revealed, tuple of tuples),
  `bids` (tuple of `(player, Bid)`)
- `Observation`: frozen dataclass, only what one player may know: `player`, `my_dice` (tuple),
  `opponent_dice_count`, `current_bid`, `bids` (tuple), `history` (tuple of finished
  `RoundResult`s, public once revealed), `legal_moves` (tuple; empty when it is not
  this player's turn)

### `liars_dice.players`

- `probability_bid_true(my_dice, opponent_dice_count, bid)`: exact chance the bid is true,
  given only my dice, with each of the opponent's dice fair and independent.
- `RandomPlayer(rng=None)` and `CarefulPlayer()`, each with `choose(observation)` returning a move.
  - Random: uniform over legal moves.
  - Careful: calls when the chance the bid is false is at least as high as the chance its
    best raise is true. Otherwise it makes the raise most likely to be true, breaking
    ties by highest quantity, then highest face. It always opens with a bid.

### `liars_dice.simulate`

- `play_game(players, game)`: plays to the end and returns the winner. `players` is a pair.
