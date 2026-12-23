// Node 24+. Tool discovery is free. Named workflows spend credits.
const version = '2025-06-18'
async function rpc(method: string, params: object, id?: number, key?: string) {
  const response = await fetch('https://xcrop.io/api/mcp', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': version, ...(key ? { Authorization: 'Bearer ' + key } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id }),
  })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  if (id === undefined) return
  const message = await response.json()
  if (message.id !== id || message.error || !message.result || message.result.isError)
    throw new Error(method + ' failed. Treat the result as unknown')
  return message.result
}

const info = await rpc('initialize', {
  protocolVersion: version, capabilities: {}, clientInfo: { name: 'xcrop-example', version: '1.0' },
}, 1)
if (info.protocolVersion !== version) throw new Error('Unsupported protocol')
await rpc('notifications/initialized', {})
let sequence = 1
async function read(name: string, args: object) {
  const key = process.env.XCROP_API_KEY
  if (!key) throw new Error('Set XCROP_API_KEY before running a workflow')
  const result = await rpc('tools/call', { name, arguments: args }, ++sequence, key)
  process.stdout.write(JSON.stringify({ name, observedAt: new Date().toISOString(), data: JSON.parse(result.content[0].text) }) + '\n')
}

const [mode, value, host, post] = process.argv.slice(2)
if (!mode) {
  const result = await rpc('tools/list', {}, 2)
  process.stdout.write(JSON.stringify(result.tools.map((t: {name: string}) => t.name)) + '\n')
} else if (mode === 'giveaway' && value && host && post && /^[0-9]{1,25}$/.test(post)) {
  await read('check_follow', { source: value, target: host })
  await read('check_interaction', { username: value, tweet_id: post, action: 'retweet' })
} else if (mode === 'trends' && value) {
  await read('get_trending', { country: value })
} else if (mode === 'profile' && value) {
  await read('get_user', { username: value })
  await read('get_user_tweets', { username: value, count: 5 })
} else {
  throw new Error('Expected giveaway ENTRANT HOST POST_ID, trends COUNTRY or profile HANDLE')
}
