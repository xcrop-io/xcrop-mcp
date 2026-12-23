# XCROP MCP server for X (Twitter) data

[Python and TypeScript MCP clients](examples/) with examples for giveaway verification, country trends and public profile analysis

[![npm](https://img.shields.io/npm/v/@xcrop/mcp)](https://www.npmjs.com/package/@xcrop/mcp) [![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![XCROP MCP server on Glama](https://glama.ai/mcp/servers/xcrop-io/xcrop-mcp/badges/score.svg)](https://glama.ai/mcp/servers/xcrop-io/xcrop-mcp)

An [MCP](https://modelcontextprotocol.io) server that gives Claude, Cursor, VS Code and other MCP clients read access to public X (Twitter) data through the [XCROP API](https://xcrop.io): profiles, posts, search, followers, trends, and checks for follows, reposts, replies and quotes.

[Hosted connection and OAuth setup](https://xcrop.io/mcp) · [MCP tool reference](https://xcrop.io/docs/mcp-server) · [Choosing a tool for an X data question](https://xcrop.io/answers/twitter-mcp-tools)

Check [service status](https://xcrop.io/status) before using post search. During maintenance, `/v2/search` returns `503 SEARCH_MAINTENANCE`

- 14 read-only tools, nothing is ever posted
- Runs on your own XCROP API key, free plan included (10,000 credits a month)
- Zero dependencies, Node.js 18.17 or newer

There are two ways to connect:

| | When to use |
|---|---|
| **This package** `npx -y @xcrop/mcp` | A local (stdio) server: Claude Desktop, Claude Code, Cursor, VS Code, or any client that runs MCP servers as a process |
| **Hosted server** `https://xcrop.io/api/mcp` | Your client supports remote MCP servers over HTTP and you want nothing to install. Setup: [xcrop.io/mcp](https://xcrop.io/mcp) |

This package runs the MCP server on your machine: the 14 tools (`src/server.js`) answer here, and each tool call becomes one request to the public [XCROP REST API](https://xcrop.io/docs) (`https://xcrop.io/api/v2/...`) with your key. `src/server.js` is generated from the same code as the hosted server, so both ways expose identical tools.

## Get an API key

Sign up at [xcrop.io](https://xcrop.io) and create a key in the [dashboard](https://xcrop.io/dashboard). Keys start with `xc_live_`.

## Setup

### Claude Code

```bash
claude mcp add xcrop -e XCROP_API_KEY=xc_live_YOUR_KEY -- npx -y @xcrop/mcp
```

### Claude Desktop

Add to `claude_desktop_config.json` (Settings, Developer, Edit Config), then restart Claude:

```json
{
  "mcpServers": {
    "xcrop": {
      "command": "npx",
      "args": ["-y", "@xcrop/mcp"],
      "env": { "XCROP_API_KEY": "xc_live_YOUR_KEY" }
    }
  }
}
```

### Cursor

Add to `~/.cursor/mcp.json` (or `.cursor/mcp.json` in a project):

```json
{
  "mcpServers": {
    "xcrop": {
      "command": "npx",
      "args": ["-y", "@xcrop/mcp"],
      "env": { "XCROP_API_KEY": "xc_live_YOUR_KEY" }
    }
  }
}
```

### VS Code

Add to `.vscode/mcp.json`, then use Copilot Chat in agent mode:

```json
{
  "servers": {
    "xcrop": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@xcrop/mcp"],
      "env": { "XCROP_API_KEY": "xc_live_YOUR_KEY" }
    }
  }
}
```

On Windows, if the client cannot start `npx`, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "@xcrop/mcp"]`.

## Tools

Every call spends credits from your key; the cost is in each tool's description, so the model sees it too.

| Tool | What it returns | Credits |
|---|---|---|
| `get_user` | Profile: name, bio, followers, following, post count, verification, creation date | 18 |
| `get_user_tweets` | Latest posts of an account | 15 per post |
| `search_tweets` | Post search with X operators (`from:`, `lang:`, `min_faves:`, `since:` ...) | 15 per post |
| `search_users` | Accounts matching a name or keyword | 18 per account |
| `get_tweet` | One post with author, counts and media | 15 |
| `get_tweet_replies` | Replies under a post | 15 per reply |
| `get_tweet_quotes` | Posts quoting a post | 15 per quote |
| `get_tweet_retweeters` | Accounts that reposted a post | 1 per account |
| `get_followers` | Followers of an account | 1 per follower |
| `get_following` | Accounts an account follows | 1 per account |
| `check_follow` | Does account A follow account B (both directions) | 50 |
| `check_interaction` | Did an account repost, reply to or quote a post | 50 |
| `get_trending` | Trending topics, worldwide or by country | 100 |
| `get_credits` | Credits left on your key | free |

List tools take `count` and return `next_cursor`; the model asks for the next page only when it needs it. Prices can change: the server's tool list and [xcrop.io/pricing](https://xcrop.io/pricing) are the reference.

## Example prompts

- "Get the profile of @nasa and its 20 latest posts"
- "Did @alice repost https://x.com/xcropio/status/123... ?"
- "Search posts about 'MCP server' from the last week with at least 50 likes"
- "What is trending in Japan right now?"

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `XCROP_API_KEY` | none | Your key (`xc_live_...`). Without it the tools answer with setup instructions |
| `XCROP_API_URL` | `https://xcrop.io/api` | Base URL of the XCROP REST API |

The key is sent only to `XCROP_API_URL`, as an `Authorization: Bearer` header, and is never printed or shown to the model.

Upgrading from 1.0.x: `XCROP_MCP_URL` is no longer used. A key given there as `?key=` is still picked up, with a notice on stderr; move it to `XCROP_API_KEY`.

## How it works

```
MCP client ──stdio──▶ xcrop-mcp (this package)
                        ├─ initialize, tools/list: answered locally
                        └─ tools/call ──HTTPS + your key──▶ https://xcrop.io/api/v2/...
```

Tool inputs are validated before any request (handles, post ids, page sizes are clamped), so a model cannot page through thousands of results on its own and spend your credits. Long replies are trimmed to fit the client and say so.

## Development

```bash
npm test                      # unit tests, no network
node bin/xcrop-mcp.js         # run the server; type JSON-RPC lines on stdin
```

## Links

- MCP setup guide: [xcrop.io/mcp](https://xcrop.io/mcp) and [xcrop.io/docs/mcp-server](https://xcrop.io/docs/mcp-server)
- REST API docs: [xcrop.io/docs](https://xcrop.io/docs)
- SDKs: [JavaScript](https://github.com/xcrop-io/xcrop-js), [Python](https://github.com/xcrop-io/xcrop-python), [Go](https://github.com/xcrop-io/xcrop-go)
- MCP Registry: `io.xcrop/x-data`

## License

MIT
