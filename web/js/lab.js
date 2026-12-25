// The real-player test: does the copy guess my moves better than the base AI does?
// It learns from my rounds 1 to 30, then both are tested on rounds 31 to 40, which the copy
// has never seen. Nothing leaves this browser.

import { averageLogLoss, copyChances, DIALS, fitDials, NO_DIALS, rebuildObservation, toExample }
  from "./copy.js";
import { LIAR } from "./game.js";
import { loadNetwork, moveToNumber, think } from "./ai.js";
import * as storage from "./storage.js";

const LEARN_ROUNDS = 30;
const TOTAL_ROUNDS = 40;
const FEWEST_MOVES = 10; // with fewer tested moves than this, no winner is named

// --- The calculation (no page needed, so Node can test it) ----------------------------------

// data is what storage.load() gives. networks is { small, full }.
// It always uses the first 40 rounds, so nobody can keep playing until the result looks good.
export function comparePlay(data, networks) {
  if (data.rounds < TOTAL_ROUNDS) {
    return { ready: false, rounds: data.rounds, roundsNeeded: TOTAL_ROUNDS - data.rounds };
  }
  const networkFor = (choice) => (choice.small ? networks.small : networks.full);
  const used = data.choices.filter((choice) => choice.round <= TOTAL_ROUNDS);
  const learned = used.filter((choice) => choice.round <= LEARN_ROUNDS);
  const tested = used.filter((choice) => choice.round > LEARN_ROUNDS);

  const { dials, spread } = fitDials(learned.map((choice) => toExample(networkFor(choice), choice)));
  const copy = judge(tested, networkFor, dials);
  const base = judge(tested, networkFor, NO_DIALS);

  // How much less the copy was surprised by each move. Above 0: the copy did better.
  const gains = tested.map((_, i) => base.losses[i] - copy.losses[i]);
  const gain = average(gains);
  // 3 standard errors, not the usual 2. The gains are lopsided (many small wins, a few big
  // losses), and with 2 a player with no habit at all was called "better" 1 time in 10.
  const margin = 3 * standardError(gains);
  return {
    ready: true,
    learnedMoves: learned.length,
    testedMoves: tested.length,
    quickRounds: new Set(used.filter((choice) => choice.small).map((choice) => choice.round)).size,
    dials,
    spread,
    copy: { logLoss: average(copy.losses), topPicks: copy.topPicks },
    base: { logLoss: average(base.losses), topPicks: base.topPicks },
    copyLikedMore: gains.filter((value) => value > 0).length,
    gain,
    margin,
    verdict: decide(gain, margin, tested.length),
  };
}

// How well one set of dials guesses the moves: its surprise at each one, and how many times
// my real move was its single favourite.
function judge(choices, networkFor, dials) {
  const losses = [];
  let topPicks = 0;
  for (const choice of choices) {
    const network = networkFor(choice);
    losses.push(averageLogLoss([toExample(network, choice)], dials));

    const observation = rebuildObservation(choice);
    const chances = copyChances(think(network, observation).chances, observation, dials, choice);
    const move = choice.move === "liar"
      ? LIAR : { quantity: choice.move[0], face: choice.move[1] };
    if (chances.indexOf(Math.max(...chances)) === moveToNumber(move)) topPicks += 1;
  }
  return { losses, topPicks };
}

// A lead only counts if it is bigger than the luck in it.
export function decide(gain, margin, moves) {
  if (moves < FEWEST_MOVES || Math.abs(gain) <= margin) return "same";
  return gain > 0 ? "better" : "worse";
}

const average = (numbers) =>
  (numbers.length === 0 ? 0 : numbers.reduce((total, value) => total + value, 0) / numbers.length);

// How far an average would typically wander if I had made another set of moves like these.
function standardError(numbers) {
  if (numbers.length < 2) return 0;
  const mean = average(numbers);
  const variance = numbers.reduce((total, value) => total + (value - mean) ** 2, 0)
    / (numbers.length - 1);
  return Math.sqrt(variance / numbers.length);
}

// --- The words --------------------------------------------------------------------------------

const VERDICTS = {
  better: "The copy predicts you better",
  worse: "The copy predicts you worse",
  same: "About the same",
};

export function explain({ verdict, testedMoves }) {
  if (verdict === "same") {
    return `Any difference over ${testedMoves} moves is small enough to be luck. `
      + "This doesn't show that the copy plays like you, or that it doesn't.";
  }
  const winner = verdict === "better" ? "copy" : "plain AI";
  return `The ${winner}'s lead is bigger than its margin for luck. `
    + `Still, this is one test on ${testedMoves} moves, so it is a good sign, not proof.`;
}

// Log loss turned back into a chance, which is easier to picture (a geometric average).
const typicalChance = (logLoss) => `${(100 * Math.exp(-logLoss)).toFixed(1)}%`;

// The plain text to paste somewhere else.
export function resultsText(result) {
  const { copy, base, testedMoves, dials, spread } = result;
  const line = ({ logLoss, topPicks }) => `log loss ${logLoss.toFixed(3)}, `
    + `typical chance ${typicalChance(logLoss)}, top pick ${topPicks} of ${testedMoves}`;
  return [
    "Beat My Liar: does the copy play like me?",
    `Learned from rounds 1-30 (${result.learnedMoves} moves), `
      + `tested on rounds 31-40 (${testedMoves} moves).`,
    `Quick games: ${result.quickRounds} of the 40 rounds.`,
    `Copy: ${line(copy)}`,
    `Plain AI: ${line(base)}`,
    `Copy's lead in log loss: ${result.gain.toFixed(3)} (margin for luck +/- ${result.margin.toFixed(3)})`,
    `Copy gave my move a higher chance: ${result.copyLikedMore} of ${testedMoves}`,
    `Verdict: ${VERDICTS[result.verdict]}`,
    `Dials: ${DIALS.map((key, i) => `${key} ${dials[i].toFixed(2)} (+/- ${spread[i].toFixed(2)})`).join(", ")}`,
  ].join("\n");
}

// --- The page ---------------------------------------------------------------------------------
// Everything is put on the page with textContent, so data can never become HTML.

const find = (id) => document.getElementById(id);
const write = (id, text) => { find(id).textContent = text; };

function showOnly(id) {
  for (const section of document.querySelectorAll("[data-part]")) section.hidden = section.id !== id;
}

export async function start() {
  const data = storage.load();
  if (data.rounds < TOTAL_ROUNDS) return showNotReady(comparePlay(data));
  let networks;
  try {
    const [small, full] = await Promise.all(["small", "full"].map((name) =>
      loadNetwork(`models/${name}.json`)));
    networks = { small, full };
  } catch (error) {
    console.warn("Could not load the AI:", error);
    return showOnly("failed");
  }
  showResult(comparePlay(data, networks));
}

function showNotReady({ rounds, roundsNeeded }) {
  const plural = (count) => `${count} ${count === 1 ? "round" : "rounds"}`;
  write("needed", `${plural(roundsNeeded)} to go`);
  write("so-far", `You've finished ${plural(rounds)} in this browser. The test needs `
    + `${TOTAL_ROUNDS}: ${LEARN_ROUNDS} for the copy to learn from, `
    + `then ${TOTAL_ROUNDS - LEARN_ROUNDS} to test it on.`);
  showOnly("not-ready");
}

function showResult(result) {
  const { copy, base, testedMoves } = result;
  write("verdict", VERDICTS[result.verdict]);
  write("explanation", explain(result));
  for (const [name, player] of Object.entries({ copy, base })) {
    write(`${name}-chance`, typicalChance(player.logLoss));
    write(`${name}-top`, `${player.topPicks} of ${testedMoves}`);
    write(`${name}-loss`, player.logLoss.toFixed(3));
  }
  write("lead", `${result.gain.toFixed(3)} ± ${result.margin.toFixed(3)}`);
  write("liked-more", `${result.copyLikedMore} of ${testedMoves}`);
  write("learned", String(result.learnedMoves));
  write("tested", String(testedMoves));
  find("results-text").value = resultsText(result);
  find("copy-results").addEventListener("click", copyResults);
  showOnly("ready");
}

async function copyResults() {
  const box = find("results-text");
  box.select(); // so it can still be copied by hand if the browser says no
  try {
    await navigator.clipboard.writeText(box.value);
    write("copy-status", "Copied.");
  } catch {
    write("copy-status", "Your browser blocked the button. The text is selected: copy it from the box.");
  }
}
