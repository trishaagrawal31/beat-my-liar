# Measured results

Every number here was measured, not estimated. Most come from the command shown. The few that
can't be rerun with one command, such as comparing training runs, are marked *one-off*.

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
- *One-off:* two 5-dice versions were trained with different entropy settings. The one kept did better
  against the careful player on separate deals (62.5% against 57.5%). Playing each other they
  were about even (50.9% to 49.1%).
- *One-off:* the small network is the best of four runs with different entropy settings. They won 93.7%
  to 95.2% against random on separate deals, so all four met the target.
- As a fairness check, the 5-dice network played itself seven times. It won 51.4% on seed 1000,
  and 50.0% on average over the six other seeds.

## JavaScript against Python (step 3)

Command: `node --test tests_js/*.test.js`

- All 1,000 saved games (18,631 moves) replay exactly, including every list of legal moves.
- Over 2,000 positions, the largest difference in any move chance is 0.0000096, and in the
  suspicion 0.0000033.

## The copy: ten fake players (step 4)

After 30 rounds, does the right dial move most? The target is 9 of 10.
Command: `node tests_js/measure-habits.js`. For the first version, run it at commit `51aa1ba`.

| | Official run | 50 other seeds, average | Seeds reaching 9 |
| --- | --- | --- | --- |
| First version (seed 2026; others 1 to 50) | **6 of 10, missed** | 7.98 | 15 of 50 |
| Second version (seed 2027; others 101 to 150) | **10 of 10, met** | 9.16 | 43 of 50 |

In the first version "size of lie" was measured in dice and could reach about 9 while the other
features are 0 or 1, so its dial stayed small. The second version caps it at 3 and judges each dial by
how sure we are of it. That change was made after seeing the first result, then tested on new
seeds that were fixed in advance. The fake players did not change. Details: [COPY.md](COPY.md).

Pass rate per player over the 50 other seeds:

| Fake player | Right dial | First version | Second version |
| --- | --- | --- | --- |
| Bluffs a lot | Bluffing + | 100% | 100% |
| Hardly ever bluffs | Bluffing − | 64% | 50% |
| Tells huge lies | Size of lie + | 0% | 100% |
| Only tells small lies | Size of lie − | 52% | 86% |
| Calls Liar a lot | Suspicion + | 100% | 100% |
| Hardly ever calls Liar | Suspicion − | 100% | 94% |
| Bluffs when cornered | Pressure + | 96% | 88% |
| Loves its own faces | Honest numbers + | 86% | 100% |
| Avoids its own faces | Honest numbers − | 100% | 100% |
| Bluffs after being caught | After being caught + | 100% | 98% |

**What to be careful about:** the 10 of 10 is a slightly lucky run, and 9.16 is the fairer number.
"Hardly ever bluffs" is a coin toss, because it is hard to tell from "keeps lies small". A player with no
habit at all still moves some dials: "size of lie" leans to -1.27 spreads on average.

## The copy: real player (step 4)

**Not measured yet.** It needs 40 real rounds, then `lab.html` shows the result.

What to expect, from simulated players: with 10 test rounds the verdict is often "about the same" even
when the copy works. Among simulated players it said "better" for 154 of 200 who bluff a lot, and
wrongly for 12 of 500 with no habit. Command: `node tests_js/measure-copies.js`

## How the shared copy plays (step 5)

Copies fitted to 25 simulated players of each kind, 300 games against the base AI, so games won
can be off by about 6 points. Command: `node tests_js/measure-copies.js`

| Copy of a player who... | Bids that bluff | Games won |
| --- | --- | --- |
| Has no habit | 32% | 50% |
| Bluffs a lot | 79% | 25% |
| Tells huge lies | 64% | 36% |
| Hardly ever calls Liar | 37% | 47% |
| Loves its own faces | 32% | 33% |

None of them made a bid with under a 2% chance of being true. A copy is meant to play like someone, not
to play well: a strong bluffing habit costs it games.

## Claude against the AI

*One-off.* Claude Sonnet 5.6 played 20 full games against the 5-dice AI through the MCP server.
**Claude won 12 and the AI won 8.**

- The rules of the match were set before the first game: 20 games, abandoned ones count as losses, and the
  score comes from the server's log. No game was abandoned.
- Four separate Claude sessions played 5 games each. They had only the game's tools, so they could not
  read files or see hidden dice.
- **This does not show that Claude is better.** With 20 games, its true win rate could be anywhere from
  39% to 78% (95% Wilson interval).
- Claude's "Liar!" calls were right 52 times out of 93, and the AI's 18 out of 44. By this project's
  definition, 29 of Claude's 164 bids were bluffs (18%).
- The log is [mcp/results/claude-sonnet-5-6.jsonl](../mcp/results/claude-sonnet-5-6.jsonl), one line per game.
  The server was improved after the match (clearer hints, and games are now also logged when they start).
  The rules, the AI and the scoring did not change.
