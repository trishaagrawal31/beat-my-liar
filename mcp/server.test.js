// Plays through the real MCP connection, the way an agent does.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Game } from "../web/js/game.js";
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
    const most = Number(text.match(/most dice you can bid is (\d+)/)[1]);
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
  assert.deepEqual(log.map(({ result }) => result === "abandoned"), [true, false, false, false, true]);
});

test("a share link brings somebody's copy, and a broken one is refused", async () => {
  const link = makeLink("https://example.com/", { name: "Trisha", dials: [3, 0, 0, 0, 0, 0] });
  const { text } = await call("new_game", { copy_link: link });
  assert.match(text, /against Trisha's copy/);
  await playToTheEnd(text);
  assert.equal((await call("new_game", { copy_link: "https://example.com/#1.2.3" })).isError, true);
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
