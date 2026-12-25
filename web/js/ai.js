// Runs the trained network, the same as training/network.py.
//
// Moves are numbered. Move 0 is "one 1", move 1 is "one 2", ... move 59 is "ten 6s",
// in raising order, and move 60 is "Liar!".

import { LIAR } from "./game.js";

const MAX_DICE = 5;
const LIAR_MOVE = 2 * MAX_DICE * 6;
const MOVES = LIAR_MOVE + 1;
const INPUTS = 44;

export function moveToNumber(move) {
  return move === LIAR ? LIAR_MOVE : (move.quantity - 1) * 6 + move.face - 1;
}

export function numberToMove(number) {
  if (number === LIAR_MOVE) return LIAR;
  return { quantity: Math.floor(number / 6) + 1, face: (number % 6) + 1 };
}

export async function loadNetwork(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`could not load ${url} (${response.status})`);
  return makeNetwork(await response.json());
}

// Check the file and pack its numbers into typed arrays, which are fast to read.
export function makeNetwork(json) {
  const network = {
    layer1: makeLayer(json, "layer1"),
    layer2: makeLayer(json, "layer2"),
    policy: makeLayer(json, "policy"),
    doubt: makeLayer(json, "doubt"),
  };
  const { layer1, layer2, policy, doubt } = network;
  const fits = layer1.inputs === INPUTS && layer2.inputs === layer1.outputs
    && policy.inputs === layer2.outputs && policy.outputs === MOVES
    && doubt.inputs === layer2.outputs && doubt.outputs === 1;
  if (!fits) throw new Error("the network's layers do not fit together");
  return network;
}

function makeLayer(json, name) {
  const { inputs, outputs, weights, biases } = json.layers[name];
  if (weights.length !== inputs * outputs || biases.length !== outputs) {
    throw new Error(`the network's ${name} has the wrong number of weights`);
  }
  return { inputs, outputs, weights: Float64Array.from(weights), biases: Float64Array.from(biases) };
}

// Turn what one player can see into the network's 44 input numbers.
export function encode({ player, myDice, opponentDiceCount, currentBid, bids }) {
  // 1 at the place that matches the value, 0 everywhere else.
  const oneHot = (value, size) => Array.from({ length: size }, (_, i) => (value === i + 1 ? 1 : 0));

  const faceCounts = [0, 0, 0, 0, 0, 0];
  for (const die of myDice) faceCounts[die - 1] += 1;

  // The highest quantity each side bid on each face this round. Bids only go up,
  // so the latest bid on a face is also the highest.
  const myHighest = [0, 0, 0, 0, 0, 0];
  const theirHighest = [0, 0, 0, 0, 0, 0];
  for (const { player: bidder, bid } of bids) {
    (bidder === player ? myHighest : theirHighest)[bid.face - 1] = bid.quantity;
  }

  return [
    ...faceCounts.map((count) => count / MAX_DICE), // 0-5: my dice
    ...oneHot(myDice.length, MAX_DICE), // 6-10: how many I have
    ...oneHot(opponentDiceCount, MAX_DICE), // 11-15: how many they have
    ...oneHot(currentBid?.quantity, 2 * MAX_DICE), // 16-25: the bid to beat (all 0 if none)
    ...oneHot(currentBid?.face, 6), // 26-31
    ...myHighest.map((quantity) => quantity / (2 * MAX_DICE)), // 32-37
    ...theirHighest.map((quantity) => quantity / (2 * MAX_DICE)), // 38-43
  ];
}

// Returns { chances, doubt }.
// - chances: how likely the AI is to pick each of the 61 moves (0 for illegal moves)
// - doubt: the chance that the current bid is false. It means nothing before the first bid.
export function think(network, observation) {
  const hidden1 = relu(runLayer(network.layer1, encode(observation)));
  const hidden2 = relu(runLayer(network.layer2, hidden1));
  const scores = runLayer(network.policy, hidden2);
  const [doubtScore] = runLayer(network.doubt, hidden2);
  return {
    chances: softmaxLegal(scores, observation.legalMoves.map(moveToNumber)),
    doubt: 1 / (1 + Math.exp(-doubtScore)),
  };
}

// Each output is its bias plus every input times its weight.
function runLayer({ inputs, outputs, weights, biases }, x) {
  const result = new Array(outputs);
  for (let out = 0; out < outputs; out++) {
    let sum = biases[out];
    for (let i = 0; i < inputs; i++) sum += weights[out * inputs + i] * x[i];
    result[out] = sum;
  }
  return result;
}

function relu(x) {
  return x.map((value) => Math.max(value, 0));
}

// Turn scores into chances that add up to 1, over legal moves only.
function softmaxLegal(scores, legalNumbers) {
  const chances = new Array(MOVES).fill(0);
  // Taking away the highest score first keeps exp() between 0 and 1, so it can't overflow.
  // It doesn't change the answer, because only the gaps between scores matter.
  const highest = Math.max(...legalNumbers.map((number) => scores[number]));
  let total = 0;
  for (const number of legalNumbers) {
    chances[number] = Math.exp(scores[number] - highest);
    total += chances[number];
  }
  for (const number of legalNumbers) chances[number] /= total;
  return chances;
}

// Draw a move: a move with chance 0.3 is picked 30% of the time. The AI has to be a little
// unpredictable, or its bluffs would be easy to spot.
export function chooseMove(chances, random = Math.random) {
  const total = chances.reduce((sum, chance) => sum + chance, 0);
  let left = random() * total;
  let picked = null;
  for (let number = 0; number < chances.length; number++) {
    if (chances[number] <= 0) continue; // never pick an illegal move
    picked = number;
    left -= chances[number];
    if (left < 0) break;
  }
  // If rounding leaves a sliver over at the end, the last possible move is used.
  if (picked === null) throw new Error("there is no legal move to choose");
  return numberToMove(picked);
}
