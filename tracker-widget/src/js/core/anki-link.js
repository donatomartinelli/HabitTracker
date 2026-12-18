// --- js/core/anki-link.js ---
// ANKI ON THIS COMPUTER: how Cortex talks to it (the Anki module is js/modules/anki.js).
//
// Anki is the owner: the cards, their due dates, the history and the algorithm stay in Anki. Cortex reads them
// and sends your answers through AnkiConnect (localhost:8765), only from the Windows app: there the requests
// go through tauri-plugin-http (no browser CORS) and without an Origin, which AnkiConnect would refuse
// (src-tauri/Cargo.toml: unsafe-headers). The app opens Anki out of sight when it starts and, when it quits,
// syncs it with AnkiWeb and closes it (src-tauri/src/anki.rs). Phone, tablet and site have no Anki: they show
// the snapshot the computer saved (ankiData.snap) and a button to AnkiWeb.
//
// Careful with AnkiConnect: cardReviews and getLatestReviewID CREATE the deck they are given if it is not
// there, so they are only given names read from deckNames.

(function () {
    'use strict';

    const T = window.__TAURI__;
    const URL = 'http://127.0.0.1:8765';
    const can = Boolean(T && T.http && typeof T.http.fetch === 'function' && T.core && typeof T.core.invoke === 'function');
    const invoke = (cmd, args) => (can ? T.core.invoke(cmd, args) : Promise.reject(new Error('Anki is reached only from Cortex on the computer')));

    // One action of AnkiConnect (API version 6). Throws its error, or 'offline' when Anki is not there.
    async function call(action, params, opts) {
        if (!can) throw Object.assign(new Error('Anki is reached only from Cortex on the computer'), { kind: 'nodesk' });
        const ctl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctl ? setTimeout(() => ctl.abort(), (opts && opts.timeout) || 20000) : null;
        let res;
        try {
            res = await T.http.fetch(URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: '' },
                body: JSON.stringify(params ? { action, version: 6, params } : { action, version: 6 }),
                signal: ctl ? ctl.signal : undefined
            });
        } catch (e) {
            throw Object.assign(new Error('Anki does not answer'), { kind: 'offline' });
        } finally {
            if (timer) clearTimeout(timer);
        }
        if (res.status === 403) throw Object.assign(new Error('AnkiConnect refused Cortex (403)'), { kind: 'refused' });
        const j = await res.json();
        if (j && j.error) throw Object.assign(new Error(String(j.error)), { kind: 'anki' });
        return j ? j.result : null;
    }
    // Several actions in one request: [{ action, params }] → their results (an error comes back in place)
    async function multi(actions) {
        const out = await call('multi', { actions: actions.map(a => (a.params ? { action: a.action, params: a.params } : { action: a.action })) }, { timeout: 60000 });
        return (out || []).map(r => (r && typeof r === 'object' && 'error' in r && 'result' in r ? (r.error ? { error: r.error } : r.result) : r));
    }

    // Is it there? { ready, found, path, launched, starting, visible } from the app (src-tauri/src/anki.rs)
    async function status() {
        if (!can) return { ready: false, found: false, nodesk: true };
        try { return await invoke('anki_status'); } catch (e) { return { ready: false, found: false }; }
    }
    // Waits for AnkiConnect, opening Anki if it is not open (at most ms)
    async function whenReady(ms) {
        if (!can) return false;
        const until = Date.now() + (ms || 45000);
        let s = await status();
        if (s.ready) return true;
        if (!s.starting) invoke('anki_start').catch(() => {});
        while (Date.now() < until) {
            await new Promise(r => setTimeout(r, 700));
            s = await status();
            if (s.ready) return true;
            if (!s.found && !s.starting) return false;
        }
        return false;
    }

    window.CortexAnki = {
        can,                                    // this is the Windows app: Anki can be reached
        call, multi, status, whenReady,
        start: () => invoke('anki_start'),
        setPath: (path) => invoke('anki_set_path', { path: String(path || '') }),
        showWindow: (show) => invoke('anki_window', { show: Boolean(show) }),
        WEB: 'https://ankiweb.net/decks'
    };
})();
