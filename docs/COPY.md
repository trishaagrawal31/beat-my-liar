# How the copy works

The copy is the same AI with six dials that lean its choices towards mine.
No new network is trained. This page was written before any results were seen, except for the
changes listed below.

## The model

For each legal move:

```
score(move) = log(base chance of move) + sum(dial x feature of move)
chance(move) = softmax of the scores
```

`base chance` is 95% the AI's own chance plus 5% spread evenly over the legal moves, so a
move the AI would never make is unlikely, not impossible. All dials at 0 gives the base AI.

A **bluff** is a bid more likely false than true (chance under 0.5), given the bidder's own dice.

| # | Key | Dial | Feature of a move |
| --- | --- | --- | --- |
| 1 | `bluffing` | Bluffing | 1 if the move is a bluff |
| 2 | `lieSize` | Size of lie | for a bluff: quantity minus the expected count, at most 3, else 0 |
| 3 | `suspicion` | Suspicion | 1 if the move is "Liar!" |
| 4 | `pressure` | Pressure | 1 if it is a bluff and I have 2 or fewer dice left |
| 5 | `honest` | Honest numbers | 1 if it is a bid on a face I hold |
| 6 | `afterCaught` | After being caught | 1 if it is a bluff in the round after I was caught bluffing |

- Expected count: how many of that face I hold, plus one sixth of the opponent's dice.
- Quick games start at 2 dice, so there "2 or fewer left" would be true of every bluff and
  could not be told apart from dial 1. Pressure is therefore always 0 in quick games.

## The fit

Find the dials that make my real moves most likely, minus a penalty of
`0.5 x L2 x (sum of squared dials)` with `L2 = 1`. The penalty pulls every dial towards 0, so
a dial only moves when there is enough evidence. The problem has a single best answer, and
Newton's method finds it in a few steps. The curvature at the answer gives each dial a
`spread`: roughly how far off it could be. That tells the profile when to stay quiet.

## Changed after seeing results

The first version did not cap the size of a lie, and "moved most" meant the largest dial, not
the largest `dial / spread`. It passed 6 of 10 on its official seed (2026), a miss. The size
feature could reach about 9 while the others are 0 or 1, which kept its dial near 0, and dials
on different scales can't be compared fairly by size alone.

Several fixes were tried on seeds 1 to 50. Capping at 3 and dividing by the spread was chosen.
A yes/no "big lie" scored higher but was turned down, because its cut-off was the one the fake
liars themselves use. The new official seed is 2027 and the other seeds are 101 to 150, fixed
before running the new version on them. Both results are in RESULTS.md. The fake players were
not changed.

The third change came from a checker's review: when the copy plays, it never makes a bid with
under a 2% chance of being true, given its own dice. Without this, the 5% even share and a strong
bluffing dial together made it open with bids like "ten 6s". The fit and both tests don't use this rule.

## `web/js/copy.js`

- `DIALS`: the six keys, in order. Dials are plain arrays of 6 numbers in this order.
- `moveFeatures(observation, move, { small, afterCaught })`: the 6 features
- `copyChances(baseChances, observation, dials, { small, afterCaught })`: 61 chances
- `playingChances(...)`: the same, without absurd bids. This is what a friend plays against
- `toExample(network, choice)`: turns a saved choice (see WEB.md) into what the fit needs
- `fitDials(examples)`: returns `{ dials, spread }`. With no examples, dials are all 0.
- `movedBy({ dials, spread })`: `dial / spread` for each dial
- `averageLogLoss(examples, dials)`: how surprised the model is by the real moves. Lower is better.

## How it is judged

**Fake players.** Ten players, each with one strong habit. Each plays 30 rounds of ordinary
5-dice games against the base AI. A player passes if the right dial moved most and the right way.
"Moved most" means the largest `dial / spread`: how far it moved compared with how unsure we are. Target: at least 9 of 10. The fake players follow behaviour rules
and are not built with the dial formula, or the test would only prove that the formula
agrees with itself. The result is one run on a seed fixed in advance, and the average over
many other seeds is reported too, because one run can be lucky.

**Real player.** I play 40 rounds. Fit on rounds 1 to 30, then compare the copy with the base
AI (all dials 0, with the same 5% mix) on my moves in rounds 31 to 40, by average log loss. A winner
is only named if its lead is over 3 standard errors, and nobody had played the test when that was set.
