// --- js/core/claude-link.js ---
// CORTEX INSIDE THE CLAUDE APP: ask Claude about your days, study, notes, money and gym, and let it
// change them, from the Claude app on the phone or the computer, with your own Claude account.
//
// Claude reaches Cortex through a custom connector: the "claude" Edge Function (supabase/functions/claude),
// at an address with a secret only you have (claudeLink.key, synced). What it can do is written there,
// in tools.js; what it changed comes back here like a change from another device, and is listed in
// claudeLink.log, so Claude can also take it back.
//
// claudeLink = { on, key, areas: { day, notes, money, body }, gym: { date: workout }, log: { id: { at, what, undo } } }
//   gym: the workouts of the next days. The rotation is worked out by js/modules/gym.js, not on the server.
//
// Settings → Claude: switch it on, copy the link, choose what Claude can see.

(function () {
    'use strict';

    const GYM_DAYS = 14;
    const CONNECTORS = 'https://claude.ai/customize/connectors';
    const AREAS = [
        { key: 'day',   icon: 'plan',  name: 'Days and study', desc: 'Calendar, tasks, focus, exams.' },
        { key: 'notes', icon: 'notes', name: 'Notes',          desc: '' },
        { key: 'money', icon: 'money', name: 'Money',          desc: 'Never the keys of your bank.' },
        { key: 'body',  icon: 'gym',   name: 'Gym and food',   desc: 'Workouts, meals, weight.' }
    ];
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const S = () => (typeof claudeLink !== 'undefined' && claudeLink) ? claudeLink : {};
    const isOn = () => Boolean(S().on && S().key);
    const areaOn = (k) => !(S().areas && S().areas[k] === false);
    const base = () => (window.CortexAccount && CortexAccount.supabaseUrl) || 'https://mnymditkuzbjkqrgoyvi.supabase.co';
    const link = () => `${base()}/functions/v1/claude/${S().key}`;

    function randomKey() {
        const b = new Uint8Array(20);
        crypto.getRandomValues(b);
        return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    }
    function write(patch) {
        claudeLink = Object.assign({}, S(), patch);
        if (typeof saveClaudeLink === 'function') saveClaudeLink();
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    }

    // ------------------------------------------------------------------ the next workouts, by day
    function nextWorkouts() {
        const out = {};
        if (typeof gymInfoOn !== 'function' || typeof gymAddDays !== 'function') return out;
        for (let i = 0; i < GYM_DAYS; i++) {
            const d = gymAddDays(todayStr, i), info = gymInfoOn(d);
            if (info && info.split && (info.status === 'planned' || info.status === 'today')) out[d] = getSplitDayMusclesInfo(info.split).name;
        }
        return out;
    }
    function refresh() {
        if (!isOn()) return false;
        let gym;
        try { gym = nextWorkouts(); } catch (e) { console.warn('[claude] gym', e); return false; }
        if (window.CortexMerge ? CortexMerge.same(gym, S().gym || {}) : JSON.stringify(gym) === JSON.stringify(S().gym || {})) return false;
        write({ gym });
        return true;
    }
    let timer = null;
    function schedule(ms = 3000) {
        if (!isOn()) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, ms);
    }

    // ------------------------------------------------------------------ on / off
    const sendNow = () => { if (typeof syncNow === 'function') syncNow(false); };
    function enable() { write({ on: true, key: S().key || randomKey() }); refresh(); sendNow(); }
    function newKey() { write({ key: randomKey() }); sendNow(); }
    // the address stops working; what you chose and the list of changes stay
    function disable() { const rest = Object.assign({}, S()); delete rest.key; claudeLink = rest; write({ on: false }); sendNow(); }
    function setArea(k, on) { write({ areas: Object.assign({}, S().areas, { [k]: Boolean(on) }) }); }

    // What Claude did since the data you had: one line for the toast of cloud-sync.js
    function news(before, after) {
        const old = (before && before.claudeLink && before.claudeLink.log) || {}, now = (after && after.claudeLink && after.claudeLink.log) || {};
        const fresh = Object.keys(now).filter(id => !old[id]).map(id => now[id]).sort((a, b) => b.at - a.at);
        if (!fresh.length) return '';
        return fresh.length === 1 ? `Claude: ${fresh[0].what}` : `Claude made ${fresh.length} changes`;
    }

    // ------------------------------------------------------------------ Settings → Claude
    function when(at) {
        return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }
    function sectionHtml(ui) {
        const { row, group, button, toggle } = ui;
        if (!(window.CortexAccount && CortexAccount.isSignedIn())) {
            return group('', row('Sign in first', 'Claude reads Cortex from your account.', button('Sign in', 'data-act="account"', 'is-primary')));
        }
        if (!isOn()) {
            return group('', row('Cortex in the Claude app', 'Ask Claude about your days, or tell it what to change. Your Claude account, no extra cost.', button('Turn on', 'data-act="claude-on"', 'is-primary')));
        }
        const log = Object.values(S().log || {}).filter(e => e && e.at).sort((a, b) => b.at - a.at).slice(0, 8);
        return `
            ${group('Your link', `
                ${row('Link', '', `<span class="cx-inline"><input type="text" class="cx-input iph-link" readonly value="${esc(link())}" data-claude-link aria-label="Link for Claude">${button('Copy', 'data-act="claude-copy"', 'is-primary')}${button('Test', 'data-act="claude-test"', 'is-quiet')}</span>`, { stack: true })}
                <div class="iph-test" data-claude-test role="status" hidden></div>
                ${row('Add it to Claude', 'Once, on the computer. Then it is on the phone too.', `<a class="cx-btn" href="${CONNECTORS}" target="_blank" rel="noopener">Open Claude</a>`)}
                <ol class="claude-steps">
                    <li><b>Add</b>, then <b>Add custom connector</b></li>
                    <li>Paste the link, call it <b>Cortex</b>, <b>Continue</b></li>
                    <li><b>No sign-in</b>, then <b>Add</b></li>
                </ol>
            `, 'Whoever has this link can read and change your Cortex: keep it to yourself.')}
            ${group('What Claude can see and change', AREAS.map(a =>
                row(`<span class="claude-area">${cxIcon(a.icon, 16)}${a.name}</span>`, a.desc, toggle(`cx-claude-${a.key}`, areaOn(a.key), `data-claude-area="${a.key}" aria-label="${a.name}"`))).join(''))}
            ${log.length ? group('What it changed', log.map(e =>
                `<div class="claude-change"><span>${esc(e.what)}</span><time>${esc(when(e.at))}</time></div>`).join(''), 'To take one back, ask Claude to undo it.') : ''}
            ${group('', `
                ${row('New link', 'The old one stops working.', button('New link', 'data-act="claude-newkey"', 'is-quiet'))}
                ${row('Turn off', 'Claude no longer reaches Cortex.', button('Turn off', 'data-act="claude-off"', 'is-quiet'))}
            `)}`;
    }

    async function test(page) {
        const box = page.querySelector('[data-claude-test]');
        if (!box) return;
        box.hidden = false;
        box.textContent = 'Asking the server…';
        try {
            if (typeof syncNow === 'function') await syncNow(false);
            const res = await fetch(link(), {
                method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
            });
            const j = await res.json().catch(() => null);
            if (j && j.code === 'NOT_FOUND') throw new Error('the “claude” function is not on the server yet');
            const n = j && j.result && Array.isArray(j.result.tools) ? j.result.tools.length : 0;
            if (!n) throw new Error((j && typeof j.error === 'string' && j.error) || `the server answered ${res.status}`);
            box.textContent = `Works: Claude can do ${n} things here.`;
        } catch (e) {
            box.innerHTML = `<span class="u-red">Not reached: ${esc(e.message || e)}</span>`;
        }
    }

    // Clicks from Settings → Claude (js/core/settings-page.js)
    async function act(a, el, page, rerender) {
        if (a === 'claude-on') { enable(); rerender(); return; }
        if (a === 'claude-off') { disable(); rerender(); return; }
        if (a === 'claude-newkey') { newKey(); rerender(); return; }
        if (a === 'claude-test') { test(page); return; }
        if (a === 'claude-copy') {
            try { await navigator.clipboard.writeText(link()); if (typeof showToast === 'function') showToast('Link copied'); }
            catch (e) { const inp = page.querySelector('[data-claude-link]'); if (inp) { inp.focus(); inp.select(); } }
        }
    }

    window.CortexClaude = { isOn, link, enable, disable, newKey, setArea, refresh, nextWorkouts, news, sectionHtml, act };

    document.addEventListener('cortex:synced', () => schedule(1500));
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(refresh, 5000);
        setInterval(refresh, 10 * 60e3);           // the day turns: the next workouts move on
    });
})();
