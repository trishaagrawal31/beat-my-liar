// The rules, tested without Python.

import assert from "node:assert/strict";
import { test } from "node:test";

import { moveToNumber, numberToMove } from "../web/js/ai.js";
import { Game, IllegalMove, LIAR, probabilityBidTrue } from "../web/js/game.js";

const bid = (quantity, face) => ({ quantity, face });

// Everything about a game that can be seen from outside.
const snapshot = (game) => structuredClone({
  diceCounts: game.diceCounts, hands: game.hands, currentPlayer: game.currentPlayer,
  currentBid: game.currentBid, bids: game.bids, history: game.history, winner: game.winner,
  oneRound: game.oneRound, legalMoves: game.legalMoves(),
  observations: [game.observation(0), game.observation(1)],
});

function assertRefused(game, move) {
  const before = snapshot(game);
  assert.throws(() => game.play(move), IllegalMove);
  assert.deepEqual(snapshot(game), before);
}

test("malformed moves throw and change nothing", () => {
  const malformed = [
    undefined, null, "", "Liar", "LIAR", "3 4", 3, NaN, true, [], [2, 3], {}, () => {}, Symbol("liar"),
    { quantity: 2 }, { face: 3 }, bid("2", 3), bid(2, "3"), bid(2.5, 3), bid(2, 3.5), bid(NaN, 3),
    bid(Infinity, 3), bid(2, null), bid(true, 3), bid(2n, 3), bid([2], 3),
    bid(0, 3), bid(-1, 3), bid(11, 1), bid(2, 0), bid(2, 7), bid(2, -1),
  ];
  const opening = new Game();
  const raising = new Game();
  raising.play(bid(1, 1));
  for (const game of [opening, raising]) {
    for (const move of malformed) assertRefused(game, move);
  }
});

test("play accepts exactly the legal moves, all through 40 games", () => {
  for (let i = 0; i < 40; i++) {
    const game = i % 4 === 0 ? Game.small() : new Game();
    while (game.winner === null) {
      const legal = game.legalMoves();
      const legalNumbers = new Set(legal.map(moveToNumber));
      const before = snapshot(game);
      for (let number = 0; number <= 60; number++) {
        if (!legalNumbers.has(number)) assert.throws(() => game.play(numberToMove(number)), IllegalMove);
      }
      assert.deepEqual(snapshot(game), before);
      game.play(legal[Math.floor(Math.random() * legal.length)]); // throws if refused
    }
    for (const move of [LIAR, bid(1, 1), bid(10, 6)]) assertRefused(game, move);
  }
});

test("a call costs the right player a die, and the loser starts", () => {
  const hands = [[3, 3, 1, 2, 5], [3, 4, 4, 6, 6]];
  const trueBid = new Game({ starter: 0, hands });
  trueBid.play(bid(3, 3));
  const lost = trueBid.play(LIAR);
  assert.equal(lost.actualCount, 3);
  assert.equal(lost.bidWasTrue, true);
  assert.equal(lost.loser, 1);
  assert.deepEqual(lost.hands, hands);
  assert.deepEqual(trueBid.diceCounts, [5, 4]);
  assert.equal(trueBid.currentPlayer, 1);
  assert.equal(trueBid.currentBid, null);

  const falseBid = new Game({ starter: 0, hands });
  falseBid.play(bid(4, 3));
  assert.equal(falseBid.play(LIAR).loser, 0);
  assert.deepEqual(falseBid.diceCounts, [4, 5]);
  assert.equal(falseBid.currentPlayer, 0);
});

test("small mode is 2 dice each and one round", () => {
  const game = Game.small({ starter: 1, hands: [[1, 1], [2, 2]] });
  assert.deepEqual(game.diceCounts, [2, 2]);
  assert.equal(game.oneRound, true);
  assertRefused(game, bid(5, 1));
  game.play(bid(4, 1));
  game.play(LIAR);
  assert.equal(game.winner, 0);
  assert.deepEqual(game.legalMoves(), []);
});

test("bad setups are refused", () => {
  const setups = [
    { dicePerPlayer: 0 }, { dicePerPlayer: 2.5 }, { dicePerPlayer: "5" }, { starter: 2 }, { starter: "0" },
    { hands: [[1, 2, 3, 4, 5]] }, { hands: [[1], [2]] }, { hands: "ab" },
    { hands: [[1, 2, 3, 4, 7], [1, 2, 3, 4, 5]] }, { hands: [new Array(5), [1, 2, 3, 4, 5]] },
  ];
  for (const setup of setups) assert.throws(() => new Game(setup), RangeError);
});

test("an observation has no trace of the opponent's dice", () => {
  // Two games that differ only in the opponent's hand must look the same.
  const mine = [1, 2, 3, 4, 5];
  const views = [[6, 6, 6, 6, 6], [1, 1, 2, 2, 3]].map((theirs) => {
    const game = new Game({ starter: 0, hands: [mine, theirs] });
    game.play(bid(2, 6));
    game.play(bid(3, 1));
    return game.observation(0);
  });
  assert.deepEqual(views[0], views[1]);
  assert.deepEqual(Object.keys(views[0]).sort(), [
    "bids", "currentBid", "history", "legalMoves", "myDice", "opponentDiceCount", "player",
  ]);
  assert.deepEqual(views[0].myDice, mine);
  assert.equal(views[0].opponentDiceCount, 5);
});

test("only the player to move is given legal moves", () => {
  const game = new Game({ starter: 0 });
  assert.equal(game.observation(0).legalMoves.length, 60);
  assert.deepEqual(game.observation(1).legalMoves, []);
  assert.throws(() => game.observation(2), RangeError);
});

test("changing what the game hands out doesn't change the game", () => {
  // Overwrite every value and empty every list, however deep.
  const wreck = (value) => {
    if (value === null || typeof value !== "object") return;
    for (const key of Object.keys(value)) {
      wreck(value[key]);
      value[key] = "wrecked";
    }
    if (Array.isArray(value)) value.length = 0;
  };
  const hands = [[1, 2, 3, 4, 5], [6, 6, 6, 6, 6]];
  const game = new Game({ starter: 0, hands });
  const myBid = bid(2, 6);
  game.play(myBid);
  const result = game.play(LIAR);
  game.play(bid(1, 2));

  const before = snapshot(game);
  [hands, myBid, result, game.diceCounts, game.hands, game.currentBid, game.bids, game.history,
    game.legalMoves(), game.observation(0), game.observation(1)].forEach(wreck);
  assert.deepEqual(snapshot(game), before);
});

test("dice are fair and the starter is random", () => {
  // 100,000 real dice. Each count should land within 6 standard deviations of the
  // average, which a fair die misses about once in 100 million runs.
  const faces = [0, 0, 0, 0, 0, 0];
  const starters = [0, 0];
  const games = 10000;
  for (let i = 0; i < games; i++) {
    const game = new Game();
    starters[game.currentPlayer] += 1;
    for (const die of game.hands.flat()) faces[die - 1] += 1;
  }
  const dice = games * 10;
  assert.equal(faces.reduce((a, b) => a + b), dice);
  for (const count of faces) {
    assert.ok(Math.abs(count - dice / 6) < 6 * Math.sqrt(dice * (1 / 6) * (5 / 6)), `${faces}`);
  }
  assert.ok(Math.abs(starters[0] - games / 2) < 6 * Math.sqrt(games / 4), `${starters}`);
});

test("probabilityBidTrue on chances worked out by hand", () => {
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12);
  near(probabilityBidTrue([3, 3], 2, bid(2, 3)), 1); // I hold both already
  near(probabilityBidTrue([1, 2], 1, bid(1, 6)), 1 / 6);
  near(probabilityBidTrue([1, 2], 2, bid(1, 6)), 11 / 36);
  near(probabilityBidTrue([6, 2], 2, bid(3, 6)), 1 / 36);
  near(probabilityBidTrue([1, 2], 2, bid(3, 6)), 0); // they only have 2 dice
});
