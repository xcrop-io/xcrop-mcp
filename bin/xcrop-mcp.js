#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { createBridge } from '../src/bridge.js'
import { runStdio } from '../src/stdio.js'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

if (process.argv.includes('--version') || process.argv.includes('-v')) {
  process.stdout.write(`${version}\n`)
  process.exit(0)
}

let forward
try {
  forward = createBridge({ url: process.env.XCROP_MCP_URL, apiKey: process.env.XCROP_API_KEY, userAgent: `xcrop-mcp/${version} (stdio)` })
} catch (e) {
  process.stderr.write(`xcrop-mcp: bad XCROP_MCP_URL: ${e instanceof TypeError && /user:password/.test(e.message) ? e.message : 'not a valid URL'}\n`)
  process.exit(1)
}
process.stderr.write(`xcrop-mcp ${version}: forwarding to ${forward.displayUrl} (API key ${forward.hasKey ? 'set' : 'MISSING, set XCROP_API_KEY'})\n`)

await runStdio(forward)
