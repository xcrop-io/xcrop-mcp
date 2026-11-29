# Installing the XCROP MCP server (for AI agents such as Cline)

1. Ask the user for an XCROP API key (`xc_live_...`). They get one free at https://xcrop.io/dashboard (the free plan includes 10,000 credits a month). Do not invent a key.
2. Add this entry to the MCP settings file (for Cline: `cline_mcp_settings.json`), keeping any servers already there:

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

3. Requirements: Node.js 18.17 or newer. Nothing to clone or build; `npx` downloads the package.
4. Check: the server lists 14 read-only tools. Call `get_credits` to confirm the key works, then for example `get_user` with `username: "nasa"`.

Without a key the tools still load but answer with setup instructions. All tools are read-only; nothing is ever posted to X.
