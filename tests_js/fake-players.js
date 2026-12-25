// Ten fake players with one strong habit each, and a simulator that lets them play the
// base AI. They exist to answer one question: does the copy notice the right habit?
//
// THE DESIGN. Frozen before the dials were fitted to any of these players.
//
// Each player is the base AI plus one behaviour rule. There are only two kinds of rule:
//   favours: 80% of the time, if a move of my kind is available, choose among those.
//   avoids:  80% of the time, leave out moves of my kind, if anything else is available.
// The rest of the time the player does what the base AI would do. "Choose among those"
// means in the base AI's own proportions, so nothing else about the play is changed on
// purpose. Every player has the same strength, 80%: strong, but not a machine. One shared
// number also means no player can be tuned on its own to make the results look better.
//
// Why these ten: bluffing, size of lie, suspicion and honest numbers can each be done too
// much or too little, which makes eight. Pressure and being caught come up in only a few
// rounds, so doing *less* then would leave almost no trace in 30 rounds. Those two dials
// get one player each, who bluffs more.
//
// The rules never mention the dial formula, and the bluff maths below is separate from
// copy.js. Otherwise the test would only show that the formula agrees with itself.

import { chooseMove, moveToNumber, numberToMove, think } from "../web/js/ai.js";
import { Game, LIAR } from "../web/js/game.js";

export const HABIT_STRENGTH = 0.8;
export const ROUNDS = 30;
export const OFFICIAL_SEED = 2027; // fixed in advance (2026 was the first version's, see docs/COPY.md)
const BIG_LIE = 2; // a lie is big if it is 2 or more dice past the expected count

const ME = 0; // the fake player's seat; the base AI has the other one

// --- What a move means to the player holding the dice ----------------------------------
// `seen` is the game observation, plus `afterCaught`.

const holding = (seen, face) => seen.myDice.filter((die) => die === face).length;

// The chance that at least `needed` of `dice` hidden dice show one given face. Look at one
// die: it shows the face 1 time in 6, and then one fewer is needed from the others.
export function chanceOfAtLeast(needed, dice) {
  if (needed <= 0) return 1;
  if (needed > dice) return 0;
  return (chanceOfAtLeast(needed - 1, dice - 1) + 5 * chanceOfAtLeast(needed, dice - 1)) / 6;
}

export function isBluff(move, seen) {
  if (move === LIAR) return false;
  return chanceOfAtLeast(move.quantity - holding(seen, move.face), seen.opponentDiceCount) < 0.5;
}

function isBigLie(move, seen) {
  if (!isBluff(move, seen)) return false;
  const expected = holding(seen, move.face) + seen.opponentDiceCount / 6;
  return move.quantity - expected >= BIG_LIE;
}

const isCall = (move) => move === LIAR;
const isOwnFace = (move, seen) => move !== LIAR && holding(seen, move.face) > 0;
const isCorneredBluff = (move, seen) => seen.myDice.length <= 2 && isBluff(move, seen);
const isBluffAfterCaught = (move, seen) => seen.afterCaught && isBluff(move, seen);

// --- The players -----------------------------------------------------------------------
// `dial` and `sign` say which dial should move most, and which way.

export const PLAYERS = [
  { name: "Bluffs a lot", rule: "favours", kind: isBluff, dial: "bluffing", sign: 1 },
  { name: "Hardly ever bluffs", rule: "avoids", kind: isBluff, dial: "bluffing", sign: -1 },
  { name: "Tells huge lies", rule: "favours", kind: isBigLie, dial: "lieSize", sign: 1 },
  { name: "Only tells small lies", rule: "avoids", kind: isBigLie, dial: "lieSize", sign: -1 },
  { name: "Calls Liar a lot", rule: "favours", kind: isCall, dial: "suspicion", sign: 1 },
  { name: "Hardly ever calls Liar", rule: "avoids", kind: isCall, dial: "suspicion", sign: -1 },
  { name: "Bluffs when cornered", rule: "favours", kind: isCorneredBluff, dial: "pressure", sign: 1 },
  { name: "Loves its own faces", rule: "favours", kind: isOwnFace, dial: "honest", sign: 1 },
  { name: "Avoids its own faces", rule: "avoids", kind: isOwnFace, dial: "honest", sign: -1 },
  { name: "Bluffs after being caught", rule: "favours", kind: isBluffAfterCaught, dial: "afterCaught", sign: 1 },
];

// The control: plays exactly like the base AI, so every dial should stay near 0.
export const NO_HABIT = { name: "No habit (base AI)", rule: null };

// The moves this player's rule wants to choose from.
function wanted(player, move, seen) {
  return player.kind(move, seen) === (player.rule === "favours");
}

// Can the habit show here? Only if there are both moves the rule wants and moves it doesn't.
export function habitCanShow(player, seen) {
  const wants = seen.legalMoves.map((move) => wanted(player, move, seen));
  return wants.includes(true) && wants.includes(false);
}

export function choose(player, chances, seen, random) {
  if (player.rule && random() < HABIT_STRENGTH) {
    const kept = chances.map((chance, number) =>
      (chance > 0 && wanted(player, numberToMove(number), seen) ? chance : 0));
    if (kept.some((chance) => chance > 0)) return chooseMove(kept, random);
  }
  return chooseMove(chances, random);
}

// --- Playing ---------------------------------------------------------------------------

// Random numbers that can be repeated: the same seed gives the same games (mulberry32).
export function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// Each player gets its own dice and luck, even with the same seed.
export function simulate(network, player, seed) {
  const seat = PLAYERS.indexOf(player) + 1; // 0 for the control
  return playRounds(network, player, seededRandom(seed * 100 + seat));
}

// Play 5-dice games in a row until exactly 30 rounds are finished. Returns
//   choices: what the browser would have saved (docs/WEB.md)
//   decisions: the same choices with everything the player saw, and the base AI's chances
//   games: the games played, so the tests can check the records against them
export function playRounds(network, player, random, rounds = ROUNDS) {
  const choices = [];
  const decisions = [];
  const games = [];
  let game = null;
  let afterCaught = false;

  for (let round = 1; round <= rounds; round++) {
    if (game === null || game.winner !== null) {
      game = new Game({ random });
      games.push(game);
      afterCaught = false; // being caught doesn't carry over to a new game
    }
    let result = null;
    while (result === null) {
      const seat = game.currentPlayer;
      const observation = game.observation(seat);
      const { chances } = think(network, observation);
      let move;
      if (seat === ME) {
        const seen = { ...observation, afterCaught };
        move = choose(player, chances, seen, random);
        choices.push(describeChoice(round, seen, move));
        decisions.push({ round, seen, chances, move });
      } else {
        move = chooseMove(chances, random);
      }
      result = game.play(move); // throws if the move is illegal
    }
    afterCaught = wasCaughtBluffing(result);
  }
  return { choices, decisions, games };
}

function describeChoice(round, seen, move) {
  return {
    round,
    small: false,
    dice: [...seen.myDice].sort((a, b) => a - b),
    opponentDice: seen.opponentDiceCount,
    bids: seen.bids.map(({ player, bid }) => [player === ME ? "me" : "them", bid.quantity, bid.face]),
    move: move === LIAR ? "liar" : [move.quantity, move.face],
    afterCaught: seen.afterCaught,
  };
}

function wasCaughtBluffing({ bidder, bid, bidWasTrue, hands }) {
  if (bidder !== ME || bidWasTrue) return false;
  return isBluff(bid, { myDice: hands[ME], opponentDiceCount: hands[1 - ME].length });
}

// --- Did the copy notice? --------------------------------------------------------------

// How often the player made a move of its kind when the habit could show, and how often
// the base AI would have made one in the very same spots.
export function habitRate(player, decisions) {
  const spots = decisions.filter(({ seen }) => habitCanShow(player, seen));
  let made = 0;
  let expected = 0;
  for (const { seen, chances, move } of spots) {
    if (player.kind(move, seen)) made += 1;
    for (const legal of seen.legalMoves) {
      if (player.kind(legal, seen)) expected += chances[moveToNumber(legal)];
    }
  }
  return { spots: spots.length, made, expected };
}

// Which dial moved most? Returns its place in the list.
export function biggestDial(dials) {
  const sizes = dials.map(Math.abs);
  return sizes.indexOf(Math.max(...sizes));
}

// The pass rule: the right dial moved most, and in the right direction.
// `dials` holds how far each dial moved, `names` the dial keys in the same order.
export function noticed(player, dials, names) {
  const place = biggestDial(dials);
  return names[place] === player.dial && Math.sign(dials[place]) === player.sign;
}
