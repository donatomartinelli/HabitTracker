// --- js/core/usage.js ---
// WHAT YOU USE: Cortex counts which modules you open, for how long and in which part of the day,
// and arranges itself around that (Settings → Modules → What you use).
//
// Three things change on their own, and nothing else:
//   1. USUALLY NOW (in More): the one or two modules you open at this time of day.
//   2. LESS USED: a section you have not opened for three weeks leaves the dock and waits in More. Open it
//      once (Alt+number and the command bar always work), and it is back in its place.
//   3. On the phone, the free places of the dock go to the sections you use most.
//
// What never changes: the order of the sections. A hand that knows where Study is must find it there.
// The arrangement is decided once a day, when you open Cortex, never under your fingers.
//
// Only counts, only on this device ('cortex_usage', never synced: the phone and the computer are used
// for different things). Nothing you write is in here.

(function (root) {
    'use strict';

    const KEY = 'cortex_usage';
    const KEEP_DAYS = 60;        // older days are dropped
    const HALF_LIFE = 14;        // days: what you did two weeks ago counts half
    const QUIET_AFTER = 21;      // days without opening a section before it folds away...
    const QUIET_ACTIVE = 10;     // ...and at least this many days of Cortex in them (holidays don't count)
    const NOW_DAYS = 3;          // days a module was opened in this part of the day before it is "usual"
    const BORN = { ai: '2026-12-16', anki: '2026-12-18' };   // sections newer than the counting: none of them folds before it is three weeks old
    const SLOT_DAYS = 5;         // days of use before the phone's bar moves
    const SLOT_EDGE = 1.3;       // how much more a section must be used to take another one's place
    const MIN_VISIT = 5;         // seconds: less than this is passing through
    const IDLE = 120;            // seconds without a touch or a key: you are not there any more
    const DEFAULT_SLOTS = ['plan', 'gym'];

    // ------------------------------------------------------------------ dates (always local)
    const pad = (n) => String(n).padStart(2, '0');
    const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const noon = (s) => new Date(`${s}T12:00:00`);
    const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / 86400000);
    // 0 morning · 1 early afternoon · 2 late afternoon · 3 evening and night
    const partOf = (d) => { const h = d.getHours(); return h < 5 ? 3 : h < 12 ? 0 : h < 16 ? 1 : h < 20 ? 2 : 3; };
    const isWeekend = (s) => [0, 6].includes(noon(s).getDay());

    // ------------------------------------------------------------------ data
    // days: { 'YYYY-MM-DD': { module: { o: times opened, s: seconds, p: [weight in each part of the day] } } }
    // Health became two sections, Gym and Food (December 2026)
    const split = (list, one) => (Array.isArray(list) ? list.filter(k => typeof k === 'string')
        .flatMap(k => (k === 'health' ? (one ? ['gym'] : ['gym', 'food']) : [k])).filter((k, i, a) => a.indexOf(k) === i) : []);
    function normalize(raw) {
        const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
        const plan = Object.assign({}, obj(d.plan));
        if (plan.slots) plan.slots = split(plan.slots, true);
        if (plan.quiet) plan.quiet = split(plan.quiet);
        return {
            v: 1,
            since: /^\d{4}-\d\d-\d\d$/.test(d.since) ? d.since : null,
            days: obj(d.days),
            keep: split(d.keep),                                                            // sections that never fold away
            keepSlots: d.keepSlots === true,                                                // the phone's bar stays as it is
            plan                                                                            // today's arrangement
        };
    }
    function add(data, key, when, { opens = 0, seconds = 0 } = {}) {
        const day = dayOf(when);
        if (!data.since) data.since = day;
        const rec = (data.days[day] = data.days[day] || {});
        const m = (rec[key] = rec[key] || { o: 0, s: 0, p: [0, 0, 0, 0] });
        m.o += opens;
        m.s += seconds;
        // an opening counts 1, five minutes inside count 1 more: many quick looks weigh like a long stay
        m.p[partOf(when)] += opens + seconds / 300;
        return data;
    }
    function trim(data, today) {
        Object.keys(data.days).forEach(d => { if (daysBetween(d, today) > KEEP_DAYS) delete data.days[d]; });
        return data;
    }

    // ------------------------------------------------------------------ what the numbers say
    const decay = (day, today) => Math.pow(0.5, Math.max(0, daysBetween(day, today)) / HALF_LIFE);
    const activeDays = (data, today, within) => Object.keys(data.days).filter(d => { const n = daysBetween(d, today); return n >= 0 && n < within; });

    // { module: score }, recent days count more
    function scores(data, today) {
        const out = {};
        Object.entries(data.days).forEach(([day, rec]) => Object.entries(rec).forEach(([k, m]) => {
            out[k] = (out[k] || 0) + m.p.reduce((a, b) => a + b, 0) * decay(day, today);
        }));
        return out;
    }
    // The modules you open in this part of the day, on days like this one
    function usual(data, now, allowed, max = 2) {
        const today = dayOf(now), part = partOf(now), weekend = isWeekend(today);
        const sum = {}, seen = {};
        activeDays(data, today, 28).forEach(day => {
            if (day === today) return;      // what you are doing now is not a habit yet
            const w = decay(day, today) * (isWeekend(day) === weekend ? 1 : 0.4);
            Object.entries(data.days[day]).forEach(([k, m]) => {
                if (!allowed.includes(k) || !m.p[part]) return;
                sum[k] = (sum[k] || 0) + m.p[part] * w;
                seen[k] = (seen[k] || 0) + 1;
            });
        });
        return Object.keys(sum).filter(k => seen[k] >= NOW_DAYS).sort((a, b) => sum[b] - sum[a] || (a < b ? -1 : 1)).slice(0, max);
    }
    // Sections to fold away. sections: { key: [its modules] }. A new section gets three weeks first.
    function quiet(data, today, sections) {
        if (!data.since || daysBetween(data.since, today) < QUIET_AFTER) return [];
        const days = activeDays(data, today, QUIET_AFTER);
        if (days.length < QUIET_ACTIVE) return [];
        return Object.keys(sections).filter(sec => sec !== 'today' && !data.keep.includes(sec)
            && !(BORN[sec] && daysBetween(BORN[sec], today) < QUIET_AFTER)
            && !days.some(d => sections[sec].some(k => data.days[d][k] && data.days[d][k].o > 0)));
    }
    // The phone's two places: who is there stays, unless someone else is used clearly more
    function slots(data, today, sections, prev) {
        const keys = Object.keys(sections).filter(k => k !== 'today');
        const out = (Array.isArray(prev) && prev.length ? prev : DEFAULT_SLOTS).filter(k => keys.includes(k)).slice(0, 2);
        // a place left by a section switched off on this device: the usual ones first, then the others in order
        [...DEFAULT_SLOTS, ...keys].forEach(k => { if (out.length < 2 && keys.includes(k) && !out.includes(k)) out.push(k); });
        if (activeDays(data, today, 28).length < SLOT_DAYS) return out;
        const all = scores(data, today);
        const score = (sec) => sections[sec].reduce((a, k) => a + (all[k] || 0), 0);
        for (let guard = 0; guard < 2; guard++) {
            const best = keys.filter(k => !out.includes(k)).sort((a, b) => score(b) - score(a))[0];
            const weakest = out.slice().sort((a, b) => score(a) - score(b))[0];
            if (!best || score(best) <= score(weakest) * SLOT_EDGE) break;
            out[out.indexOf(weakest)] = best;
        }
        return out;
    }
    // Four weeks in one line per module, for Settings
    function summary(data, today) {
        const out = {};
        activeDays(data, today, 28).forEach(d => Object.entries(data.days[d]).forEach(([k, m]) => {
            const r = (out[k] = out[k] || { opens: 0, minutes: 0 });
            r.opens += m.o;
            r.minutes += m.s / 60;
        }));
        Object.values(out).forEach(r => { r.minutes = Math.round(r.minutes); });
        return out;
    }

    const logic = { normalize, add, trim, scores, usual, quiet, slots, summary, partOf, dayOf };

    // ------------------------------------------------------------------ this device
    const store = root.cortexStore;
    const read = () => { try { return normalize(JSON.parse(store.getItem(KEY) || 'null')); } catch (e) { return normalize(null); } };
    let data = read();
    const save = () => { try { store.setItem(KEY, JSON.stringify(data)); } catch (e) { /* storage full: the count is not worth an error */ } };
    const clock = () => (typeof getNow === 'function' ? getNow() : new Date());
    const on = () => typeof getPref !== 'function' || getPref('adapt') !== false;
    const label = (k) => {
        const s = typeof NAV_SECTIONS !== 'undefined' ? Object.values(NAV_SECTIONS) : [];
        for (const sec of s) { const t = sec.tabs.find(x => x.key === k); if (t) return { Day: 'Day plan', Week: 'Week plan' }[t.label] || t.label; }
        return k;
    };
    const sectionOf = (k) => (typeof NAV_ORDER !== 'undefined' ? NAV_ORDER : []).find(s => NAV_SECTIONS[s].tabs.some(t => t.key === k)) || null;
    // The sections that are switched on, with their modules
    function sectionMap() {
        const out = {};
        if (typeof visibleSections === 'function') visibleSections().forEach(s => { out[s] = visibleTabs(s).map(t => t.key); });
        return out;
    }

    // Today's arrangement: made once, then left alone until tomorrow
    function plan() {
        const today = dayOf(clock());
        const secs = sectionMap();
        if (data.plan.day !== today && Object.keys(secs).length) {
            const before = Array.isArray(data.plan.quiet) ? data.plan.quiet : [];
            const next = quiet(data, today, secs);
            const fresh = on() ? next.filter(s => !before.includes(s)) : [];
            const held = Array.isArray(data.plan.slots) ? data.plan.slots : DEFAULT_SLOTS.filter(s => secs[s]);
            const places = data.keepSlots ? held : slots(data, today, secs, held);
            data.plan = { day: today, quiet: next, slots: places };
            trim(data, today);
            save();
            const phone = document.body.classList.contains('mobile-view-mode');
            const moved = places.filter(s => !held.includes(s)), gone = held.filter(s => !places.includes(s) && secs[s]);
            if (fresh.length && !phone) setTimeout(() => announce(fresh), 1500);
            else if (on() && phone && moved.length && gone.length) setTimeout(() => announceBar(moved, held), 1500);
        }
        return data.plan;
    }
    function announce(secs) {
        if (typeof root.cortexActionToast !== 'function') return;
        const names = secs.map(s => NAV_SECTIONS[s].label).join(' and ');
        root.cortexActionToast(`${names}: not opened for 3 weeks, now under More`, () => secs.forEach(keepOpen), 'Keep it in the dock');
    }
    // The phone's bar changed: say it once, with the way back
    function announceBar(moved, held) {
        if (typeof root.cortexActionToast !== 'function') return;
        root.cortexActionToast(`${moved.map(s => NAV_SECTIONS[s].label).join(' and ')} is in the bar now: you use it more`, () => {
            data.keepSlots = true;
            data.plan.slots = held;
            save();
            redraw();
        }, 'Put it back');
    }
    function redraw() { if (typeof renderNavChrome === 'function') renderNavChrome(); }
    // "Never fold this one away"
    function keepOpen(sec) {
        if (!data.keep.includes(sec)) data.keep.push(sec);
        if (Array.isArray(data.plan.quiet)) data.plan.quiet = data.plan.quiet.filter(s => s !== sec);
        save();
        redraw();
    }

    // ------------------------------------------------------------------ counting
    let cur = null;              // { key, secs, counted, unsaved }
    let lastTouch = Date.now();
    const there = () => !document.hidden && (typeof document.hasFocus !== 'function' || document.hasFocus())
        && Date.now() - lastTouch < IDLE * 1000 && !(typeof isHudMode !== 'undefined' && isHudMode);

    function commit() {
        if (!cur || !cur.counted || !cur.unsaved) return;
        add(data, cur.key, clock(), { seconds: cur.unsaved });
        cur.unsaved = 0;
        save();
    }
    function tick(seconds) {
        if (!cur || !there()) return;
        cur.secs += seconds;
        cur.unsaved += seconds;
        if (!cur.counted && cur.secs >= MIN_VISIT) {
            cur.counted = true;
            add(data, cur.key, clock(), { opens: 1 });
            commit();
        } else if (cur.unsaved >= 60) commit();
    }
    // A module is on screen (js/core/navigator.js)
    function enter(key) {
        lastTouch = Date.now();
        const sec = sectionOf(key);
        // back from Less used the moment you open it
        if (sec && Array.isArray(data.plan.quiet) && data.plan.quiet.includes(sec)) {
            data.plan.quiet = data.plan.quiet.filter(s => s !== sec);
            save();
        }
        if (cur && cur.key === key) return;
        commit();
        cur = { key, secs: 0, counted: false, unsaved: 0 };
    }

    if (typeof document !== 'undefined' && root.addEventListener) {
        const touch = () => { lastTouch = Date.now(); };
        ['pointerdown', 'keydown', 'wheel', 'pointermove'].forEach(t => document.addEventListener(t, touch, { passive: true, capture: true }));
        document.addEventListener('visibilitychange', () => { if (document.hidden) commit(); else touch(); });
        root.addEventListener('pagehide', commit);
        setInterval(() => tick(5), 5000);
    }

    // ------------------------------------------------------------------ what the rest of Cortex asks
    root.CortexUsage = {
        logic, enter, tick, label, sectionOf, keepOpen,
        usualNow() {
            if (!on()) return [];
            const allowed = Object.values(sectionMap()).flat().filter(k => k !== 'today');
            return usual(data, clock(), allowed);
        },
        quietSections: () => (on() ? (plan().quiet || []) : []),
        slots() {
            if (!on()) return DEFAULT_SLOTS.slice();
            const p = plan(), secs = sectionMap();
            // a section switched off today on this device leaves its place at once, not tomorrow
            if (Array.isArray(p.slots) && p.slots.some(k => !secs[k]) && Object.keys(secs).length) {
                p.slots = slots(data, dayOf(clock()), secs, p.slots.filter(k => secs[k]));
                save();
            }
            return p.slots || DEFAULT_SLOTS.slice();
        },
        summary: () => summary(data, dayOf(clock())),
        since: () => data.since,
        reset() { data = normalize(null); if (cur) { cur.secs = 0; cur.counted = false; cur.unsaved = 0; } save(); redraw(); }
    };
})(typeof window !== 'undefined' ? window : globalThis);
