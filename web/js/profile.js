// The liar profile: one line per dial, using my real counts. It stays quiet about any dial
// the data isn't sure about.

import { DIALS, fitDials, movedBy, rebuildObservation, toExample } from "./copy.js";

export const FIRST_PROFILE = 10; // rounds before there is a rough profile
export const FULL_PROFILE = 30; // rounds before it stops saying "still learning you"

// How many spreads a dial must move before I'm told about it. In simulated players with
// no habit, about 3 in 100 wrongly passed one of these after 30 rounds. Size of lie leans
// below 0 for everybody, so going down needs more proof.
const SURE = 2;
const SURE_OF_SMALL_LIES = 2.5;

// The dials are fitted together, so one can move just to make up for another. So I'm only told
// about a dial if I can also see the difference in plain counts: 10 points between my
// percentage and the House's, or a fifth of a die for the size of a lie.
const VISIBLE_GAP = 0.1;
const VISIBLE_GAP_IN_DICE = 0.2;

// data is what storage.load() gives. networks is { small, full }.
export function buildProfile(data, networks) {
  const turns = data.choices.map((choice) => {
    const example = toExample(choice.small ? networks.small : networks.full, choice);
    return describeTurn(choice, example);
  });
  const fit = fitDials(turns.map(({ example }) => example));
  const moved = movedBy(fit);
  const lines = DIALS
    .map((key, i) => ({ key, moved: moved[i], ...LINES[key](turns, moved[i] > 0) }))
    .filter(isSure)
    .sort((a, b) => Math.abs(b.moved) - Math.abs(a.moved)); // the clearest habit first
  return { dials: fit.dials, lines, rounds: data.rounds, rough: data.rounds < FULL_PROFILE };
}

function isSure({ key, moved, mine, house }) {
  const needed = key === "lieSize" && moved < 0 ? SURE_OF_SMALL_LIES : SURE;
  if (Math.abs(moved) < needed) return false;
  const gap = key === "lieSize" ? VISIBLE_GAP_IN_DICE : VISIBLE_GAP;
  return (moved > 0 ? mine - house : house - mine) >= gap;
}

// --- Counting ----------------------------------------------------------------------------

// One of my turns, with what I did and what the House would have done in my place.
function describeTurn(choice, example) {
  const [bluff, , liar, , honest] = example.features[example.picked];
  return {
    example,
    bid: liar === 0,
    bluff: bluff === 1,
    honest: honest === 1,
    overshoot: overshoot(choice),
    canCall: choice.bids.length > 0,
    cornered: !choice.small && choice.dice.length <= 2,
    afterCaught: choice.afterCaught,
  };
}

// How many dice my bid went past the expected count, without the cap the dial uses.
function overshoot(choice) {
  if (choice.move === "liar") return 0;
  const [quantity, face] = choice.move;
  const { myDice, opponentDiceCount } = rebuildObservation(choice);
  return quantity - myDice.filter((die) => die === face).length - opponentDiceCount / 6;
}

const BLUFF = 0, SIZE = 1, LIAR = 2, HONEST = 4; // places in a move's features
const total = (numbers) => numbers.reduce((sum, number) => sum + number, 0);
const count = (turns, test) => turns.filter(test).length;

// Across these turns, how much of a feature the House would show per unit of `among`.
// Example: of the times the House would bid, how often would that bid be a bluff?
function houseAverage(turns, feature, among) {
  const chanceTotal = (value) => total(turns.map(({ example }) =>
    total(example.features.map((move, i) => Math.exp(example.logBase[i]) * value(move)))));
  const whole = chanceTotal(among);
  return whole === 0 ? 0 : chanceTotal((move) => among(move) * move[feature]) / whole;
}
const isBid = (move) => 1 - move[LIAR];

function bluffRate(turns) {
  const bids = turns.filter(({ bid }) => bid);
  const bluffs = count(bids, ({ bluff }) => bluff);
  return { bids: bids.length, bluffs, mine: bluffs / bids.length, house: houseAverage(bids, BLUFF, isBid) };
}

// --- The lines -----------------------------------------------------------------------------
// Each gives my number, the House's number for the same turns, and the words.

const percent = (share) => `${Math.round(share * 100)}%`;
const few = (n) => (n === 0 ? "none" : `only ${n}`);
const times = (n) => (n === 1 ? "once" : `${n} times`);
const versus = (mine, house) => `You ${percent(mine)}, the House ${percent(house)}`;

const LINES = {
  bluffing(turns, up) {
    const { bids, bluffs, mine, house } = bluffRate(turns);
    return {
      mine, house, title: up ? "Born liar" : "Suspiciously honest",
      text: up
        ? `You bluffed on ${bluffs} of your ${bids} bids. Your trousers are a fire hazard.`
        : `You bluffed on ${few(bluffs)} of your ${bids} bids. This is a lying game. You know that, right?`,
      note: versus(mine, house),
    };
  },
  lieSize(turns, up) {
    const bluffs = turns.filter(({ bluff }) => bluff);
    const mine = total(bluffs.map((turn) => turn.overshoot)) / bluffs.length;
    // The dial stops counting at 3, so the comparison does too.
    const capped = total(bluffs.map((turn) => Math.min(turn.overshoot, 3))) / bluffs.length;
    const house = houseAverage(turns, SIZE, (move) => move[BLUFF]);
    return {
      mine: capped, house, title: up ? "Goes big" : "Tiny fibs",
      text: up
        ? `Your bluffs overshoot by ${mine.toFixed(1)} dice on average. Subtle as a brass band.`
        : `Your bluffs overshoot by only ${mine.toFixed(1)} dice on average. Those aren't lies, they're rounding errors.`,
      note: `Counted over ${bluffs.length} ${bluffs.length === 1 ? "bluff" : "bluffs"}`,
    };
  },
  suspicion(turns, up) {
    const chances = turns.filter(({ canCall }) => canCall);
    const calls = count(chances, ({ bid }) => !bid);
    const mine = calls / chances.length;
    const house = houseAverage(chances, LIAR, () => 1);
    return {
      mine, house, title: up ? "Trusts nobody" : "Believes anything",
      text: up
        ? `You called Liar! ${times(calls)} in ${chances.length} chances. Who hurt you?`
        : `You called Liar! ${calls === 0 ? "0 times" : `only ${times(calls)}`} in ${chances.length} chances. The House has a bridge to sell you.`,
      note: versus(mine, house),
    };
  },
  pressure(turns, up) {
    const { bids, bluffs, mine, house } = bluffRate(turns.filter(({ cornered }) => cornered));
    return {
      mine, house, title: up ? "Dangerous when cornered" : "Folds under pressure",
      text: up
        ? `Down to your last two dice, you bluffed on ${bluffs} of ${bids} bids. Nothing left to lose, apparently.`
        : `Down to your last two dice, you bluffed on ${few(bluffs)} of ${bids} bids. A strange time to find your conscience.`,
      note: versus(mine, house),
    };
  },
  honest(turns, up) {
    const bids = turns.filter(({ bid }) => bid);
    const held = count(bids, ({ honest }) => honest);
    const mine = held / bids.length;
    const house = houseAverage(bids, HONEST, isBid);
    return {
      mine, house, title: up ? "Open book" : "Disowns own dice",
      text: up
        ? `${held} of your ${bids.length} bids were on a face you held. You may as well play with your dice showing.`
        : `${held === 0 ? "None" : `Only ${held}`} of your ${bids.length} bids were on a face you held. Your own dice feel betrayed.`,
      note: versus(mine, house),
    };
  },
  afterCaught(turns, up) {
    const { bids, bluffs, mine, house } = bluffRate(turns.filter((turn) => turn.afterCaught));
    return {
      mine, house, title: up ? "No shame" : "Lesson learned",
      text: up
        ? `Right after being caught, you bluffed again on ${bluffs} of ${bids} bids. Shame isn't one of your dice.`
        : `Right after being caught, you bluffed on ${few(bluffs)} of ${bids} bids. The telling-off worked.`,
      note: versus(mine, house),
    };
  },
};
