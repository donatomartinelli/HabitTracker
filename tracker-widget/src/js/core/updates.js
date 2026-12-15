// --- js/core/updates.js ---
// UPDATES OF THE WINDOWS APP: the program keeps up with the site by itself (src-tauri/src/live.rs).
// It looks shortly after it opens, then every hour and when you come back to it. What is new is
// downloaded in the background and opens with Reload, or the next time you open Cortex.
// The browser and the phone have the service worker (sw.js) instead: here nothing runs.

(function () {
    'use strict';

    const T = window.__TAURI__;
    const invoke = T && T.core && T.core.invoke;
    const RELEASES = 'https://api.github.com/repos/donatomartinelli/HabitTracker/releases/latest';
    const EVERY = 60 * 60 * 1000;
    const st = { info: null, ready: false, checking: false, error: '', last: 0, program: null };
    const changed = () => document.dispatchEvent(new CustomEvent('cortex:update'));

    window.CortexUpdates = { state: () => st, check: async () => {}, reload: async () => {} };
    if (!invoke) return;

    const num = (v) => String(v || '').replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
    function newer(a, b) {
        const x = num(a), y = num(b);
        for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
        return false;
    }

    async function reload() {
        try { if (typeof cortexStore !== 'undefined' && cortexStore.flush) await cortexStore.flush(); } catch (e) { /* saved as you go anyway */ }
        if (await invoke('live_open')) { if (window.CortexWidgets) CortexWidgets.reloadAll(); location.reload(); }
    }

    async function check() {
        if (st.checking) return;
        st.checking = true;
        st.last = Date.now();
        st.error = '';
        changed();
        const had = st.ready;
        try { st.ready = Boolean(await invoke('live_check')); }
        catch (e) { st.error = navigator.onLine === false ? 'offline' : String(e); }
        // the program itself changes rarely (a new window, a new shortcut): that one is an installer
        try {
            const r = await fetch(RELEASES, { headers: { accept: 'application/vnd.github+json' } });
            const rel = r.ok ? await r.json() : null;
            st.program = rel && newer(rel.tag_name, st.info && st.info.program) ? { version: String(rel.tag_name).replace(/^v/, ''), url: rel.html_url } : null;
        } catch (e) { /* offline, or no release yet */ }
        st.checking = false;
        changed();
        if (st.ready && !had && typeof window.cortexActionToast === 'function') window.cortexActionToast('A new version of Cortex is ready', reload, 'Reload');
    }

    window.CortexUpdates = { state: () => st, check, reload };

    (async () => {
        try { st.info = await invoke('live_info'); } catch (e) { return; }      // a program from before live.rs
        st.ready = Boolean(st.info.ready);
        changed();
        // this version works: its menu, the dock, is on screen
        const up = setInterval(() => {
            if (!document.querySelector('#mobile-bottom-nav .dock-item')) return;
            clearInterval(up);
            invoke('live_ok').catch(() => {});
        }, 1000);
        setTimeout(check, 15000);
        setInterval(() => { if (Date.now() - st.last >= EVERY) check(); }, 5 * 60 * 1000);
        window.addEventListener('focus', () => { if (st.last && Date.now() - st.last >= EVERY / 4) check(); });
    })();
})();
