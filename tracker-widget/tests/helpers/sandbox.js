// A small Cortex without a browser: the real app files run in a vm context with an in-memory
// cortexStore, a fixed date and a document that renders nothing. Used by the gym, reading and
// Apple Calendar tests.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The expected times in the tests are Italian ones, wherever the tests run (GitHub is on UTC)
process.env.TZ = 'Europe/Rome';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

export function makeSandbox({ now = '2026-12-05T10:00:00', store = {}, extra = {} } = {}) {
    const mem = Object.assign({}, store);
    const cortexStore = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null),
        setItem: (k, v) => { mem[k] = String(v); },
        removeItem: (k) => { delete mem[k]; },
        flush: async () => {}
    };
    const fixed = new Date(now).getTime();
    const RealDate = Date;
    class FakeDate extends RealDate {
        constructor(...a) { if (a.length) super(...a); else super(fixed); }
        static now() { return fixed; }
    }
    const listeners = {};
    const el = () => null;
    const document = {
        getElementById: el, querySelector: el, querySelectorAll: () => [],
        addEventListener: (t, f) => { (listeners['doc:' + t] = listeners['doc:' + t] || []).push(f); },
        dispatchEvent: (e) => { (listeners['doc:' + e.type] || []).forEach(f => f(e)); return true; },
        createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, querySelector: el, querySelectorAll: () => [] }),
        activeElement: null, visibilityState: 'visible', hasFocus: () => true, body: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } }
    };
    const ctx = Object.assign({
        console, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        Date: FakeDate, Intl, Math, JSON, URL, TextEncoder, TextDecoder, Headers, Response, Promise, Map, Set,
        btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary'),
        navigator: { onLine: true }, location: { hostname: 'localhost', protocol: 'http:', hash: '' },
        cortexStore, document, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
        confirm: () => true, alert() {}, prompt: () => null,
        addEventListener: (t, f) => { (listeners['win:' + t] = listeners['win:' + t] || []).push(f); },
        toasts: [], showToast(m) { ctx.toasts.push(m); }
    }, extra);
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    const load = (...files) => files.forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
    const run = (code) => vm.runInContext(code, ctx);
    return { ctx, load, run, mem, fire: (t) => (listeners['win:' + t] || []).forEach(f => f()) };
}

// The core every module needs: data, dates, tasks
export function cortexCore(opts) {
    const sb = makeSandbox(opts);
    sb.load('js/core/state.js');
    // a few helpers that live in bigger UI files
    sb.run(`
        function isRoutineActiveOnDate(r, d) { return Boolean(r) && (!r.startDate || d >= r.startDate) && (!r.endDate || d <= r.endDate); }
        function closeModals() {}
    `);
    return sb;
}
