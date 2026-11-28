import { createInterface } from 'node:readline'

/**
 * MCP stdio transport: one JSON-RPC message per line on stdin, one per line on stdout. stdout carries protocol only,
 * so every log line goes to stderr. Messages are handled concurrently (replies carry their id), and the process stays
 * up after stdin closes until every pending reply is written.
 *
 * @param {(msg: unknown) => Promise<object | object[] | null>} forward
 * @param {{ input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream }} [io]
 * @returns {Promise<void>} resolves when stdin has closed and all replies are out
 */
export function runStdio(forward, io = {}) {
  const input = io.input || process.stdin
  const output = io.output || process.stdout
  const pending = new Set()
  // The client closing its end mid-reply (EPIPE) is a normal way for a stdio server to end, not a crash.
  output.on('error', () => process.exit(0))
  const write = (obj) => output.write(JSON.stringify(obj) + '\n')

  const rl = createInterface({ input, crlfDelay: Infinity })
  rl.on('line', (line) => {
    if (!line.trim()) return
    let msg
    try { msg = JSON.parse(line) } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }
    const p = forward(msg)
      .then((reply) => { if (reply) write(reply) })
      .catch((e) => {
        process.stderr.write(`xcrop-mcp: unexpected error: ${e && e.stack || e}\n`)
        if (msg && typeof msg === 'object' && 'id' in msg) write({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: 'Internal error in xcrop-mcp' } })
      })
      .finally(() => pending.delete(p))
    pending.add(p)
  })

  return new Promise((resolve) => {
    rl.on('close', async () => {
      while (pending.size) await Promise.allSettled([...pending])
      resolve()
    })
  })
}
