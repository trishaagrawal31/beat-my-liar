# Beat My Liar

<!-- GAME CLIP: replace this line with a short recording, e.g. ![A round of Beat My Liar](docs/clip.gif) -->
*Game clip coming soon.*

**[Play it in your browser](https://trishaagrawal31.github.io/beat-my-liar/)** (made for phones, no sign-up)

Play Liar's Dice against an AI that taught itself to bluff, then send your friends a copy that bluffs like you.

## Test results

| Test | Target | Result |
| --- | --- | --- |
| AI beats a random player, small mode (10,000 games) | about 90% | **95.3%** |
| AI beats a careful player that only uses probability, 5 dice (10,000 games) | over 50% | **62.7%** |
| JavaScript plays the same as Python (1,000 saved games) | all | **1,000 of 1,000** |
| Copy spots the right habit in 10 fake players, first version | 9 of 10 | **6 of 10** (missed) |
| Same test after a redesign, on new seeds | 9 of 10 | **10 of 10** (9.16 on average over 50 more runs) |
| Claude Sonnet 5.6 against the AI, 5 dice (20 games) | none set | **AI won 8, Claude won 12** (too few games to say who is better) |
| Copy predicts a real player better than the plain AI (40 rounds) | better | ___ (not measured yet) |

The AI never trained against the random or careful player. How each number was measured, and what it
does *not* prove, is in [docs/RESULTS.md](docs/RESULTS.md).

## How the copy works

**The AI.** A small neural network learned Liar's Dice by playing itself, and older versions of itself,
on a laptop. It sees only its own dice and the bids. In games against itself, about 1 bid in 6 is a
bluff it could have avoided.

**The copy.** No second network is trained. The copy is the same AI with six dials:

| Dial | What it notices |
| --- | --- |
| Bluffing | How often you bluff |
| Size of lie | How far your bluffs go past what's likely |
| Suspicion | How often you call "Liar!" |
| Pressure | Bluffing when you're down to two dice or fewer |
| Honest numbers | Bidding faces you really hold |
| After being caught | Bluffing again right after you were caught |

For each legal move:

```
score = log(the AI's chance of that move) + sum(dial × feature)
```

Softmax turns the scores back into chances. After you play, your browser finds the dials that make
your real moves most likely, with a penalty that keeps a dial near zero until there is evidence for it.
A bluff is a bid that is more likely false than true, given your own dice.

**The link.** Your copy is six numbers and a name, so it fits in the link itself. There is no
server or account, and your games never leave your browser.

The full method, including what changed after the first test failed, is in [docs/COPY.md](docs/COPY.md).

## Let an AI agent play

Agents such as Claude can play the same game, against the AI or against anyone's copy, through a small
MCP server that runs on your computer. Setup takes one command: see [mcp/README.md](mcp/README.md).

## Run it yourself

```bash
python -m http.server 8000 --directory web     # then open http://localhost:8000
node --test tests_js/*.test.js                 # JavaScript tests (Node 21 or newer)
python -m unittest discover -s tests           # Python tests (Python 3.10 or newer)
```

The game needs a browser from about 2022 or later (iOS 15.4, Chrome 98, Firefox 98).

Training and measuring the AI also needs PyTorch (`pip install -r requirements-training.txt`):

```bash
python -m training.evaluate full careful                      # 10,000 games against the careful player
python -m training.train small                                # small mode, about 20 minutes
python -m training.train full --start-from models/small.pt    # then 5 dice, about 40 minutes
python -m training.export                                     # write the browser's copy of the networks
node tests_js/measure-habits.js                               # the fake-player test in full
node tests_js/measure-copies.js                               # how the shared copies play
```

Training replaces the networks in `models/`. Add `--out somewhere.pt` to keep them.

## What's where

| Path | What it is |
| --- | --- |
| `web/` | The browser game: plain HTML, CSS and JavaScript, no libraries |
| `mcp/` | The MCP server that lets AI agents play |
| `liars_dice/` | The rules in Python, two baseline players, and a terminal version (`python -m liars_dice.play`) |
| `training/` | The network, self-play training, evaluation and export |
| `models/` | The trained networks |
| `tests/`, `tests_js/` | Python and JavaScript tests |
| `docs/` | [Rules](docs/RULES.md), [browser design](docs/WEB.md), [the copy](docs/COPY.md), [results](docs/RESULTS.md) |
