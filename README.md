# Beat My Liar

A browser game of Liar's Dice where you play an AI that taught itself to bluff,
then share a copy of it that bluffs like you.

**Status:** in development. Step 5 of 6: you can share your copy with a link.

## Play it on your computer

```bash
python -m http.server 8000 --directory web
```

Then open http://localhost:8000. To use a phone on the same Wi-Fi, open
`http://YOUR-COMPUTER'S-IP:8000` instead.

It needs a browser from about 2022 or later (iOS 15.4, Chrome 98, Firefox 98).

## Run the Python side

Needs Python 3.10 or newer. The game needs only the standard library.

```bash
python -m unittest discover -s tests     # run the tests
python -m liars_dice.simulate            # 10,000 random games, checking every move
python -m liars_dice.play                # play the careful player in your terminal
python -m liars_dice.play --small        # small mode: 2 dice each, one round
```

Training and testing the AI also needs PyTorch (`pip install -r requirements-training.txt`):

```bash
python -m training.evaluate full careful                        # 10,000 games against the careful player
python -m training.train small                                  # train small mode (about 20 minutes)
python -m training.train full --start-from models/small.pt      # then 5 dice (about 40 minutes)
```

Training replaces the networks in `models/`. Add `--out somewhere.pt` to keep them.

`node --test tests_js/*.test.js` (Node 21 or newer) checks that the browser version matches Python.

## Layout

| Path | What it is |
| --- | --- |
| `liars_dice/` | Rules engine and baseline players |
| `tests/` | Rule tests written without seeing the code, plus `test_tools.py` (tools), `test_training.py` and `test_learning.py` (the AI) |
| `training/` | The network, self-play training and evaluation |
| `models/` | Trained networks |
| `docs/RESULTS.md` | Measured results |
| `web/` | The browser game |
| `tests_js/` | JavaScript tests, including 1,000 games saved from Python |
| `docs/WEB.md` | How the browser game fits together |
| `docs/RULES.md` | The rules and the interface both were written against |
