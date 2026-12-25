// Runs a game: connects the rules (game.js), the AI (ai.js), the screen and saving.

import { Game, LIAR } from "./game.js";
import { loadNetwork, think, chooseMove } from "./ai.js";
import { playingChances } from "./copy.js";
import { buildProfile, FIRST_PROFILE, FULL_PROFILE } from "./profile.js";
import { describeChoice, wasCaughtBluffing } from "./record.js";
import { cleanName, makeLink, readLink } from "./share.js";
import * as screen from "./screen.js";
import * as storage from "./storage.js";

const ME = 0;
const HOUSE = 1;

// The House moves instantly, which is impossible to follow, so it pretends to think.
const THINKING_TIME = 1100;
const REVEAL_TIME = 1000;

// The game being played, or null. Leaving a game replaces this, and anything still
// waiting on the old game sees that it is no longer current and stops.
let table = null;

// The copy I'm playing, { name, dials }, or null for the House itself. In this file "the House"
// means whoever sits opposite me.
let rival = null;
let profile = null; // the last profile shown, whose dials go into my link

// --- The AI ---------------------------------------------------------------------------

const networks = {}; // each network is downloaded once, then kept

async function getNetwork(small) {
  const name = small ? "small" : "full";
  networks[name] ??= await loadNetwork(`models/${name}.json`);
  return networks[name];
}

// The one place where the House's chances are worked out. A copy is the same AI with its dials
// turned. Either way it is only given what a player may know.
function askTheHouse(network, observation) {
  const { chances, doubt } = think(network, observation);
  if (!rival) return { chances, doubt };
  const situation = { small: table.small, afterCaught: table.houseWasCaught };
  return { chances: playingChances(chances, observation, rival.dials, situation), doubt };
}

// --- Starting and leaving ------------------------------------------------------------

async function startGame(small) {
  leaveTable();
  const newTable = {
    small,
    network: null,
    game: null,
    myTurn: false,
    choices: [], // my moves this round, saved when the round ends
    doubts: [], // how much the House doubted each of my bids; secret until the round ends
    afterCaught: false, // was I caught bluffing last round?
    houseWasCaught: false,
    timer: null,
  };
  table = newTable;
  screen.showLoading();

  let network;
  try {
    network = await getNetwork(small);
  } catch (error) {
    console.warn("Could not load the AI:", error);
    if (table === newTable) screen.showLoadError();
    return;
  }
  if (table !== newTable) return; // I left, or started another game, while it loaded

  table.network = network;
  table.game = small ? Game.small() : new Game();
  startRound();
}

function leaveTable() {
  clearTimeout(table?.timer);
  table = null;
}

function goHome() {
  leaveTable();
  screen.setRival(rival?.name ?? null);
  screen.showStart({
    rounds: storage.load().rounds, firstProfile: FIRST_PROFILE, fullProfile: FULL_PROFILE,
  });
}

// --- Copies and links ------------------------------------------------------------------

// Opens whatever the address says: a friend's copy, or the plain game.
function openAddress() {
  rival = readLink(location.hash);
  goHome();
  if (!rival && location.hash.length > 1) screen.showBadLink();
}

// Changing the address without reloading, so going back returns to the copy.
function makeMyOwn() {
  if (rival) history.pushState(null, "", location.pathname);
  rival = null;
  if (storage.load().rounds >= FIRST_PROFILE) openProfile();
  else goHome();
}

async function openProfile() {
  leaveTable();
  const data = storage.load();
  screen.showLoading();
  try {
    const [small, full] = await Promise.all([getNetwork(true), getNetwork(false)]);
    if (table) return; // I started a game while it loaded
    profile = buildProfile(data, { small, full });
    screen.showProfile({ ...profile, fullProfile: FULL_PROFILE });
  } catch (error) {
    console.warn("Could not build the profile:", error);
    screen.showLoadError();
  }
}

function playMyCopy() {
  rival = { name: "You", dials: profile.dials };
  screen.setRival(rival.name);
  startGame(false);
}

async function share(typedName) {
  const name = cleanName(typedName);
  const link = makeLink(location.origin + location.pathname, { name, dials: profile.dials });
  screen.showLink(link, "Tap the link to select it, then copy it.");
  try {
    // Phones have a share menu. Everything else gets the link copied.
    if (navigator.share) await navigator.share({ title: "Beat My Liar", text: `Can you beat ${name}'s liar?`, url: link });
    else {
      await navigator.clipboard.writeText(link);
      screen.showLink(link, "Copied. Paste it to a friend.");
    }
  } catch {
    // I closed the menu, or the browser blocked copying. The link is still on the screen.
  }
}

function askToLeave() {
  if (table.game.winner !== null) return openAddress();
  screen.confirm({
    title: "Leave the table?",
    text: "This game ends here. Rounds you finished are already saved.",
    yes: "Leave",
    no: "Stay",
    onYes: openAddress,
  });
}

function askToForget() {
  screen.confirm({
    title: "Forget your games?",
    text: "This deletes every saved round from this browser. It can't be undone.",
    yes: "Forget them",
    no: "Keep them",
    onYes: () => {
      storage.clear();
      goHome();
    },
  });
}

// --- Playing a round -----------------------------------------------------------------

function startRound() {
  table.choices = [];
  table.doubts = [];
  nextTurn();
}

function nextTurn() {
  table.myTurn = table.game.currentPlayer === ME;
  if (table.myTurn) {
    screen.showMyTurn(publicView(), table.game.legalMoves().filter((move) => move !== LIAR));
  } else {
    screen.showHouseThinking(publicView());
    table.timer = setTimeout(houseMoves, THINKING_TIME);
  }
}

// Everything the screen may show during a round. It comes from my own observation, so
// the House's hidden dice can't reach the page by accident.
function publicView() {
  const seen = table.game.observation(ME);
  return {
    round: seen.history.length + 1,
    small: table.small,
    myDice: sorted(seen.myDice),
    houseDiceCount: seen.opponentDiceCount,
    currentBid: seen.currentBid,
    bids: seen.bids.map(({ player, bid }) => ({ mine: player === ME, bid })),
  };
}

function iMove(move) {
  // The screen locks its buttons too. This is the final guard against a stray tap.
  if (!table?.myTurn) return;
  table.myTurn = false;
  table.choices.push(describeChoice(table.game.observation(ME), move, table));
  play(move);
}

function houseMoves() {
  const observation = table.game.observation(HOUSE);
  const { chances, doubt } = askTheHouse(table.network, observation);
  // On the House's turn, the current bid is always the one I just made.
  if (observation.currentBid) table.doubts.push({ bid: observation.currentBid, chance: doubt });
  play(chooseMove(chances));
}

function play(move) {
  const viewBefore = publicView(); // the game rolls new dice as soon as a round ends
  const result = table.game.play(move);
  if (result) finishRound(result, viewBefore);
  else nextTurn();
}

function finishRound(result, viewBefore) {
  storage.saveRound(table.choices);
  table.afterCaught = wasCaughtBluffing(result, ME);
  table.houseWasCaught = wasCaughtBluffing(result, HOUSE);
  screen.showLiarCalled(viewBefore, result.caller === ME);
  table.timer = setTimeout(() => {
    screen.showResult(viewBefore, resultView(result));
  }, REVEAL_TIME);
}

function resultView(result) {
  const { winner } = table.game;
  return {
    iCalled: result.caller === ME,
    bid: result.bid,
    actualCount: result.actualCount,
    bidWasTrue: result.bidWasTrue,
    iLost: result.loser === ME,
    houseDice: sorted(result.hands[HOUSE]),
    doubts: table.doubts,
    small: table.small,
    gameOver: winner !== null,
    iWon: winner === ME,
    canSeeProfile: storage.load().rounds >= FIRST_PROFILE,
  };
}

function nextRound() {
  if (table?.game && table.game.winner === null) startRound();
}

const sorted = (dice) => [...dice].sort((a, b) => a - b);

// --- Buttons -------------------------------------------------------------------------

screen.connect({
  play: () => startGame(false),
  quick: () => startGame(true),
  again: () => startGame(table.small),
  retry: () => (table ? startGame(table.small) : openProfile()),
  next: nextRound,
  home: openAddress,
  leave: askToLeave,
  forget: askToForget,
  profile: openProfile,
  mine: makeMyOwn,
  mycopy: playMyCopy,
  share,
  bid: iMove,
  liar: () => iMove(LIAR),
});
window.addEventListener("popstate", openAddress); // back, forward, or a new link pasted in
openAddress();
