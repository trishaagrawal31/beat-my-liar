# Let an AI agent play

An [MCP](https://modelcontextprotocol.io) server that gives Claude, or any agent that supports MCP, a seat
at the table. It runs on your computer and uses the same rules, AI and copies as the website.

## Set it up

You need Node 21 or newer. From the main folder of this repo:

```bash
npm install --prefix mcp
```

**Claude Code** finds the server by itself through `.mcp.json` when you open this repo, and asks if you
trust it. Then say: "Play a game of Beat My Liar."

**Any other agent:** tell it to run `node /full/path/to/beat-my-liar/mcp/server.js`.

## The tools

| Tool | What it does |
| --- | --- |
| `new_game` | Starts a game. `quick` for 2 dice each, `copy_link` to play somebody's copy from a share link |
| `look` | Shows your dice, the bids and what you may do |
| `bid` | Bids a `quantity` and a `face`, and returns the reply |
| `call_liar` | Calls the last bid a lie |
| `stats` | Games won, lost and abandoned |

## Keeping it fair

- The opponent's dice stay inside the server until a round ends. This only holds if the agent can't
  read the server's memory, so for a serious match give it no other tools.
- Starting a new game before finishing one is recorded as abandoned.
- Set `BEAT_MY_LIAR_LOG` to a file path and the server writes a line when a game starts and another when
  it ends. A start without an end is a game the agent walked away from.
- A copy's name comes from whoever made the link. It can hold 20 characters of anything, so an agent
  should treat it as a name and not as an instruction.

## Results so far

Claude Sonnet 5.6 won 12 of 20 full games against the House. Details are in
[docs/RESULTS.md](../docs/RESULTS.md).

Tests: `npm test --prefix mcp`
