// --- js/core/iphone-bridge.js ---
// IPHONE THROUGH APPLE SHORTCUTS (Comandi Rapidi): alarm, Reminders, Notes and Siri, also with the PC off.
//
// Apple keeps Reminders and Notes closed to other apps (the new Reminders left CalDAV with iOS 13,
// Notes has no API) and only Shortcuts can set an alarm. So the iPhone asks Cortex itself:
//   "Cortex Sera"        every evening (a personal automation): tomorrow's alarm (your wake-up time,
//                        earlier when the first thing needs it), a reminder for each thing to do,
//                        a note with the plan, and Siri reads you a one-line summary
//   "Aggiungi a Cortex"  "Ehi Siri, aggiungi a Cortex" or the share sheet: what you say lands in
//                        Today → Voice, where Cortex proposes what to add (js/modules/voice.js)
// Both call the "apple" Edge Function (supabase/functions/apple) with a secret only your devices know
// (appleShortcuts.key, synced). The function cannot run Cortex's rules, so the app writes the next
// 8 days ready to read (appleShortcuts.brief) whenever something changes. The timed items and the
// wake-up rule are the Apple Calendar's (CortexApple.buildAgenda, js/core/apple-calendar.js).
//
// Settings → iPhone: switch it on, copy the two links, and the step-by-step guide for the Shortcuts.

(function () {
    'use strict';

    const DAYS = 8;
    const ALL = { events: true, tasks: true, gym: true, study: true, routines: true, reading: true, wake: true };
    const RUN_NAME = 'Cortex Sera';
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const pad = (n) => String(n).padStart(2, '0');
    const toMin = (h) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(h || '')); return m ? +m[1] * 60 + +m[2] : null; };
    function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
    const S = () => (typeof appleShortcuts !== 'undefined' && appleShortcuts) ? appleShortcuts : {};
    const isOn = () => Boolean(S().on && S().key);
    const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent || '') || (/macintosh/i.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1);
    const base = () => (window.CortexAccount && CortexAccount.supabaseUrl) || 'https://mnymditkuzbjkqrgoyvi.supabase.co';
    const link = (what) => `${base()}/functions/v1/apple?key=${S().key}&do=${what}`;

    function randomKey() {
        const b = new Uint8Array(20);
        crypto.getRandomValues(b);
        return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    }

    // ------------------------------------------------------------------ the next days, as the iPhone reads them
    // Things without a time that day: tasks to tick (with how long, for "Algebra 2h"), not the gym or medicines
    function todosOn(d) {
        const dow = parseLocalDate(d).getDay();
        const fmt = (m) => (window.CortexStudy && CortexStudy.fmtDur ? CortexStudy.fmtDur(m) : `${m}m`);
        return (typeof templates !== 'undefined' ? templates : []).filter(t => t && t.title && t.type !== 'medicine'
            && !(typeof isGymRoutineTask === 'function' && isGymRoutineTask(t))
            && typeof isTaskActiveOnDate === 'function' && isTaskActiveOnDate(t, d)
            && !(Array.isArray(t.timeWindows) && t.timeWindows.some(w => w && Array.isArray(w.days) && w.days.includes(dow) && w.start)))
            .filter(t => {
                const log = (typeof logs !== 'undefined' && logs[d] && logs[d][t.id]) || [];
                return !(log.length && log.every(Boolean));
            })
            .map(t => {
                const title = typeof taskTitleOn === 'function' ? taskTitleOn(t, d) : t.title;
                const mins = typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t, d) : 0;
                return mins > 0 && window.CortexStudy && CortexStudy.isTimeTarget && CortexStudy.isTimeTarget(t, d) ? `${title} · ${fmt(mins)}` : title;
            });
    }

    function computeBrief(from = todayStr) {
        const to = addDays(from, DAYS - 1);
        const agenda = window.CortexApple ? CortexApple.buildAgenda(from, to, { include: ALL }) : [];
        const days = {};
        for (let d = from; d <= to; d = addDays(d, 1)) {
            const mine = agenda.filter(it => it.date === d);
            const wake = mine.find(it => it.kind === 'wake');
            const timed = mine.filter(it => it.kind !== 'wake' && it.start)
                .sort((a, b) => (toMin(a.start) - toMin(b.start)) || String(a.title).localeCompare(String(b.title)));
            const first = timed.find(it => it.kind !== 'reading' && it.kind !== 'routine' && toMin(it.start) >= 4 * 60);
            days[d] = {
                wake: wake ? wake.start : '',
                first: first ? `${first.start} ${first.title}` : '',
                items: timed.map(it => ({ s: it.start, e: it.end || '', t: it.title, k: it.kind, n: String(it.notes || '').slice(0, 400) })),
                allDay: mine.filter(it => it.kind !== 'wake' && !it.start).map(it => it.title),
                todo: todosOn(d)
            };
        }
        let tz = 'Europe/Rome';
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) { /* default */ }
        return { v: 1, tz, from, days };
    }

    const same = (a, b) => (window.CortexMerge && CortexMerge.same ? CortexMerge.same(a, b) : JSON.stringify(a) === JSON.stringify(b));

    function write(patch) {
        appleShortcuts = Object.assign({}, S(), patch);
        if (typeof saveAppleShortcuts === 'function') saveAppleShortcuts();
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    }

    // The brief follows your data: a moment after any change, on every sync, and when the day turns
    function refresh() {
        if (!isOn()) return false;
        let brief;
        try { brief = computeBrief(); } catch (e) { console.warn('[iphone] brief', e); return false; }
        if (same(brief, S().brief)) return false;
        write({ brief });
        return true;
    }
    let timer = null;
    function schedule(ms = 2500) {
        if (!isOn()) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, ms);
    }

    // ------------------------------------------------------------------ on / off
    function enable() {
        write({ on: true, key: S().key || randomKey() });
        refresh();
    }
    function newKey() { write({ key: randomKey() }); }
    function disable() { appleShortcuts = {}; if (typeof saveAppleShortcuts === 'function') saveAppleShortcuts(); if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud(); }

    // ------------------------------------------------------------------ Settings → iPhone
    function preview() {
        const b = S().brief;
        const d = typeof tomorrowStr !== 'undefined' ? tomorrowStr : addDays(todayStr, 1);
        const day = b && b.days && b.days[d];
        if (!day) return 'Not ready yet: it appears a moment after the first sync.';
        const things = day.items.filter(i => i.k !== 'event').length + day.todo.length;
        return `Tomorrow: ${day.wake ? `alarm at ${esc(day.wake)}` : 'no alarm'} · ${things} reminder${things === 1 ? '' : 's'}${day.first ? ` · first: ${esc(day.first)}` : ''}`;
    }

    function copyRow(row, button, name, desc, what) {
        const url = link(what);
        return row(name, desc, `<span class="cx-inline"><input type="text" class="cx-input iph-link" readonly value="${esc(url)}" data-iph-link="${what}" aria-label="${esc(name)}">${button('Copy', `data-act="iphone-copy" data-what="${what}"`)}</span>`, { stack: true });
    }

    const STEP = (n, html) => `<li><b>${n}</b> ${html}</li>`;
    function guideHtml() {
        return `
            <div class="iph-guide">
                <p>Do it on the iPhone, in <b>Comandi Rapidi</b> (Shortcuts), with this page open in Cortex on the phone so you can copy the links. Names of the actions as on an Italian iPhone, the English ones in brackets.</p>
                <h4>1 · “Cortex Sera”: alarm, reminders and note for tomorrow</h4>
                <ol>
                    ${STEP('Nuovo comando', 'called <code>Cortex Sera</code>.')}
                    ${STEP('Ottieni contenuto dell’URL', '(Get Contents of URL): paste the <i>tomorrow</i> link.')}
                    ${STEP('Ottieni valore dizionario', '(Get Dictionary Value): key <code>wake</code>.')}
                    ${STEP('Crea sveglia', '(Create Alarm) at the <code>wake</code> value, Etichetta <code>Cortex</code>. So that they do not pile up, put before it the Clock actions that find the alarms labelled <code>Cortex</code> and delete them (iOS 18: <b>Ottieni tutte le sveglie</b> + <b>Filtra</b> + the delete action).')}
                    ${STEP('Ottieni valore dizionario', 'key <code>reminders</code> from the URL result, then <b>Ripeti con ciascuno</b> (Repeat with Each). Inside: two <b>Ottieni valore dizionario</b> from the Elemento ripetuto, <code>title</code> and <code>due</code>, then <b>Aggiungi nuovo promemoria</b> (Add New Reminder) with the title, list “Cortex”, and Avvisami at <code>due</code>.')}
                    ${STEP('Ottieni valore dizionario', 'key <code>note</code>, then <b>Crea nota</b> (Create Note) with it: the first line is the title.')}
                    ${STEP('Ottieni valore dizionario', 'key <code>summary</code>, then <b>Pronuncia testo</b> (Speak Text) or <b>Mostra risultato</b>: Siri tells you how tomorrow looks.')}
                </ol>
                <p><b>Every evening by itself:</b> Automazione → Nuova automazione → <b>Ora del giorno</b> (e.g. 22:30, every day) → run <code>Cortex Sera</code>, <b>Esegui subito</b> (no confirmation). To delete the old alarm without being asked: Impostazioni → App → Comandi Rapidi → Avanzate → <b>Consenti eliminazione senza conferma</b>.</p>
                <h4>2 · “Aggiungi a Cortex”: say it to Siri</h4>
                <ol>
                    ${STEP('Nuovo comando', 'called <code>Aggiungi a Cortex</code>; in its details turn on <b>Mostra in Condivisione</b> if you also want it in the share sheet.')}
                    ${STEP('Detta testo', '(Dictate Text). From the share sheet use the Input del comando instead.')}
                    ${STEP('Ottieni contenuto dell’URL', 'with the <i>inbox</i> link, Metodo <b>POST</b>, Corpo richiesta <b>JSON</b>, one field <code>text</code> = Testo dettato.')}
                    ${STEP('Ottieni valore dizionario', 'key <code>message</code>, then <b>Mostra risultato</b>: Siri confirms.')}
                </ol>
                <p>“Ehi Siri, aggiungi a Cortex” → “ripassare algebra domani alle 15” → it shows up in Today → Voice with the proposals to add.</p>
            </div>`;
    }

    function sectionHtml(ui) {
        const { row, group, button } = ui;
        const signed = window.CortexAccount && CortexAccount.isSignedIn();
        if (!signed) {
            return group('', row('Sign in first', 'The iPhone reads your plan from your Cortex account: sign in on this device (Account & sync).', button('Sign in', 'data-act="account"', 'is-primary')));
        }
        if (!isOn()) {
            return group('', row('Alarm, Reminders, Notes and Siri', 'Every evening your iPhone sets tomorrow’s alarm, adds what you have to do to Reminders and the plan to Notes, even with the computer off. And “Ehi Siri, aggiungi a Cortex” sends what you say to Today → Voice. Works through two shortcuts you build once in Comandi Rapidi.', button('Turn on', 'data-act="iphone-on"', 'is-primary')));
        }
        return `
            ${group('Your links', `
                ${row('Status', preview(), `<span class="cx-inline">${button('Test', 'data-act="iphone-test"', 'is-quiet')}${isIOS() ? button(`Run “${RUN_NAME}”`, 'data-act="iphone-run"') : ''}</span>`)}
                <div class="iph-test" data-iph-test hidden></div>
                ${copyRow(row, button, 'Link for “Cortex Sera”', 'Tomorrow: alarm, reminders, note, a sentence for Siri.', 'tomorrow')}
                ${copyRow(row, button, 'Link for “Aggiungi a Cortex”', 'What you say to Siri goes to Today → Voice.', 'inbox')}
            `, 'Keep the links to yourself: whoever has them can read your next days and add to your Voice inbox. “New links” makes the old ones stop working.')}
            ${group('How to set it up on the iPhone', guideHtml())}
            ${group('', `
                ${row('New links', 'If you shared one by mistake. Paste the new ones in the two shortcuts.', button('New links', 'data-act="iphone-newkey"', 'is-quiet'))}
                ${row('Turn off', 'The links stop working; your data stays as it is.', button('Turn off', 'data-act="iphone-off"', 'is-quiet'))}
            `)}`;
    }

    async function test(page) {
        const box = page.querySelector('[data-iph-test]');
        if (!box) return;
        box.hidden = false;
        box.textContent = 'Asking the server…';
        try {
            if (typeof syncNow === 'function') await syncNow(false);
            const res = await fetch(link('tomorrow'), { cache: 'no-store' });
            const j = await res.json().catch(() => null);
            if (j && j.code === 'NOT_FOUND') throw new Error('the “apple” function is not on the server yet');
            if (!res.ok || !j) throw new Error(j && j.message ? j.message : `the server answered ${res.status}`);
            box.innerHTML = j.ok
                ? `<b>Works.</b> ${esc(j.summary || '')}<pre class="iph-note">${esc(j.note || '')}</pre>`
                : `<b>Reached.</b> ${esc(j.message || '')}`;
        } catch (e) {
            box.innerHTML = `<span class="u-red">Not reached: ${esc(e.message || e)}.</span>`;
        }
    }

    // Clicks from Settings → iPhone (js/core/settings-page.js)
    async function act(a, el, page, rerender) {
        if (a === 'iphone-on') { enable(); rerender(); return; }
        if (a === 'iphone-off') { disable(); rerender(); return; }
        if (a === 'iphone-newkey') { newKey(); rerender(); return; }
        if (a === 'iphone-run') { location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(RUN_NAME)}`; return; }
        if (a === 'iphone-test') { test(page); return; }
        if (a === 'iphone-copy') {
            const url = link(el.dataset.what);
            try { await navigator.clipboard.writeText(url); if (typeof showToast === 'function') showToast('[IPHONE] Link copied'); }
            catch (e) { const inp = page.querySelector(`[data-iph-link="${el.dataset.what}"]`); if (inp) { inp.focus(); inp.select(); } }
        }
    }

    window.CortexIPhone = { computeBrief, refresh, enable, disable, newKey, isOn, link, sectionHtml, act };

    // a change anywhere: the brief follows (markLocalChangeForCloud is what every save calls)
    if (typeof markLocalChangeForCloud === 'function') {
        const orig = markLocalChangeForCloud;
        window.markLocalChangeForCloud = function (...args) {
            const r = orig.apply(this, args);
            schedule();
            return r;
        };
    }
    document.addEventListener('cortex:synced', () => schedule(1200));
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(refresh, 4000);
        setInterval(refresh, 10 * 60e3);           // the day turns: the 8 days move on
    });
})();
