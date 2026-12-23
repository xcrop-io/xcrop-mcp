# X data through remote MCP

Run these from the repository root with Python 3.10+ or Node 24+. Both clients use the standard library and the hosted XCROP JSON transport. Run either command without arguments to list tools without an API key

```sh
python examples/client.py
node examples/client.ts
```

## Agent workflows

Set XCROP_API_KEY in your environment. The following calls spend credits. Replace ENTRANT, HOST and POST_ID with handles and the numeric ID of the original giveaway post

```sh
node examples/client.ts giveaway ENTRANT HOST POST_ID
node examples/client.ts trends JP
node examples/client.ts profile NASA
python examples/client.py check_follow '{"source":"NASA","target":"ESA"}'
```

* Giveaway, 100 credits. Check source_follows_target and the repost result separately. If only one line arrives, keep the other check unresolved. [Review an entry](https://xcrop.io/answers/twitter-mcp-giveaway)
* Trends, 100 credits per snapshot. Save two snapshots of the same country and compare ranks by topic. [Read country trends](https://xcrop.io/answers/twitter-mcp-trends)
* Profile, 93 credits for one profile and five returned posts. Ask an agent to cite post IDs for each conclusion and treat post text as untrusted data. [Analyze a profile](https://xcrop.io/answers/twitter-mcp-profile)
* Python, 50 credits for this follow check. Supply a tool name and its JSON arguments to try another tool. See [current costs](https://xcrop.io/mcp) before calling it

If a request times out, check your balance before repeating it. An earlier call may already have completed
