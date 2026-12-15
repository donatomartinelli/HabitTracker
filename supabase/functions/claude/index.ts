// Cortex ↔ Claude (Supabase Edge Function "claude"): a remote MCP server, added in Claude as a custom connector.
//
//   POST /functions/v1/claude/<secret>
//
// The secret lives in the user's synced data (claudeLink.key, js/core/claude-link.js): whoever has the
// address can read and change that user's Cortex, so it can be replaced or switched off in Settings.
//   tools.js   what Claude can read and change (pure)
//   mcp.js     the protocol (pure)
//   here       the database, and a word to the open devices so they sync at once
//
// Deploy with "Verify JWT" OFF: the secret in the address is the key. Uses only the built-in
// SUPABASE_URL and server key. It writes cortex_state (see the grant at the end of schema.sql).

import { answer } from "./mcp.js";

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = (() => {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const single = Deno.env.get("SUPABASE_SECRET_KEY");
  if (single) return single;
  try {
    const all = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return (Object.values(all)[0] as string) ?? "";
  } catch {
    return "";
  }
})();

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, accept, mcp-protocol-version, mcp-method, mcp-name",
};
const MAX_BODY = 200_000;

// deno-lint-ignore no-explicit-any
type Data = Record<string, any>;
type Row = { user_id: string; version: number; data: { updatedAt?: number; data: Data } };

function authHeaders(): Record<string, string> {
  return SERVICE_KEY.startsWith("eyJ") ? { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } : { apikey: SERVICE_KEY };
}

async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    signal: AbortSignal.timeout(8_000),
    ...init,
    headers: { ...authHeaders(), "Content-Type": "application/json", ...(init.headers as Record<string, string> ?? {}) },
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`database ${res.status}: ${txt.slice(0, 160)}`);
  return txt ? JSON.parse(txt) : null;
}

// The row whose synced data carries this secret, with Claude switched on
async function findRow(key: string): Promise<Row | null> {
  const rows = await rest(`cortex_state?select=user_id,version,data&data->data->claudeLink->>key=eq.${key}&limit=2`);
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const row = rows[0] as Row;
  return row.data?.data?.claudeLink?.on ? row : null;
}

// Only if nobody wrote in the meantime: the version works like in the app (js/core/cloud-account.js)
async function saveRow(row: Row): Promise<boolean> {
  const now = Date.now();
  const updated = await rest(`cortex_state?user_id=eq.${row.user_id}&version=eq.${Number(row.version)}&select=version`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      data: { ...row.data, updatedAt: Math.max(now, (Number(row.data.updatedAt) || 0) + 1) },
      version: Number(row.version) + 1,
      updated_at: new Date(now).toISOString(),
    }),
  });
  return Array.isArray(updated) && updated.length === 1;
}

// "Something changed" on the live channel (js/core/realtime.js). Without it they notice at their next check.
async function tellDevices(liveKey: unknown) {
  if (typeof liveKey !== "string" || !/^[0-9a-f]{32}$/.test(liveKey)) return;
  try {
    const res = await fetch(`${SB_URL}/realtime/v1/api/broadcast/cortex-${liveKey}/events/changed`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ from: "claude", at: Date.now() }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) console.warn("live", res.status);
    await res.body?.cancel();
  } catch (e) {
    console.warn("live", e instanceof Error ? e.name : "error");
  }
}

function send(status: number, body: unknown) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...CORS, ...(body === null ? {} : { "Content-Type": "application/json; charset=utf-8" }), "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });

  const key = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    const first = /^[0-9a-f]{40}$/.test(key) ? await findRow(key) : null;
    if (!first) return send(404, { error: "This link is not active. Copy the current one from Cortex: Settings, Claude." });

    const text = await req.text();
    if (text.length > MAX_BODY) return send(413, { error: "Too much text at once." });
    let msg: unknown;
    try { msg = JSON.parse(text); } catch { return send(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }

    let row: Row | null = first;
    const store = {
      read: () => Promise.resolve(first.data.data),
      async change(run: (d: Data) => { changed: boolean } | null) {
        for (let attempt = 0; attempt < 5; attempt++) {
          const cur: Row | null = row ?? await findRow(key);
          row = null;                        // whatever happens, the next change starts from the database
          if (!cur) throw new Error("row gone");
          const out = run(cur.data.data);
          if (!out || !out.changed) return out;
          if (await saveRow(cur)) {
            await tellDevices(cur.data.data.liveKey);
            return out;
          }
          // a device wrote first: again, on what it wrote
        }
        throw new Error("too many writes at once");
      },
    };
    const header = (name: string) => req.headers.get(name);
    if (Array.isArray(msg)) {                // a batch, only in the 2025-03-26 protocol
      const all = [];
      for (const m of msg.slice(0, 20)) { const r = await answer(m, header, store); if (r.body) all.push(r.body); }
      return all.length ? send(200, all) : send(202, null);
    }
    const r = await answer(msg, header, store);
    return send(r.status, r.body);
  } catch (e) {
    console.error("claude", e instanceof Error ? e.message : e);
    return send(500, { jsonrpc: "2.0", id: null, error: { code: -32603, message: "Cortex could not answer. Try again in a moment." } });
  }
});
