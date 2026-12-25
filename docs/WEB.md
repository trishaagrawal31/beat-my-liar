# How the browser game fits together

Plain HTML, CSS and JavaScript modules in `web/`. No build step, libraries, server,
sound or image files. To run it: `python -m http.server 8000 --directory web`

| File | Job |
| --- | --- |
| `index.html`, `css/style.css` | The page and its look |
| `js/main.js` | Runs a game: connects the rules, the AI, the screen and saving |
| `js/screen.js` | Draws things and reports taps. Knows nothing about the AI |
| `js/storage.js` | Saves my choices in this browser |
| `js/game.js` | The rules, the same as `liars_dice/game.py` |
| `js/ai.js` | Runs the network, the same as `training/network.py` |
| `models/small.json`, `models/full.json` | The network weights |

## `js/game.js`

A bid is `{ quantity, face }`. The other move is `LIAR` (the string `"liar"`).

- `new Game({ dicePerPlayer = 5, oneRound = false, random = Math.random, starter, hands })`
  and `Game.small(options)` (2 dice each, one round)
- Properties: `diceCounts`, `hands`, `currentPlayer`, `currentBid` (or `null`),
  `bids` (`[{ player, bid }]`), `history` (round results), `winner` (or `null`), `oneRound`
- `legalMoves()`, `play(move)` (returns a round result or `null`; throws `IllegalMove` and
  changes nothing if not legal), `observation(player)`
- Round result: `{ caller, bidder, bid, actualCount, bidWasTrue, loser, hands, bids }`
- Observation: `{ player, myDice, opponentDiceCount, currentBid, bids, history, legalMoves }`.
  Holds copies only, never the opponent's hidden dice.
- `probabilityBidTrue(myDice, opponentDiceCount, bid)`

## `js/ai.js`

- `moveToNumber(move)`, `numberToMove(number)`: 0 to 60, as in Python
- `await loadNetwork(url)` returns a network (also `makeNetwork(json)`, for tests)
- `encode(observation)`: the 44 inputs
- `think(network, observation)` returns `{ chances, doubt }`: `chances` has 61 numbers
  (0 for illegal moves); `doubt` is the chance from 0 to 1 that the current bid is false
- `chooseMove(chances, random = Math.random)`: draws a move

## `js/storage.js`

One `localStorage` entry, `beat-my-liar`, never sent anywhere:

```
{ version: 1, rounds: 12, choices: [ choice, ... ] }
choice = {
  round: 12,             // which finished round this was in, counting from 1
  small: false,
  dice: [1, 3, 3, 5, 6], // my dice when I chose
  opponentDice: 4,
  bids: [["them", 2, 3]],// this round so far, oldest first: "me" or "them", quantity, face
  move: [3, 3],          // or "liar"
  afterCaught: false     // was I caught bluffing in the round before, in the same game?
}
```

"Caught bluffing" means my bid was called, it was false, and it had been more likely false
than true given my own dice. Choices are saved when their round ends, so unfinished rounds
are never counted.

- `load()`, `saveRound(choices)`, `clear()`. Broken or missing data loads as empty, and the
  game still works if the browser blocks storage.
