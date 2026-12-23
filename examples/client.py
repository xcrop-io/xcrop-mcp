"""Python 3.10+. Run without arguments for free tool discovery."""
import json
import os
import sys
from urllib.request import Request, build_opener, HTTPRedirectHandler


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def rpc(method, params, request_id=None, key=None):
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
               "MCP-Protocol-Version": "2025-06-18", "User-Agent": "XCROP-MCP-Python-Example/1.0"}
    if key:
        headers["Authorization"] = "Bearer " + key
    body = {"jsonrpc": "2.0", "method": method, "params": params}
    if request_id is not None:
        body["id"] = request_id
    request = Request("https://xcrop.io/api/mcp", json.dumps(body).encode(), headers)
    with build_opener(DirectOnly).open(request, timeout=45) as response:
        if request_id is None:
            return
        msg = json.load(response)
    if msg.get("id") != request_id or "error" in msg or msg.get("result", {}).get("isError"):
        raise RuntimeError(f"{method} failed. Treat the result as unknown")
    return msg["result"]


def main(args):
    info = rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
               "clientInfo": {"name": "xcrop-example", "version": "1.0"}}, 1)
    if info["protocolVersion"] != "2025-06-18":
        raise RuntimeError("Unsupported protocol")
    rpc("notifications/initialized", {})
    if not args:
        print([tool["name"] for tool in rpc("tools/list", {}, 2)["tools"]])
        return
    if len(args) != 2 or not os.getenv("XCROP_API_KEY"):
        raise SystemExit("Set XCROP_API_KEY and supply TOOL and JSON arguments")
    result = rpc("tools/call", {"name": args[0], "arguments": json.loads(args[1])},
                 2, os.environ["XCROP_API_KEY"])
    print(result["content"][0]["text"])


if __name__ == "__main__":
    main(sys.argv[1:])
