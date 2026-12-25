// The AI, tested without Python.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { chooseMove, encode, loadNetwork, makeNetwork, moveToNumber, numberToMove, think } from "../web/js/ai.js";
import { Game, LIAR } from "../web/js/game.js";

const readModel = (name) =>
  JSON.parse(readFileSync(new URL(`../web/models/${name}.json`, import.meta.url), "utf8"));
const full = makeNetwork(readModel("full"));
const small = makeNetwork(readModel("small"));

test("move numbers go both ways", () => {
  assert.equal(moveToNumber({ quantity: 1, face: 1 }), 0);
  assert.equal(moveToNumber({ quantity: 10, face: 6 }), 59);
  assert.equal(moveToNumber(LIAR), 60);
  for (let number = 0; number <= 60; number++) assert.equal(moveToNumber(numberToMove(number)), number);
});

test("the AI plays whole games without an illegal move", () => {
  for (let i = 0; i < 200; i++) {
    const isSmall = i % 2 === 0;
    const game = isSmall ? Game.small() : new Game();
    while (game.winner === null) {
      const observation = game.observation(game.currentPlayer);
      const { chances, doubt } = think(isSmall ? small : full, observation);
      const legal = new Set(observation.legalMoves.map(moveToNumber));
      assert.equal(chances.length, 61);
      chances.forEach((chance, number) => {
        assert.ok(legal.has(number) ? chance >= 0 && chance <= 1 : chance === 0);
      });
      assert.ok(Math.abs(chances.reduce((a, b) => a + b) - 1) < 1e-9);
      assert.ok(doubt >= 0 && doubt <= 1);
      game.play(chooseMove(chances)); // throws if illegal
    }
  }
});

test("thinking uses only what the observation holds, and doesn't change it", () => {
  const observation = new Game({ starter: 0 }).observation(0);
  const before = structuredClone(observation);
  assert.deepEqual(think(full, observation), think(full, before));
  assert.deepEqual(observation, before);
  assert.equal(encode(observation).length, 44);
});

test("huge scores don't break the chances", () => {
  // Plain exp(1000) is Infinity, which would turn every chance into NaN.
  const json = readModel("full");
  json.layers.policy.biases = json.layers.policy.biases.map((_, i) => (i === 7 ? 5000 : i * 10 - 3000));
  const { chances } = think(makeNetwork(json), new Game({ starter: 0 }).observation(0));
  assert.ok(chances.every(Number.isFinite));
  assert.ok(chances[7] > 0.999);
});

test("chooseMove draws each move as often as its chance says", () => {
  const chances = new Array(61).fill(0);
  chances[3] = 0.6;
  chances[20] = 0.3;
  chances[60] = 0.1;
  const draws = 100000;
  const counts = new Array(61).fill(0);
  for (let i = 0; i < draws; i++) counts[moveToNumber(chooseMove(chances))] += 1;
  counts.forEach((count, number) => {
    const chance = chances[number];
    if (chance === 0) assert.equal(count, 0);
    else assert.ok(Math.abs(count - draws * chance) < 6 * Math.sqrt(draws * chance * (1 - chance)));
  });
});

test("chooseMove never picks an illegal move, even at the edges", () => {
  const chances = new Array(61).fill(0);
  chances[5] = 0.1;
  chances[9] = 0.2;
  chances[30] = 0.7;
  assert.equal(moveToNumber(chooseMove(chances, () => 0)), 5);
  assert.equal(moveToNumber(chooseMove(chances, () => 1 - 2 ** -53)), 30);
  assert.throws(() => chooseMove(new Array(61).fill(0)));
});

test("loadNetwork reads a file, and says so if it can't", async (t) => {
  const url = `data:application/json,${encodeURIComponent(JSON.stringify(readModel("small")))}`;
  assert.deepEqual(await loadNetwork(url), small);
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 404 }));
  await assert.rejects(loadNetwork("missing.json"), /404/);
});

test("a damaged network file is refused", () => {
  const short = readModel("full");
  short.layers.layer1.weights.pop();
  assert.throws(() => makeNetwork(short), /wrong number of weights/);
  const swapped = readModel("full");
  swapped.layers.policy = swapped.layers.doubt;
  assert.throws(() => makeNetwork(swapped), /fit together/);
});

test("thinking is fast", (t) => {
  const observation = new Game({ starter: 0 }).observation(0);
  const times = [];
  for (let i = 0; i < 1000; i++) {
    const start = performance.now();
    think(full, observation);
    times.push(performance.now() - start);
  }
  const first = times[0];
  times.sort((a, b) => a - b);
  t.diagnostic(`think(): first ${first.toFixed(2)} ms, middle ${times[500].toFixed(3)} ms, 99th of 100 ${times[990].toFixed(3)} ms`);
  assert.ok(times[500] < 20);
});
