/**
 * stdio ⇄ XCROP hosted MCP server bridge.
 *
 * The tools themselves live on the hosted server (https://xcrop.io/api/mcp): this package only carries each JSON-RPC
 * message there with the caller's key and hands the reply back. Keeping no copy of the tool list here means it can
 * never drift from the server: tools/list always answers with what the server offers today.
 */

export const DEFAULT_URL = 'https://xcrop.io/api/mcp'

// The hosted server gives up on a tool call after 50 s and answers with a tool error; wait a little longer than that
// so its answer (not our timeout) reaches the model.
export const TIMEOUT_MS = 60_000

// Same cap as the hosted server: a batch is split into one HTTP call per message here, so without it one stdin line
// could fire hundreds of paid calls in parallel.
export const MAX_BATCH = 10

export const NO_KEY_TEXT =
  'This tool needs an XCROP API key. Create one free at https://xcrop.io/dashboard (10,000 credits a month on the free plan), ' +
  'then set it as the XCROP_API_KEY environment variable in your MCP client config and restart the client.'

const isObject = (m) => m !== null && typeof m === 'object' && !Array.isArray(m)
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })

/**
 * Split a server URL into the URL to call and the key it may carry. The hosted server also takes `?key=`, so a user
 * may paste such a URL into XCROP_MCP_URL: the key is lifted out (sent as a header instead) and never appears in logs
 * or in error text the model sees.
 * @returns {{ url: string, display: string, urlKey: string }}
 */
export function parseServerUrl(raw) {
  const u = new URL((raw || '').trim() || DEFAULT_URL)
  // fetch refuses URLs with credentials and quotes the whole URL in its error, which would reach the model.
  if (u.username || u.password) throw new TypeError('XCROP_MCP_URL must not contain user:password@')
  const urlKey = (u.searchParams.get('key') || '').trim()
  u.searchParams.delete('key')
  return { url: u.toString(), display: u.origin + u.pathname, urlKey }
}

/**
 * @param {{ url?: string, apiKey?: string, fetchImpl?: typeof fetch, timeoutMs?: number, userAgent?: string }} opts
 * @returns {((msg: unknown) => Promise<object | object[] | null>) & { displayUrl: string, hasKey: boolean }}
 *   null = nothing to write (notifications, cancelled requests)
 */
export function createBridge(opts = {}) {
  const { url, display, urlKey } = parseServerUrl(opts.url)
  const apiKey = (opts.apiKey || '').trim() || urlKey
  const fetchImpl = opts.fetchImpl || fetch
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS
  const userAgent = opts.userAgent || 'xcrop-mcp'
  // A header value with a newline or a non-ASCII character (a key copied with a trailing "…") makes fetch throw an
  // error that quotes the whole header, key included; refuse it here instead.
  const keyOk = !apiKey || /^[\x21-\x7e]+$/.test(apiKey)
  const redact = (s) => (apiKey ? String(s).split(apiKey).join('***') : String(s))
  const inFlight = new Map() // request id → Set of AbortControllers, for notifications/cancelled

  async function forwardOne(m) {
    if (!isObject(m)) return rpcError(null, -32600, 'Invalid Request')
    const id = 'id' in m ? m.id ?? null : undefined
    const isCall = m.method === 'tools/call'

    // The hosted server is stateless and cannot stop a call it is already running: cancel here instead, so no reply
    // is written for the abandoned id (MCP: the receiver SHOULD NOT answer a cancelled request).
    if (m.method === 'notifications/cancelled') {
      const ctls = inFlight.get(m.params && m.params.requestId)
      if (ctls) for (const c of ctls) c.abort('cancelled')
      return null
    }

    if (!keyOk && id !== undefined) {
      return rpcError(id, -32603, 'XCROP_API_KEY contains characters an API key cannot have (spaces, line breaks or non-ASCII). Copy the key again from https://xcrop.io/dashboard')
    }

    // Answer here rather than send a keyless call: the server's own message talks about URL keys, not env vars.
    if (!apiKey && isCall && id !== undefined) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: NO_KEY_TEXT }], isError: true } }
    }

    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort('timeout'), timeoutMs)
    const track = id !== undefined && id !== null
    if (track) {
      if (!inFlight.has(id)) inFlight.set(id, new Set())
      inFlight.get(id).add(ctl)
    }
    let res
    let text
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'user-agent': userAgent,
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(m),
        signal: ctl.signal,
      })
      text = await res.text()
    } catch (e) {
      if (ctl.signal.reason === 'cancelled') return null
      const why = ctl.signal.reason === 'timeout' ? `no answer in ${Math.round(timeoutMs / 1000)} s` : redact((e && e.message) || e)
      if (id === undefined) {
        process.stderr.write(`xcrop-mcp: could not send ${m.method} to ${display}: ${why}\n`)
        return null
      }
      const hint = isCall ? ' The call may still have run: check get_credits before retrying.' : ''
      return rpcError(id, -32603, `Could not reach the XCROP MCP server at ${display}: ${why}.${hint}`)
    } finally {
      clearTimeout(timer)
      if (track) {
        const set = inFlight.get(id)
        set.delete(ctl)
        if (!set.size) inFlight.delete(id)
      }
    }

    if (res.status === 202 || id === undefined || ctl.signal.reason === 'cancelled') return null

    let body
    try { body = JSON.parse(text) } catch { body = undefined }
    if (isObject(body) && body.jsonrpc === '2.0') {
      // Server-level errors (body too large, parse error) come back with id null: give the client its own id back.
      return body.id === null && id !== null ? { ...body, id } : body
    }
    return rpcError(id, -32603, `XCROP MCP server answered HTTP ${res.status}: ${String(text || '').slice(0, 200)}`)
  }

  async function forward(msg) {
    if (Array.isArray(msg)) {
      if (!msg.length) return rpcError(null, -32600, 'Empty batch')
      if (msg.length > MAX_BATCH) return rpcError(null, -32600, `Batch too large (max ${MAX_BATCH} messages)`)
      const replies = (await Promise.all(msg.map(forwardOne))).filter(Boolean)
      return replies.length ? replies : null
    }
    return forwardOne(msg)
  }
  return Object.assign(forward, { displayUrl: display, hasKey: Boolean(apiKey) })
}
