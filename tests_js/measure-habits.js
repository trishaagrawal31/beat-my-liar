// Prints how well the copy notices the habits of the ten fake players.
// Run it with: node tests_js/measure-habits.js
//
// The file runs in two roles: four copies of it (workers) play and fit, a few players each,
// and the main one collects their answers and prints them.

import { readFileSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

import { makeNetwork } from "../web/js/ai.js";
import { DIALS, fitDials, movedBy, toExample } from "../web/js/copy.js";
import {
  biggestDial, habitRate, NO_HABIT, noticed, OFFICIAL_SEED, PLAYERS, simulate,
} from "./fake-players.js";

const OTHER_SEEDS = Array.from({ length: 50 }, (_, i) => i + 101); // 101 to 150
const SEEDS = [OFFICIAL_SEED, ...OTHER_SEEDS];
const EVERYONE = [...PLAYERS, NO_HABIT];
const WORKERS = 4;

function run(network, player, seed) {
  const { choices, decisions } = simulate(network, player, seed);
  // Every number in the report is a dial divided by its spread.
  const dials = movedBy(fitDials(choices.map((choice) => toExample(network, choice))));
  const spots = player.rule ? habitRate(player, decisions).spots : 0;
  return { dials, spots, passed: Boolean(player.rule) && noticed(player, dials, DIALS) };
}

// Worker number w takes players w, w + 4, w + 8.
function work() {
  const network = makeNetwork(
    JSON.parse(readFileSync(new URL("../web/models/full.json", import.meta.url), "utf8")));
  for (let i = workerData; i < EVERYONE.length; i += WORKERS) {
    parentPort.postMessage({ i, runs: SEEDS.map((seed) => run(network, EVERYONE[i], seed)) });
  }
}

// Returns one list per player, with one run per seed.
async function runEveryone() {
  const results = [];
  await Promise.all(Array.from({ length: WORKERS }, (_, workerNumber) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: workerNumber });
      worker.on("message", ({ i, runs }) => { results[i] = runs; });
      worker.on("error", reject);
      worker.on("exit", resolve);
    })));
  return results;
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const signed = (value) => (value < 0 ? "" : "+") + value.toFixed(2);
const line = (cells) => console.log(cells.map((cell, i) => String(cell).padEnd(i === 0 ? 27 : 14)).join(""));
const expectation = (player) => `${player.dial} ${player.sign > 0 ? "+" : "-"}`;

function report(results) {
  console.log(`OFFICIAL RUN (seed ${OFFICIAL_SEED}, 30 rounds each)`);
  console.log("Numbers are dial / spread. spots = choices where the habit could show\n");
  line(["player", "should move", ...DIALS, "spots", "result"]);
  let officialPasses = 0;
  for (const [i, player] of PLAYERS.entries()) {
    const { dials, spots, passed } = results[i][0];
    if (passed) officialPasses += 1;
    line([player.name, expectation(player), ...dials.map(signed), spots, passed ? "pass" : "MISS"]);
  }
  console.log(`\n${officialPasses} of ${PLAYERS.length} passed. The target is 9.\n`);

  console.log(`${OTHER_SEEDS.length} OTHER SEEDS (average dial / spread)\n`);
  line(["player", "should move", ...DIALS, "spots", "passed", "biggest dial when missed"]);
  const passesPerSeed = OTHER_SEEDS.map(() => 0);
  for (const [i, player] of PLAYERS.entries()) {
    const runs = results[i].slice(1);
    runs.forEach(({ passed }, seed) => { if (passed) passesPerSeed[seed] += 1; });
    const wrong = {};
    for (const { dials, passed } of runs) {
      if (passed) continue;
      const place = biggestDial(dials);
      const name = `${DIALS[place]} ${dials[place] < 0 ? "-" : "+"}`;
      wrong[name] = (wrong[name] ?? 0) + 1;
    }
    line([
      player.name, expectation(player), ...DIALS.map((_, dial) => signed(mean(runs.map(({ dials }) => dials[dial])))),
      mean(runs.map(({ spots }) => spots)).toFixed(1),
      `${Math.round(100 * mean(runs.map(({ passed }) => Number(passed))))}%`,
      Object.entries(wrong).map(([name, count]) => `${name} x${count}`).join(", "),
    ]);
  }
  const reached = passesPerSeed.filter((passes) => passes >= 9).length;
  console.log(`\nOn average ${mean(passesPerSeed).toFixed(2)} of ${PLAYERS.length} passed `
    + `(worst ${Math.min(...passesPerSeed)}, best ${Math.max(...passesPerSeed)}). `
    + `${reached} of ${OTHER_SEEDS.length} seeds reached 9.\n`);

  console.log("CONTROL: the base AI with no habit. How far do dials move by chance?\n");
  const control = results.at(-1).map(({ dials }) => dials);
  line(["", "", ...DIALS, "biggest"]);
  line([`seed ${OFFICIAL_SEED}`, "", ...control[0].map(signed), Math.max(...control[0].map(Math.abs)).toFixed(2)]);
  const others = control.slice(1);
  line(["50 seeds, average", "", ...DIALS.map((_, i) => signed(mean(others.map((dials) => dials[i])))), ""]);
  line([
    "50 seeds, average size", "",
    ...DIALS.map((_, i) => mean(others.map((dials) => Math.abs(dials[i]))).toFixed(2)),
    mean(others.map((dials) => Math.max(...dials.map(Math.abs)))).toFixed(2),
  ]);
}

if (isMainThread) report(await runEveryone());
else work();
