// Checks what the browser remembers about my moves. Dial 6 depends on all of this.

import assert from "node:assert/strict";
import test from "node:test";
import { Game, LIAR } from "../web/js/game.js";
import { describeChoice, wasCaughtBluffing } from "../web/js/record.js";

const HANDS = [[1, 1, 2, 2, 3], [4, 4, 5, 5, 6]];
const play = (starter, ...moves) => {
  const game = new Game({ starter, hands: HANDS });
  return moves.map((move) => game.play(move)).at(-1);
};

test("a called false bid that was unlikely from my own dice is a caught bluff", () => {
  const result = play(0, { quantity: 4, face: 6 }, LIAR); // I hold no 6s
  assert.equal(wasCaughtBluffing(result, 0), true);
  assert.equal(wasCaughtBluffing(result, 1), false); // the caller wasn't caught at anything
});

test("the House's caught bluff is the House's, not mine", () => {
  const result = play(1, { quantity: 4, face: 1 }, LIAR);
  assert.equal(wasCaughtBluffing(result, 0), false);
  assert.equal(wasCaughtBluffing(result, 1), true);
});

test("a true bid, or a likely one that failed, is not a caught bluff", () => {
  assert.equal(wasCaughtBluffing(play(0, { quantity: 2, face: 1 }, LIAR), 0), false);
  // Three 1s holding two: 60% likely, but the House had none.
  assert.equal(wasCaughtBluffing(play(0, { quantity: 3, face: 1 }, LIAR), 0), false);
});

test("a choice is saved from my side, with what I could see", () => {
  const game = new Game({ starter: 0, hands: HANDS });
  game.play({ quantity: 1, face: 2 });
  game.play({ quantity: 2, face: 5 });
  assert.deepEqual(
    describeChoice(game.observation(0), LIAR, { small: false, afterCaught: true }),
    {
      small: false, dice: [1, 1, 2, 2, 3], opponentDice: 5,
      bids: [["me", 1, 2], ["them", 2, 5]], move: "liar", afterCaught: true,
    });
});
