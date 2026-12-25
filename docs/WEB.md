# How the browser game fits together

Plain HTML, CSS and JavaScript modules in `web/`. No build step, libraries, server,
sound or image files. To run it: `python -m http.server 8000 --directory web`

| File | Job |
| --- | --- |
| `index.html`, `css/style.css` | The page and its look |
| `js/main.js` | Runs a game: connects the rules, the AI, the screen and saving |
| `js/screen.js` | Draws things and reports taps. Knows nothing about the AI |
| `js/copy.js` | The copy: six dials on top of the AI (see [COPY.md](COPY.md)) |
| `js/profile.js` | The liar profile: one line per dial the data is sure about |
| `js/share.js` | Puts a copy into a link, and checks a link before using it |
| `lab.html`, `js/lab.js` | The real-player test: does the copy predict me? |
| `js/record.js` | Turns a move into the saved format |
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

- `load()`, `saveRound(choices)`, `clear()`. Missing or unreadable data loads as empty, damaged
  choices are dropped, and the
  game still works if the browser blocks storage.
- Rounds against a friend's copy are saved like any others, so they count towards my own copy.

## The profile

- After 10 rounds there is a rough one marked "still learning you". The mark goes at 30.
- A dial gets a line only if it moved at least 2 spreads (2.5 for "size of lie" going down,
  which leans that way for everybody) and the difference shows in plain counts too: at least 10
  points between my percentage and the House's, or 0.2 dice for the size of a lie. About 3% of
  simulated players with no habit pass the first rule alone.

## The link

`index.html#1.120.-35.0.48.-200.15.Trisha`: a version, the six dials times 100, and a name of at
most 20 characters. Browsers never send the part after `#` to the server. A link that isn't
exactly this shape, or has a dial past 6, is refused. The name is only ever shown as plain text.
