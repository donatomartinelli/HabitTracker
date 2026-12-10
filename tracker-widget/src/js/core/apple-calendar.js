// --- js/core/apple-calendar.js ---
// APPLE CALENDAR, BOTH WAYS (iCloud CalDAV). Cortex stays the source; iPhone, Watch and Mac show it.
//
//   Cortex → Apple: a calendar called "Cortex" on your iCloud with everything timed in Cortex, each with
//     its alert: events, timed tasks, the gym (with the split of the day and the exercises in the notes),
//     study windows, timed routines, the reading slot, and if you want a "⏰ Wake up" for each day.
//     Rolling window: the last 7 days and the next 6 weeks. Notifications come from Apple, also with Cortex closed.
//   Apple → Cortex: in the "Cortex" calendar, a change you make on the iPhone comes back —
//     move or rename an event, move a task to another time (it becomes a moved block), delete a
//     workout or a task (that day is skipped, and the gym rotation moves on), add an event (it becomes
//     a Cortex event). Your other iCloud calendars show in Cortex, read-only, without public links.
//
// How: the desktop app is the bridge, as for the bank. It keeps your Apple ID and an app-specific
// password in its own folder (src-tauri/src/lib.rs; never synced) and talks to caldav.icloud.com.
// It checks every minute what changed in Cortex, every 3 minutes what changed on iCloud, and reads
// your other calendars every 10 minutes. On the phone you see the state; "Sync now" asks the computer.
//
// Synced: appleSync (settings and state, js/core/state.js). On the bridge only: the map of what was
// written to iCloud (cortex_apple_map) and the password.

(function () {
    'use strict';

    const T = window.__TAURI__;
    const desktop = Boolean(T && T.core && typeof T.core.invoke === 'function' && T.http && typeof T.http.fetch === 'function');
    const PAST_DAYS = 7, FUTURE_DAYS = 42;
    const IMPORT_PAST = 30, IMPORT_FUTURE = 180;
    const MAP_KEY = 'cortex_apple_map';
    const IMPORT_TAGS_KEY = 'cortex_apple_import_ctags';
    const MAX_WRITES = 120;
    const CAL_NAME = 'Cortex';
    const CAL_COLOR = '#5F7A61';
    const DEFAULTS = {
        include: { events: true, tasks: true, gym: true, study: true, routines: true, reading: true, wake: false },
        alerts: { event: 15, task: 10, gym: 60, study: 5, routine: null, reading: 0 },
        wake: { weekday: '07:00', weekend: '09:00', beforeFirst: true, prep: 75 }
    };
    const ALERT_CHOICES = [[null, 'no alert'], [0, 'at the start'], [5, '5 min before'], [10, '10 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], [120, '2 hours']];

    let cred = null;              // { apple_id, password } on the bridge computer
    let client = null;
    let busy = '';
    let running = false, again = false;
    let lastSig = '', lastCtagCheck = 0, lastImport = 0, pending = false;
    let form = { error: '' };
    let map = loadMap();

    const say = (m) => { if (typeof showToast === 'function') showToast(m); };
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const myId = () => (window.CortexDevices ? window.CortexDevices.deviceId() : '');
    const S = () => (typeof appleSync !== 'undefined' && appleSync) ? appleSync : {};
    const D = () => window.CortexCalDAV;
    const emit = () => { document.dispatchEvent(new CustomEvent('cortex:apple')); repaint(); };
    const today = () => (typeof todayStr !== 'undefined' ? todayStr : new Date().toISOString().slice(0, 10));
    const pad = (n) => String(n).padStart(2, '0');
    function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
    const toMin = (h) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(h || '')); return m ? +m[1] * 60 + +m[2] : null; };
    const fromMin = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
    function hash(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
    const safe = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);

    function cfg() {
        const s = S();
        return {
            include: Object.assign({}, DEFAULTS.include, s.include || {}),
            alerts: Object.assign({}, DEFAULTS.alerts, s.alerts || {}),
            wake: Object.assign({}, DEFAULTS.wake, s.wake || {})
        };
    }
    function setState(patch) {
        appleSync = Object.assign({}, S(), patch);
        window.cortexQuietSave = true;
        try { if (typeof saveAppleSync === 'function') saveAppleSync(); } finally { window.cortexQuietSave = false; }
        emit();
    }
    function setBusy(b) { busy = b || ''; emit(); }

    function loadMap() {
        try { const m = JSON.parse(cortexStore.getItem(MAP_KEY) || 'null'); if (m && m.items) return m; } catch (e) { /* new */ }
        return { cal: '', ctag: '', items: {} };
    }
    function saveMap() { cortexStore.setItem(MAP_KEY, JSON.stringify(map)); }

    // ================================================================== WHAT GOES TO APPLE
    function eventItem(e, c) {
        return {
            key: `ev-${e.id}`, uid: e.appleUid || `cortex-ev-${safe(e.id)}`, href: e.appleHref || null,
            date: e.date, start: e.start || null, end: e.start ? (e.end || null) : null,
            title: e.title, notes: e.notes || '', kind: 'event', ref: { id: e.id },
            alarm: e.start ? c.alerts.event : null
        };
    }

    // opts.include overrides what goes in (the iPhone brief wants every kind, whatever goes to iCloud)
    function buildAgenda(from, to, opts = {}) {
        const c = cfg();
        const inc = opts.include ? Object.assign({}, c.include, opts.include) : c.include;
        const items = [];
        const add = (it) => { if (it.date >= from && it.date <= to && it.title) items.push(Object.assign({ uid: `cortex-${safe(it.key)}` }, it)); };

        if (inc.events) (typeof specificEvents !== 'undefined' ? specificEvents : []).forEach(e => {
            if (!e || !e.date || !e.title || e.extFeed || e.extCalendarId) return;
            add(eventItem(e, c));
        });

        const tpls = typeof templates !== 'undefined' ? templates : [];
        for (let d = from; d <= to; d = addDays(d, 1)) {
            const dow = parseLocalDate(d).getDay();
            tpls.forEach(t => {
                if (!t || !Array.isArray(t.timeWindows) || !t.timeWindows.length) return;
                const gym = typeof isGymRoutineTask === 'function' && isGymRoutineTask(t);
                if (gym ? !inc.gym : !inc.tasks) return;
                if (!isTaskActiveOnDate(t, d)) return;
                t.timeWindows.forEach(tw => {
                    if (!tw || !Array.isArray(tw.days) || !tw.days.includes(dow) || !tw.start || !tw.end) return;
                    if (plannerExceptions[`${t.id}_${d}_${tw.start}`]) return;
                    add({
                        key: `t-${t.id}-${d}-${tw.start}`, date: d, start: tw.start, end: tw.end,
                        title: typeof taskTitleOn === 'function' ? taskTitleOn(t, d) : t.title,
                        notes: gym && typeof gymNotesForDate === 'function' ? gymNotesForDate(d) : (t.category || ''),
                        kind: gym ? 'gym' : 'tpl', ref: { tpl: t.id, date: d, start: tw.start },
                        alarm: gym ? c.alerts.gym : c.alerts.task
                    });
                });
            });
            // a workout on a day off
            if (inc.gym && typeof gymSessions !== 'undefined' && gymSessions[d] && gymSessions[d].extra && typeof gymInfoOn === 'function') {
                const info = gymInfoOn(d), tm = typeof gymTimeOn === 'function' ? gymTimeOn(d) : null;
                if (info && tm) add({ key: `gymx-${d}`, date: d, start: tm.start, end: tm.end, title: gymTitleForDate(d), notes: gymNotesForDate(d), kind: 'gymx', ref: { date: d }, alarm: c.alerts.gym });
            }
            // blocks you placed or moved (study sessions inside a window go in the window's notes)
            (Array.isArray(ephemeralData[d]) ? ephemeralData[d] : []).forEach(b => {
                if (!b || !b.id || !b.start || !b.end || b.studyWindowId) return;
                const tpl = b.templateId ? tpls.find(x => x.id === b.templateId) : null;
                const gym = tpl && typeof isGymRoutineTask === 'function' && isGymRoutineTask(tpl);
                if (gym ? !inc.gym : !inc.tasks) return;
                add({
                    key: `blk-${b.id}`, date: d, start: b.start, end: b.end,
                    title: tpl ? (typeof taskTitleOn === 'function' ? taskTitleOn(tpl, d) : tpl.title) : b.title,
                    notes: gym && typeof gymNotesForDate === 'function' ? gymNotesForDate(d) : (b.category || ''),
                    kind: 'block', ref: { id: b.id, date: d }, alarm: gym ? c.alerts.gym : c.alerts.task
                });
            });
            if (inc.study && window.CortexStudy) CortexStudy.getWindows(d).forEach(w => {
                if (!w || !w.start || !w.end) return;
                const inside = (Array.isArray(ephemeralData[d]) ? ephemeralData[d] : []).filter(b => b && b.studyWindowId === w.id)
                    .sort((a, b) => (toMin(a.start) || 0) - (toMin(b.start) || 0)).map(b => `• ${b.start}–${b.end} ${b.title}`);
                add({
                    key: `study-${d}-${w.id}`, date: d, start: w.start, end: w.end,
                    title: `📚 Study${w.place && w.place !== 'Study' ? ' · ' + w.place : ''}`, notes: inside.join('\n'),
                    kind: 'study', ref: { id: w.id, date: d }, alarm: c.alerts.study
                });
            });
            if (inc.routines) (typeof routinesData !== 'undefined' ? routinesData : []).forEach(r => {
                if (!r || r.type !== 'timed' || !Array.isArray(r.timeWindows) || typeof isRoutineActiveOnDate !== 'function' || !isRoutineActiveOnDate(r, d)) return;
                r.timeWindows.forEach(tw => {
                    if (!tw || !Array.isArray(tw.days) || !tw.days.includes(dow) || !tw.start || !tw.end) return;
                    add({ key: `rtn-${r.id}-${d}-${tw.start}`, date: d, start: tw.start, end: tw.end, title: r.title, notes: '', kind: 'routine', ref: { date: d }, alarm: c.alerts.routine });
                });
            });
        }
        if (inc.reading && window.CortexReading) CortexReading.agendaItems(from, to).forEach(it => add(Object.assign({}, it, { ref: { date: it.date }, alarm: c.alerts.reading })));
        if (inc.wake) wakeItems(items, from, to, c).forEach(add);
        return items;
    }

    // ⏰ Wake up: your usual time, earlier when the first thing of the day needs it
    function wakeItems(items, from, to, c) {
        const out = [];
        for (let d = from < today() ? today() : from; d <= to; d = addDays(d, 1)) {
            const dow = parseLocalDate(d).getDay();
            let wake = toMin(dow === 0 || dow === 6 ? c.wake.weekend : c.wake.weekday);
            if (wake === null) continue;
            let first = null;
            items.forEach(it => {
                if (it.date !== d || !it.start || it.kind === 'reading' || it.kind === 'routine') return;
                const m = toMin(it.start);
                if (m !== null && m >= 4 * 60 && (!first || m < first.m)) first = { m, it };
            });
            if (c.wake.beforeFirst && first) wake = Math.min(wake, first.m - (parseInt(c.wake.prep, 10) || 60));
            wake = Math.max(4 * 60, wake);
            out.push({
                key: `wake-${d}`, date: d, start: fromMin(wake), end: fromMin(wake + 5), title: '⏰ Wake up',
                notes: first ? `First: ${first.it.start} ${first.it.title}` : 'Nothing timed before noon.',
                kind: 'wake', ref: { date: d }, alarm: null
            });
        }
        return out;
    }

    const itemHash = (it) => hash(JSON.stringify([it.title, it.date, it.start, it.end, it.notes, it.alarm]));

    // ================================================================== THE BRIDGE
    async function loadCred() {
        if (!desktop) return null;
        try { cred = await T.core.invoke('apple_cred_load'); } catch (e) { cred = null; }
        client = null;
        emit();
        return cred;
    }
    function getClient() {
        if (!cred) throw Object.assign(new Error('No Apple ID on this computer.'), { kind: 'auth' });
        if (!client) client = D().makeClient({ fetch: (u, o) => T.http.fetch(u, o), user: cred.apple_id, password: cred.password });
        return client;
    }
    const ready = () => desktop && cred && S().on && S().calendarUrl && S().bridge === myId();

    async function findOrMakeCalendar(cl, home) {
        const cals = await cl.listCalendars(home);
        const mine = cals.find(x => x.href === S().calendarUrl) || cals.find(x => x.events && x.name.trim().toLowerCase() === CAL_NAME.toLowerCase());
        if (mine) return { href: mine.href, name: mine.name, cals };
        const href = await cl.makeCalendar(home, CAL_NAME, CAL_COLOR);
        return { href, name: CAL_NAME, cals: await cl.listCalendars(home).catch(() => cals) };
    }

    async function connect(appleId, password) {
        if (!desktop) throw new Error('Connect Apple Calendar from Cortex on your computer: the phone gets everything through sync.');
        appleId = String(appleId || '').trim();
        password = String(password || '').replace(/\s+/g, '');
        if (!/^\S+@\S+\.\S+$/.test(appleId)) throw new Error('Write the e-mail of your Apple ID.');
        if (!/^[a-z]{4}-?[a-z]{4}-?[a-z]{4}-?[a-z]{4}$/i.test(password)) throw new Error('That does not look like an app-specific password (xxxx-xxxx-xxxx-xxxx). Your normal Apple password does not work here.');
        if (password.length === 16) password = password.match(/.{4}/g).join('-');
        setBusy('Talking to iCloud…');
        try {
            cred = { apple_id: appleId, password };
            client = null;
            const cl = getClient();
            const home = await cl.discover();
            setBusy('Preparing the "Cortex" calendar…');
            const cal = await findOrMakeCalendar(cl, home);
            await T.core.invoke('apple_cred_save', { appleId, password });
            if (map.cal !== cal.href) { map = { cal: cal.href, ctag: '', items: {} }; saveMap(); }
            const [u, dom] = appleId.split('@');
            setState({
                on: true, bridge: myId(), home, calendarUrl: cal.href, calendarName: cal.name,
                account: `${u.slice(0, 2)}…@${dom}`, lastError: '', lastErrorAt: '',
                calendars: calList(cal.cals, cal.href), connectedAt: new Date().toISOString()
            });
            setBusy('');
            await syncNow({ full: true, reason: 'connect' });
            return true;
        } catch (e) {
            cred = null; client = null;
            setBusy('');
            if (e.kind === 'mkcalendar') throw new Error('iCloud did not let Cortex create its calendar. On the iPhone: Calendar → Calendars → Add Calendar → "Cortex" (in iCloud), then press Connect again.');
            throw new Error(e.message || String(e));
        }
    }

    async function disconnect() {
        if (desktop) await T.core.invoke('apple_cred_forget').catch(() => {});
        cred = null; client = null;
        map = { cal: '', ctag: '', items: {} };
        saveMap();
        cortexStore.removeItem(IMPORT_TAGS_KEY);
        removeImported(() => true);
        setState({ on: false, lastError: '' });
        say('[APPLE] Disconnected. The "Cortex" calendar stays on your iPhone until you delete it there.');
    }

    function calList(cals, own) {
        return (cals || []).filter(x => x.events && x.href !== own).map(x => ({ href: x.href, name: x.name, color: x.color, feed: 'icloud_' + hash(x.href) }));
    }

    // ------------------------------------------------------------------ one sync round
    async function syncNow(opts = {}) {
        if (!desktop || !cred) { if (opts.reason === 'manual') requestRemote(); return false; }
        if (!S().on || !S().calendarUrl) return false;
        if (S().bridge !== myId()) {
            if (opts.reason !== 'manual' && opts.reason !== 'connect') return false;
            setState({ bridge: myId() });                        // this computer takes over
        }
        if (running) { again = true; return false; }
        running = true;
        const manual = opts.reason === 'manual' || opts.reason === 'connect';
        if (manual) setBusy('Syncing with iCloud…');
        const from = addDays(today(), -PAST_DAYS), to = addDays(today(), FUTURE_DAYS);
        let res = { pushed: 0, removed: 0, fromApple: 0, imported: null };
        try {
            const cl = getClient();
            if (map.cal !== S().calendarUrl) map = { cal: S().calendarUrl, ctag: '', items: {} };
            try {
                res.fromApple = await pullOwn(cl, from, to);
            } catch (e) {
                if (e.kind !== 'gone') throw e;
                // the calendar was deleted on iCloud: make it again and write everything
                const cal = await findOrMakeCalendar(cl, S().home || await cl.discover());
                map = { cal: cal.href, ctag: '', items: {} };
                setState({ calendarUrl: cal.href, calendarName: cal.name });
            }
            const p = await push(cl, from, to);
            res.pushed = p.writes; res.removed = p.removed;
            try { map.ctag = await cl.getCtag(map.cal); } catch (e) { /* next time */ }
            saveMap();
            if (opts.full || Date.now() - lastImport > 10 * 60e3) {
                res.imported = await importOthers(cl, opts.full);
                lastImport = Date.now();
            }
            const counts = countByKind();
            setState({ lastSync: new Date().toISOString(), lastSyncBy: myId(), lastError: '', lastErrorAt: '', counts });
            if (manual) say(`[APPLE] Up to date${res.pushed || res.removed ? ` · ${res.pushed} written, ${res.removed} removed` : ''}${res.fromApple ? ` · ${res.fromApple} change${res.fromApple === 1 ? '' : 's'} from the iPhone` : ''}${pending ? ' · more next minute' : ''}`);
            else if (res.fromApple) say(`[APPLE] ${res.fromApple} change${res.fromApple === 1 ? '' : 's'} from your iPhone applied.`);
            return true;
        } catch (e) {
            console.warn('[apple] sync failed', e);
            const msg = e.kind === 'auth'
                ? 'Apple did not accept the app-specific password (it may have been revoked). Connect again with a new one.'
                : (e.message || String(e));
            setState({ lastError: msg, lastErrorAt: new Date().toISOString(), status: e.kind || 'error' });
            if (manual || e.kind === 'auth') say('[APPLE] ' + msg);
            return false;
        } finally {
            running = false;
            setBusy('');
            if (again) { again = false; setTimeout(() => syncNow({ reason: 'again' }), 1500); }
        }
    }

    // ------------------------------------------------------------------ Apple → Cortex (the "Cortex" calendar)
    async function pullOwn(cl, from, to) {
        const server = await cl.listEtags(map.cal, from, to);
        const byHref = new Map(server.map(x => [x.href, x.etag]));
        const hrefKey = new Map();
        Object.entries(map.items).forEach(([k, m]) => { if (m && m.href && !m.deleted) hrefKey.set(m.href, k); });

        const toRead = [];
        server.forEach(x => {
            const k = hrefKey.get(x.href);
            if (!k) toRead.push(x.href);
            else if (!map.items[k].etag) map.items[k].etag = x.etag;              // written by us, etag learnt now
            else if (map.items[k].etag !== x.etag) toRead.push(x.href);
        });
        let applied = 0;
        const changes = [];
        for (let i = 0; i < toRead.length; i += 40) {
            const got = await cl.multiget(map.cal, toRead.slice(i, i + 40));
            got.forEach(f => changes.push(f));
        }
        // in the window on our side, not on iCloud anymore: deleted there, or moved out of the window
        const missing = Object.entries(map.items).filter(([k, m]) => m && m.href && !m.deleted && m.date >= from && m.date <= to && !byHref.has(m.href));
        const inWindow = Object.values(map.items).filter(m => m && m.href && !m.deleted && m.date >= from && m.date <= to).length;
        const deleted = [];
        // many gone at once looks like a calendar that was emptied, not like you: write them again
        if (missing.length > 8 && missing.length > inWindow * 0.3) {
            missing.forEach(([k]) => { delete map.items[k]; });
            setState({ lastError: `${missing.length} events disappeared from the "Cortex" calendar at once: Cortex wrote them again instead of removing them from your days.` });
        } else {
            for (const [k, m] of missing.slice(0, 40)) {
                const g = await cl.get(m.href);
                if (g) changes.push(g); else deleted.push(k);
            }
        }

        window.cortexQuietSave = true;
        try {
            changes.forEach(f => {
                const ev = D().readEventIcs(f.ics);
                if (!ev.date) return;
                const k = hrefKey.get(f.href) || (ev.key && map.items[ev.key] ? ev.key : null);
                if (!k) {
                    if (ev.key) { map.items[ev.key] = { href: f.href, etag: f.etag, hash: null, date: ev.date, kind: 'adopted' }; return; }
                    importNew(ev, f); applied++; return;
                }
                if (ev.status === 'CANCELLED') { deleted.push(k); return; }
                if (applyEdit(k, ev, f)) applied++;
            });
            deleted.forEach(k => { if (applyDelete(k)) applied++; });
            if (applied) {
                saveData();
                if (typeof saveHealthData === 'function') saveHealthData();
                if (typeof rerenderAllAfterSync === 'function') rerenderAllAfterSync();
            }
        } finally { window.cortexQuietSave = false; }
        saveMap();
        return applied;
    }

    function importNew(ev, f) {
        const e = {
            id: 'e_apple_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            title: ev.title || '(no title)', date: ev.date,
            start: ev.allDay ? null : ev.start, end: ev.allDay ? null : (ev.end || null),
            color: '#4c5b73', appleUid: ev.uid || null, appleHref: f.href
        };
        specificEvents.push(e);
        const it = Object.assign({ uid: e.appleUid }, eventItem(e, cfg()));
        map.items[it.key] = { href: f.href, etag: f.etag, hash: itemHash(it), date: e.date, kind: 'event', ref: { id: e.id } };
    }

    function applyEdit(k, ev, f) {
        const m = map.items[k];
        m.etag = f.etag;
        const ref = m.ref || {};
        let changed = false;
        if (m.kind === 'event') {
            const e = specificEvents.find(x => x.id === ref.id);
            if (!e) { delete map.items[k]; return false; }
            const next = { title: ev.title || e.title, date: ev.date, start: ev.allDay ? null : ev.start, end: ev.allDay ? null : (ev.end || null) };
            changed = ['title', 'date', 'start', 'end'].some(f2 => (e[f2] || null) !== (next[f2] || null));
            Object.assign(e, next);
            m.date = e.date;
            m.hash = itemHash(Object.assign({ uid: e.appleUid || `cortex-ev-${safe(e.id)}` }, eventItem(e, cfg())));
            return changed;
        }
        if ((m.kind === 'gym' || m.kind === 'tpl') && ev.start && (ev.date !== ref.date || ev.start !== ref.start)) {
            const t = (typeof templates !== 'undefined' ? templates : []).find(x => x.id === ref.tpl);
            if (t) {
                plannerExceptions[`${t.id}_${ref.date}_${ref.start}`] = true;
                if (!Array.isArray(ephemeralData[ev.date])) ephemeralData[ev.date] = [];
                ephemeralData[ev.date].push({
                    id: 'eb_' + Date.now() + '_' + Math.floor(Math.random() * 1000), templateId: t.id, title: t.title,
                    category: t.category, color: t.color || '#ffffff', start: ev.start,
                    end: ev.end && toMin(ev.end) > toMin(ev.start) ? ev.end : fromMin(Math.min(1439, toMin(ev.start) + 60))
                });
                changed = true;
            }
        } else if (m.kind === 'block' && ev.start) {
            const list = Array.isArray(ephemeralData[ref.date]) ? ephemeralData[ref.date] : [];
            const b = list.find(x => x && x.id === ref.id);
            if (b && (ev.date !== ref.date || ev.start !== b.start || (ev.end && ev.end !== b.end))) {
                const end = ev.end && toMin(ev.end) > toMin(ev.start) ? ev.end : fromMin(Math.min(1439, toMin(ev.start) + (toMin(b.end) - toMin(b.start) || 60)));
                if (ev.date !== ref.date) {
                    ephemeralData[ref.date] = list.filter(x => x !== b);
                    if (!Array.isArray(ephemeralData[ev.date])) ephemeralData[ev.date] = [];
                    ephemeralData[ev.date].push(Object.assign({}, b, { start: ev.start, end }));
                } else Object.assign(b, { start: ev.start, end });
                changed = true;
            }
        } else if (m.kind === 'study' && ev.start && ev.date === ref.date && window.CortexStudy) {
            const w = CortexStudy.findWindow(ref.date, ref.id);
            if (w && (w.start !== ev.start || (ev.end && w.end !== ev.end))) {
                CortexStudy.saveWindow(ref.date, Object.assign({}, w, { start: ev.start, end: ev.end || w.end }));
                changed = true;
            }
        }
        m.hash = null;            // Cortex writes its version back (title, notes, alert)
        return changed;
    }

    function applyDelete(k) {
        const m = map.items[k];
        if (!m) return false;
        const ref = m.ref || {};
        let changed = true;
        if (m.kind === 'event') specificEvents = specificEvents.filter(x => x.id !== ref.id);
        else if (m.kind === 'gym' || m.kind === 'tpl') plannerExceptions[`${ref.tpl}_${ref.date}_${ref.start}`] = true;
        else if (m.kind === 'block') { if (Array.isArray(ephemeralData[ref.date])) ephemeralData[ref.date] = ephemeralData[ref.date].filter(b => !b || b.id !== ref.id); }
        else if (m.kind === 'gymx') { if (typeof gymSessions !== 'undefined' && gymSessions[ref.date] && !gymSessions[ref.date].done) delete gymSessions[ref.date]; }
        else if (m.kind === 'study' && window.CortexStudy) CortexStudy.removeWindow(ref.date, ref.id);
        else { map.items[k] = { deleted: true, date: m.date }; return false; }  // reading, wake, routine: just not again that day
        delete map.items[k];
        return changed;
    }

    // ------------------------------------------------------------------ Cortex → Apple
    async function push(cl, from, to) {
        const items = buildAgenda(from, to);
        const want = new Set(items.map(it => it.key));
        const jobs = [];
        items.forEach(it => {
            const m = map.items[it.key];
            if (m && m.deleted) return;
            const h = itemHash(it);
            if (m && m.href && m.hash === h) return;
            jobs.push(async () => {
                const href = (m && m.href) || it.href || (map.cal + safe(it.uid) + '.ics');
                const r = await cl.put(href, D().buildEventIcs(it), m && m.href ? (m.etag || null) : null);
                if (r.ok) { map.items[it.key] = { href, etag: r.etag, hash: h, date: it.date, kind: it.kind, ref: it.ref }; return 'w'; }
                if (r.gone) { delete map.items[it.key]; return null; }
                if (r.conflict && !(m && m.href)) {
                    // already there (written before this map existed): learn it, rewrite next round
                    const g = await cl.get(href);
                    if (g) map.items[it.key] = { href, etag: g.etag, hash: null, date: it.date, kind: it.kind, ref: it.ref };
                }
                return null;   // changed on the iPhone meanwhile: the next round reads it first
            });
        });
        Object.entries(map.items).forEach(([k, m]) => {
            if (!m) return;
            if (m.deleted) { if (!m.date || m.date < from) delete map.items[k]; return; }
            if (!m.date || m.date > to || want.has(k)) return;
            if (m.date < from) { if (m.date < addDays(from, -60)) delete map.items[k]; return; }   // history stays on iCloud
            jobs.push(async () => { await cl.remove(m.href); delete map.items[k]; return 'd'; });
        });
        pending = jobs.length > MAX_WRITES;
        let writes = 0, removed = 0;
        const queue = jobs.slice(0, MAX_WRITES);
        const worker = async () => {
            while (queue.length) {
                const job = queue.shift();
                try {
                    const r = await job();
                    if (r === 'w') writes++; else if (r === 'd') removed++;
                } catch (e) {
                    if (e.kind === 'auth' || e.kind === 'offline' || e.kind === 'limit') { queue.length = 0; pending = true; saveMap(); throw e; }
                    console.warn('[apple] write', e);
                }
                if ((writes + removed) % 20 === 0) saveMap();
            }
        };
        await Promise.all([worker(), worker(), worker()]);
        saveMap();
        lastSig = pending ? '' : agendaSig();
        return { writes, removed };
    }

    // ------------------------------------------------------------------ your other iCloud calendars → Cortex (read-only)
    function removeImported(test) {
        const before = specificEvents.length;
        specificEvents = specificEvents.filter(e => !(e && typeof e.extFeed === 'string' && e.extFeed.startsWith('icloud_') && test(e.extFeed)));
        if (specificEvents.length !== before) { window.cortexQuietSave = true; try { saveData(); } finally { window.cortexQuietSave = false; } if (typeof rerenderAllAfterSync === 'function') rerenderAllAfterSync(); }
    }
    async function importOthers(cl, full) {
        const raw = await cl.listCalendars(S().home || await cl.discover());
        const cals = calList(raw, map.cal);
        const ctagOf = new Map(raw.map(x => [x.href, x.ctag]));
        let tags = {};
        try { tags = JSON.parse(cortexStore.getItem(IMPORT_TAGS_KEY) || '{}') || {}; } catch (e) { tags = {}; }
        const choose = S().import || {};
        const liveFeeds = new Set();
        let changed = false, count = 0;
        const from = addDays(today(), -IMPORT_PAST), to = addDays(today(), IMPORT_FUTURE);
        for (const cal of cals) {
            if (choose[cal.href] === false) continue;
            liveFeeds.add(cal.feed);
            const tag = ctagOf.get(cal.href) || '';
            if (!full && tag && tags[cal.href] === tag + '|' + today()) continue;
            const evs = await cl.query(cal.href, from, to);
            const fresh = window.__cortexIcs ? window.__cortexIcs.icsToCortexEvents(evs.map(x => x.ics).join('\n'), { id: cal.feed, color: cal.color || '#725b7a' }) : [];
            const sig = (list) => JSON.stringify(list.map(e => e.id + e.title + e.date + e.start + e.end).sort());
            if (sig(specificEvents.filter(e => e.extFeed === cal.feed)) !== sig(fresh)) {
                specificEvents = specificEvents.filter(e => e.extFeed !== cal.feed).concat(fresh);
                changed = true;
            }
            count += fresh.length;
            tags[cal.href] = tag + '|' + today();
        }
        cortexStore.setItem(IMPORT_TAGS_KEY, JSON.stringify(tags));
        const stale = specificEvents.some(e => e && typeof e.extFeed === 'string' && e.extFeed.startsWith('icloud_') && !liveFeeds.has(e.extFeed));
        if (stale) { specificEvents = specificEvents.filter(e => !(e && typeof e.extFeed === 'string' && e.extFeed.startsWith('icloud_') && !liveFeeds.has(e.extFeed))); changed = true; }
        if (changed) {
            window.cortexQuietSave = true;
            try { saveData(); } finally { window.cortexQuietSave = false; }
            if (typeof rerenderAllAfterSync === 'function') rerenderAllAfterSync();
        }
        if (JSON.stringify(S().calendars || []) !== JSON.stringify(cals)) setState({ calendars: cals });
        return count;
    }

    function countByKind() {
        const out = {};
        Object.values(map.items).forEach(m => { if (m && !m.deleted && m.kind) out[m.kind] = (out[m.kind] || 0) + 1; });
        return out;
    }
    function agendaSig() {
        try { return hash(JSON.stringify(buildAgenda(addDays(today(), -PAST_DAYS), addDays(today(), FUTURE_DAYS)).map(it => [it.key, itemHash(it)]))); }
        catch (e) { return ''; }
    }

    // ------------------------------------------------------------------ when
    async function tick() {
        if (!ready() || running || navigator.onLine === false) return;
        if (S().lastErrorAt && S().status === 'auth') return;               // wrong password: wait for you
        const sig = agendaSig();
        if (pending || sig !== lastSig) return syncNow({ reason: 'change' });
        if (Date.now() - lastCtagCheck > 3 * 60e3) {
            lastCtagCheck = Date.now();
            try {
                const ctag = await getClient().getCtag(map.cal);
                if (ctag && ctag !== map.ctag) return syncNow({ reason: 'apple' });
            } catch (e) { if (e.kind === 'gone') return syncNow({ reason: 'apple' }); }
        }
        if (Date.now() - lastImport > 10 * 60e3) return syncNow({ reason: 'import' });
    }

    // On the phone (or a computer without the password): ask the bridge
    function requestRemote() {
        const s = S();
        const online = window.CortexRealtime ? window.CortexRealtime.online() : {};
        if (s.bridge && online[s.bridge] && window.CortexRealtime && window.CortexRealtime.broadcast) {
            window.CortexRealtime.broadcast('apple-sync', { from: myId() });
            say('[APPLE] Asked your computer to sync with iCloud…');
            return true;
        }
        say('[APPLE] The sync runs on Cortex on your computer: open it there and everything follows.');
        return false;
    }
    document.addEventListener('cortex:live', (e) => {
        const d = e.detail || {};
        if (d.event === 'apple-sync' && ready()) syncNow({ reason: 'remote', full: true });
    });

    // ================================================================== PANEL (Calendar → Connect)
    const ago = (iso) => {
        if (!iso) return 'not yet';
        const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
        return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
    };
    function alertSelect(kind, val) {
        const cur = val === null || val === undefined ? '' : String(val);
        return `<select class="form-control form-control-sm apl-sel" data-apl-alert="${kind}" aria-label="Alert">${ALERT_CHOICES.map(([v, l]) => {
            const o = v === null ? '' : String(v);
            return `<option value="${o}" ${o === cur ? 'selected' : ''}>${l}</option>`;
        }).join('')}</select>`;
    }

    function panelHtml() {
        const s = S();
        const c = cfg();
        const connectedHere = desktop && cred && s.on;
        const linked = s.on && s.calendarUrl;
        const online = window.CortexRealtime ? window.CortexRealtime.online() : {};
        const bridgeOn = s.bridge && (s.bridge === myId() || online[s.bridge]);

        let head;
        if (!linked) {
            if (!desktop) {
                head = `<p class="account-note">Set it up from Cortex on your computer: like the bank, the desktop app is the bridge to iCloud. Then everything you plan here appears on your iPhone and Watch, with its alerts.</p>`;
            } else {
                head = `
                    <ol class="cal-steps">
                        <li>On <a href="https://account.apple.com/account/manage" target="_blank" rel="noopener">account.apple.com</a> → <b>Sign-In and Security → App-Specific Passwords</b> → make one called “Cortex”.</li>
                        <li>Paste it here with your Apple ID. It stays on this computer, never in your synced data, and opens only what an app-specific password opens (Cortex uses only calendars). You can revoke it there any time.</li>
                    </ol>
                    <label class="account-field" for="apl-id">Apple ID
                        <input type="email" id="apl-id" class="form-control form-control-sm" autocomplete="username" placeholder="you@icloud.com">
                    </label>
                    <label class="account-field" for="apl-pw">App-specific password
                        <input type="password" id="apl-pw" class="form-control form-control-sm" autocomplete="off" placeholder="xxxx-xxxx-xxxx-xxxx">
                    </label>
                    <div class="account-error" aria-live="polite">${esc(form.error)}</div>
                    <div class="account-actions"><button type="button" class="btn btn-primary btn-sm ${busy ? 'cx-waiting' : ''}" data-apl="connect" ${busy ? 'disabled aria-busy="true"' : ''}>${busy ? '[' + esc(busy.toUpperCase()) + ']' : '[CONNECT APPLE CALENDAR]'}</button></div>`;
            }
            return wrapGroup(head);
        }

        const counts = s.counts || {};
        const total = Object.values(counts).reduce((a, b) => a + b, 0);
        // busy: a gold line scans under the text if it takes more than 400 ms (shell.css .cx-waiting)
        const status = busy ? `<span class="cx-waiting" aria-busy="true">${esc(busy)}</span>`
            : s.lastError ? `<span class="u-red">${esc(s.lastError)}</span>`
                : `${total} items in “${esc(s.calendarName || CAL_NAME)}” · synced ${esc(ago(s.lastSync))}${s.account ? ` · ${esc(s.account)}` : ''}`;
        const needsReconnect = desktop && !cred;
        const kinds = [
            ['events', 'Events', 'event'], ['tasks', 'Timed tasks and moved blocks', 'task'], ['gym', 'Gym (split and exercises in the notes)', 'gym'],
            ['study', 'Study windows', 'study'], ['routines', 'Timed routines', 'routine'], ['reading', 'Reading time (Reading ⚙)', 'reading']
        ];
        const cals = s.calendars || [];
        const imp = s.import || {};
        const legacyLinks = (typeof calendarFeeds !== 'undefined' ? calendarFeeds : []).filter(f => /icloud\.com/i.test(f.url || ''));

        head = `
            <div class="apl-status">${status}</div>
            <div class="account-actions">
                ${needsReconnect ? '<button type="button" class="btn btn-sm btn-primary" data-apl="reconnect">[CONNECT ON THIS COMPUTER]</button>' : ''}
                <button type="button" class="btn btn-sm" data-apl="sync" ${busy || (!connectedHere && !bridgeOn) ? 'disabled' : ''}>[SYNC NOW]</button>
                ${desktop ? '<button type="button" class="ghost-btn danger" data-apl="disconnect">Disconnect</button>' : ''}
            </div>
            ${!desktop && !bridgeOn ? '<p class="account-note">Your computer is off: what you change here reaches Apple when Cortex opens there.</p>' : ''}
            ${legacyLinks.length ? `<p class="account-note">You also connected ${legacyLinks.map(f => '“' + esc(f.name) + '”').join(', ')} with a public iCloud link: remove ${legacyLinks.length === 1 ? 'it' : 'them'} below to avoid doubles (and switch off “Public Calendar” in Apple Calendar).</p>` : ''}
            <p class="account-note">Subscribed to the old Cortex link on the iPhone? Delete that subscription: this calendar replaces it.</p>

            <details class="cal-help" open>
                <summary>What goes to Apple, and the alert of each</summary>
                <div class="apl-grid">
                    ${kinds.map(([k, l, a]) => `
                        <label class="apl-row"><input type="checkbox" data-apl-inc="${k}" ${c.include[k] ? 'checked' : ''}> <span>${l}</span></label>
                        ${alertSelect(a, c.alerts[a])}`).join('')}
                </div>
                <p class="account-note">Delete one of them on the iPhone and Cortex skips it that day (the gym moves its split on). Move it and Cortex moves it. Rename it and Cortex puts its name back.</p>
            </details>

            <details class="cal-help">
                <summary>⏰ Wake-up alarm ${c.include.wake ? '(on)' : '(off)'}</summary>
                <label class="apl-row"><input type="checkbox" data-apl-inc="wake" ${c.include.wake ? 'checked' : ''}> <span>A “⏰ Wake up” event every day</span></label>
                <div class="apl-wake">
                    <label class="rd-field">Weekdays<input type="time" class="form-control form-control-sm" data-apl-wake="weekday" value="${esc(c.wake.weekday)}"></label>
                    <label class="rd-field">Weekend<input type="time" class="form-control form-control-sm" data-apl-wake="weekend" value="${esc(c.wake.weekend)}"></label>
                    <label class="apl-row"><input type="checkbox" data-apl-wake-first ${c.wake.beforeFirst ? 'checked' : ''}> <span>earlier when the first thing of the day needs</span></label>
                    <label class="rd-field">min before it<input type="number" class="form-control form-control-sm no-spinners" data-apl-wake="prep" value="${esc(c.wake.prep)}" min="15" max="240"></label>
                </div>
                <p class="account-note">Apple lets only Shortcuts set the iPhone's alarms. Once, on the iPhone: <b>Shortcuts → Automation → + → Time of Day</b> (e.g. 22:30, daily, Run Immediately) → action <b>Find Calendar Events</b> (Calendar is Cortex · Title begins with ⏰ · Start Date is tomorrow · limit 1) → action <b>Create Alarm</b> (time: Start Date of the event, label: Cortex). From then on the alarm follows your days.</p>
            </details>

            <details class="cal-help" ${cals.length ? '' : 'open'}>
                <summary>Your iCloud calendars in Cortex</summary>
                ${cals.length ? cals.map(x => `<label class="apl-row"><input type="checkbox" data-apl-imp="${esc(x.href)}" ${imp[x.href] === false ? '' : 'checked'}> <span class="cal-feed-dot" style="background:${esc(x.color || '#725b7a')}"></span><span>${esc(x.name)}</span></label>`).join('')
                    : '<p class="account-note">They appear after the first sync.</p>'}
                <p class="account-note">Read-only in Cortex (change them in Apple Calendar), private: no public link needed. Refreshed every 10 minutes.</p>
            </details>`;
        return wrapGroup(head);
    }
    function wrapGroup(inner) {
        return `<div class="modules-group" data-apple-panel>
            <div class="modules-group-title">★ Apple Calendar — both ways (iPhone · Watch · Mac)</div>
            ${inner}
        </div>`;
    }

    function bindPanel(wrap) {
        const g = wrap.querySelector('[data-apple-panel]');
        if (!g) return;
        const act = (n) => g.querySelector(`[data-apl="${n}"]`);
        const doConnect = async () => {
            const id = (g.querySelector('#apl-id') || {}).value;
            const pw = (g.querySelector('#apl-pw') || {}).value;
            form.error = '';
            try { await connect(id, pw); say('[APPLE] Connected: the "Cortex" calendar is filling up on your iPhone.'); }
            catch (e) { form.error = e.message; repaint(); }
        };
        act('connect')?.addEventListener('click', doConnect);
        g.querySelector('#apl-pw')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doConnect(); });
        act('reconnect')?.addEventListener('click', () => { setState({ on: false }); });
        act('sync')?.addEventListener('click', () => { if (ready() || (desktop && cred)) syncNow({ reason: 'manual', full: true }); else requestRemote(); });
        act('disconnect')?.addEventListener('click', () => {
            if (confirm('Disconnect Apple Calendar? The password is removed from this computer; the "Cortex" calendar stays on iCloud until you delete it there.')) disconnect();
        });
        g.querySelectorAll('[data-apl-inc]').forEach(el => el.addEventListener('change', () => {
            setState({ include: Object.assign({}, cfg().include, { [el.dataset.aplInc]: el.checked }) });
            kick();
        }));
        g.querySelectorAll('[data-apl-alert]').forEach(el => el.addEventListener('change', () => {
            setState({ alerts: Object.assign({}, cfg().alerts, { [el.dataset.aplAlert]: el.value === '' ? null : Number(el.value) }) });
            kick();
        }));
        g.querySelectorAll('[data-apl-wake]').forEach(el => el.addEventListener('change', () => {
            const v = el.dataset.aplWake === 'prep' ? Math.max(15, parseInt(el.value, 10) || 60) : el.value;
            setState({ wake: Object.assign({}, cfg().wake, { [el.dataset.aplWake]: v }) });
            kick();
        }));
        g.querySelector('[data-apl-wake-first]')?.addEventListener('change', (e) => {
            setState({ wake: Object.assign({}, cfg().wake, { beforeFirst: e.target.checked }) });
            kick();
        });
        g.querySelectorAll('[data-apl-imp]').forEach(el => el.addEventListener('change', () => {
            setState({ import: Object.assign({}, S().import || {}, { [el.dataset.aplImp]: el.checked }) });
            if (!el.checked) {
                const cal = (S().calendars || []).find(x => x.href === el.dataset.aplImp);
                if (cal) removeImported(f => f === cal.feed);
            }
            lastImport = 0;
            kick();
        }));
    }
    function kick() { if (ready()) setTimeout(() => syncNow({ reason: lastImport ? 'change' : 'import' }), 300); }

    function repaint() {
        const wrap = document.getElementById('calendar-connect');
        if (!wrap || typeof renderCalendarConnect !== 'function') return;
        const focused = document.activeElement;
        if (focused && wrap.contains(focused) && /INPUT|SELECT/.test(focused.tagName) && focused.type !== 'checkbox') return;   // don't wipe what you are typing
        renderCalendarConnect();
    }

    // Imported iCloud events: say where they come from (js/modules/calendar-sync.js)
    function sourceName(feedId) {
        const cal = (S().calendars || []).find(x => x.feed === feedId);
        return cal ? `iCloud · ${cal.name}` : '';
    }

    window.CortexApple = {
        desktop, state: S, busy: () => busy, hasCred: () => Boolean(cred), ready,
        connect, disconnect, syncNow, requestRemote, buildAgenda, panelHtml, bindPanel, sourceName
    };

    window.addEventListener('DOMContentLoaded', () => {
        if (!desktop) return;
        loadCred().then(() => setTimeout(() => { if (ready()) syncNow({ reason: 'start', full: true }); }, 15000));
        setInterval(tick, 60e3);
    });
})();
