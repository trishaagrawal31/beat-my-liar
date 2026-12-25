// Lets AI agents play Beat My Liar, through MCP (the Model Context Protocol).
// It runs on your own computer. To set it up, see README.md in this folder.
//
// Never use console.log here: standard output is the line the agent listens on.

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

import { Refused, Table } from "./table.js";

const RULES = `Liar's Dice for two. Each player has 5 hidden dice (2 in a quick game).
A bid claims that at least this many dice, counted across BOTH hands, show a face.
Each bid must raise the last: a higher quantity of any face, or the same quantity of a higher face.
Instead of raising, call liar. If the bid was true, the caller loses a die. If not, the bidder does.
The loser of a round starts the next. The last player with dice wins. No face is wild.
Bluffing is allowed, and your opponent does it.`;

// Turns a table action into a tool. A refused move goes back as an error the agent can read.
function answer(action) {
  try {
    return { content: [{ type: "text", text: action() }] };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { content: [{ type: "text", text: error.message }], isError: true };
  }
}

// Every tool gets a schema, even an empty one. MCP checks those in order, so moves sent quickly
// one after another are also played in order. Strict means a misspelt option is an error.
const NOTHING = z.strictObject({});

serveStdio(() => {
  const table = new Table({ logFile: process.env.BEAT_MY_LIAR_LOG || null });
  const server = new McpServer({ name: "beat-my-liar", version: "1.0.0" }, { instructions: RULES });

  server.registerTool("new_game", {
    title: "Start a game",
    description: `${RULES}\n\nStarts a new game. A game still being played counts as abandoned.`,
    inputSchema: z.strictObject({
      quick: z.boolean().default(false).describe("true for 2 dice each and one round"),
      copy_link: z.string().max(500).optional()
        .describe("A share link, to play somebody's copy instead of the House"),
    }),
  }, ({ quick, copy_link: link }) => answer(() => table.newGame({ small: quick, link })));

  server.registerTool("look", {
    title: "Look at the table",
    description: "Shows your dice, the bids this round, and what you may do. Changes nothing.",
    inputSchema: NOTHING,
    annotations: { readOnlyHint: true },
  }, () => answer(() => table.look()));

  server.registerTool("bid", {
    title: "Make a bid",
    description: "Claims that at least `quantity` dice across both hands show `face`. "
      + "Returns your opponent's reply, and the result if the round ends. "
      + "Read the reply before your next move.",
    inputSchema: z.strictObject({
      quantity: z.number().int().min(1).max(10),
      face: z.number().int().min(1).max(6),
    }),
  }, ({ quantity, face }) => answer(() => table.bid(quantity, face)));

  server.registerTool("call_liar", {
    title: "Call liar",
    description: "Says the last bid is false. Both hands are shown and one player loses a die.",
    inputSchema: NOTHING,
  }, () => answer(() => table.callLiar()));

  server.registerTool("stats", {
    title: "See the score",
    description: "Games won, lost and abandoned since the server started.",
    inputSchema: NOTHING,
    annotations: { readOnlyHint: true },
  }, () => answer(() => table.stats()));

  return server;
});
