// The MCP side of the Claude connector: one JSON-RPC message in, one answer out. No network here
// (index.ts gives it the data), so tests/claude-link.test.js can speak to it directly.
//
// Two generations of the protocol are answered, both without sessions:
//   2026-07-28             every request says its version in _meta; server/discover instead of a handshake
//   2025-03-26 … 11-25     initialize, then requests
// Spec: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http

import { callTool, INSTRUCTIONS, listTools, ToolError } from "./tools.js";

const MODERN = ["2026-07-28"];
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const META = "io.modelcontextprotocol/";
const INFO = { name: "cortex", title: "Cortex", version: "1.0.0" };

const reply = (id, result, status = 200) => ({ status, body: { jsonrpc: "2.0", id, result } });
const error = (id, code, message, status = 200, data) => ({ status, body: { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } } });

// store: { read(): the synced data, change(fn): runs fn on fresh data and saves it when fn says so }
// header(name): a request header, or null
export async function answer(msg, header, store) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return error(msg && msg.id, -32600, "Invalid request", 400);
  }
  const { id, method } = msg, params = msg.params && typeof msg.params === "object" ? msg.params : {};
  if (id === undefined || id === null) return { status: 202, body: null };       // a notification: nothing to say

  const asked = params._meta && params._meta[META + "protocolVersion"], modern = asked !== undefined;
  if (modern) {
    const v = header("mcp-protocol-version"), m = header("mcp-method");
    if ((v && v !== asked) || (m && m !== method)) return error(id, -32020, "Header mismatch: the headers and the body do not say the same thing", 400);
    if (!MODERN.includes(asked)) return error(id, -32022, "Unsupported protocol version", 400, { supported: [...MODERN, ...LEGACY], requested: String(asked) });
  }
  const done = (result) => reply(id, modern ? { resultType: "complete", ...result, _meta: { [META + "serverInfo"]: INFO } } : result);
  const hints = modern ? { ttlMs: 300000, cacheScope: "private" } : {};

  if (method === "ping") return done({});
  if (method === "initialize" && !modern) {
    return done({
      protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0],
      capabilities: { tools: {} }, serverInfo: INFO, instructions: INSTRUCTIONS,
    });
  }
  if (method === "server/discover") return done({ supportedVersions: MODERN, capabilities: { tools: {} }, instructions: INSTRUCTIONS, ...hints });
  if (method === "tools/list") return done({ tools: listTools(await store.read()), ...hints });
  if (method === "tools/call") {
    const say = (text, isError) => done({ content: [{ type: "text", text }], isError });
    try {
      const out = await store.change((data) => callTool(data, params.name, params.arguments));
      return out ? say(JSON.stringify(out.result), false) : error(id, -32602, `Unknown tool: ${String(params.name).slice(0, 60)}`);
    } catch (e) {
      // what the tool says is for Claude; anything else is ours and stays vague
      return say(e instanceof ToolError ? e.message : "Cortex could not do it right now. Try again in a moment.", true);
    }
  }
  return error(id, -32601, "Method not found", modern ? 404 : 200);
}
