// Runs a game: connects the rules (game.js), the AI (ai.js), the screen and saving.

import { Game, LIAR, probabilityBidTrue } from "./game.js";
import { loadNetwork, think, chooseMove } from "./ai.js";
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

// --- The AI ---------------------------------------------------------------------------

const networks = {}; // each network is downloaded once, then kept

async function getNetwork(small) {
  const name = small ? "small" : "full";
  networks[name] ??= await loadNetwork(`models/${name}.json`);
  return networks[name];
}

// The one place where the House's chances are worked out. The copy of me (step 4) will
// change `chances` here. The House is only ever given what a player may know.
function askTheHouse(network, observation) {
  return think(network, observation);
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
    afterCaught: false,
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
  screen.showStart({ rounds: storage.load().rounds });
}

function askToLeave() {
  if (table.game.winner !== null) return goHome();
  screen.confirm({
    title: "Leave the table?",
    text: "This game ends here. Rounds you finished are already saved.",
    yes: "Leave",
    no: "Stay",
    onYes: goHome,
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
  table.choices.push(describeChoice(move));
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
  table.afterCaught = wasICaughtBluffing(result);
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
  };
}

function nextRound() {
  if (table?.game && table.game.winner === null) startRound();
}

// --- What gets saved (the format is in docs/WEB.md) -------------------------------------

function describeChoice(move) {
  const seen = table.game.observation(ME);
  return {
    small: table.small,
    dice: sorted(seen.myDice),
    opponentDice: seen.opponentDiceCount,
    bids: seen.bids.map(({ player, bid }) => [
      player === ME ? "me" : "them", bid.quantity, bid.face,
    ]),
    move: move === LIAR ? "liar" : [move.quantity, move.face],
    afterCaught: table.afterCaught,
  };
}

// Losing a bid that looked likely from my own dice is bad luck, not a bluff.
function wasICaughtBluffing({ bidder, bidWasTrue, bid, hands }) {
  if (bidder !== ME || bidWasTrue) return false;
  return probabilityBidTrue(hands[ME], hands[HOUSE].length, bid) < 0.5;
}

const sorted = (dice) => [...dice].sort((a, b) => a - b);

// --- Buttons -------------------------------------------------------------------------

screen.connect({
  play: () => startGame(false),
  quick: () => startGame(true),
  again: () => startGame(table.small),
  retry: () => startGame(table.small),
  next: nextRound,
  home: goHome,
  leave: askToLeave,
  forget: askToForget,
  bid: iMove,
  liar: () => iMove(LIAR),
});
goHome();
