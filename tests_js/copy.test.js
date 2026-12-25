// The copy: its six features, its formula and its fit. The spec is docs/COPY.md.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { chooseMove, encode, makeNetwork, moveToNumber, numberToMove, think } from "../web/js/ai.js";
import {
  averageLogLoss, copyChances, DIALS, fitCost, fitDials, moveFeatures, NO_DIALS,
  playingChances, rebuildObservation, slopeAndCurvature, thinkAs, toExample,
} from "../web/js/copy.js";
import { Game, LIAR, probabilityBidTrue } from "../web/js/game.js";
import { describeChoice, wasCaughtBluffing } from "../web/js/record.js";

const readModel = (name) =>
  makeNetwork(JSON.parse(readFileSync(new URL(`../web/models/${name}.json`, import.meta.url), "utf8")));
const full = readModel("full");
const small = readModel("small");

// --- Helpers ------------------------------------------------------------------------------

// A small random number generator with a seed, so every run of the tests is the same.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function close(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ""} ${actual} is not ${expected}`);
}

const situation = (changes = {}) => ({ small: false, afterCaught: false, ...changes });
const seen = (myDice, opponentDiceCount) => ({ myDice, opponentDiceCount });
const bid = (quantity, face) => ({ quantity, face });
const dial = (key, value) => DIALS.map((name) => (name === key ? value : 0));

function checkFeatures(actual, expected) {
  DIALS.forEach((key, i) => close(actual[i], expected[key] ?? 0, 1e-12, key));
}

// Player 0 plays by the copy's own formula with the given dials, against the base AI.
// Returns every turn player 0 had: the live observation and the choice as it is saved.
function playTurns(dials, rounds, random, isSmall = false) {
  const network = isSmall ? small : full;
  const turns = [];
  let played = 0;
  while (played < rounds) {
    const game = isSmall ? Game.small({ random }) : new Game({ random });
    let afterCaught = false;
    while (game.winner === null && played < rounds) {
      const player = game.currentPlayer;
      const observation = game.observation(player);
      let { chances } = think(network, observation);
      const now = { small: isSmall, afterCaught };
      if (player === 0) chances = copyChances(chances, observation, dials, now);
      const move = chooseMove(chances, random);
      if (player === 0) turns.push({ observation, now, choice: describeChoice(observation, move, now) });
      const result = game.play(move);
      if (!result) continue;
      played += 1;
      afterCaught = wasCaughtBluffing(result, 0);
    }
  }
  return turns;
}

const examplesFrom = (turns) =>
  turns.map(({ choice }) => toExample(choice.small ? small : full, choice));

// --- Features -----------------------------------------------------------------------------

test("an honest bid only counts as honest", () => {
  // I hold two 3s, so "two 3s" is certainly true.
  checkFeatures(moveFeatures(seen([1, 3, 3, 5, 6], 5), bid(2, 3), situation()), { honest: 1 });
});

test("dials 1 and 2: a bluff, and how far it goes past the expected count", () => {
  // Two 3s and 5 hidden dice: expect 2 + 5/6. "Five 3s" needs three more: 3.5% likely.
  checkFeatures(moveFeatures(seen([1, 3, 3, 5, 6], 5), bid(5, 3), situation()),
    { bluffing: 1, lieSize: 5 - 2 - 5 / 6, honest: 1 });
  // Eight 6s is over 7 dice too many, but a lie counts as 3 at most.
  checkFeatures(moveFeatures({ myDice: [1, 1, 2, 3, 4], opponentDiceCount: 5 }, { quantity: 8, face: 6 },
    { small: false, afterCaught: false }), { bluffing: 1, lieSize: 3 });
  // No 4s and 3 hidden dice: expect half a 4. "Two 4s" is 1.5 past that.
  checkFeatures(moveFeatures(seen([1, 3, 3], 3), bid(2, 4), situation()),
    { bluffing: 1, lieSize: 1.5 });
});

test("a bluff has to be less likely than 50%", () => {
  // At least one 4 in four hidden dice: 1 - (5/6)^4 = 51.8%, so not a bluff.
  checkFeatures(moveFeatures(seen([1, 3, 3], 4), bid(1, 4), situation()), {});
  // In three hidden dice: 1 - (5/6)^3 = 42.1%, so it is a bluff.
  checkFeatures(moveFeatures(seen([1, 3, 3], 3), bid(1, 4), situation()),
    { bluffing: 1, lieSize: 0.5 });
});

test("no bid in this game is ever exactly 50% likely", () => {
  // So "exactly 50% is not a bluff" can't be shown with real dice. This proves it never matters.
  for (let hidden = 1; hidden <= 5; hidden++) {
    for (let needed = 0; needed <= 10; needed++) {
      assert.notEqual(needed === 0 ? 1 : probabilityBidTrue([], hidden, bid(needed, 1)), 0.5);
    }
  }
});

test("dial 3: only calling Liar! counts as suspicion", () => {
  const caught = situation({ afterCaught: true });
  checkFeatures(moveFeatures(seen([4], 5), LIAR, caught), { suspicion: 1 });
});

test("dial 4: pressure is a bluff with 2 or fewer dice, but never in a quick game", () => {
  const bluff = { bluffing: 1, lieSize: 2 - 2 / 6 };
  checkFeatures(moveFeatures(seen([1, 3], 2), bid(2, 4), situation()), { ...bluff, pressure: 1 });
  checkFeatures(moveFeatures(seen([1], 2), bid(2, 4), situation()), { ...bluff, pressure: 1 });
  checkFeatures(moveFeatures(seen([1, 3, 3], 2), bid(2, 4), situation()), bluff);
  checkFeatures(moveFeatures(seen([1, 3], 2), bid(2, 4), situation({ small: true })), bluff);
  checkFeatures(moveFeatures(seen([1, 3], 2), bid(1, 3), situation()), { honest: 1 });
});

test("dial 5: honest means I hold the face, even if the bid is a bluff", () => {
  assert.equal(moveFeatures(seen([2, 2, 5], 5), bid(1, 5), situation())[4], 1);
  assert.equal(moveFeatures(seen([2, 2, 5], 5), bid(8, 5), situation())[4], 1);
  assert.equal(moveFeatures(seen([2, 2, 5], 5), bid(1, 6), situation())[4], 0);
});

test("dial 6: only a bluff counts after being caught", () => {
  const caught = situation({ afterCaught: true });
  checkFeatures(moveFeatures(seen([1, 3, 3], 3), bid(2, 4), caught),
    { bluffing: 1, lieSize: 1.5, afterCaught: 1 });
  checkFeatures(moveFeatures(seen([1, 3, 3], 3), bid(1, 3), caught), { honest: 1 });
});

// --- The formula ----------------------------------------------------------------------------

test("with all dials at 0 the copy is 95% base AI and 5% even", () => {
  for (const { observation, now } of playTurns(NO_DIALS, 20, seeded(1))) {
    const base = think(full, observation).chances;
    const legal = new Set(observation.legalMoves.map(moveToNumber));
    copyChances(base, observation, NO_DIALS, now).forEach((chance, number) => {
      const expected = legal.has(number) ? 0.95 * base[number] + 0.05 / legal.size : 0;
      close(chance, expected, 1e-12);
    });
  }
});

test("turning a dial up makes its own moves more likely", () => {
  // Two dice left, just caught, and a bid to answer: every dial has moves it applies to.
  const game = new Game({ dicePerPlayer: 2, starter: 1, hands: [[2, 3], [4, 4]] });
  game.play(bid(1, 1));
  const observation = game.observation(0);
  const now = situation({ afterCaught: true });
  const base = think(full, observation).chances;
  DIALS.forEach((key, i) => {
    const averageFeature = (value) => {
      const chances = copyChances(base, observation, dial(key, value), now);
      close(chances.reduce((a, b) => a + b), 1, 1e-12);
      return observation.legalMoves.reduce((total, move) =>
        total + chances[moveToNumber(move)] * moveFeatures(observation, move, now)[i], 0);
    };
    assert.ok(averageFeature(1) > averageFeature(0), key);
    assert.ok(averageFeature(-1) < averageFeature(0), key);
  });
});

// --- Saved choices --------------------------------------------------------------------------

for (const isSmall of [false, true]) {
  test(`a saved choice gives back what the live game saw (${isSmall ? "quick" : "full"} games)`, () => {
    const network = isSmall ? small : full;
    const turns = playTurns(dial("bluffing", 1), 60, seeded(2), isSmall);
    for (const { observation, now, choice } of turns) {
      const saved = JSON.parse(JSON.stringify(choice)); // as localStorage would return it
      const rebuilt = rebuildObservation(saved);
      assert.deepEqual(encode(rebuilt), encode(observation));
      assert.deepEqual(rebuilt.legalMoves, observation.legalMoves);

      const dials = [0.5, -0.3, 0.8, 0.2, -0.4, 0.6];
      const live = copyChances(think(network, observation).chances, observation, dials, now);
      const move = saved.move === "liar" ? LIAR : bid(...saved.move);
      close(averageLogLoss([toExample(network, saved)], dials),
        -Math.log(live[moveToNumber(move)]), 1e-12);
    }
  });
}

test("a saved move that was not legal is refused", () => {
  const choice = { ...situation(), dice: [1], opponentDice: 1, bids: [["them", 2, 6]], move: [1, 1] };
  assert.throws(() => toExample(full, choice), /not legal/);
});

// --- The fit --------------------------------------------------------------------------------

test("the slope and curvature match small nudges of the cost", () => {
  const examples = examplesFrom(playTurns(dial("bluffing", 1), 30, seeded(3)));
  const dials = [0.7, -0.4, 0.3, -0.6, 0.5, 0.2];
  const { slope, curvature } = slopeAndCurvature(examples, dials);
  const nudge = 1e-5;
  dials.forEach((_, i) => {
    const [up, down] = [nudge, -nudge].map((by) => dials.map((d, j) => (j === i ? d + by : d)));
    close((fitCost(examples, up) - fitCost(examples, down)) / (2 * nudge), slope[i], 1e-4, DIALS[i]);
    const [upSlope, downSlope] = [up, down].map((d) => slopeAndCurvature(examples, d).slope);
    upSlope.forEach((value, j) =>
      close((value - downSlope[j]) / (2 * nudge), curvature[i][j], 1e-4, DIALS[i]));
  });
});

test("at the answer the slope is flat, and any other dials cost more", () => {
  const examples = examplesFrom(playTurns(dial("suspicion", 1), 30, seeded(4)));
  const { dials } = fitDials(examples);
  for (const slope of slopeAndCurvature(examples, dials).slope) close(slope, 0, 1e-6);
  const best = fitCost(examples, dials);
  const random = seeded(5);
  for (let i = 0; i < 200; i++) {
    const other = dials.map((value) => value + (random() - 0.5) * 2);
    assert.ok(fitCost(examples, other) > best);
  }
});

test("with lots of data the fit finds the dials that made it", () => {
  const real = [1, -0.5, 0.8, 0.7, 0.6, -0.9];
  const { dials, spread } = fitDials(examplesFrom(playTurns(real, 1000, seeded(6))));
  real.forEach((value, i) => {
    assert.ok(spread[i] < 0.4, `${DIALS[i]} spread ${spread[i]}`);
    close(dials[i], value, 3 * spread[i], DIALS[i]);
  });
});

test("with little data the penalty holds the dials near 0", () => {
  const real = dial("bluffing", 3);
  const turns = playTurns(real, 400, seeded(7));
  const [few, many] = [turns.slice(0, 2), turns].map((some) => fitDials(examplesFrom(some)));
  assert.ok(Math.abs(few.dials[0]) < 1, `${few.dials[0]}`);
  assert.ok(many.dials[0] > 2, `${many.dials[0]}`);
  assert.ok(few.spread[0] > many.spread[0]);
});

test("with no choices every dial is 0 and nothing is known", () => {
  assert.deepEqual(fitDials([]), { dials: [...NO_DIALS], spread: DIALS.map(() => 1) });
  assert.equal(averageLogLoss([], NO_DIALS), 0);
});

test("odd players never break the fit", () => {
  const turns = playTurns(NO_DIALS, 200, seeded(8));
  // Rewrites every choice with a fixed habit, however silly.
  const always = (pick) => examplesFrom(turns.map(({ choice, observation }) => {
    const move = pick(observation.legalMoves);
    return { choice: { ...choice, move: move === LIAR ? "liar" : [move.quantity, move.face] } };
  }));
  const highestBid = (moves) => moves.filter((move) => move !== LIAR).at(-1) ?? LIAR;
  const players = {
    "one choice": examplesFrom(turns.slice(0, 1)),
    "always the last move": always((moves) => moves.at(-1)),
    "always the lowest bid": always((moves) => moves[0]),
    "always the highest bid": always(highestBid),
    "hundreds of rounds": examplesFrom(turns),
  };
  for (const [name, examples] of Object.entries(players)) {
    const { dials, spread } = fitDials(examples);
    assert.ok(dials.every(Number.isFinite), name);
    assert.ok(spread.every((value) => value > 0 && value <= 1), name);
    for (const slope of slopeAndCurvature(examples, dials).slope) close(slope, 0, 1e-5, name);
    assert.ok(fitCost(examples, dials) <= fitCost(examples, NO_DIALS), name);
  }
});

test("30 rounds fit in well under 100 ms", () => {
  const turns = playTurns(dial("bluffing", 1), 30, seeded(9));
  // The fastest of ten, because other programs running at the same time can slow any one down.
  const times = Array.from({ length: 10 }, () => {
    const start = performance.now();
    fitDials(examplesFrom(turns));
    return performance.now() - start;
  });
  const time = Math.min(...times);
  assert.ok(time < 100, `${turns.length} choices took ${time} ms`);
});

// --- Playing ------------------------------------------------------------------------------

test("when playing, the copy never makes an absurd bid and always has a move", () => {
  for (const turn of playTurns(NO_DIALS, 40, seeded(4))) {
    const { observation } = turn;
    for (const dials of [[6, 6, -6, 6, -6, 6], [-6, -6, 6, -6, 6, -6], NO_DIALS]) {
      const chances = playingChances(think(full, observation).chances, observation, dials, situation());
      close(chances.reduce((a, b) => a + b), 1, 1e-9);
      chances.forEach((chance, number) => {
        if (chance === 0 || number === 60) return;
        const { quantity, face } = numberToMove(number);
        assert.ok(probabilityBidTrue(observation.myDice, observation.opponentDiceCount,
          { quantity, face }) >= 0.02);
      });
    }
  }
});

test("playing as somebody turns their dials, and playing as nobody is the plain AI", () => {
  const observation = new Game({ starter: 0, hands: [[1, 1, 2, 2, 3], [4, 4, 5, 5, 6]] }).observation(0);
  const plain = think(full, observation).chances;
  assert.deepEqual(thinkAs(null, full, observation, situation()).chances, plain);

  const isBluff = (number) => moveFeatures(observation, numberToMove(number), situation())[0] === 1;
  const bluffing = (dials, changes) => thinkAs(dials, full, observation, situation(changes)).chances
    .reduce((sum, chance, number) => sum + (chance > 0 && isBluff(number) ? chance : 0), 0);
  assert.ok(bluffing(dial("bluffing", 3)) > bluffing(NO_DIALS) + 0.2);
  assert.ok(bluffing(dial("bluffing", -3)) < bluffing(NO_DIALS));
  // Dial 6 only works in the round after being caught.
  assert.equal(bluffing(dial("afterCaught", 3)), bluffing(NO_DIALS));
  assert.ok(bluffing(dial("afterCaught", 3), { afterCaught: true }) > bluffing(NO_DIALS) + 0.2);
});

test("only bids under 2% are skipped when playing", () => {
  const observation = new Game({ starter: 0, hands: [[1, 1, 2, 2, 3], [4, 4, 5, 5, 6]] }).observation(0);
  const chances = playingChances(think(full, observation).chances, observation, NO_DIALS, situation());
  for (const move of observation.legalMoves) {
    const possible = probabilityBidTrue(observation.myDice, 5, move) >= 0.02;
    assert.equal(chances[moveToNumber(move)] > 0, possible, JSON.stringify(move));
  }
});
