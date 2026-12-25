// Is the JavaScript the same as the Python? cases.json was recorded by
// training/make_cases.py. These tests replay it, so they don't need Python.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { encode, makeNetwork, moveToNumber, numberToMove, think } from "../web/js/ai.js";
import { Game, probabilityBidTrue } from "../web/js/game.js";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const cases = readJson("cases.json");

// The largest difference allowed between a chance in JavaScript and in Python.
const TOLERANCE = 1e-5;

const toDice = (digits) => [...digits].map(Number);

// Replay one recorded game, checking everything. Returns what the player to move saw
// before each move.
function replay(record) {
  // The game asks for random numbers in this order: the starter, then each die. Give it
  // the numbers that lead to Python's starter and Python's dice. Each number sits in the
  // middle of its range, so rounding can't push it into the next one.
  const dice = record.hands.flat().flatMap(toDice);
  const randoms = [(record.starter + 0.5) / 2, ...dice.map((die) => (die - 0.5) / 6)];
  let used = 0;
  const random = () => {
    assert.ok(used < randoms.length, "asked for more random numbers than Python did");
    return randoms[used++];
  };
  const game = record.small ? Game.small({ random }) : new Game({ random });
  assert.equal(game.currentPlayer, record.starter);

  const seen = [];
  let round = 0;
  let bids = [];
  record.moves.forEach((number, step) => {
    const hands = record.hands[round].map(toDice);
    assert.deepEqual(game.hands, hands);
    assert.deepEqual(game.diceCounts, hands.map((hand) => hand.length));
    assert.equal(game.winner, null);
    assert.deepEqual(game.bids, bids);
    assert.deepEqual(game.legalMoves().map(moveToNumber), cases.legalLists[record.legal[step]]);

    const player = game.currentPlayer;
    seen.push(game.observation(player));
    const move = numberToMove(number);
    const result = game.play(move);

    if (move !== "liar") {
      assert.equal(result, null);
      bids.push({ player, bid: move });
      return;
    }
    const [caller, bidder, bid, actualCount, bidWasTrue, loser] = record.results[round];
    assert.deepEqual(result, {
      caller, bidder, bid: numberToMove(bid), actualCount, bidWasTrue: bidWasTrue === 1, loser, hands, bids,
    });
    assert.deepEqual(game.history.at(-1), result);
    round += 1;
    assert.equal(game.history.length, round);
    bids = [];
  });

  assert.equal(round, record.results.length);
  assert.equal(used, randoms.length, "asked for fewer random numbers than Python did");
  assert.equal(game.winner, record.winner);
  assert.deepEqual(game.diceCounts, record.finalDice);
  assert.deepEqual(game.legalMoves(), []);
  return seen;
}

test("all 1,000 recorded games replay exactly", (t) => {
  assert.equal(cases.games.length, 1000);
  let moves = 0;
  for (const record of cases.games) moves += replay(record).length;
  const small = cases.games.filter((record) => record.small).length;
  t.diagnostic(`matched ${cases.games.length} games (${small} small mode) and ${moves} moves`);
});

test("the network gives the same answers as PyTorch", (t) => {
  const networks = {
    small: makeNetwork(readJson("../web/models/small.json")),
    full: makeNetwork(readJson("../web/models/full.json")),
  };
  assert.ok(cases.answers.length >= 1000);

  const seen = new Map(); // replay each game once, even if it holds many positions
  const count = { small: 0, full: 0 };
  const diceCounts = new Set();
  let largestChance = 0;
  let largestDoubt = 0;
  for (const answer of cases.answers) {
    if (!seen.has(answer.game)) seen.set(answer.game, replay(cases.games[answer.game]));
    const observation = seen.get(answer.game)[answer.step];

    const inputs = encode(observation);
    assert.equal(inputs.length, answer.inputsTimes10.length);
    inputs.forEach((x, i) => assert.ok(Math.abs(x - answer.inputsTimes10[i] / 10) < 1e-12));

    const { chances, doubt } = think(networks[answer.network], observation);
    const expected = new Array(61).fill(0);
    observation.legalMoves.forEach((move, i) => { expected[moveToNumber(move)] = answer.legalChances[i]; });
    assert.equal(chances.length, 61);
    chances.forEach((chance, i) => {
      assert.ok(Number.isFinite(chance));
      largestChance = Math.max(largestChance, Math.abs(chance - expected[i]));
    });
    assert.ok(Number.isFinite(doubt));
    largestDoubt = Math.max(largestDoubt, Math.abs(doubt - answer.doubt));
    count[answer.network] += 1;
    if (answer.network === "full") {
      diceCounts.add(`${observation.myDice.length}-${observation.opponentDiceCount}`);
    }
  }
  t.diagnostic(`compared ${count.small} small and ${count.full} full positions, `
    + `with ${diceCounts.size} of 25 dice counts`);
  t.diagnostic(`largest difference: move chance ${largestChance.toExponential(2)}, `
    + `doubt ${largestDoubt.toExponential(2)} (allowed ${TOLERANCE})`);
  assert.ok(count.small > 0);
  assert.equal(diceCounts.size, 25);
  assert.ok(largestChance <= TOLERANCE);
  assert.ok(largestDoubt <= TOLERANCE);
});

test("probabilityBidTrue gives the same chances as Python", () => {
  assert.ok(cases.probabilities.length >= 300);
  for (const [dice, opponent, quantity, face, expected] of cases.probabilities) {
    const chance = probabilityBidTrue(dice, opponent, { quantity, face });
    assert.ok(Math.abs(chance - expected) < 1e-12);
  }
});
