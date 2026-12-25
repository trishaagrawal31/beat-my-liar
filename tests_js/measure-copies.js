// Measures two things with simulated players (the numbers are in docs/RESULTS.md):
//   1. how a shared copy plays against the base AI
//   2. how often the real-player test (lab.html) names a winner, rightly or by luck
// Run it with: node tests_js/measure-copies.js

import { readFileSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

import { chooseMove, makeNetwork, think } from "../web/js/ai.js";
import { fitDials, thinkAs, toExample } from "../web/js/copy.js";
import { Game, LIAR, probabilityBidTrue } from "../web/js/game.js";
import { comparePlay } from "../web/js/lab.js";
import { wasCaughtBluffing } from "../web/js/record.js";
import { NO_HABIT, PLAYERS, playRounds, seededRandom, simulate } from "./fake-players.js";

const COPY = 0; // the copy's seat
const COPIES = 25; // copies per kind of player
const GAMES = 12; // games per copy
const named = (name) => PLAYERS.find((player) => player.name === name);

function howCopyPlays(network, player) {
  const seen = { games: 0, wins: 0, bids: 0, bluffs: 0, absurd: 0 };
  for (let seed = 0; seed < COPIES; seed++) {
    const { choices } = simulate(network, player, 5000 + seed);
    const { dials } = fitDials(choices.map((choice) => toExample(network, choice)));
    const random = seededRandom(9000 + seed);
    for (let i = 0; i < GAMES; i++) playGame(network, dials, random, seen);
  }
  return `${player.name}: ${percent(seen.bluffs, seen.bids)} of bids bluff, `
    + `${percent(seen.wins, seen.games)} of ${seen.games} games won, ${seen.absurd} absurd bids`;
}

function playGame(network, dials, random, seen) {
  const game = new Game({ random });
  let afterCaught = false;
  while (game.winner === null) {
    const observation = game.observation(game.currentPlayer);
    const isCopy = observation.player === COPY;
    const { chances } = isCopy
      ? thinkAs(dials, network, observation, { small: false, afterCaught })
      : think(network, observation);
    const move = chooseMove(chances, random);
    if (isCopy && move !== LIAR) {
      const chance = probabilityBidTrue(observation.myDice, observation.opponentDiceCount, move);
      seen.bids += 1;
      if (chance < 0.5) seen.bluffs += 1;
      if (chance < 0.02) seen.absurd += 1;
    }
    const result = game.play(move);
    if (result) afterCaught = wasCaughtBluffing(result, COPY);
  }
  seen.games += 1;
  if (game.winner === COPY) seen.wins += 1;
}

function howTestJudges(network, player, players, firstSeed) {
  const verdicts = { better: 0, same: 0, worse: 0 };
  for (let seed = firstSeed; seed < firstSeed + players; seed++) {
    const { choices } = playRounds(network, player, seededRandom(seed), 40);
    verdicts[comparePlay({ rounds: 40, choices }, { full: network }).verdict] += 1;
  }
  return `${player.name}: ${JSON.stringify(verdicts)} of ${players}`;
}

const percent = (part, whole) => `${Math.round((100 * part) / whole)}%`;

const JOBS = [
  ...[NO_HABIT, ...["Bluffs a lot", "Tells huge lies", "Hardly ever calls Liar", "Loves its own faces"].map(named)]
    .map((player) => ["HOW THE COPY PLAYS", (network) => howCopyPlays(network, player)]),
  ["THE REAL-PLAYER TEST", (network) => howTestJudges(network, NO_HABIT, 500, 7_000_000)],
  ["THE REAL-PLAYER TEST", (network) => howTestJudges(network, named("Bluffs a lot"), 200, 8_000_000)],
];

if (isMainThread) {
  const WORKERS = 4;
  const lines = [];
  await Promise.all(Array.from({ length: WORKERS }, (_, number) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { number, WORKERS } });
    worker.on("message", ({ i, line }) => { lines[i] = line; });
    worker.on("error", reject);
    worker.on("exit", resolve);
  })));
  JOBS.forEach(([title], i) => {
    if (title !== JOBS[i - 1]?.[0]) console.log(`\n${title}`);
    console.log(lines[i]);
  });
} else {
  const network = makeNetwork(
    JSON.parse(readFileSync(new URL("../web/models/full.json", import.meta.url), "utf8")));
  // From the last job backwards, because the long ones are at the end.
  for (let i = JOBS.length - 1 - workerData.number; i >= 0; i -= workerData.WORKERS) {
    parentPort.postMessage({ i, line: JOBS[i][1](network) });
  }
}
