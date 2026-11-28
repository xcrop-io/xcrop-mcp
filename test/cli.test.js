import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const BIN = fileURLToPath(new URL('../bin/xcrop-mcp.js', import.meta.url))
const KEY = 'xc_live_clitest'

test('cli end to end: tools run locally against the REST API, stdout carries only protocol, the key is never printed', async () => {
  const seen = []
  const server = createServer((req, res) => {
    seen.push({ auth: req.headers.authorization, url: req.url, method: req.method })
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { total_remaining: 123 } }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const apiBase = `http://127.0.0.1:${server.address().port}/api?key=${KEY}`
  const child = spawn(process.execPath, [BIN], { env: { ...process.env, XCROP_API_URL: apiBase, XCROP_API_KEY: '' } })
  let out = ''
  let err = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { err += d })
  child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n')
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  child.stdin.write('{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n')
  child.stdin.end('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_credits","arguments":{}}}\n')
  const code = await new Promise((r) => child.on('close', r))
  server.close()
  assert.equal(code, 0)
  const byId = Object.fromEntries(out.trim().split('\n').map((l) => JSON.parse(l)).map((m) => [m.id, m]))
  assert.deepEqual(Object.keys(byId).sort(), ['1', '2', '3'])
  assert.equal(byId[2].result.tools.length, 14)
  assert.match(byId[3].result.content[0].text, /123/)
  assert.ok(!err.includes(KEY), 'key printed on stderr')
  assert.match(err, /API key set/)
  assert.deepEqual(seen, [{ auth: `Bearer ${KEY}`, url: '/api/v2/account/credits', method: 'GET' }])
})

test('cli: a 1.0.x config with XCROP_MCP_URL?key= still finds the key and is told about the rename', async () => {
  const child = spawn(process.execPath, [BIN], { env: { ...process.env, XCROP_MCP_URL: `https://xcrop.io/api/mcp?key=${KEY}`, XCROP_API_KEY: '', XCROP_API_URL: '' } })
  let err = ''
  child.stderr.on('data', (d) => { err += d })
  child.stdin.end('')
  await new Promise((r) => child.on('close', r))
  assert.match(err, /XCROP_MCP_URL is no longer used/)
  assert.match(err, /API key set/)
  assert.match(err, /https:\/\/xcrop\.io\/api /)
  assert.ok(!err.includes(KEY))
})
