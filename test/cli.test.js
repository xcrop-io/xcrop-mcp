import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const BIN = fileURLToPath(new URL('../bin/xcrop-mcp.js', import.meta.url))
const KEY = 'xc_live_clitest'

test('cli end to end: stdout carries only protocol lines, stderr never shows the key, exits after stdin closes', async () => {
  const seen = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d })
    req.on('end', () => {
      const m = JSON.parse(body)
      seen.push({ auth: req.headers.authorization, url: req.url })
      if (!('id' in m)) { res.writeHead(202).end(); return }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { ok: true } }))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/api/mcp?key=${KEY}`
  const child = spawn(process.execPath, [BIN], { env: { ...process.env, XCROP_MCP_URL: url, XCROP_API_KEY: '' } })
  let out = ''
  let err = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { err += d })
  child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n')
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  child.stdin.end('{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n')
  const code = await new Promise((r) => child.on('close', r))
  server.close()
  assert.equal(code, 0)
  const lines = out.trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(lines.map((l) => l.id).sort(), [1, 2])
  assert.ok(!err.includes(KEY), 'key printed on stderr')
  assert.match(err, /API key set/)
  assert.equal(seen.length, 3)
  assert.ok(seen.every((s) => s.auth === `Bearer ${KEY}` && s.url === '/api/mcp'))
})
