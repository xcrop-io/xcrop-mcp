import test from 'node:test'
import assert from 'node:assert/strict'

test('validate the giveaway before either paid check', async t => {
  const original = process.argv
  const key = process.env.XCROP_API_KEY
  t.after(() => {
    process.argv = original
    if (key === undefined) delete process.env.XCROP_API_KEY
    else process.env.XCROP_API_KEY = key
  })
  process.env.XCROP_API_KEY = 'offline-example'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { id, method, params } = JSON.parse(options.body)
    if (method === 'tools/call') calls.push(params)
    return Response.json({ id, result: { protocolVersion: '2025-06-18', content: [{ text: '{}' }] } })
  })
  process.argv = ['node', 'client.ts', 'giveaway', 'NASA', 'ESA', '9'.repeat(26)]
  await assert.rejects(import('../examples/client.ts?invalid'), /Expected giveaway/)
  assert.equal(calls.length, 0)
  process.argv[5] = '1234567890123456789'
  await import('../examples/client.ts?valid')
  assert.deepEqual(calls, [
    { name: 'check_follow', arguments: { source: 'NASA', target: 'ESA' } },
    { name: 'check_interaction', arguments: { username: 'NASA', tweet_id: process.argv[5], action: 'retweet' } },
  ])
  process.argv = ['node', 'client.ts', 'profile', 'NASA']
  await import('../examples/client.ts?profile')
  process.argv = ['node', 'client.ts', 'trends', 'JP']
  await import('../examples/client.ts?trends')
  assert.deepEqual(calls.slice(2).map(c => c.name), ['get_user', 'get_user_tweets', 'get_trending'])
})
