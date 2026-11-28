import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { createBridge, NO_KEY_TEXT, parseApiBase } from '../src/bridge.js'
import { TOOLS } from '../src/server.js'
import { runStdio } from '../src/stdio.js'

const KEY = 'xc_live_test'
const ok = (json) => async () => ({ status: 200, text: async () => JSON.stringify(json) })

function recorder(handler) {
  const calls = []
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return handler(url, init) }
  return { calls, fetchImpl }
}
const call = (name, args, id = 1) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })

test('initialize and tools/list are answered locally, no key and no network needed', async () => {
  const { calls, fetchImpl } = recorder(ok({}))
  const fwd = createBridge({ fetchImpl })
  const init = await fwd({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
  assert.equal(init.result.serverInfo.name, 'xcrop')
  const list = await fwd({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools.length, 14)
  assert.equal(list.result.tools.length, TOOLS.length)
  assert.equal(calls.length, 0)
})

test('a tool call becomes one REST request with the key as Bearer', async () => {
  const { calls, fetchImpl } = recorder(ok({ data: { username: 'nasa' } }))
  const fwd = createBridge({ apiKey: KEY, fetchImpl, apiBase: 'https://example.test/api' })
  const r = await fwd(call('get_user', { username: '@nasa' }))
  assert.equal(calls[0].url, 'https://example.test/api/v2/users/nasa')
  assert.equal(calls[0].init.method, 'GET')
  assert.equal(calls[0].init.headers.authorization, `Bearer ${KEY}`)
  assert.equal(r.result.isError, undefined)
  assert.match(r.result.content[0].text, /nasa/)
})

test('POST tools send a JSON body; query tools keep their query string', async () => {
  const { calls, fetchImpl } = recorder(ok({ data: [] }))
  const fwd = createBridge({ apiKey: KEY, fetchImpl })
  await fwd(call('search_tweets', { query: 'mcp', count: 5 }))
  assert.equal(calls[0].url, 'https://xcrop.io/api/v2/search')
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].init.body), { query: 'mcp', count: 5 })
  await fwd(call('get_followers', { username: 'nasa', count: 5000 }))
  assert.equal(calls[1].url, 'https://xcrop.io/api/v2/users/nasa/followers?count=1000', 'count clamped to the tool max')
})

test('no key: tool call answered locally with setup text, nothing sent', async () => {
  const { calls, fetchImpl } = recorder(ok({}))
  const r = await createBridge({ fetchImpl })(call('get_user', { username: 'x' }))
  assert.equal(calls.length, 0)
  assert.equal(r.result.isError, true)
  assert.equal(r.result.content[0].text, NO_KEY_TEXT)
})

test('unknown tool without a key is the protocol error, as on the hosted server', async () => {
  const r = await createBridge({ fetchImpl: ok({}) })(call('no_such_tool', {}))
  assert.equal(r.error.code, -32602)
})

test('an API body that echoes the key reaches the model with the key masked', async () => {
  const { fetchImpl } = recorder(async (url, init) => ({ status: 401, text: async () => `invalid header ${init.headers.authorization}` }))
  const r = await createBridge({ apiKey: KEY, fetchImpl })(call('get_user', { username: 'x' }))
  assert.ok(!JSON.stringify(r).includes(KEY))
  assert.match(r.result.content[0].text, /\*\*\*/)
})

test('REST error status becomes a tool error with the API body', async () => {
  const { fetchImpl } = recorder(async () => ({ status: 402, text: async () => JSON.stringify({ error: { code: 'INSUFFICIENT_CREDITS' } }) }))
  const r = await createBridge({ apiKey: KEY, fetchImpl })(call('get_user', { username: 'x' }))
  assert.equal(r.result.isError, true)
  assert.match(r.result.content[0].text, /INSUFFICIENT_CREDITS/)
})

test('bad tool input is refused before any request', async () => {
  const { calls, fetchImpl } = recorder(ok({}))
  const r = await createBridge({ apiKey: KEY, fetchImpl })(call('get_tweet', { tweet_id: '../account/credits' }))
  assert.equal(calls.length, 0)
  assert.equal(r.result.isError, true)
})

test('network failure and timeout become tool errors that never show the key', async () => {
  const down = createBridge({ apiKey: KEY, fetchImpl: async (url, init) => { throw new TypeError(`bad header "${init.headers.authorization}"`) } })
  const r = await down(call('get_user', { username: 'x' }))
  assert.equal(r.result.isError, true)
  assert.ok(!JSON.stringify(r).includes(KEY))
  assert.match(r.result.content[0].text, /get_credits/)
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
  const t = await createBridge({ apiKey: KEY, fetchImpl: hang, timeoutMs: 20 })(call('get_user', { username: 'x' }))
  assert.match(t.result.content[0].text, /no answer in/)
})

test('key with a line break or non-ASCII char: refused locally, never sent', async () => {
  for (const bad of ['xc_live_ab\ncd', 'xc_live_abc…']) {
    const { calls, fetchImpl } = recorder(ok({}))
    const r = await createBridge({ apiKey: bad, fetchImpl })(call('get_user', { username: 'x' }))
    assert.equal(calls.length, 0)
    assert.match(r.result.content[0].text, /XCROP_API_KEY contains characters/)
    assert.ok(!JSON.stringify(r).includes(bad))
  }
})

test('ids 0, null and strings come back unchanged; notifications get no reply', async () => {
  const fwd = createBridge({ apiKey: KEY, fetchImpl: ok({}) })
  for (const id of [0, null, 'abc']) assert.equal((await fwd({ jsonrpc: '2.0', id, method: 'ping' })).id, id)
  assert.equal(await fwd({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
})

test('non-object messages get Invalid Request; batches over 10 refused; empty batch refused', async () => {
  const fwd = createBridge({ apiKey: KEY, fetchImpl: ok({}) })
  const invalid = { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
  for (const m of [5, 'x', null, true]) assert.deepEqual(await fwd(m), invalid)
  assert.deepEqual(await fwd([1]), [invalid])
  const { calls, fetchImpl } = recorder(ok({}))
  const big = Array.from({ length: 11 }, (_, i) => call('get_user', { username: 'x' }, i))
  assert.match((await createBridge({ apiKey: KEY, fetchImpl })(big)).error.message, /Batch too large/)
  assert.equal(calls.length, 0)
  assert.equal((await fwd([])).error.code, -32600)
})

test('notifications/cancelled aborts the in-flight call and no reply is written; duplicate ids both cancelled', async () => {
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
  const fwd = createBridge({ apiKey: KEY, fetchImpl: hang })
  const a = fwd(call('get_followers', { username: 'x' }, 9))
  const b = fwd(call('get_followers', { username: 'x' }, 9))
  assert.equal(await fwd({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 9 } }), null)
  assert.deepEqual(await Promise.all([a, b]), [null, null])
})

test('API base: ?key= lifted into the header, credentials refused, blank falls back to default, env key wins', async () => {
  const { calls, fetchImpl } = recorder(ok({}))
  const fwd = createBridge({ apiBase: `https://example.test/api/?key=${KEY}`, fetchImpl })
  assert.equal(fwd.hasKey, true)
  assert.equal(fwd.displayUrl, 'https://example.test/api')
  await fwd(call('get_credits', {}))
  assert.equal(calls[0].url, 'https://example.test/api/v2/account/credits')
  assert.equal(calls[0].init.headers.authorization, `Bearer ${KEY}`)
  assert.throws(() => createBridge({ apiBase: 'https://u:p@example.test/api' }), /user:password/)
  assert.equal(parseApiBase('   ').base, 'https://xcrop.io/api')
  const r2 = recorder(ok({}))
  await createBridge({ apiBase: 'https://example.test/api?key=xc_live_url', apiKey: 'xc_live_env', fetchImpl: r2.fetchImpl })(call('get_credits', {}))
  assert.equal(r2.calls[0].init.headers.authorization, 'Bearer xc_live_env')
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
