import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { createBridge, NO_KEY_TEXT } from '../src/bridge.js'
import { runStdio } from '../src/stdio.js'

const KEY = 'xc_live_test'
const reply = (status, body) => async () => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) })

function recorder(handler) {
  const calls = []
  const fetchImpl = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return handler(url, init) }
  return { calls, fetchImpl }
}

test('forwards a request with the key as Bearer and returns the server reply', async () => {
  const { calls, fetchImpl } = recorder(reply(200, { jsonrpc: '2.0', id: 1, result: { tools: [] } }))
  const fwd = createBridge({ apiKey: KEY, fetchImpl, url: 'https://example.test/mcp' })
  const r = await fwd({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  assert.deepEqual(r, { jsonrpc: '2.0', id: 1, result: { tools: [] } })
  assert.equal(calls[0].url, 'https://example.test/mcp')
  assert.equal(calls[0].init.headers.authorization, `Bearer ${KEY}`)
  assert.equal(calls[0].body.method, 'tools/list')
})

test('no key: tools/list still goes to the server, tools/call is answered locally and never sent', async () => {
  const { calls, fetchImpl } = recorder(reply(200, { jsonrpc: '2.0', id: 1, result: { tools: [] } }))
  const fwd = createBridge({ fetchImpl })
  await fwd({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].init.headers.authorization, undefined)
  const r = await fwd({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_user', arguments: { username: 'x' } } })
  assert.equal(calls.length, 1)
  assert.equal(r.result.isError, true)
  assert.equal(r.result.content[0].text, NO_KEY_TEXT)
})

test('notification: 202 from the server means nothing is written', async () => {
  const { fetchImpl } = recorder(async () => ({ status: 202, text: async () => '' }))
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  assert.equal(await fwd({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
})

test('server error with id null gets the request id back', async () => {
  const { fetchImpl } = recorder(reply(413, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }))
  const r = await createBridge({ apiKey: KEY, fetchImpl })({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: {} })
  assert.equal(r.id, 7)
  assert.equal(r.error.code, -32600)
})

test('non-JSON reply (proxy error page) becomes a JSON-RPC error with the status', async () => {
  const { fetchImpl } = recorder(reply(502, '<html>Bad Gateway</html>'))
  const r = await createBridge({ apiKey: KEY, fetchImpl })({ jsonrpc: '2.0', id: 'a', method: 'tools/list' })
  assert.equal(r.id, 'a')
  assert.match(r.error.message, /HTTP 502/)
})

test('network failure on a tool call says it may have run; on a notification it stays silent', async () => {
  const fetchImpl = async () => { throw new TypeError('fetch failed') }
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  const r = await fwd({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_user' } })
  assert.equal(r.error.code, -32603)
  assert.match(r.error.message, /fetch failed/)
  assert.match(r.error.message, /get_credits/)
  assert.equal(await fwd({ jsonrpc: '2.0', method: 'notifications/cancelled' }), null)
})

test('timeout is reported as a timeout', async () => {
  const fetchImpl = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
  const r = await createBridge({ apiKey: KEY, fetchImpl, timeoutMs: 20 })({ jsonrpc: '2.0', id: 4, method: 'tools/list' })
  assert.match(r.error.message, /no answer in/)
})

test('batch: each message forwarded, notifications dropped, empty batch refused', async () => {
  const { calls, fetchImpl } = recorder(async (url, init) => {
    const m = JSON.parse(init.body)
    return 'id' in m ? { status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }) } : { status: 202, text: async () => '' }
  })
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  const r = await fwd([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }])
  assert.equal(calls.length, 2)
  assert.deepEqual(r, [{ jsonrpc: '2.0', id: 1, result: {} }])
  assert.equal((await fwd([])).error.code, -32600)
})

test('stdio: one reply per line, parse error answered, waits for pending replies after stdin closes', async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  let out = ''
  output.on('data', (d) => { out += d })
  const fwd = async (m) => { await new Promise((r) => setTimeout(r, 30)); return m.id === undefined ? null : { jsonrpc: '2.0', id: m.id, result: {} } }
  const done = runStdio(fwd, { input, output })
  input.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n')
  input.write('not json\n')
  input.write('\n')
  input.end('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  await done
  const lines = out.trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(lines.length, 2)
  assert.equal(lines[0].error.code, -32700)
  assert.deepEqual(lines[1], { jsonrpc: '2.0', id: 1, result: {} })
})

test('ids 0, null and strings come back unchanged; id-null server errors are remapped, also for id 0', async () => {
  const echo = recorder(async (url, init) => { const m = JSON.parse(init.body); return { status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }) } })
  const fwd = createBridge({ apiKey: KEY, fetchImpl: echo.fetchImpl })
  for (const id of [0, null, 'abc']) assert.equal((await fwd({ jsonrpc: '2.0', id, method: 'ping' })).id, id)
  const err = recorder(reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }))
  assert.equal((await createBridge({ apiKey: KEY, fetchImpl: err.fetchImpl })({ jsonrpc: '2.0', id: 0, method: 'ping' })).id, 0)
})

test('non-object messages get Invalid Request with id null and are not forwarded', async () => {
  const { calls, fetchImpl } = recorder(reply(200, {}))
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  const invalid = { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
  for (const m of [5, 'x', null, true]) assert.deepEqual(await fwd(m), invalid)
  assert.deepEqual(await fwd([1]), [invalid])
  assert.equal(calls.length, 0)
})

test('batch over 10 is refused without any call', async () => {
  const { calls, fetchImpl } = recorder(reply(200, {}))
  const big = Array.from({ length: 11 }, (_, i) => ({ jsonrpc: '2.0', id: i, method: 'tools/call', params: { name: 'get_user' } }))
  const r = await createBridge({ apiKey: KEY, fetchImpl })(big)
  assert.match(r.error.message, /Batch too large/)
  assert.equal(calls.length, 0)
})

test('key in the URL: used as the Bearer header, stripped from the URL, never in error text', async () => {
  const { calls, fetchImpl } = recorder(reply(200, { jsonrpc: '2.0', id: 1, result: {} }))
  const fwd = createBridge({ url: `https://example.test/mcp?key=${KEY}`, fetchImpl })
  assert.equal(fwd.hasKey, true)
  assert.equal(fwd.displayUrl, 'https://example.test/mcp')
  await fwd({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_credits' } })
  assert.equal(calls[0].url, 'https://example.test/mcp')
  assert.equal(calls[0].init.headers.authorization, `Bearer ${KEY}`)
  const down = createBridge({ url: `https://example.test/mcp?key=${KEY}`, fetchImpl: async () => { throw new TypeError('fetch failed') } })
  const r = await down({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_credits' } })
  assert.ok(!JSON.stringify(r).includes(KEY))
})

test('notifications/cancelled aborts the in-flight call, writes no reply for it and is not forwarded', async () => {
  const { calls, fetchImpl } = recorder((url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))))
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  const pending = fwd({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_followers' } })
  assert.equal(await fwd({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 9 } }), null)
  assert.equal(await pending, null)
  assert.equal(calls.length, 1)
})

test('key with a line break or non-ASCII char: refused locally, never sent, never echoed', async () => {
  for (const bad of ['xc_live_ab\ncd', 'xc_live_abc…']) {
    const { calls, fetchImpl } = recorder(reply(200, {}))
    const r = await createBridge({ apiKey: bad, fetchImpl })({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    assert.equal(calls.length, 0)
    assert.match(r.error.message, /XCROP_API_KEY contains characters/)
    assert.ok(!JSON.stringify(r).includes(bad))
  }
})

test('fetch error text quoting the key is redacted', async () => {
  const fetchImpl = async (url, init) => { throw new TypeError(`invalid header value "${init.headers.authorization}"`) }
  const r = await createBridge({ apiKey: KEY, fetchImpl })({ jsonrpc: '2.0', id: 1, method: 'ping' })
  assert.ok(!r.error.message.includes(KEY))
  assert.match(r.error.message, /\*\*\*/)
})

test('server URL: credentials refused, blank env falls back to default, env key wins over URL key', () => {
  assert.throws(() => createBridge({ url: 'https://user:pw@example.test/mcp' }), /user:password/)
  assert.equal(createBridge({ url: '   ' }).displayUrl, 'https://xcrop.io/api/mcp')
  const { calls, fetchImpl } = recorder(reply(200, { jsonrpc: '2.0', id: 1, result: {} }))
  return createBridge({ url: 'https://example.test/mcp?key=xc_live_url', apiKey: 'xc_live_env', fetchImpl })({ jsonrpc: '2.0', id: 1, method: 'ping' })
    .then(() => assert.equal(calls[0].init.headers.authorization, 'Bearer xc_live_env'))
})

test('duplicate in-flight ids: one cancel aborts both, no reply written for either', async () => {
  const { fetchImpl } = recorder((url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))))
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  const a = fwd({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: {} })
  const b = fwd({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: {} })
  await fwd({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 5 } })
  assert.deepEqual(await Promise.all([a, b]), [null, null])
})

test('cancel after the reply is a no-op', async () => {
  const { fetchImpl } = recorder(reply(200, { jsonrpc: '2.0', id: 6, result: {} }))
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  assert.equal((await fwd({ jsonrpc: '2.0', id: 6, method: 'ping' })).id, 6)
  assert.equal(await fwd({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 6 } }), null)
})

test('stdio: a forward that throws still answers the request id', async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  let out = ''
  output.on('data', (d) => { out += d })
  const errWrite = process.stderr.write
  process.stderr.write = () => true
  try {
    const done = runStdio(async () => { throw new Error('boom') }, { input, output })
    input.end('{"jsonrpc":"2.0","id":0,"method":"ping"}\n')
    await done
  } finally { process.stderr.write = errWrite }
  assert.deepEqual(JSON.parse(out), { jsonrpc: '2.0', id: 0, error: { code: -32603, message: 'Internal error in xcrop-mcp' } })
})
