// Draws the game and reports taps. It knows nothing about the AI, and it only ever
// receives the House's dice once a round is over. All text goes in through textContent,
// so nothing can sneak HTML into the page.

const $ = (id) => document.getElementById(id);
const FACE_NAMES = ["", "one", "two", "three", "four", "five", "six"];

// Where the pips go on each face, counting the squares of a 3 by 3 grid from 0 to 8.
const PIPS = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

// A quick second tap was aimed at the old button, not at the one that replaced it.
const DOUBLE_TAP_TIME = 350;
let ignoreTapsUntil = 0;

let raises = []; // the legal bids this turn
// What to call whoever sits opposite me: at the start of a sentence, inside one, and in
// tight spaces.
const HOUSE = { start: "The House", inside: "the House", short: "House" };
let rival = HOUSE;

let choice = null; // the bid I'm building, { quantity, face }. Null if no bid is legal.

// --- Taps ----------------------------------------------------------------------------

// `handlers` has one function per data-action in index.html, plus `bid` and `liar`.
export function connect(handlers) {
  document.addEventListener("click", dropDoubleTaps, true);
  document.addEventListener("keydown", dropHeldEnter);
  for (const button of document.querySelectorAll("[data-action]")) {
    button.addEventListener("click", () => handlers[button.dataset.action]());
  }
  $("bid").addEventListener("click", () => choice?.face && handlers.bid(choice));
  $("liar").addEventListener("click", () => handlers.liar());
  $("share-form").addEventListener("submit", (event) => {
    event.preventDefault();
    handlers.share($("share-name").value);
  });
  $("link").addEventListener("focus", () => $("link").select());
  $("fewer").addEventListener("click", () => changeQuantity(-1));
  $("more").addEventListener("click", () => changeQuantity(+1));
  $("faces").append(...[1, 2, 3, 4, 5, 6].map(makeFaceButton));
  $("start-dice").append(...[5, 5, 2].map((face) => makeDie(face)));
}

function dropDoubleTaps(event) {
  // timeStamp is when the finger landed, even if a slow phone only gets to it later.
  if (event.timeStamp >= ignoreTapsUntil) return;
  if (event.target.closest("#faces, .quantity")) return; // picking is harmless, so never slow it
  event.preventDefault();
  event.stopPropagation();
}

function dropHeldEnter(event) {
  if (event.key === "Enter" && event.repeat) event.preventDefault();
}

function buttonsChanged() {
  // The House may move behind an open question, but the question's own buttons stay put.
  if ($("confirm").open) return;
  ignoreTapsUntil = performance.now() + DOUBLE_TAP_TIME;
}

// --- Switching screens ---------------------------------------------------------------

// Shows one data-view section. A new screen, such as a profile, only needs a section in
// index.html and a function here that fills it in.
function showView(name) {
  for (const view of document.querySelectorAll("[data-view]")) {
    view.hidden = view.dataset.view !== name;
  }
  buttonsChanged();
}

export function showLoading() {
  showView("loading");
  announce("Setting the table");
}

export function showLoadError() {
  showView("error");
  announce("The AI couldn't be loaded. Check your connection and try again.");
}

// copy is null for the House. A friend's name comes from a link, so it is only ever written
// with textContent, which can't turn it into HTML.
export function setRival(copy) {
  if (!copy) rival = HOUSE;
  else if (copy.mine) rival = { start: "Your copy", inside: "your copy", short: "Copy" };
  else {
    const title = `${copy.name}'s copy`;
    rival = { start: title, inside: title, short: "Copy", friend: copy.name };
  }
  $("rules-rival").textContent = rival.inside;
  $("suspicion-title").textContent = `${rival.start}'s hunch that your bid was false`;
}

export function showStart({ rounds, firstProfile, fullProfile }) {
  if ($("confirm").open) $("confirm").close(); // going back can leave a question behind
  showView("start");
  window.scrollTo(0, 0);
  const isCopy = rival !== HOUSE;
  $("pitch").textContent = isCopy
    ? `${rival.friend} played this game until it learned to bluff like them. Can you beat ${rival.inside}?`
    : pitchText(rounds, firstProfile);
  $("open-profile").hidden = isCopy;
  $("make-own").hidden = !isCopy;
  $("open-profile").disabled = rounds < firstProfile;
  $("profile-progress").textContent = progressText(rounds, firstProfile, fullProfile);
  $("bad-link").hidden = true;
  $("rounds-played").textContent = rounds === 0
    ? "No rounds played yet."
    : `${rounds} ${rounds === 1 ? "round" : "rounds"} played so far.`;
  $("forget").hidden = rounds === 0;
  $("how-to").open = rounds === 0; // new players see the rules straight away
  announce("");
}

function pitchText(rounds, firstProfile) {
  const pitch = "Liar's Dice against an AI that taught itself to bluff.";
  if (rounds >= firstProfile) return `${pitch} You've got a copy to send to a friend.`;
  const left = firstProfile - rounds;
  return `${pitch} Play ${left} ${rounds ? "more " : ""}${left === 1 ? "round" : "rounds"} and you get `
    + "a copy that bluffs like you, to send to a friend.";
}

function progressText(rounds, firstProfile, fullProfile) {
  if (rounds < firstProfile) return `after ${firstProfile} rounds`;
  return rounds < fullProfile ? "still learning you" : "ready to share";
}

export function showBadLink() {
  $("bad-link").hidden = false;
}

// --- The profile ---------------------------------------------------------------------

export function showProfile({ lines, rounds, rough, fullProfile }) {
  showView("profile");
  window.scrollTo(0, 0);
  $("rough").hidden = !rough;
  $("rough").textContent = `Still learning you: ${rounds} of ${fullProfile} rounds`;
  $("profile-lines").replaceChildren(...lines.map(({ title, text, note }) => {
    const item = make("li");
    item.append(make("h2", "", title), make("p", "", text), make("p", "note", note));
    return item;
  }));
  $("no-lines").hidden = lines.length > 0;
  $("link-box").hidden = true;
  announce("Your liar profile");
}

export function showLink(link, message) {
  $("link-box").hidden = false;
  $("link").value = link;
  $("link-status").textContent = message;
}

export function confirm({ title, text, yes, no, onYes }) {
  const dialog = $("confirm");
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  $("confirm-yes").textContent = yes;
  $("confirm-no").textContent = no;
  dialog.returnValue = ""; // so that closing with Escape never counts as yes
  dialog.onclose = () => {
    buttonsChanged();
    if (dialog.returnValue === "yes") onYes();
  };
  buttonsChanged();
  dialog.showModal();
}

function announce(text) {
  $("announcer").textContent = text;
}

// --- During a round ------------------------------------------------------------------

export function showMyTurn(view, legalRaises) {
  drawTable(view);
  raises = legalRaises;
  // No face is picked for me. A ready-made bid would get tapped out of laziness, and my
  // copy would then learn a habit I don't have.
  choice = raises.length ? { quantity: lowestQuantity(raises), face: null } : null;
  $("controls").disabled = false;
  $("liar").disabled = !view.currentBid;
  drawChoice();
  setStatus(...myTurnText(view.currentBid));
  focusIfLost(choice ? $("faces").querySelector(":enabled") : $("liar"));
}

export function showHouseThinking(view) {
  drawTable(view);
  $("controls").disabled = true;
  setStatus(view.currentBid ? `${rival.start} studies your face…` : `${rival.start} opens…`);
}

export function showLiarCalled(view, iCalled) {
  drawTable(view);
  $("controls").disabled = true;
  setStatus(iCalled ? "You call Liar!" : `${rival.start} calls Liar!`);
  $("status").classList.add("shout");
}

function myTurnText(bid) {
  if (!bid) return ["You open. Say anything.", "You open. Make the first bid."];
  if (!choice) return ["Nothing beats that. Call it."];
  return ["Your turn. Raise it or call it.",
    `${rival.start} bids ${bidInWords(bid)}. Your turn: raise it or call Liar.`];
}

// `spoken` can say more than the screen, which already shows the bid as a picture.
function setStatus(text, spoken = text) {
  $("status").textContent = text;
  $("status").classList.remove("shout");
  announce(spoken);
}

function drawTable(view) {
  showView("table");
  clearResult();
  $("controls").hidden = false;
  $("status").hidden = $("bid-history").hidden = false;
  $("round-title").textContent = view.small ? "Quick game" : `Round ${view.round}`;
  $("my-label").textContent = `You · ${countDice(view.myDice.length)}`;
  $("house-label").textContent = `${rival.start} · ${countDice(view.houseDiceCount)}`;
  $("my-dice").replaceChildren(...view.myDice.map((face) => makeDie(face)));
  $("house-dice").replaceChildren(...Array.from({ length: view.houseDiceCount }, makeHiddenDie));
  drawCurrentBid(view);
  drawHistory(view.bids);
}

function drawCurrentBid({ currentBid, bids }) {
  if (!currentBid) {
    $("bid-owner").textContent = "No bid yet";
    $("current-bid").replaceChildren();
    return;
  }
  $("bid-owner").textContent = bids.at(-1).mine ? "You say" : `${rival.short} says`;
  $("current-bid").replaceChildren(...bidPicture(currentBid));
  $("current-bid").classList.toggle("two-digits", currentBid.quantity > 9);
}

function drawHistory(bids) {
  const list = $("bid-history");
  list.replaceChildren(...bids.map(({ mine, bid }) => {
    const item = make("li", mine ? "mine" : "");
    item.append(make("span", "", mine ? "You" : rival.short), ...bidPicture(bid));
    return item;
  }));
  list.scrollLeft = list.scrollWidth; // keep the newest bid in sight
}

// --- Choosing a bid ------------------------------------------------------------------

const isLegal = (quantity, face) =>
  raises.some((bid) => bid.quantity === quantity && bid.face === face);

const lowestQuantity = (bids) => Math.min(...bids.map((bid) => bid.quantity));

const raisesWith = (quantity) => raises.filter((bid) => bid.quantity === quantity);

function changeQuantity(step) {
  const quantity = (choice?.quantity ?? 0) + step;
  if (raisesWith(quantity).length === 0) return;
  // Keep my face if I can. If it's too low at this quantity, I have to pick again.
  choice = { quantity, face: isLegal(quantity, choice.face) ? choice.face : null };
  drawChoice();
}

function chooseFace(face) {
  if (!choice || !isLegal(choice.quantity, face)) return;
  choice = { quantity: choice.quantity, face };
  drawChoice();
}

// Anything that would be illegal is switched off, so an illegal bid can't be lined up.
function drawChoice() {
  const quantity = choice?.quantity ?? 0;
  $("quantity").textContent = choice ? quantity : "–";
  $("fewer").disabled = raisesWith(quantity - 1).length === 0;
  $("more").disabled = raisesWith(quantity + 1).length === 0;
  for (const button of $("faces").children) {
    const face = Number(button.dataset.face);
    button.disabled = !isLegal(quantity, face);
    button.setAttribute("aria-pressed", String(choice?.face === face));
  }
  const bidButton = $("bid");
  bidButton.disabled = !choice?.face;
  if (choice?.face) {
    bidButton.replaceChildren("Bid", ...bidPicture(choice));
    bidButton.setAttribute("aria-label", `Bid ${bidInWords(choice)}`);
  } else {
    bidButton.replaceChildren(choice ? "Pick a face" : "No higher bid");
    bidButton.removeAttribute("aria-label");
  }
}

function makeFaceButton(face) {
  const button = make("button", "face");
  button.type = "button";
  button.dataset.face = face;
  button.setAttribute("aria-label", plural(face));
  button.append(makeDie(face));
  button.addEventListener("click", () => chooseFace(face));
  return button;
}

// --- After a round -------------------------------------------------------------------

export function showResult(view, result) {
  drawTable(view);
  $("controls").hidden = true;
  $("status").hidden = $("bid-history").hidden = true;
  $("result").hidden = false;
  $("table").classList.add("showing-result");

  const reveal = (face) => makeDie(face, face === result.bid.face ? "match" : "dim");
  $("my-dice").replaceChildren(...view.myDice.map(reveal));
  $("house-dice").replaceChildren(...result.houseDice.map(reveal));
  $("stamp").textContent = result.bidWasTrue ? "True" : "False";
  $("stamp").className = result.bidWasTrue ? "stamp true" : "stamp";
  $("stamp").hidden = false;

  $("result-title").textContent = resultTitle(result);
  $("result-text").textContent = resultText(result);
  drawSuspicion(result.doubts);
  $("next").hidden = result.gameOver;
  $("again").hidden = !result.gameOver;
  // The second button is the best next step: a friend makes a copy, I look at my profile.
  const isFriendsCopy = Boolean(rival.friend);
  $("own").hidden = !result.gameOver || !isFriendsCopy;
  $("see-profile").hidden = !result.gameOver || isFriendsCopy || !result.canSeeProfile;
  $("home").hidden = !result.gameOver || !$("own").hidden || !$("see-profile").hidden;
  announce(`${resultTitle(result)} ${resultText(result)}`);
  focusIfLost(result.gameOver ? $("again") : $("next"));
}

// Last round's result is removed, not just hidden, so the page never holds more than it shows.
function clearResult() {
  $("table").classList.remove("showing-result");
  $("result").hidden = $("stamp").hidden = true;
  $("result-title").textContent = $("result-text").textContent = "";
  $("suspicion-list").replaceChildren();
}

function resultTitle({ gameOver, iWon, iCalled, iLost }) {
  if (gameOver) return iWon ? `You beat ${rival.inside}!` : `${rival.start} wins.`;
  if (iCalled) return iLost ? "That bid was true." : "Caught it out!";
  return iLost ? "You got caught." : "It should have believed you.";
}

function resultText({ iCalled, bid, actualCount, bidWasTrue, iLost, small, gameOver }) {
  const caller = iCalled ? "You called" : `${rival.start} called`;
  const owner = iCalled ? `${rival.inside}'s` : "your";
  const verb = actualCount === 1 ? "was" : "were";
  const count = actualCount === 0 ? "none" : `${bidWasTrue ? "" : "only "}${actualCount}`;
  const loser = iLost ? "You lose" : `${rival.start} loses`;
  let loss = "a die";
  if (gameOver) loss = small ? "a die and the game" : `${iLost ? "your" : "its"} last die`;
  return `${caller} ${owner} bid of ${bidInWords(bid)}. There ${verb} ${count}. `
    + `${loser} ${loss}.`;
}

function drawSuspicion(doubts) {
  $("suspicion").hidden = doubts.length === 0;
  $("suspicion-list").replaceChildren(...doubts.map(({ bid, chance }) => {
    const percent = Math.round(chance * 100);
    const row = make("li");
    const bar = make("span", "bar");
    const fill = make("span", "fill");
    fill.style.width = `${percent}%`;
    bar.append(fill);
    row.append(
      make("span", "", `${bid.quantity} × ${plural(bid.face, bid.quantity)}`),
      bar,
      make("span", "", `${percent}% suspicious`),
    );
    return row;
  }));
  $("suspicion").scrollTop = $("suspicion").scrollHeight; // the last bid is the one that was called
}

// --- Small helpers -------------------------------------------------------------------

function make(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function makeDie(face, extraClass = "") {
  const die = make("span", `die face-${face} ${extraClass}`);
  die.setAttribute("role", "img");
  die.setAttribute("aria-label", FACE_NAMES[face] + (extraClass === "match" ? ", counts" : ""));
  for (const square of PIPS[face]) {
    const pip = make("span", "pip");
    pip.style.gridArea = `${Math.floor(square / 3) + 1} / ${(square % 3) + 1}`;
    die.append(pip);
  }
  return die;
}

function makeHiddenDie() {
  const die = make("span", "die hidden-die");
  die.setAttribute("role", "img");
  die.setAttribute("aria-label", "hidden die");
  return die;
}

const bidPicture = ({ quantity, face }) =>
  [make("b", "", String(quantity)), make("i", "", "×"), makeDie(face)];

function plural(face, count = 2) {
  if (count === 1) return FACE_NAMES[face];
  return FACE_NAMES[face] + (face === 6 ? "es" : "s");
}

const bidInWords = ({ quantity, face }) => `${quantity} ${plural(face, quantity)}`;
const countDice = (count) => `${count} ${count === 1 ? "die" : "dice"}`;

// Keyboard players lose their place when the button they pressed is hidden or disabled.
function focusIfLost(button) {
  const focused = document.activeElement;
  const isLost = !focused || focused === document.body || focused.matches(":disabled")
    || focused.closest("[hidden]");
  if (isLost) button.focus({ preventScroll: true });
}
