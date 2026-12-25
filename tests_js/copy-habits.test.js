// Does the copy notice the right habit after 30 rounds? The players and the pass rule are
// in fake-players.js. Run `node tests_js/measure-habits.js` to see every number.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { makeNetwork } from "../web/js/ai.js";
import { probabilityBidTrue } from "../web/js/game.js";
import { load } from "../web/js/storage.js";
import {
  chanceOfAtLeast, HABIT_STRENGTH, habitRate, isBluff, NO_HABIT, noticed, OFFICIAL_SEED, PLAYERS,
  ROUNDS, simulate,
} from "./fake-players.js";

const network = makeNetwork(
  JSON.parse(readFileSync(new URL("../web/models/full.json", import.meta.url), "utf8")));
const EVERYONE = [...PLAYERS, NO_HABIT];

// Loaded inside the test, so the checks on the fake players don't depend on the copy.
test("OFFICIAL: the right dial moves most for at least 9 of the 10 players", async () => {
  const { DIALS, fitDials, movedBy, toExample } = await import("../web/js/copy.js");
  const missed = PLAYERS.filter((player) => {
    const { choices } = simulate(network, player, OFFICIAL_SEED);
    const fit = fitDials(choices.map((choice) => toExample(network, choice)));
    return !noticed(player, movedBy(fit), DIALS);
  });
  const passed = PLAYERS.length - missed.length;
  assert.ok(passed >= 9, `${passed} of 10. Missed: ${missed.map(({ name }) => name).join(", ")}`);
});

test("the ten players cover all six dials", () => {
  assert.equal(PLAYERS.length, 10);
  assert.equal(new Set(PLAYERS.map(({ dial }) => dial)).size, 6);
  assert.equal(new Set(PLAYERS.map(({ dial, sign }) => `${dial} ${sign}`)).size, 10);
});

test("the pass rule needs the biggest dial and the right sign", () => {
  const names = ["bluffing", "lieSize", "suspicion", "pressure", "honest", "afterCaught"];
  const honestPlayer = PLAYERS[1]; // expects bluffing to go down
  assert.ok(noticed(honestPlayer, [-2, 1, 0, 0, 0, 1.9], names));
  assert.ok(!noticed(honestPlayer, [2, 1, 0, 0, 0, 1.9], names)); // wrong direction
  assert.ok(!noticed(honestPlayer, [-2, 1, 0, 0, 0, 2.1], names)); // another moved more
});

test("the fake players' own bluff maths agrees with the game's", () => {
  for (let dice = 1; dice <= 5; dice++) {
    for (let quantity = 1; quantity <= 10; quantity++) {
      const chance = probabilityBidTrue([3, 3, 5], dice, { quantity, face: 3 });
      assert.ok(Math.abs(chanceOfAtLeast(quantity - 2, dice) - chance) < 1e-12);
    }
  }
});

test("everyone plays exactly 30 finished rounds, repeatably, with choices the browser accepts", () => {
  for (const player of EVERYONE) {
    const { choices, games } = simulate(network, player, 1); // an illegal move would throw
    assert.equal(games.flatMap((game) => game.history).length, ROUNDS);
    assert.ok(games.slice(0, -1).every((game) => game.winner !== null));
    assert.deepEqual(simulate(network, player, 1).choices, choices);

    // The browser's own checks on saved data: legal moves, whose turn it was, dice counts.
    const saved = { version: 1, rounds: ROUNDS, choices };
    globalThis.localStorage = { getItem: () => JSON.stringify(saved) };
    assert.deepEqual(load(), saved);
  }
});

test("choices match the finished games, including who had just been caught bluffing", () => {
  let caughtRounds = 0;
  for (const player of EVERYONE) {
    const { choices, games } = simulate(network, player, 2);
    let round = 0;
    for (const { history } of games) {
      history.forEach((result, index) => {
        round += 1;
        const mine = choices.filter((choice) => choice.round === round);

        // Work the moves out again from the round's final record.
        const moves = result.bids.filter((bid) => bid.player === 0)
          .map(({ bid }) => [bid.quantity, bid.face]);
        if (result.caller === 0) moves.push("liar");
        assert.deepEqual(mine.map(({ move }) => move), moves);

        const last = history[index - 1]; // undefined in the first round of a game
        const caught = last !== undefined && last.bidder === 0 && !last.bidWasTrue
          && probabilityBidTrue(last.hands[0], last.hands[1].length, last.bid) < 0.5;
        if (caught) caughtRounds += 1;
        for (const choice of mine) {
          assert.equal(choice.afterCaught, caught);
          assert.deepEqual(choice.dice, [...result.hands[0]].sort());
          assert.equal(choice.opponentDice, result.hands[1].length);
        }
      });
    }
  }
  assert.ok(caughtRounds > 0); // otherwise this test would have checked nothing
});

test("each habit shows up as often as its rule says, compared with the base AI", () => {
  for (const player of PLAYERS) {
    // 20 simulations, so that luck averages out.
    const decisions = [];
    for (let seed = 1; seed <= 20; seed++) decisions.push(...simulate(network, player, seed).decisions);
    const { spots, made, expected } = habitRate(player, decisions);
    const base = expected / spots;
    const actual = made / spots;
    const target = (1 - HABIT_STRENGTH) * base + (player.rule === "favours" ? HABIT_STRENGTH : 0);
    // Four standard errors: a correct player would stray further about once in 16,000 tries.
    const luck = 4 * Math.sqrt((target * (1 - target)) / spots);
    assert.ok(Math.abs(actual - target) < luck,
      `${player.name}: ${actual.toFixed(3)}, expected ${target.toFixed(3)}, base AI ${base.toFixed(3)}`);
    assert.ok(player.rule === "favours" ? actual > base : actual < base, player.name);
  }
});

test("the player with no habit bluffs about as often as the base AI", () => {
  const decisions = [];
  for (let seed = 1; seed <= 20; seed++) decisions.push(...simulate(network, NO_HABIT, seed).decisions);
  const { spots, made, expected } = habitRate({ rule: "favours", kind: isBluff }, decisions);
  assert.ok(Math.abs(made - expected) / spots < 4 * Math.sqrt(0.25 / spots));
});
