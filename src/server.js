// GENERATED from the XCROP site (lib/mcp/server.ts) by scripts/mcp-npm-sync.mjs. Do not edit here:
// the same code serves https://xcrop.io/api/mcp, so the tools of this package and of the hosted server never differ.
const MCP_SERVER_INFO = { name: "xcrop", title: "XCROP X (Twitter) data", version: "1.0.0" };
const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const handle = { type: "string", description: "X username without @, e.g. elonmusk" };
const tweetId = { type: "string", description: "Numeric tweet (post) id, or the full post URL" };
const cursor = { type: "string", description: "next_cursor from the previous page, to continue" };
const count = (def, max, unit) => ({ type: "integer", minimum: 1, maximum: max, default: def, description: `How many ${unit} to return (default ${def}, max ${max})` });
class ToolInputError extends Error {
}
function toTweetId(v) {
  const s = String(v ?? "").trim();
  const m = s.match(/status(?:es)?\/(\d{1,25})/);
  const id = m ? m[1] : s;
  if (!/^\d{1,25}$/.test(id)) throw new ToolInputError(`tweet_id must be a numeric post id or a post URL, got "${s.slice(0, 60)}"`);
  return id;
}
function toHandle(v, field = "username") {
  const s = String(v ?? "").trim();
  const h = s.replace(/^@/, "").replace(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\//i, "").split(/[/?#]/)[0];
  if (!/^[A-Za-z0-9_]{1,30}$/.test(h)) throw new ToolInputError(`${field} must be an X username (letters, digits, _), got "${s.slice(0, 60)}"`);
  return h;
}
const clamp = (v, def, max) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : def;
};
const withCursor = (q, a) => a.cursor ? { ...q, cursor: String(a.cursor) } : q;
const TOOLS = [
  {
    name: "get_user",
    title: "Get X profile",
    description: "Profile of an X (Twitter) account: name, bio, followers, following, post count, verification, creation date. Costs 18 credits.",
    inputSchema: { type: "object", properties: { username: handle }, required: ["username"] },
    build: (a) => ({ method: "GET", path: `/v2/users/${encodeURIComponent(toHandle(a.username))}` })
  },
  {
    name: "get_user_tweets",
    title: "Get posts of an account",
    description: "Latest posts of an X account (its Posts tab). Costs 15 credits per post returned.",
    inputSchema: { type: "object", properties: { username: handle, count: count(10, 100, "posts"), cursor }, required: ["username"] },
    build: (a) => ({ method: "GET", path: `/v2/users/${encodeURIComponent(toHandle(a.username))}/tweets`, query: withCursor({ count: String(clamp(a.count, 10, 100)) }, a) })
  },
  {
    name: "search_tweets",
    title: "Search posts",
    description: "Search X posts. Supports X search operators in the query (from:, to:, lang:, min_faves:, since:, until:, -filter:replies). Costs 15 credits per post returned.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query, X operators allowed" },
        count: count(10, 100, "posts"),
        sort: { type: "string", enum: ["latest", "engagement", "media"], default: "latest", description: "latest first, most engaged first, or posts with media (values of POST /v2/search)" },
        cursor
      },
      required: ["query"]
    },
    build: (a) => ({ method: "POST", path: "/v2/search", body: { query: String(a.query ?? ""), count: clamp(a.count, 10, 100), ...a.sort ? { sort: a.sort } : {}, ...a.cursor ? { cursor: a.cursor } : {} } })
  },
  {
    name: "search_users",
    title: "Search accounts",
    description: "Find X accounts by name or keyword. Costs 18 credits per account returned.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Name or keyword" }, count: count(10, 50, "accounts") }, required: ["query"] },
    build: (a) => ({ method: "POST", path: "/v2/search/users", body: { query: String(a.query ?? ""), count: clamp(a.count, 10, 50) } })
  },
  {
    name: "get_tweet",
    title: "Get a post",
    description: "One X post with its text, author, counts (likes, reposts, replies, quotes, views) and media. Costs 15 credits.",
    inputSchema: { type: "object", properties: { tweet_id: tweetId }, required: ["tweet_id"] },
    build: (a) => ({ method: "GET", path: `/v2/tweets/${encodeURIComponent(toTweetId(a.tweet_id))}` })
  },
  {
    name: "get_tweet_replies",
    title: "Get replies to a post",
    description: "Replies under an X post (its conversation). Costs 15 credits per reply returned.",
    inputSchema: { type: "object", properties: { tweet_id: tweetId, count: count(10, 100, "replies"), cursor }, required: ["tweet_id"] },
    build: (a) => ({ method: "GET", path: `/v2/tweets/${encodeURIComponent(toTweetId(a.tweet_id))}/conversation`, query: withCursor({ count: String(clamp(a.count, 10, 100)) }, a) })
  },
  {
    name: "get_tweet_quotes",
    title: "Get quotes of a post",
    description: "Posts that quote an X post. Costs 15 credits per quote returned.",
    inputSchema: { type: "object", properties: { tweet_id: tweetId, count: count(10, 100, "quotes"), cursor }, required: ["tweet_id"] },
    build: (a) => ({ method: "GET", path: `/v2/tweets/${encodeURIComponent(toTweetId(a.tweet_id))}/quotes`, query: withCursor({ count: String(clamp(a.count, 10, 100)) }, a) })
  },
  {
    name: "get_tweet_retweeters",
    title: "Get reposters of a post",
    description: "Accounts that reposted (retweeted) an X post. Costs 1 credit per account returned.",
    inputSchema: { type: "object", properties: { tweet_id: tweetId, count: count(100, 1e3, "accounts"), cursor }, required: ["tweet_id"] },
    build: (a) => ({ method: "GET", path: `/v2/tweets/${encodeURIComponent(toTweetId(a.tweet_id))}/retweeters`, query: withCursor({ count: String(clamp(a.count, 100, 1e3)) }, a) })
  },
  {
    name: "get_followers",
    title: "Get followers",
    description: "Followers of an X account, newest first. Costs 1 credit per follower returned.",
    inputSchema: { type: "object", properties: { username: handle, count: count(100, 1e3, "followers"), cursor }, required: ["username"] },
    build: (a) => ({ method: "GET", path: `/v2/users/${encodeURIComponent(toHandle(a.username))}/followers`, query: withCursor({ count: String(clamp(a.count, 100, 1e3)) }, a) })
  },
  {
    name: "get_following",
    title: "Get following",
    description: "Accounts an X account follows, newest first. Costs 1 credit per account returned.",
    inputSchema: { type: "object", properties: { username: handle, count: count(100, 1e3, "accounts"), cursor }, required: ["username"] },
    build: (a) => ({ method: "GET", path: `/v2/users/${encodeURIComponent(toHandle(a.username))}/following`, query: withCursor({ count: String(clamp(a.count, 100, 1e3)) }, a) })
  },
  {
    name: "check_follow",
    title: "Check a follow",
    description: "Does one X account follow another? Returns both directions. Costs 50 credits.",
    inputSchema: { type: "object", properties: { source: { ...handle, description: "The account that should be following" }, target: { ...handle, description: "The account that should be followed" } }, required: ["source", "target"] },
    build: (a) => ({ method: "GET", path: "/v2/users/check-follow", query: { source: toHandle(a.source, "source"), target: toHandle(a.target, "target") } })
  },
  {
    name: "check_interaction",
    title: "Check a repost, reply or quote",
    description: "Did an account repost, reply to or quote a given X post? Built for giveaway, airdrop and quest verification. For reply and quote, min_tags requires that many @mentions in the text. Costs 50 credits.",
    inputSchema: {
      type: "object",
      properties: {
        tweet_id: tweetId,
        username: { ...handle, description: "The account to check" },
        action: { type: "string", enum: ["retweet", "reply", "quote"], description: "Which interaction to check" },
        min_tags: { type: "integer", minimum: 0, maximum: 10, description: "reply/quote only: minimum @mentions required" }
      },
      required: ["tweet_id", "username", "action"]
    },
    build: (a) => {
      const action = String(a.action ?? "");
      if (!["retweet", "reply", "quote"].includes(action)) throw new ToolInputError(`action must be retweet, reply or quote, got "${action.slice(0, 30)}"`);
      const q = { username: toHandle(a.username) };
      if (action !== "retweet" && a.min_tags != null) q.min_tags = String(clamp(a.min_tags, 0, 10));
      return { method: "GET", path: `/v2/tweets/${encodeURIComponent(toTweetId(a.tweet_id))}/check-${action}`, query: q };
    }
  },
  {
    name: "get_trending",
    title: "Get trending topics",
    description: "Trending topics on X, worldwide or for a country. Costs 100 credits.",
    inputSchema: { type: "object", properties: { country: { type: "string", description: "Country name or code, e.g. United States or US; omit for worldwide" } } },
    build: (a) => ({ method: "GET", path: "/v2/trending", query: a.country ? { country: String(a.country) } : {} })
  },
  {
    name: "get_credits",
    title: "Get credit balance",
    description: "Credits left on your XCROP key: plan allowance, used, remaining and top-up balance. Free.",
    inputSchema: { type: "object", properties: {} },
    build: () => ({ method: "GET", path: "/v2/account/credits" })
  }
];
const MAX_TEXT_CHARS = 1e5;
function toToolText(obj) {
  if (typeof obj === "string") return obj.length > MAX_TEXT_CHARS ? `${obj.slice(0, MAX_TEXT_CHARS)}
\u2026[truncated]` : obj;
  const full = JSON.stringify(obj);
  if (full.length <= MAX_TEXT_CHARS) return full;
  const o = obj;
  if (o && typeof o === "object" && Array.isArray(o.data)) {
    const items = o.data;
    let keep = items.length;
    while (keep > 0) {
      keep = Math.floor(keep * 0.8);
      const s = JSON.stringify({ ...o, data: items.slice(0, keep), _mcp_note: `Reply trimmed to ${keep} of ${items.length} items to fit the client. All ${items.length} were fetched and charged; ask for a smaller count next time.` });
      if (s.length <= MAX_TEXT_CHARS) return s;
    }
  }
  return `${full.slice(0, MAX_TEXT_CHARS)}\u2026[truncated]`;
}
const toolText = (obj, isError = false) => ({ content: [{ type: "text", text: toToolText(obj) }], ...isError ? { isError: true } : {} });
const NO_KEY = 'This tool needs an XCROP API key. Create one free at https://xcrop.io/dashboard (10,000 credits a month on the free plan), then send it as the header "Authorization: Bearer xc_live_..." or add ?key=xc_live_... to the MCP server URL.';
const INVALID = { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
async function handleRpc(msg, apiKey, fetcher, onCall) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return INVALID;
  const m = msg;
  const id = "id" in m ? m.id ?? null : void 0;
  const reply = (body) => id === void 0 ? null : { jsonrpc: "2.0", id, ...body };
  if (typeof m.method !== "string") return id === void 0 ? INVALID : reply({ error: { code: -32600, message: "Invalid Request" } });
  const params = m.params && typeof m.params === "object" ? m.params : {};
  switch (m.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      return reply({
        result: {
          protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
          instructions: "Read public X (Twitter) data and verify follows, reposts, replies and quotes through the XCROP API. Every call spends credits from the caller's own XCROP key (cost is in each tool description); prefer small counts and only fetch the next page when the user needs it."
        }
      });
    }
    case "ping":
      return reply({ result: {} });
    case "tools/list":
      return reply({
        result: {
          // title twice on purpose: the spec's top-level `title`, and `annotations.title`, which the Claude directory
          // submission flags as missing on every tool without it (28/11)
          tools: TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema, annotations: { title, readOnlyHint: true, openWorldHint: true } }))
        }
      });
    case "tools/call": {
      const name = params.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return reply({ error: { code: -32602, message: `Unknown tool: ${String(name)}` } });
      if (!apiKey) return reply({ result: toolText(NO_KEY, true) });
      let call;
      try {
        call = tool.build(params.arguments && typeof params.arguments === "object" ? params.arguments : {});
      } catch (e) {
        if (e instanceof ToolInputError) return reply({ result: toolText(e.message, true) });
        throw e;
      }
      let res;
      try {
        res = await fetcher(call, apiKey);
      } catch (e) {
        onCall?.(tool.name, 0);
        return reply({ result: toolText(`The XCROP API call did not complete: ${e.message}. Check get_credits before retrying, in case it finished after the timeout.`, true) });
      }
      onCall?.(tool.name, res.status);
      return reply({ result: toolText(res.json, res.status >= 400) });
    }
    default:
      if (m.method.startsWith("notifications/")) return null;
      return reply({ error: { code: -32601, message: `Method not found: ${m.method}` } });
  }
}
const MAX_BATCH = 10;
async function handlePayload(payload, apiKey, fetcher, onCall) {
  if (Array.isArray(payload)) {
    if (!payload.length || payload.length > MAX_BATCH) {
      return { status: 400, body: { ...INVALID, error: { code: -32600, message: payload.length ? `Batch too large (max ${MAX_BATCH} messages)` : "Empty batch" } } };
    }
    const replies = (await Promise.all(payload.map((m) => handleRpc(m, apiKey, fetcher, onCall)))).filter(Boolean);
    return replies.length ? { status: 200, body: replies } : { status: 202, body: null };
  }
  const r = await handleRpc(payload, apiKey, fetcher, onCall);
  return r ? { status: 200, body: r } : { status: 202, body: null };
}
export {
  MAX_BATCH,
  MAX_TEXT_CHARS,
  MCP_SERVER_INFO,
  SUPPORTED_PROTOCOLS,
  TOOLS,
  ToolInputError,
  handlePayload,
  handleRpc,
  toHandle,
  toToolText,
  toTweetId
};
