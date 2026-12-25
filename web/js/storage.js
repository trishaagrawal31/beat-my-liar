// Saves my choices in this browser's localStorage. Nothing here is ever sent anywhere.
// The saved format is described in docs/WEB.md.

const KEY = "beat-my-liar";
const VERSION = 1;

// Used only when the browser refuses to save (private mode, storage full), so the
// rounds still count until the page is closed.
let unsaved = null;

const empty = () => ({ version: VERSION, rounds: 0, choices: [] });

export function load() {
  if (unsaved) return structuredClone(unsaved);
  try {
    const data = JSON.parse(localStorage.getItem(KEY));
    if (!isValid(data)) return empty();
    // One damaged choice shouldn't cost me all the others.
    return { ...data, choices: data.choices.filter((choice) => isValidChoice(choice, data.rounds)) };
  } catch {
    return empty(); // blocked storage, or text that isn't JSON
  }
}

// Adds one finished round. The round number is given here, because only the saved
// data knows how many rounds came before.
export function saveRound(choices) {
  const data = load();
  data.rounds += 1;
  for (const choice of choices) data.choices.push({ round: data.rounds, ...choice });
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    unsaved = null;
  } catch {
    unsaved = data;
  }
}

export function clear() {
  unsaved = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked, so there was nothing saved to remove.
  }
}

// --- Checking saved data -------------------------------------------------------------
// Anyone can edit localStorage, and later steps do maths on this data, so every choice
// must be one that could really have happened in a game.

const isWhole = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const isObject = (value) => typeof value === "object" && value !== null;

function isValid(data) {
  return isObject(data) && data.version === VERSION && isWhole(data.rounds, 0, Infinity)
    && Array.isArray(data.choices);
}

function isValidChoice(choice, rounds) {
  if (!isObject(choice) || !isWhole(choice.round, 1, rounds)) return false;
  if (typeof choice.small !== "boolean" || typeof choice.afterCaught !== "boolean") return false;
  if (!hasValidDice(choice) || !Array.isArray(choice.bids)) return false;

  const totalDice = choice.dice.length + choice.opponentDice;
  if (!areValidBids(choice.bids, totalDice)) return false;

  const lastBid = choice.bids.at(-1)?.slice(1);
  if (choice.move === "liar") return lastBid !== undefined;
  return isBid(choice.move, totalDice) && isRaise(choice.move, lastBid);
}

function hasValidDice({ small, dice, opponentDice }) {
  const countIsRight = (count) => (small ? count === 2 : isWhole(count, 1, 5));
  return Array.isArray(dice) && countIsRight(dice.length) && countIsRight(opponentDice)
    && dice.every((face) => isWhole(face, 1, 6));
}

// Players alternate and it is my turn, so counting back from the end the bids go
// them, me, them... Each one must also raise the one before.
function areValidBids(bids, totalDice) {
  return bids.every((entry, index) => {
    if (!Array.isArray(entry) || entry.length !== 3) return false;
    const [who, ...bid] = entry;
    const expected = (bids.length - index) % 2 === 1 ? "them" : "me";
    return who === expected && isBid(bid, totalDice) && isRaise(bid, bids[index - 1]?.slice(1));
  });
}

function isBid(bid, totalDice) {
  return Array.isArray(bid) && bid.length === 2
    && isWhole(bid[0], 1, totalDice) && isWhole(bid[1], 1, 6);
}

function isRaise([quantity, face], previous) {
  if (!previous) return true;
  const [oldQuantity, oldFace] = previous;
  return quantity > oldQuantity || (quantity === oldQuantity && face > oldFace);
}
