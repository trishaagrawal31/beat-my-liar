// The sums behind lab.html, tested without a page.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { chooseMove, makeNetwork, moveToNumber, think } from "../web/js/ai.js";
import { averageLogLoss, copyChances, fitDials, NO_DIALS, rebuildObservation, toExample }
  from "../web/js/copy.js";
import { LIAR } from "../web/js/game.js";
import { comparePlay, decide, explain, resultsText } from "../web/js/lab.js";

const readModel = (name) =>
  makeNetwork(JSON.parse(readFileSync(new URL(`../web/models/${name}.json`, import.meta.url), "utf8")));
const networks = { small: readModel("small"), full: readModel("full") };

// Rounds of two made-up turns each: my opening bid, and my answer to a bid. Every fifth round
// is a quick game. The moves come from the copy's formula, so there is a real habit to learn.
function makeData(rounds, dials) {
  let seed = 1;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const data = { version: 1, rounds, choices: [] };
  for (let round = 1; round <= rounds; round++) {
    const small = round % 5 === 0;
    const count = small ? 2 : 5;
    const dice = Array.from({ length: count }, () => 1 + Math.floor(random() * 6)).sort();
    for (const bids of [[], [["them", 1, 3]]]) {
      const turn = { round, small, dice, opponentDice: count, bids, afterCaught: false };
      const observation = rebuildObservation(turn);
      const base = think(small ? networks.small : networks.full, observation).chances;
      const move = chooseMove(copyChances(base, observation, dials, turn), random);
      data.choices.push({ ...turn, move: move === LIAR ? "liar" : [move.quantity, move.face] });
    }
  }
  return data;
}

const HONEST = [-2, 0, 0, 0, 3, 0];

test("under 40 rounds it says how many are missing", () => {
  assert.deepEqual(comparePlay(makeData(39, HONEST)), { ready: false, rounds: 39, roundsNeeded: 1 });
  assert.equal(comparePlay({ version: 1, rounds: 0, choices: [] }).roundsNeeded, 40);
});

test("it learns from rounds 1-30 only, and is judged on rounds 31-40 only", () => {
  const data = makeData(40, HONEST);
  const result = comparePlay(data, networks);
  const examples = (low, high) => data.choices
    .filter(({ round }) => round >= low && round <= high)
    .map((choice) => toExample(choice.small ? networks.small : networks.full, choice));

  const { dials } = fitDials(examples(1, 30));
  assert.deepEqual(result.dials, dials);
  assert.deepEqual([result.learnedMoves, result.testedMoves, result.quickRounds], [60, 20, 8]);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} is not ${b}`);
  near(result.copy.logLoss, averageLogLoss(examples(31, 40), dials));
  near(result.base.logLoss, averageLogLoss(examples(31, 40), NO_DIALS));
  near(result.gain, result.base.logLoss - result.copy.logLoss);
});

test("top picks count the moves the plain AI liked best", () => {
  const data = makeData(40, NO_DIALS);
  for (const choice of data.choices) {
    const { chances } = think(choice.small ? networks.small : networks.full, rebuildObservation(choice));
    const best = chances.indexOf(Math.max(...chances));
    const legal = rebuildObservation(choice).legalMoves.find((move) => moveToNumber(move) === best);
    choice.move = legal === LIAR ? "liar" : [legal.quantity, legal.face];
  }
  assert.equal(comparePlay(data, networks).base.topPicks, 20);
});

test("rounds after 40 change nothing", () => {
  assert.deepEqual(comparePlay(makeData(60, HONEST), networks), comparePlay(makeData(40, HONEST), networks));
});

test("a winner is only named when the lead beats the margin for luck", () => {
  assert.equal(decide(0.3, 0.2, 20), "better");
  assert.equal(decide(-0.3, 0.2, 20), "worse");
  assert.equal(decide(0.2, 0.3, 20), "same");
  assert.equal(decide(-0.2, 0.3, 20), "same");
  assert.equal(decide(5, 0, 1), "same", "one move is never enough");
});

test("the words match the numbers", () => {
  const result = comparePlay(makeData(40, HONEST), networks);
  assert.equal(result.verdict, "better"); // a strong habit, so the copy should win
  assert.match(explain(result), /copy's lead.*not proof/);
  const text = resultsText(result);
  assert.match(text, /tested on rounds 31-40 \(20 moves\)/);
  assert.ok(text.includes(result.copy.logLoss.toFixed(3)));
  assert.doesNotMatch(text, /NaN|undefined|Infinity/);
});
