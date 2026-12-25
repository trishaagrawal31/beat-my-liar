// The copy: the same AI, with six dials that lean its choices towards mine.
// The idea and the formula are explained in docs/COPY.md.

import { LIAR, probabilityBidTrue } from "./game.js";
import { moveToNumber, numberToMove, think } from "./ai.js";

// The six dials. Every list of dials, spreads or features is in this order.
export const DIALS = ["bluffing", "lieSize", "suspicion", "pressure", "honest", "afterCaught"];
export const NO_DIALS = Object.freeze(DIALS.map(() => 0)); // plays exactly like the base AI

const UNIFORM_SHARE = 0.05; // how much of the base chances is spread evenly over legal moves
const LARGEST_LIE = 3; // beyond this a lie is just "absurd", and more dice mean nothing new
const ABSURD = 0.02; // the copy never makes a bid less likely to be true than this
const L2 = 1; // how hard the penalty pulls every dial towards 0

// --- Describing moves -----------------------------------------------------------------

// What each dial looks at: six numbers that describe one move.
export function moveFeatures(observation, move, { small, afterCaught }) {
  if (move === LIAR) return [0, 0, 1, 0, 0, 0];

  const { myDice, opponentDiceCount } = observation;
  const held = myDice.filter((die) => die === move.face).length;
  const expected = held + opponentDiceCount / 6; // each hidden die shows this face 1 time in 6
  const isBluff = probabilityBidTrue(myDice, opponentDiceCount, move) < 0.5;
  // Quick games start at 2 dice, so there this would only repeat the bluffing dial.
  const underPressure = !small && myDice.length <= 2;

  return [
    isBluff ? 1 : 0,
    isBluff ? Math.min(move.quantity - expected, LARGEST_LIE) : 0,
    0,
    isBluff && underPressure ? 1 : 0,
    held > 0 ? 1 : 0,
    isBluff && afterCaught ? 1 : 0,
  ];
}

// Everything the formula needs about one turn, with one entry per legal move.
function describeTurn(baseChances, observation, situation) {
  const moves = observation.legalMoves;
  const evenShare = UNIFORM_SHARE / moves.length;
  return {
    moves,
    // The even share keeps every chance above 0, because log(0) is minus infinity.
    logBase: moves.map((move) =>
      Math.log((1 - UNIFORM_SHARE) * baseChances[moveToNumber(move)] + evenShare)),
    features: moves.map((move) => moveFeatures(observation, move, situation)),
  };
}

// --- The formula ------------------------------------------------------------------------

// score = log(base chance) + sum(dial x feature), then softmax turns scores into chances.
// Returns the log of each chance too, which stays accurate when a chance is tiny.
function applyDials({ logBase, features }, dials) {
  const scores = logBase.map((log, i) => log + dot(dials, features[i]));
  // Taking away the highest score keeps exp() from overflowing and changes nothing else.
  const highest = Math.max(...scores);
  const total = sum(scores.map((score) => Math.exp(score - highest)));
  const logChances = scores.map((score) => score - highest - Math.log(total));
  return { logChances, chances: logChances.map(Math.exp) };
}

// The copy's chance of each of the 61 numbered moves (0 for illegal ones), as think() gives.
export function copyChances(baseChances, observation, dials, situation) {
  const turn = describeTurn(baseChances, observation, situation);
  const { chances } = applyDials(turn, dials);
  const all = baseChances.map(() => 0);
  turn.moves.forEach((move, i) => { all[moveToNumber(move)] = chances[i]; });
  return all;
}

// The chances the copy really plays with: the same, but without bids that are almost
// certainly false. The even share gives every bid a little chance, which the fit needs, but a
// strong bluffing dial would blow that up into openings like "ten 6s" that no person makes.
export function playingChances(baseChances, observation, dials, situation) {
  const chances = copyChances(baseChances, observation, dials, situation);
  const { myDice, opponentDiceCount } = observation;
  for (const move of observation.legalMoves) {
    if (move === LIAR) continue;
    if (probabilityBidTrue(myDice, opponentDiceCount, move) < ABSURD) chances[moveToNumber(move)] = 0;
  }
  // Something is always left: "one 1" when opening, and "Liar!" after that.
  const total = sum(chances);
  return chances.map((chance) => chance / total);
}

// What the network thinks when it plays as somebody. No dials means it plays as itself.
export function thinkAs(dials, network, observation, situation) {
  const { chances, doubt } = think(network, observation);
  if (!dials) return { chances, doubt };
  return { chances: playingChances(chances, observation, dials, situation), doubt };
}

// --- Learning from saved choices ----------------------------------------------------------

// What I could see when I made a saved choice, in the shape the game gives it.
// The old rounds aren't saved, so history is empty. The network never looks at it.
export function rebuildObservation(choice) {
  const bids = choice.bids.map(([who, quantity, face]) => ({
    player: who === "me" ? 0 : 1, bid: { quantity, face },
  }));
  const currentBid = bids.at(-1)?.bid ?? null;

  // Move numbers are in raising order, so the legal bids are all those after the current one.
  const first = currentBid ? moveToNumber(currentBid) + 1 : 0;
  const end = (choice.dice.length + choice.opponentDice) * 6;
  const legalMoves = [];
  for (let number = first; number < end; number++) legalMoves.push(numberToMove(number));
  if (currentBid) legalMoves.push(LIAR);

  return {
    player: 0, myDice: [...choice.dice], opponentDiceCount: choice.opponentDice,
    currentBid, bids, history: [], legalMoves,
  };
}

// Turns a saved choice into what the fit needs: the turn, and which move I picked.
// The network must be the small one if choice.small is true, otherwise the full one.
export function toExample(network, choice) {
  const observation = rebuildObservation(choice);
  const { chances } = think(network, observation);
  const move = choice.move === "liar"
    ? LIAR : { quantity: choice.move[0], face: choice.move[1] };
  const picked = observation.legalMoves.map(moveToNumber).indexOf(moveToNumber(move));
  if (picked === -1) throw new Error("a saved choice has a move that was not legal");
  return { ...describeTurn(chances, observation, choice), picked };
}

// How surprised the model is by the real moves: the average of -log(chance of my move).
// Lower is better. With no moves there is nothing to be surprised by, so it is 0.
export function averageLogLoss(examples, dials) {
  if (examples.length === 0) return 0;
  return sum(examples.map((example) => surprise(example, dials))) / examples.length;
}

const surprise = (example, dials) => -applyDials(example, dials).logChances[example.picked];

// What the fit makes as small as possible: total surprise plus the penalty for using dials.
export function fitCost(examples, dials) {
  const penalty = 0.5 * L2 * dot(dials, dials);
  return penalty + sum(examples.map((example) => surprise(example, dials)));
}

// Finds the dials that make my real moves most likely, after the penalty.
// Also returns each dial's spread: roughly how far off it could be.
export function fitDials(examples) {
  let dials = [...NO_DIALS];
  let cost = fitCost(examples, dials);

  // Newton's method: treat the cost as a bowl, using its slope and curvature here, and jump
  // to the bottom of that bowl. It nearly always needs under 10 jumps; 100 is a safety limit.
  for (let jump = 0; jump < 100; jump++) {
    const { slope, curvature } = slopeAndCurvature(examples, dials);
    // Flat, so this is the bottom. Asking for flatter than this only chases rounding error.
    if (Math.max(...slope.map(Math.abs)) < 1e-6) break;
    const step = invert(curvature).map((row) => -dot(row, slope));
    const better = stepDownhill(examples, dials, step, cost);
    if (!better) break; // only rounding error is left to gain
    ({ dials, cost } = better);
  }

  const { curvature } = slopeAndCurvature(examples, dials);
  // A sharply curved bowl pins a dial down (small spread). A flat one doesn't.
  return { dials, spread: invert(curvature).map((row, i) => Math.sqrt(row[i])) };
}

// How far each dial moved, counted in spreads. This is the fair way to compare dials: a big
// move we're unsure of can mean less than a small one we're sure of.
export function movedBy({ dials, spread }) {
  return dials.map((dial, i) => dial / spread[i]);
}

// The bowl is only a guess at the real shape, so a full step can overshoot.
// Halve it until the cost really goes down.
function stepDownhill(examples, dials, step, cost) {
  for (let size = 1; size > 1e-9; size /= 2) {
    const tried = dials.map((dial, i) => dial + size * step[i]);
    const triedCost = fitCost(examples, tried);
    if (triedCost < cost) return { dials: tried, cost: triedCost };
  }
  return null;
}

// The slope of the cost along each dial, and how that slope changes along every pair of dials.
export function slopeAndCurvature(examples, dials) {
  // The penalty's own part: slope L2 x dial, curvature L2.
  const slope = dials.map((dial) => L2 * dial);
  const curvature = dials.map((_, a) => dials.map((_, b) => (a === b ? L2 : 0)));

  for (const example of examples) {
    const { chances } = applyDials(example, dials);
    const { features, picked } = example;
    // The features the model expects me to pick, on average. The slope is the gap between
    // that and what I did pick. The curvature is how much the features vary (covariance).
    const average = dials.map((_, a) => sum(chances.map((chance, i) => chance * features[i][a])));
    average.forEach((value, a) => { slope[a] += value - features[picked][a]; });
    features.forEach((feature, i) => {
      const gap = feature.map((value, a) => value - average[a]);
      for (let a = 0; a < gap.length; a++) {
        for (let b = 0; b < gap.length; b++) curvature[a][b] += chances[i] * gap[a] * gap[b];
      }
    });
  }
  return { slope, curvature };
}

// --- Small maths helpers --------------------------------------------------------------------

function sum(numbers) {
  let total = 0;
  for (const number of numbers) total += number;
  return total;
}

function dot(a, b) {
  let total = 0;
  for (let i = 0; i < a.length; i++) total += a[i] * b[i];
  return total;
}

// Gauss-Jordan: turn the matrix into the identity, doing the same steps to an identity
// matrix, which becomes the inverse. The penalty adds L2 to the diagonal, so we never
// divide by 0.
function invert(matrix) {
  const size = matrix.length;
  const rows = matrix.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < size; i++) {
    const pivot = rows[i][i];
    rows[i] = rows[i].map((value) => value / pivot);
    for (let other = 0; other < size; other++) {
      if (other === i) continue;
      const factor = rows[other][i];
      rows[other] = rows[other].map((value, j) => value - factor * rows[i][j]);
    }
  }
  return rows.map((row) => row.slice(size));
}
