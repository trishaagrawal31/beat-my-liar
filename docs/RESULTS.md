# Measured results

Every number here came from running the command shown. Nothing is estimated.

## The AI (step 2)

10,000 real games per row, on deals not used to choose the network (`--seed 1000`).
Command: `python -m training.evaluate <small|full> <random|careful|itself>`

| Network | Opponent | Games won | Target |
| --- | --- | --- | --- |
| Small mode | Random | 95.3% (± 0.4) | about 90%: met |
| Small mode | Careful | 51.1% (± 1.0) | none set |
| 5 dice | Careful | 62.7% (± 0.9) | over 50%: met |
| 5 dice | Random | 100.0% (rounded) | none set |

The networks never trained against either opponent.

**Does it bluff?** Playing itself with 5 dice, 33.5% of its bids were more likely false than
true, given its own dice. 15.7% of its bids were bluffs made when a bid that was probably
true was also available, so it was not forced into them.

**Does its suspicion work?** Average squared error when guessing whether a bid is false
(lower is better), 5 dice against itself: 0.136, compared with 0.243 for plain odds.

**What to be careful about**

- The careful player's bids give away its hand, so beating it shows the AI can punish a
  predictable player. It does not prove the AI plays perfectly.
- Its suspicion learned from opponents like itself. Against the random player, whose bids
  mean nothing, it does worse than plain odds (0.123 against 0.032).
- Two 5-dice versions were trained with different entropy settings. The one kept did better
  against the careful player on separate deals (62.5% against 57.5%). Playing each other they
  were about even (50.9% to 49.1%).
- The small network is the best of four runs with different entropy settings. They won 93.7%
  to 95.2% against random on separate deals, so all four met the target.
- As a fairness check, the 5-dice network played itself seven times. It won 51.4% on seed 1000,
  and 50.0% on average over the six other seeds.

## JavaScript against Python (step 3)

Command: `node --test tests_js/*.test.js`

- All 1,000 saved games (18,631 moves) replay exactly, including every list of legal moves.
- Over 2,000 positions, the largest difference in any move chance is 0.0000096, and in the
  suspicion 0.0000033.

## The copy: ten fake players (step 4)

Command: `node tests_js/measure-habits.js`. The players, seeds and pass rule were fixed before
any result was seen.

**Target missed: 6 of 10 passed on the official seed (2026). The target is 9.**
Over 50 other seeds the average is 7.98 of 10, and 15 of the 50 reached 9.

| Fake player | Right dial | Official run | 50 other seeds |
| --- | --- | --- | --- |
| Bluffs a lot | Bluffing + | pass | 100% |
| Hardly ever bluffs | Bluffing − | miss | 64% |
| Tells huge lies | Size of lie + | miss | 0% |
| Only tells small lies | Size of lie − | miss | 52% |
| Calls Liar a lot | Suspicion + | pass | 100% |
| Hardly ever calls Liar | Suspicion − | pass | 100% |
| Bluffs when cornered | Pressure + | pass | 96% |
| Loves its own faces | Honest numbers + | miss | 86% |
| Avoids its own faces | Honest numbers − | pass | 100% |
| Bluffs after being caught | After being caught + | pass | 100% |

Why: "size of lie" is measured in dice and can reach about 9, while every other feature is 0
or 1, so its dial stays small. It also overlaps with "bluffing". Playing more rounds does not
fix it. With no habit at all, the largest of the six dials averages 0.74 from luck alone.

## The copy: real player (step 4)

Not measured yet. It needs 40 real rounds, then `web/lab.html` shows the result.
