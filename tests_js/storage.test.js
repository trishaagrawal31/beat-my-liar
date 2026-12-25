// Checks that saved choices survive, and that broken or impossible data counts as empty.

import test from "node:test";
import assert from "node:assert/strict";
import { clear, load, saveRound } from "../web/js/storage.js";

const KEY = "beat-my-liar";
const EMPTY = { version: 1, rounds: 0, choices: [] };
const CHOICE = {
  small: false, dice: [1, 3, 3, 5, 6], opponentDice: 4,
  bids: [["them", 2, 3]], move: [3, 3], afterCaught: false,
};

function useStorage(overrides = {}) {
  const saved = new Map();
  globalThis.localStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
    removeItem: (key) => saved.delete(key),
    ...overrides,
  };
  clear();
  return saved;
}

test("rounds are numbered and saved, even when I made no choice in one", () => {
  useStorage();
  saveRound([CHOICE]);
  saveRound([]);
  saveRound([{ ...CHOICE, move: "liar" }]);
  assert.equal(load().rounds, 3);
  assert.deepEqual(load().choices.map((choice) => choice.round), [1, 3]);
  clear();
  assert.deepEqual(load(), EMPTY);
});

test("broken data loads as empty, and impossible choices are dropped", () => {
  const saved = useStorage();
  const withChoice = (change) =>
    JSON.stringify({ version: 1, rounds: 1, choices: [{ round: 1, ...CHOICE, ...change }] });
  saved.set(KEY, withChoice({}));
  assert.equal(load().choices.length, 1);

  const bad = [
    "not json", "null", "[]", "{}", '{"version":2,"rounds":0,"choices":[]}',
    '{"version":1,"rounds":-1,"choices":[]}',
    withChoice({ round: 2 }), withChoice({ dice: [] }), withChoice({ dice: [1, 7] }),
    withChoice({ opponentDice: 6 }), withChoice({ small: true }), withChoice({ move: [2, 3] }),
    withChoice({ move: [10, 3] }), withChoice({ move: "liar", bids: [] }),
    withChoice({ bids: [["me", 2, 3]] }), withChoice({ bids: [["them", 2, 3], ["me", 1, 1]] }),
    withChoice({ afterCaught: "no" }),
  ];
  for (const text of bad) {
    saved.set(KEY, text);
    assert.deepEqual(load().choices, [], text);
  }
  // One bad choice must not take the good ones with it.
  saved.set(KEY, JSON.stringify({
    version: 1, rounds: 2, choices: [{ round: 1, ...CHOICE }, { round: 2, ...CHOICE, dice: [9] }],
  }));
  assert.equal(load().choices.length, 1);
  assert.equal(load().rounds, 2);
});

test("the game still counts rounds when the browser blocks storage", () => {
  const blocked = () => { throw new Error("blocked"); };
  useStorage({ getItem: blocked, setItem: blocked, removeItem: blocked });
  saveRound([CHOICE]);
  saveRound([CHOICE]);
  assert.equal(load().rounds, 2);
  clear();
  assert.deepEqual(load(), EMPTY);
});
