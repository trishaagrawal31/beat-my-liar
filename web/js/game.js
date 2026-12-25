// The rules of two-player Liar's Dice, the same as liars_dice/game.py.
// Nothing here decides how to play well.

// A move is a bid, { quantity, face }, or this.
export const LIAR = "liar";

// The move is not allowed right now. The game has not changed.
export class IllegalMove extends Error {
  name = "IllegalMove";
}

// One game. It can only be changed through play(). Everything it hands out is a copy,
// so no other code can change the dice or the score by accident.
export class Game {
  #random;
  #oneRound;
  #diceCounts;
  #hands;
  #currentPlayer;
  #bids = [];
  #history = [];
  #winner = null;

  constructor({ dicePerPlayer = 5, oneRound = false, random = Math.random, starter, hands } = {}) {
    if (!Number.isInteger(dicePerPlayer) || dicePerPlayer < 1) {
      throw new RangeError("dicePerPlayer must be a whole number, 1 or more");
    }
    if (starter !== undefined) checkPlayer(starter);
    if (hands !== undefined) checkHands(hands, dicePerPlayer);

    this.#random = random;
    this.#oneRound = oneRound;
    this.#diceCounts = [dicePerPlayer, dicePerPlayer];
    this.#currentPlayer = starter ?? Math.floor(random() * 2);
    this.#hands = hands ? structuredClone(hands) : this.#roll();
  }

  // Small mode: 2 dice each, and one round decides the game.
  static small(options = {}) {
    return new Game({ ...options, dicePerPlayer: 2, oneRound: true });
  }

  get diceCounts() { return [...this.#diceCounts]; }
  get hands() { return structuredClone(this.#hands); }
  get currentPlayer() { return this.#currentPlayer; }
  get bids() { return structuredClone(this.#bids); }
  get history() { return structuredClone(this.#history); }
  get winner() { return this.#winner; }
  get oneRound() { return this.#oneRound; }

  // The bid to beat, or null if nobody has bid this round.
  get currentBid() {
    return this.#bids.length > 0 ? { ...this.#bids.at(-1).bid } : null;
  }

  // Every allowed move: bids from lowest to highest, then LIAR if there is a bid.
  legalMoves() {
    if (this.#winner !== null) return [];
    const current = this.currentBid;
    const moves = [];
    for (let quantity = 1; quantity <= this.#totalDice(); quantity++) {
      for (let face = 1; face <= 6; face++) {
        const bid = { quantity, face };
        if (current === null || isRaise(bid, current)) moves.push(bid);
      }
    }
    if (current !== null) moves.push(LIAR);
    return moves;
  }

  // Play a move for the current player. Returns the round result if it ended the round,
  // otherwise null.
  play(move) {
    // All checks come before any change, so an illegal move leaves the game as it was.
    if (this.#winner !== null) throw new IllegalMove("the game is over");
    if (move === LIAR) {
      if (this.#bids.length === 0) throw new IllegalMove("there is no bid to call yet");
      return this.#endRound();
    }
    const bid = this.#checkBid(move);
    this.#bids.push({ player: this.#currentPlayer, bid });
    this.#currentPlayer = 1 - this.#currentPlayer;
    return null;
  }

  // The game as seen by one player: never includes the opponent's hidden dice.
  observation(player) {
    checkPlayer(player);
    return {
      player,
      myDice: [...this.#hands[player]],
      opponentDiceCount: this.#diceCounts[1 - player],
      currentBid: this.currentBid,
      bids: this.bids,
      history: this.history, // finished rounds only, which both players have seen
      legalMoves: player === this.#currentPlayer ? this.legalMoves() : [],
    };
  }

  #totalDice() {
    return this.#diceCounts[0] + this.#diceCounts[1];
  }

  // Returns a clean copy of the bid, or throws IllegalMove.
  #checkBid(move) {
    const { quantity, face } = move ?? {};
    if (!Number.isInteger(quantity) || !Number.isInteger(face)) {
      throw new IllegalMove("a move is { quantity, face } or LIAR");
    }
    if (face < 1 || face > 6) throw new IllegalMove("the face must be from 1 to 6");
    if (quantity < 1 || quantity > this.#totalDice()) {
      throw new IllegalMove(`the quantity must be from 1 to ${this.#totalDice()}`);
    }
    const bid = { quantity, face };
    if (this.#bids.length > 0 && !isRaise(bid, this.currentBid)) {
      throw new IllegalMove("a raise needs a higher quantity, or the same quantity of a higher face");
    }
    return bid;
  }

  // Reveal the dice, take one from the loser, then set up the next round.
  #endRound() {
    const caller = this.#currentPlayer;
    const { player: bidder, bid } = this.#bids.at(-1);
    const actualCount = this.#hands.flat().filter((die) => die === bid.face).length;
    const bidWasTrue = actualCount >= bid.quantity;
    const loser = bidWasTrue ? caller : bidder;
    const result = {
      caller, bidder, bid, actualCount, bidWasTrue, loser, hands: this.#hands, bids: this.#bids,
    };
    this.#history.push(structuredClone(result));
    this.#diceCounts[loser] -= 1;
    if (this.#oneRound || this.#diceCounts[loser] === 0) {
      this.#winner = 1 - loser;
    } else {
      this.#currentPlayer = loser;
      this.#hands = this.#roll();
      this.#bids = [];
    }
    return structuredClone(result);
  }

  #roll() {
    const rollDie = () => 1 + Math.floor(this.#random() * 6);
    return this.#diceCounts.map((count) => Array.from({ length: count }, rollDie));
  }
}

// The exact chance the bid is true, given only my own dice.
export function probabilityBidTrue(myDice, opponentDiceCount, bid) {
  const mine = myDice.filter((die) => die === bid.face).length;
  const needed = Math.max(bid.quantity - mine, 0);
  // Count the opponent's possible rolls with exactly k hits, for every k that is enough:
  // choose which k dice hit; each other die has 5 ways to miss.
  let ways = 0;
  for (let k = needed; k <= opponentDiceCount; k++) {
    ways += choose(opponentDiceCount, k) * 5 ** (opponentDiceCount - k);
  }
  return ways / 6 ** opponentDiceCount;
}

// How many ways there are to pick k things out of n.
function choose(n, k) {
  let ways = 1;
  for (let i = 1; i <= k; i++) ways = (ways * (n - k + i)) / i;
  return ways;
}

function isRaise(bid, current) {
  return bid.quantity > current.quantity
    || (bid.quantity === current.quantity && bid.face > current.face);
}

function checkPlayer(player) {
  if (player !== 0 && player !== 1) throw new RangeError("a player is 0 or 1");
}

function checkHands(hands, dicePerPlayer) {
  const isDie = (die) => Number.isInteger(die) && die >= 1 && die <= 6;
  const isHand = (hand) =>
    Array.isArray(hand) && hand.length === dicePerPlayer && Array.from(hand).every(isDie);
  if (!Array.isArray(hands) || hands.length !== 2 || !Array.from(hands).every(isHand)) {
    throw new RangeError(`hands must be two lists of ${dicePerPlayer} dice from 1 to 6`);
  }
}
