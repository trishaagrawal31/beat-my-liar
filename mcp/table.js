// One seat at the table for an AI agent. It uses the website's own rules, AI and copies, and
// turns the game into short texts. It knows nothing about MCP; server.js does that part.
//
// The House's dice never leave this file before a round ends.

import { appendFileSync, readFileSync } from "node:fs";

import { chooseMove, makeNetwork } from "../web/js/ai.js";
import { thinkAs } from "../web/js/copy.js";
import { Game, IllegalMove, LIAR } from "../web/js/game.js";
import { wasCaughtBluffing } from "../web/js/record.js";
import { readLink } from "../web/js/share.js";

const AGENT = 0;
const HOUSE = 1;

const readNetwork = (name) => makeNetwork(
  JSON.parse(readFileSync(new URL(`../web/models/${name}.json`, import.meta.url), "utf8")));

// A problem the agent can fix by itself, such as an illegal move.
export class Refused extends Error {}

export class Table {
  // `logFile`, if given, gets a line when a game starts and another when it ends, so that a
  // score never rests on the agent's word, even if the agent disconnects halfway.
  constructor({ random = Math.random, logFile = null } = {}) {
    this.random = random;
    this.logFile = logFile;
    if (logFile) appendFileSync(logFile, ""); // fail now, not in the middle of a game
    this.networks = { small: readNetwork("small"), full: readNetwork("full") };
    this.game = null;
    this.records = []; // one per ended game: { opponent, small, result, rounds }
  }

  newGame({ small = false, link = null } = {}) {
    const copy = link === null ? null : readCopy(link); // checked first, so a bad link changes nothing
    this.#abandon();
    this.small = small;
    this.dials = copy?.dials ?? null;
    this.opponent = copy ? `${copy.name}'s copy` : "The House";
    this.houseWasCaught = false;
    this.game = small ? Game.small({ random: this.random }) : new Game({ random: this.random });
    this.#log({ opponent: this.opponent, dials: this.dials, small, result: "started" });
    return [`New ${small ? "quick game: 2 dice each, one round" : "game: 5 dice each"}, against ${this.opponent}.`,
      ...this.#letHousePlay(), this.look()].join("\n");
  }

  // Everything the agent may know right now, and nothing else.
  look() {
    if (!this.game) throw new Refused("There is no game yet. Call new_game first.");
    if (this.game.winner !== null) return "The game is over. Call new_game to play again.";
    const { myDice, opponentDiceCount, currentBid, bids } = this.game.observation(AGENT);
    const lines = [
      `Round ${this.game.history.length + 1}. It is your turn.`,
      `Your dice: ${show(myDice)}. ${this.opponent} has ${dice(opponentDiceCount)}, hidden.`,
      `Bids this round: ${bids.length === 0 ? "none, you open" : bids.map(({ player, bid }) =>
        `${player === AGENT ? "you" : "them"} ${describe(bid)}`).join(", ")}.`,
    ];
    if (currentBid) {
      const { quantity, face } = currentBid;
      const most = myDice.length + opponentDiceCount;
      const raises = [];
      if (quantity < most) raises.push(`${quantity + 1} to ${most} of any face`);
      if (face < 6) raises.push(`${quantity} of a face above ${face}`);
      lines.push(raises.length > 0
        ? `Raise ${describe(currentBid)} (bid ${raises.join(", or ")}), or call liar.`
        : "No higher bid is possible, so you can only call liar.");
    } else {
      lines.push(`Bid any quantity from 1 to ${myDice.length + opponentDiceCount} of any face from 1 to 6.`);
    }
    return lines.join("\n");
  }

  bid(quantity, face) {
    return this.#play({ quantity, face });
  }

  callLiar() {
    return this.#play(LIAR);
  }

  stats() {
    const finished = this.records.filter(({ result }) => result !== "abandoned");
    const playing = this.game && this.game.winner === null ? ["One game is still being played."] : [];
    if (this.records.length === 0) return ["No games finished yet.", ...playing].join("\n");
    const lines = [...new Set(this.records.map(kind))].map((name) => {
      const count = (result) =>
        this.records.filter((record) => kind(record) === name && record.result === result).length;
      return `${name}: you won ${count("won")} and lost ${count("lost")}, and abandoned ${count("abandoned")}.`;
    });
    return [`${finished.length} finished ${finished.length === 1 ? "game" : "games"}.`, ...lines, ...playing].join("\n");
  }

  #play(move) {
    if (!this.game) throw new Refused("There is no game yet. Call new_game first.");
    let result;
    try {
      result = this.game.play(move);
    } catch (error) {
      if (error instanceof IllegalMove) throw new Refused(`Not allowed: ${error.message}. Nothing changed.`);
      throw error;
    }
    const events = result ? this.#endRound(result) : [];
    return [...events, ...this.#letHousePlay(), this.look()].join("\n");
  }

  // The House moves until it is the agent's turn or the game is over.
  #letHousePlay() {
    const events = [];
    while (this.game.winner === null && this.game.currentPlayer === HOUSE) {
      const observation = this.game.observation(HOUSE);
      const network = this.small ? this.networks.small : this.networks.full;
      const situation = { small: this.small, afterCaught: this.houseWasCaught };
      const move = chooseMove(thinkAs(this.dials, network, observation, situation).chances, this.random);
      events.push(move === LIAR ? `${this.opponent} calls "Liar!"` : `${this.opponent} bids ${describe(move)}.`);
      const result = this.game.play(move);
      if (result) events.push(...this.#endRound(result));
    }
    return events;
  }

  #endRound({ bid, actualCount, bidWasTrue, loser, hands, caller, bidder }) {
    this.houseWasCaught = wasCaughtBluffing({ bidder, bidWasTrue, bid, hands }, HOUSE);
    const events = [
      `ROUND OVER. ${caller === AGENT ? "You" : this.opponent} called ${bidder === AGENT ? "your" : "their"} bid of ${describe(bid)}. `
        + `The real count was ${actualCount}, so the bid was ${bidWasTrue ? "true" : "false"}.`,
      `Your dice were ${show(hands[AGENT])}. Theirs were ${show(hands[HOUSE])}.`,
      loser === AGENT ? "You lose a die." : `${this.opponent} loses a die.`,
    ];
    if (this.game.winner !== null) {
      const won = this.game.winner === AGENT;
      events.push(won ? "YOU WIN THE GAME." : "YOU LOSE THE GAME.");
      this.#record(won ? "won" : "lost");
    }
    return events;
  }

  #abandon() {
    if (this.game && this.game.winner === null) this.#record("abandoned");
  }

  #record(result) {
    const record = {
      opponent: this.opponent, small: this.small, result, rounds: this.game.history.length,
    };
    this.records.push(record);
    this.#log(record);
  }

  #log(line) {
    if (this.logFile) appendFileSync(this.logFile, `${JSON.stringify(line)}\n`);
  }
}

function readCopy(link) {
  const start = link.indexOf("#");
  const copy = start === -1 ? null : readLink(link.slice(start));
  if (!copy) throw new Refused("That link does not hold a copy. Check that all of it was pasted.");
  return copy;
}

const kind = ({ opponent, small }) => `${small ? "Quick games" : "5-dice games"} against ${opponent}`;
const show = (hand) => [...hand].sort((a, b) => a - b).join(" ");
const dice = (count) => `${count} ${count === 1 ? "die" : "dice"}`;
const describe = ({ quantity, face }) => `${quantity} x ${face}s`;
