// The profile must use real counts, and say nothing it isn't sure about.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeNetwork } from "../web/js/ai.js";
import { DIALS } from "../web/js/copy.js";
import { probabilityBidTrue } from "../web/js/game.js";
import { buildProfile } from "../web/js/profile.js";
import { NO_HABIT, PLAYERS, simulate } from "./fake-players.js";

const read = (name) =>
  makeNetwork(JSON.parse(readFileSync(new URL(`../web/models/${name}.json`, import.meta.url), "utf8")));
const networks = { small: read("small"), full: read("full") };
const player = (name) => PLAYERS.find((one) => one.name === name);
const profileOf = (who, seed) => {
  const { choices } = simulate(networks.full, who, seed);
  return { choices, ...buildProfile({ rounds: 30, choices }, networks) };
};

test("the bluffer's line has the real number of bluffs and bids", () => {
  const { choices, lines } = profileOf(player("Bluffs a lot"), 301);
  const bids = choices.filter(({ move }) => move !== "liar");
  const bluffs = bids.filter(({ dice, opponentDice, move: [quantity, face] }) =>
    probabilityBidTrue(dice, opponentDice, { quantity, face }) < 0.5);
  const line = lines.find(({ key }) => key === "bluffing");
  assert.ok(line.text.includes(`${bluffs.length} of your ${bids.length} bids`), line.text);
});

test("the caller's line has the real number of calls and chances", () => {
  const { choices, lines } = profileOf(player("Calls Liar a lot"), 302);
  const calls = choices.filter(({ move }) => move === "liar").length;
  const chances = choices.filter(({ bids }) => bids.length > 0).length;
  const line = lines.find(({ key }) => key === "suspicion");
  assert.ok(line.text.includes(`${calls} times in ${chances} chances`), line.text);
});

test("every habit's line can appear, and never with broken numbers", () => {
  const seen = new Set();
  for (const who of PLAYERS) {
    for (let seed = 310; seed < 316; seed++) {
      for (const { key, text, note, title } of profileOf(who, seed).lines) {
        seen.add(key);
        assert.doesNotMatch(`${title} ${text} ${note}`, /NaN|Infinity|undefined/);
      }
    }
  }
  assert.deepEqual([...seen].sort(), [...DIALS].sort());
});

test("a player with no habit is hardly ever told anything", () => {
  let told = 0;
  for (let seed = 400; seed < 440; seed++) told += profileOf(NO_HABIT, seed).lines.length > 0;
  assert.ok(told <= 5, `${told} of 40`); // 3 in 100 is usual, so more than 5 in 40 is very rare
});

test("it is rough before 30 rounds, and copes with no choices at all", () => {
  const empty = buildProfile({ rounds: 10, choices: [] }, networks);
  assert.equal(empty.rough, true);
  assert.deepEqual(empty.lines, []);
  assert.equal(profileOf(NO_HABIT, 1).rough, false);
});

// Work the counts out again here, from the saved choices alone.
const isBid = ({ move }) => move !== "liar";
const held = ({ dice, move }) => dice.filter((die) => die === move[1]).length;
const isBluff = (choice) => isBid(choice)
  && probabilityBidTrue(choice.dice, choice.opponentDice, { quantity: choice.move[0], face: choice.move[1] }) < 0.5;
const share = (choices, test) => `You ${Math.round(100 * choices.filter(test).length / choices.length)}%,`;

test("every line's numbers match the saved choices, and its words match its numbers", () => {
  let checked = 0;
  for (const who of PLAYERS) {
    for (let seed = 500; seed < 505; seed++) {
      const { choices, lines } = profileOf(who, seed);
      const bids = choices.filter(isBid);
      const bluffs = bids.filter(isBluff);
      const mine = {
        bluffing: share(bids, isBluff),
        suspicion: share(choices.filter((choice) => choice.bids.length > 0), (choice) => !isBid(choice)),
        honest: share(bids, held),
        pressure: share(bids.filter(({ dice }) => dice.length <= 2), isBluff),
        afterCaught: share(bids.filter(({ afterCaught }) => afterCaught), isBluff),
      };
      for (const { key, moved, note, text } of lines) {
        checked += 1;
        if (key === "lieSize") {
          const overshoot = bluffs.map((c) => c.move[0] - held(c) - c.opponentDice / 6);
          const average = overshoot.reduce((a, b) => a + b, 0) / overshoot.length;
          assert.ok(text.includes(`${average.toFixed(1)} dice`), text);
          continue;
        }
        assert.ok(note.startsWith(mine[key]), `${key}: ${note} but ${mine[key]}`);
        const [me, house] = note.match(/\d+/g).map(Number);
        assert.ok((me - house) * Math.sign(moved) >= 9, `${text} ${note}`); // 10, less rounding
      }
      const sizes = lines.map(({ moved }) => Math.abs(moved));
      assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a)); // clearest first
    }
  }
  assert.ok(checked > 50);
});

test("a habitual bluffer is called a liar and an honest player isn't", () => {
  const title = (name) => profileOf(player(name), 600).lines.find(({ key }) => key === "bluffing")?.title;
  assert.equal(title("Bluffs a lot"), "Born liar");
  assert.notEqual(title("Hardly ever bluffs"), "Born liar");
});
