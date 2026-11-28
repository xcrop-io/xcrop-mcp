/**
 * The XCROP MCP server, stdio flavour. The tools and the protocol come from ./server.js (generated from the code that
 * also serves https://xcrop.io/api/mcp); this file turns each tool call into a request to the public XCROP REST API
 * (https://xcrop.io/api/v2/...) with the user's own key, and handles what only a local process needs: the key from
 * the environment, timeouts, client cancellation, batch limits.
 */
import { handleRpc, MAX_BATCH, TOOLS } from './server.js'

export const DEFAULT_API_BASE = 'https://xcrop.io/api'

// Same as the hosted server: past it the model would likely retry a call that is still running and pay twice.
export const TIMEOUT_MS = 50_000

export { MAX_BATCH }

export const NO_KEY_TEXT =
  'This tool needs an XCROP API key. Create one free at https://xcrop.io/dashboard (10,000 credits a month on the free plan), ' +
  'then set it as the XCROP_API_KEY environment variable in your MCP client config and restart the client.'

const isObject = (m) => m !== null && typeof m === 'object' && !Array.isArray(m)
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })

/**
 * Normalise the API base. The key never travels in the URL: a base carrying ?key= has it lifted out (used as the
 * Bearer header when XCROP_API_KEY is unset) so it cannot reach logs or error text the model sees.
 * @returns {{ base: string, display: string, urlKey: string }}
 */
export function parseApiBase(raw) {
  const u = new URL((raw || '').trim() || DEFAULT_API_BASE)
  if (u.username || u.password) throw new TypeError('XCROP_API_URL must not contain user:password@')
  const urlKey = (u.searchParams.get('key') || '').trim()
  u.search = ''
  u.hash = ''
  const base = u.toString().replace(/\/+$/, '')
  return { base, display: base, urlKey }
}

/**
 * @param {{ apiBase?: string, apiKey?: string, fetchImpl?: typeof fetch, timeoutMs?: number, userAgent?: string }} opts
 * @returns {((msg: unknown) => Promise<object | object[] | null>) & { displayUrl: string, hasKey: boolean }}
 *   null = nothing to write (notifications, cancelled requests)
 */
export function createBridge(opts = {}) {
  const { base, display, urlKey } = parseApiBase(opts.apiBase)
  const apiKey = (opts.apiKey || '').trim() || urlKey
  const fetchImpl = opts.fetchImpl || fetch
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS
  const userAgent = opts.userAgent || 'xcrop-mcp'
  // A header value with a newline or a non-ASCII character makes fetch throw an error that quotes the whole header,
  // key included; refuse such a key up front.
  const keyOk = !apiKey || /^[\x21-\x7e]+$/.test(apiKey)
  const redact = (s) => (apiKey ? String(s).split(apiKey).join('***') : String(s))
  const inFlight = new Map() // request id → Set of AbortControllers, for notifications/cancelled

  function fetcherFor(ctl) {
    return async (call, key) => {
      const qs = call.query && Object.keys(call.query).length ? `?${new URLSearchParams(call.query)}` : ''
      try {
        const res = await fetchImpl(`${base}${call.path}${qs}`, {
          method: call.method,
          headers: {
            authorization: `Bearer ${key}`,
            'user-agent': userAgent,
            'x-xcrop-client': 'mcp-stdio',
            ...(call.body ? { 'content-type': 'application/json' } : {}),
          },
          body: call.body ? JSON.stringify(call.body) : undefined,
          signal: ctl.signal,
        })
        // Whatever the API sends back goes to the model: an error page that echoed the Authorization header must not
        // carry the key there.
        const text = redact(await res.text())
        let json = text
        try { json = JSON.parse(text) } catch { /* non-JSON error page: hand the text to the model as is */ }
        return { status: res.status, json }
      } catch (e) {
        // handleRpc turns a thrown error into a tool error the model reads: say what happened, never the key.
        const why = ctl.signal.reason === 'timeout' ? `no answer in ${Math.round(timeoutMs / 1000)} s` : redact((e && e.message) || e)
        throw new Error(`XCROP API at ${display}: ${why}`)
      }
    }
  }

  async function one(m) {
    if (!isObject(m)) return rpcError(null, -32600, 'Invalid Request')
    const id = 'id' in m ? m.id ?? null : undefined

    // MCP: the receiver SHOULD stop work on a cancelled request and not answer it.
    if (m.method === 'notifications/cancelled') {
      const ctls = inFlight.get(m.params && m.params.requestId)
      if (ctls) for (const c of ctls) c.abort('cancelled')
      return null
    }
    // Only for a tool that exists: an unknown name gets the protocol error (-32602) from handleRpc, as on the hosted server.
    if (m.method === 'tools/call' && id !== undefined && TOOLS.some((t) => t.name === (m.params && m.params.name))) {
      if (!apiKey) return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: NO_KEY_TEXT }], isError: true } }
      if (!keyOk) return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'XCROP_API_KEY contains characters an API key cannot have (spaces, line breaks or non-ASCII). Copy the key again from https://xcrop.io/dashboard' }], isError: true } }
    }

    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort('timeout'), timeoutMs)
    const track = id !== undefined && id !== null
    if (track) {
      if (!inFlight.has(id)) inFlight.set(id, new Set())
      inFlight.get(id).add(ctl)
    }
    try {
      const reply = await handleRpc(m, apiKey || null, fetcherFor(ctl))
      return ctl.signal.reason === 'cancelled' ? null : reply
    } finally {
      clearTimeout(timer)
      if (track) {
        const set = inFlight.get(id)
        set.delete(ctl)
        if (!set.size) inFlight.delete(id)
      }
    }
  }

  async function forward(msg) {
    if (Array.isArray(msg)) {
      if (!msg.length) return rpcError(null, -32600, 'Empty batch')
      if (msg.length > MAX_BATCH) return rpcError(null, -32600, `Batch too large (max ${MAX_BATCH} messages)`)
      const replies = (await Promise.all(msg.map(one))).filter(Boolean)
      return replies.length ? replies : null
    }
    return one(msg)
  }
  return Object.assign(forward, { displayUrl: display, hasKey: Boolean(apiKey) })
}
