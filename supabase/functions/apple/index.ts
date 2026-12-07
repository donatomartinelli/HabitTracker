// Cortex ↔ iPhone (Supabase Edge Function "apple"), for Apple Shortcuts (Comandi Rapidi)
//
//   GET  /functions/v1/apple?key=<secret>&do=tomorrow   → JSON for the "Cortex Sera" shortcut:
//        the alarm (wake), one reminder per thing to do, a note with the plan, a sentence for Siri
//   GET  …&do=today                                     → the same for today (a morning shortcut)
//   POST /functions/v1/apple?key=<secret>&do=inbox       → { "text": "…" } (JSON, form or plain text):
//        what you said to Siri lands in Today → Voice, where Cortex proposes what to add
//
// The secret lives in the user's synced data (appleShortcuts.key, js/core/iphone-bridge.js), and the
// app writes the next days there ready to read (appleShortcuts.brief): no Cortex rules in here.
// Writes are conditional on the row's version, like the app's own (optimistic locking), then the
// devices that are open are told on the live channel (js/core/realtime.js) so they sync at once.
//
// Deploy with "Verify JWT" OFF: Shortcuts cannot sign in. Uses only the built-in SUPABASE_URL and
// server key secrets.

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
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type",
};
const MAX_TEXT = 1000;
const MAX_INBOX = 80;
// What becomes a reminder: things you do. Events stay in the calendar and in the note.
const DO_KINDS = new Set(["tpl", "gym", "gymx", "block", "study", "routine", "reading"]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function authHeaders(): Record<string, string> {
  return SERVICE_KEY.startsWith("eyJ") ? { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } : { apikey: SERVICE_KEY };
}

async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...authHeaders(), "Content-Type": "application/json", ...(init.headers as Record<string, string> ?? {}) },
  });
  if (!res.ok) throw new Error(`database ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

type Row = { user_id: string; version: number; data: Record<string, unknown> };
type Item = { s: string; e: string; t: string; k: string; n: string };
type Day = { wake: string; first: string; items: Item[]; allDay: string[]; todo: string[] };
type Brief = { v: number; tz: string; from: string; days: Record<string, Day> };

// The row whose synced data carries this secret (and has the iPhone switched on)
async function findRow(key: string): Promise<Row | null> {
  const rows = await rest(`cortex_state?select=user_id,version,data&data->data->appleShortcuts->>key=eq.${key}&limit=2`);
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const row = rows[0] as Row;
  const app = innerData(row).appleShortcuts as { on?: boolean } | undefined;
  return app && app.on ? row : null;
}
function innerData(row: Row): Record<string, unknown> {
  const p = row.data ?? {};
  return (p.data && typeof p.data === "object" ? p.data : p) as Record<string, unknown>;
}

// ------------------------------------------------------------------ dates in the user's time zone
const pad = (n: number) => String(n).padStart(2, "0");
function ymdIn(tz: string, d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
function addDays(s: string, n: number) {
  const d = new Date(s + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function longDate(s: string) {
  const t = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(s + "T12:00:00Z"));
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ------------------------------------------------------------------ GET: a day for the shortcut
function dayPayload(brief: Brief | undefined, which: "today" | "tomorrow") {
  const tz = brief && typeof brief.tz === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(brief.tz) ? brief.tz : "Europe/Rome";
  const today = ymdIn(tz);
  const date = which === "today" ? today : addDays(today, 1);
  const word = which === "today" ? "Oggi" : "Domani";
  const label = longDate(date);
  const day = brief && brief.days ? brief.days[date] : undefined;
  if (!day) {
    return {
      ok: false, date, label, wake: "", hasWake: false, reminders: [], reminderCount: 0, note: "", noteTitle: "",
      summary: `Cortex non ha ancora il piano di ${label.toLowerCase()}: aprilo su un tuo dispositivo e riprova.`,
      message: `Cortex non ha ancora il piano di ${label.toLowerCase()}: aprilo su un tuo dispositivo e riprova.`,
    };
  }
  const items = Array.isArray(day.items) ? day.items : [];
  const todo = Array.isArray(day.todo) ? day.todo : [];
  const todoAt = day.wake || "09:00";
  const reminders = [
    ...items.filter((it) => DO_KINDS.has(it.k)).map((it) => ({
      title: it.t, due: `${date} ${it.s}`, time: it.s,
      notes: [it.e ? `${it.s}–${it.e}` : it.s, it.n].filter(Boolean).join("\n"),
    })),
    ...todo.map((t) => ({ title: t, due: `${date} ${todoAt}`, time: todoAt, notes: "Da Cortex" })),
  ];

  const lines = [`Cortex · ${label}`];
  if (day.wake) lines.push(`⏰ Sveglia ${day.wake}${day.first ? ` (prima cosa: ${day.first})` : ""}`);
  if (Array.isArray(day.allDay) && day.allDay.length) lines.push("", ...day.allDay.map((t) => `• ${t}`));
  if (items.length) {
    lines.push("");
    for (const it of items) {
      lines.push(`${it.s}${it.e ? `–${it.e}` : ""}  ${it.t}`);
      if (it.k === "study" && it.n) lines.push(...it.n.split("\n").map((l) => `    ${l}`));
    }
  }
  if (todo.length) lines.push("", "Da fare", ...todo.map((t) => `☐ ${t}`));
  if (!items.length && !todo.length && !(day.allDay || []).length) lines.push("", "Niente in programma.");

  const timed = items.filter((it) => it.k !== "event").length;
  const events = items.filter((it) => it.k === "event").length;
  const bits = [];
  if (day.wake) bits.push(`sveglia alle ${day.wake}`);
  if (timed) bits.push(plural(timed, "cosa con orario", "cose con orario"));
  if (events) bits.push(plural(events, "appuntamento", "appuntamenti"));
  if (todo.length) bits.push(plural(todo.length, "cosa da fare", "cose da fare"));
  const summary = `${word}, ${label.toLowerCase()}: ${bits.length ? bits.join(", ") : "niente in programma"}.`;

  const [wh, wm] = (day.wake || "").split(":").map((x) => parseInt(x, 10));
  return {
    ok: true, date, label,
    wake: day.wake || "", hasWake: Boolean(day.wake), wakeHour: Number.isFinite(wh) ? wh : null, wakeMinute: Number.isFinite(wm) ? wm : null,
    alarmLabel: "Cortex",
    first: day.first || "",
    reminders, reminderCount: reminders.length,
    noteTitle: lines[0], note: lines.join("\n"),
    summary, message: summary,
  };
}

// ------------------------------------------------------------------ POST: what you said to Siri
async function readText(req: Request, q: URLSearchParams) {
  let text = q.get("text") ?? "";
  if (req.method === "POST") {
    const type = req.headers.get("content-type") ?? "";
    const raw = await req.text();
    if (type.includes("json")) {
      try {
        const j = JSON.parse(raw);
        text = typeof j === "string" ? j : String(j.text ?? j.testo ?? j.input ?? "");
      } catch { text = raw; }
    } else if (type.includes("form")) {
      text = new URLSearchParams(raw).get("text") ?? raw;
    } else if (raw) text = raw;
  }
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

async function broadcastChanged(liveKey: unknown) {
  if (typeof liveKey !== "string" || !/^[0-9a-f]{32}$/.test(liveKey)) return;
  try {
    await fetch(`${SB_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: `cortex-${liveKey}`, event: "changed", payload: { from: "iphone", at: Date.now() }, private: false }] }),
    });
  } catch { /* the devices find out at their next check */ }
}

async function addToInbox(key: string, text: string) {
  const id = `vn_siri_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await findRow(key);
    if (!row) return null;
    const payload = (row.data ?? {}) as Record<string, unknown>;
    const data = innerData(row);
    const inbox = Array.isArray(data.voiceInbox) ? data.voiceInbox as unknown[] : [];
    const item = { id, at: new Date().toISOString(), src: "siri", name: "Siri", dur: 0, status: "queued", text, actions: [] };
    const next = {
      ...payload,
      updatedAt: Math.max(Date.now(), (parseInt(String(payload.updatedAt ?? 0), 10) || 0) + 1),
      data: { ...data, voiceInbox: [...inbox, item].slice(-MAX_INBOX) },
    };
    const done = await rest(`cortex_state?user_id=eq.${row.user_id}&version=eq.${row.version}&select=version`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ data: next, version: Number(row.version) + 1, updated_at: new Date().toISOString() }),
    });
    if (Array.isArray(done) && done.length) {
      await broadcastChanged(data.liveKey);
      return item;
    }
    // a device wrote in between: read again and retry
  }
  throw new Error("Cortex is saving on another device right now: try again in a moment.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const q = new URL(req.url).searchParams;
  const key = (q.get("key") ?? "").trim().toLowerCase();
  const what = (q.get("do") ?? (req.method === "POST" ? "inbox" : "tomorrow")).toLowerCase();
  try {
    if (!/^[0-9a-f]{40}$/.test(key)) return json({ ok: false, message: "Link non valido: copialo di nuovo da Cortex → Impostazioni → iPhone." }, 404);

    if (what === "inbox") {
      const text = await readText(req, q);
      if (!text) return json({ ok: false, message: "Non ho sentito niente: riprova." }, 400);
      const item = await addToInbox(key, text);
      if (!item) return json({ ok: false, message: "Link non valido o iPhone spento in Cortex → Impostazioni → iPhone." }, 404);
      return json({ ok: true, id: item.id, message: `Aggiunto a Cortex: “${text.length > 80 ? text.slice(0, 79) + "…" : text}”. Lo trovi in Oggi → Voice.` });
    }

    if (what === "tomorrow" || what === "today") {
      if (req.method !== "GET") return json({ ok: false, message: "Use GET" }, 405);
      const row = await findRow(key);
      if (!row) return json({ ok: false, message: "Link non valido o iPhone spento in Cortex → Impostazioni → iPhone." }, 404);
      const app = innerData(row).appleShortcuts as { brief?: Brief };
      return json(dayPayload(app.brief, what));
    }

    return json({ ok: false, message: "Unknown request (do=tomorrow, today or inbox)" }, 400);
  } catch (err) {
    console.error(err);
    return json({ ok: false, message: `Qualcosa non ha funzionato: ${String((err as Error)?.message ?? err).slice(0, 120)}` }, 500);
  }
});
