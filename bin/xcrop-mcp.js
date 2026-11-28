#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { createBridge } from '../src/bridge.js'
import { runStdio } from '../src/stdio.js'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

if (process.argv.includes('--version') || process.argv.includes('-v')) {
  process.stdout.write(`${version}\n`)
  process.exit(0)
}

// 1.0.x took XCROP_MCP_URL (the hosted MCP server, often with ?key=). Keep such configs working: take its key, ignore
// its path (1.1 calls the REST API, not the MCP URL) and say so once.
let apiKey = process.env.XCROP_API_KEY || ''
if (process.env.XCROP_MCP_URL && !process.env.XCROP_API_URL) {
  let legacyKey = ''
  try { legacyKey = new URL(process.env.XCROP_MCP_URL).searchParams.get('key') || '' } catch { /* not a URL: nothing to take */ }
  if (!apiKey && legacyKey) apiKey = legacyKey
  process.stderr.write('xcrop-mcp: XCROP_MCP_URL is no longer used since 1.1.0 (the tools call the XCROP API directly); set XCROP_API_KEY instead\n')
}

let forward
try {
  forward = createBridge({ apiBase: process.env.XCROP_API_URL, apiKey, userAgent: `xcrop-mcp/${version} (stdio)` })
} catch (e) {
  process.stderr.write(`xcrop-mcp: bad XCROP_API_URL: ${e instanceof TypeError && /user:password/.test(e.message) ? e.message : 'not a valid URL'}\n`)
  process.exit(1)
}
process.stderr.write(`xcrop-mcp ${version}: XCROP API at ${forward.displayUrl} (API key ${forward.hasKey ? 'set' : 'MISSING, set XCROP_API_KEY'})\n`)

await runStdio(forward)
