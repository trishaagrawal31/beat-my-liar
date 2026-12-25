// Plays through the real MCP connection, the way an agent does.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Game, probabilityBidTrue } from "../web/js/game.js";
import { makeLink } from "../web/js/share.js";
import { Table } from "./table.js";

const LOG = join(mkdtempSync(join(tmpdir(), "liar-")), "games.jsonl");
let client;

before(async () => {
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("server.js", import.meta.url))],
    env: { ...process.env, BEAT_MY_LIAR_LOG: LOG },
  }));
});
after(() => client.close());

async function call(name, args = {}) {
  const { content, isError = false } = await client.callTool({ name, arguments: args });
  return { text: content[0].text, isError };
}

// Raises by the smallest step until the bid needs half the dice, then calls.
async function playToTheEnd(text) {
  while (!text.includes("THE GAME.")) {
    const current = text.match(/Raise (\d+) x (\d)s/);
    if (!current) {
      text = (await call(text.includes("only call liar") ? "call_liar" : "bid", { quantity: 1, face: 1 })).text;
      continue;
    }
    const [quantity, face] = current.slice(1).map(Number);
    const [mine, theirs] = [text.match(/Your dice: ([\d ]+)/)[1].split(" ").length,
      Number(text.match(/has (\d) (?:die|dice), hidden/)[1])];
    const most = mine + theirs;
    const next = face < 6 ? { quantity, face: face + 1 } : { quantity: quantity + 1, face: 1 };
    ({ text } = quantity * 2 > most ? await call("call_liar") : await call("bid", next));
  }
  return text;
}

test("it offers the five tools", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), ["bid", "call_liar", "look", "new_game", "stats"]);
});

test("nothing works before a game starts, and it says what to do", async () => {
  for (const name of ["look", "call_liar"]) {
    const { text, isError } = await call(name);
    assert.equal(isError, true);
    assert.match(text, /new_game/);
  }
});

test("illegal moves are refused and change nothing", async () => {
  await call("new_game");
  const before = (await call("look")).text;
  for (const args of [
    { quantity: 0, face: 1 }, { quantity: 1, face: 7 }, { quantity: 11, face: 1 },
    { quantity: 1.5, face: 2 }, { quantity: "three", face: 2 }, {},
  ]) {
    const refused = await client.callTool({ name: "bid", arguments: args })
      .then(({ isError }) => isError, () => true); // some bad input is refused by MCP itself
    assert.equal(refused, true, JSON.stringify(args));
  }
  assert.equal((await call("look")).text, before);
});

test("full and quick games can be finished, and the server keeps the score", async () => {
  for (const quick of [false, true, true]) {
    await playToTheEnd((await call("new_game", { quick })).text);
    assert.match((await call("look")).text, /game is over/);
    assert.equal((await call("bid", { quantity: 1, face: 1 })).isError, true);
  }
  await call("new_game");
  await call("new_game"); // leaves the last one unfinished
  const { text } = await call("stats");
  assert.match(text, /3 finished games/);
  const log = readFileSync(LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(log.map(({ result }) => (["won", "lost"].includes(result) ? "ended" : result)),
    ["started", "abandoned", "started", "ended", "started", "ended", "started", "ended",
      "started", "abandoned", "started"]);
  assert.match(text, /still being played/);
});

test("a share link brings somebody's copy, and a broken one is refused", async () => {
  const link = makeLink("https://example.com/", { name: "Trisha", dials: [3, 0, 0, 0, 0, 0] });
  const { text } = await call("new_game", { copy_link: link });
  assert.match(text, /against Trisha's copy/);
  await playToTheEnd(text);
  assert.equal((await call("new_game", { copy_link: "https://example.com/#1.2.3" })).isError, true);
  // Neither an empty link nor a misspelt option may quietly become a game against the House.
  assert.equal((await call("new_game", { copy_link: "" })).isError, true);
  assert.equal((await call("new_game", { link })).isError, true);
});

test("moves sent without waiting are played in order", async () => {
  let text;
  do ({ text } = await call("new_game", { quick: true })); while (!text.includes("you open"));
  const [bid, liar] = await Promise.all([call("bid", { quantity: 4, face: 6 }), call("call_liar")]);
  assert.match(bid.text, /ROUND OVER/); // nothing beats that bid, so the House has to call it
  assert.match(liar.text, /game is over/);
});

test("the opponent's dice are never told before the round ends", () => {
  // Two tables that differ only in the hidden dice must say exactly the same.
  const table = new Table();
  const tellWith = (hidden) => {
    table.newGame();
    table.game = new Game({ starter: 0, hands: [[1, 2, 3, 4, 5], hidden] });
    return table.look();
  };
  assert.equal(tellWith([6, 6, 6, 6, 6]), tellWith([1, 1, 2, 2, 3]));

  // Over whole games, hands are shown exactly once per finished round.
  for (let i = 0; i < 100; i++) {
    let told = table.newGame({ small: i % 2 === 0 });
    while (table.game.winner === null) {
      const [move] = table.game.legalMoves();
      const call = table.game.currentBid && Math.random() < 0.5;
      told += call || move === "liar" ? table.callLiar() : table.bid(move.quantity, move.face);
      assert.equal(told.split("Theirs were").length - 1, table.game.history.length);
    }
  }
});

// --- Exact texts, on dice chosen by hand -------------------------------------------------

// A table where a chosen deal has just been made.
function deal({ starter, hands, small = false, link = null }) {
  const table = new Table();
  table.newGame({ small, link });
  table.game = small ? Game.small({ starter, hands }) : new Game({ starter, hands });
  return table;
}
const linkWith = (dials) => makeLink("https://example.com/", { name: "Ann", dials });

test("a caught bluff of mine is told exactly right", () => {
  const table = deal({ starter: 0, hands: [[6, 6, 6, 6, 1], [2, 3, 4, 5, 6]] });
  assert.deepEqual(table.bid(10, 6).split("\n").slice(0, 4), [
    'The House calls "Liar!"',
    "ROUND OVER. The House called your bid of 10 x 6s. The real count was 5, so the bid was false.",
    "Your dice were 1 6 6 6 6. Theirs were 2 3 4 5 6.",
    "You lose a die.",
  ]);
  assert.match(table.look(), /Your dice: \d \d \d \d\. The House has 5 dice, hidden/);
  assert.equal(table.houseWasCaught, false);
});

test("a caught bluff of the House is told exactly right, and remembered", () => {
  const table = deal({ starter: 1, hands: [[6, 1, 1, 1, 1], [2, 2, 3, 3, 4]] });
  table.game.play({ quantity: 4, face: 6 });
  assert.equal(table.look(), [
    "Round 1. It is your turn.",
    "Your dice: 1 1 1 1 6. The House has 5 dice, hidden.",
    "Bids this round: them 4 x 6s.",
    "Raise 4 x 6s (bid 5 to 10 of any face), or call liar.",
  ].join("\n"));
  const lines = table.callLiar().split("\n");
  assert.deepEqual(lines.slice(0, 3), [
    "ROUND OVER. You called their bid of 4 x 6s. The real count was 1, so the bid was false.",
    "Your dice were 1 1 1 1 6. Theirs were 2 2 3 3 4.",
    "The House loses a die.",
  ]);
  // The House starts the next round, with one die fewer, and still doesn't show its hand.
  assert.match(lines[3], /^The House bids \d+ x \ds\.$/);
  assert.match(lines.slice(4).join("\n"), /Bids this round: them [^.]+\./);
});

test("winning and losing are said and recorded the right way round", () => {
  for (const [face, text, result] of [[6, "YOU WIN THE GAME.", "won"], [5, "YOU LOSE THE GAME.", "lost"]]) {
    // Three dice show the face. The House bids four of them (false) or three (true), and I call.
    const table = deal({ starter: 1, small: true, hands: [[face, face], [face, 1]] });
    table.game.play({ quantity: face === 6 ? 4 : 3, face });
    assert.ok(table.callLiar().includes(text));
    assert.deepEqual(table.records, [{ opponent: "The House", small: true, result, rounds: 1 }]);
  }
});

test("a copy plays by its own dials", () => {
  const callsIn20 = (suspicion) => {
    let calls = 0;
    for (let i = 0; i < 20; i++) {
      const table = deal({ starter: 0, link: linkWith([0, 0, suspicion, 0, 0, 0]), hands: [[1, 1, 2, 3, 4], [2, 3, 4, 5, 6]] });
      calls += table.bid(3, 1).startsWith('Ann\'s copy calls "Liar!"');
    }
    return calls;
  };
  assert.ok(callsIn20(6) >= 18);
  assert.ok(callsIn20(-6) <= 5);
});

test("a copy remembers being caught when it chooses its next move", () => {
  const link = linkWith([0, 0, 0, 0, 0, 6]); // bluffs right after being caught, if anything works
  let bluffs = 0;
  for (let i = 0; i < 20; i++) {
    const table = deal({ starter: 1, link, hands: [[6, 1, 1, 1, 1], [2, 2, 3, 3, 4]] });
    table.game.play({ quantity: 4, face: 6 });
    table.callLiar();
    const { bid } = table.game.bids[0];
    bluffs += probabilityBidTrue(table.game.hands[1], 5, bid) < 0.5;
  }
  assert.ok(bluffs >= 15, `${bluffs} of 20`);
});

test("each mode uses its own network", () => {
  for (const [small, unused] of [[true, "full"], [false, "small"]]) {
    const table = new Table();
    table.networks[unused] = null; // using it would crash
    for (let i = 0; i < 10; i++) assert.match(table.newGame({ small }), small ? /2 dice each/ : /5 dice each/);
  }
});

test("a log that can't be written is reported before any game starts", () => {
  assert.throws(() => new Table({ logFile: join(tmpdir(), "no", "such", "folder", "x.jsonl") }));
});
