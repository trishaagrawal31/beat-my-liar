// What gets remembered about my moves. The format is described in docs/WEB.md.

import { LIAR, probabilityBidTrue } from "./game.js";

export function describeChoice(observation, move, { small, afterCaught }) {
  return {
    small,
    dice: [...observation.myDice].sort((a, b) => a - b),
    opponentDice: observation.opponentDiceCount,
    bids: observation.bids.map(({ player, bid }) => [
      player === observation.player ? "me" : "them", bid.quantity, bid.face,
    ]),
    move: move === LIAR ? "liar" : [move.quantity, move.face],
    afterCaught,
  };
}

// Losing a bid that looked likely from your own dice is bad luck, not a bluff.
export function wasCaughtBluffing({ bidder, bidWasTrue, bid, hands }, player) {
  if (bidder !== player || bidWasTrue) return false;
  return probabilityBidTrue(hands[player], hands[1 - player].length, bid) < 0.5;
}
