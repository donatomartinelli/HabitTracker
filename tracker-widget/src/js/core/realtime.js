// --- js/core/realtime.js ---
// LIVE: a websocket to Supabase Realtime that makes sync instant and says which devices are open.
//
// - Broadcast: after a device writes your data to the cloud it says "changed" on the channel;
//   the others sync at once instead of finding out at their next check (was up to ~11 s).
// - Presence: every open device is present on the channel with its name (js/core/devices.js).
// The channel's name is a random secret kept in your synced data ('liveKey'), so only your own
// devices know it; the messages carry no data, only "something changed". No server setup: if the
// socket cannot connect, sync keeps working as before (checks every few seconds).
// Signed-in accounts only (js/core/cloud-account.js); Phoenix protocol v1 (JSON) spoken by hand.

(function () {
    'use strict';

    const KEY_STORE = 'cortex_live_key';
    const HEARTBEAT_MS = 25000;
    const RETRY_MS = [1000, 2000, 5000, 10000, 30000];

    let liveKey = cortexStore.getItem(KEY_STORE) || '';
    let ws = null, topic = '', ref = 0, joinRef = 0;
    let joined = false, wanted = false, everJoined = false;
    let hbTimer = null, retryTimer = null, retries = 0, syncTimer = null;
    let online = {};                      // deviceId → { label, kind, refs: Set }

    const signedIn = () => Boolean(window.CortexAccount && CortexAccount.isSignedIn());
    const myId = () => (window.CortexDevices ? CortexDevices.deviceId() : '');
    const repaintDevices = () => { if (window.CortexDevices) CortexDevices.repaint(); };

    function randomKey() {
        const b = new Uint8Array(16);
        crypto.getRandomValues(b);
        return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    }

    // The first device makes the secret, after its first sync (so it adopts one that already exists)
    function ensureKey() {
        if (liveKey || !signedIn()) return;
        liveKey = randomKey();
        cortexStore.setItem(KEY_STORE, liveKey);
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
        start();
    }
    // Cloud sync hands over the key in use (another device may have made it first)
    function applyKey(k) {
        if (typeof k !== 'string' || !/^[0-9a-f]{32}$/.test(k) || k === liveKey) return;
        liveKey = k;
        cortexStore.setItem(KEY_STORE, k);
        if (wanted) { stop(); start(); }
    }

    function send(event, payload, t = topic) {
        if (!ws || ws.readyState !== 1) return false;
        ws.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref), join_ref: t === 'phoenix' ? null : String(joinRef) }));
        return true;
    }

    function track() {
        if (!joined) return;
        send('presence', { type: 'presence', event: 'track', payload: { label: window.CortexDevices ? CortexDevices.name() : '', kind: window.CortexDevices ? CortexDevices.kind() : '' } });
    }

    function onPresenceState(state) {
        online = {};
        Object.entries(state || {}).forEach(([key, v]) => addMetas(key, v && v.metas));
        repaintDevices();
    }
    function addMetas(key, metas) {
        (metas || []).forEach(m => {
            const cur = online[key] || (online[key] = { label: '', kind: '', refs: new Set() });
            cur.label = m.label || cur.label;
            cur.kind = m.kind || cur.kind;
            cur.refs.add(m.phx_ref || String(Math.random()));
        });
    }
    function onPresenceDiff(diff) {
        Object.entries((diff && diff.joins) || {}).forEach(([key, v]) => addMetas(key, v && v.metas));
        Object.entries((diff && diff.leaves) || {}).forEach(([key, v]) => {
            const cur = online[key];
            if (!cur) return;
            (v && v.metas || []).forEach(m => cur.refs.delete(m.phx_ref));
            if (!cur.refs.size) delete online[key];
        });
        repaintDevices();
    }

    // Another device wrote: sync now (a few writes in a row → one sync)
    function onChanged(p) {
        if (!p || p.from === myId()) return;
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => { if (typeof syncNow === 'function') syncNow(false); }, 150);
    }

    function onMessage(raw) {
        let m;
        try { m = JSON.parse(raw.data); } catch (e) { return; }
        if (m.topic !== topic) return;
        switch (m.event) {
            case 'phx_reply':
                if (m.ref === String(joinRef) && !joined) {
                    if (m.payload && m.payload.status === 'ok') {
                        joined = true;
                        retries = 0;
                        track();
                        // back after a break: catch up with anything missed meanwhile
                        if (everJoined && typeof syncNow === 'function') syncNow(false);
                        everJoined = true;
                        repaintDevices();
                    } else {
                        console.warn('[live] join refused', m.payload);
                        ws.close();
                    }
                }
                break;
            case 'presence_state': onPresenceState(m.payload); break;
            case 'presence_diff': onPresenceDiff(m.payload); break;
            case 'broadcast':
                if (!m.payload) break;
                if (m.payload.event === 'changed') onChanged(m.payload.payload);
                // anything else (e.g. 'bank-refresh', js/core/bank.js) goes to whoever listens
                else document.dispatchEvent(new CustomEvent('cortex:live', { detail: { event: m.payload.event, payload: m.payload.payload || {} } }));
                break;
            case 'phx_error': case 'phx_close': if (ws) ws.close(); break;
        }
    }

    function connect() {
        clearTimeout(retryTimer);
        if (!wanted || !liveKey || !signedIn() || !navigator.onLine) return;
        if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
        const url = CortexAccount.supabaseUrl.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(CortexAccount.apiKey) + '&vsn=1.0.0';
        topic = 'realtime:cortex-' + liveKey;
        joined = false;
        let sock;
        try { sock = new WebSocket(url); } catch (e) { scheduleRetry(); return; }
        ws = sock;
        sock.onopen = () => {
            if (ws !== sock) return;
            joinRef = ++ref;
            sock.send(JSON.stringify({
                topic, event: 'phx_join', ref: String(joinRef), join_ref: String(joinRef),
                payload: { config: { broadcast: { self: false, ack: false }, presence: { key: myId(), enabled: true }, private: false } }
            }));
            clearInterval(hbTimer);
            hbTimer = setInterval(() => send('heartbeat', {}, 'phoenix'), HEARTBEAT_MS);
        };
        sock.onmessage = (e) => { if (ws === sock) onMessage(e); };
        sock.onclose = () => {
            if (ws !== sock) return;
            ws = null;
            joined = false;
            online = {};
            clearInterval(hbTimer);
            repaintDevices();
            scheduleRetry();
        };
        sock.onerror = () => { /* onclose follows */ };
    }

    function scheduleRetry() {
        clearTimeout(retryTimer);
        if (!wanted) return;
        const wait = RETRY_MS[Math.min(retries++, RETRY_MS.length - 1)];
        retryTimer = setTimeout(connect, wait);
    }

    function start() {
        if (!signedIn()) return;
        wanted = true;
        connect();
    }
    function stop() {
        wanted = false;
        clearTimeout(retryTimer);
        clearInterval(hbTimer);
        const s = ws;
        ws = null; joined = false; online = {};
        if (s) { try { s.close(); } catch (e) { /* already closed */ } }
        repaintDevices();
    }

    // This device wrote to the cloud: tell the others
    document.addEventListener('cortex:synced', (e) => {
        ensureKey();
        if (e.detail && e.detail.wrote && joined) send('broadcast', { type: 'broadcast', event: 'changed', payload: { from: myId(), at: Date.now() } });
    });
    window.addEventListener('online', () => { retries = 0; connect(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { retries = 0; connect(); } });
    window.addEventListener('DOMContentLoaded', () => setTimeout(start, 1200));

    window.CortexRealtime = {
        start, stop, applyKey,
        key: () => liveKey,
        connected: () => joined,
        retrack: track,
        // a message to the other open devices: document 'cortex:live' { event, payload } there
        broadcast: (event, payload) => joined && send('broadcast', { type: 'broadcast', event, payload: Object.assign({ from: myId(), at: Date.now() }, payload || {}) }),
        // devices open now (this one included once joined): { deviceId: { label, kind } }
        online: () => Object.fromEntries(Object.entries(online).map(([k, v]) => [k, { label: v.label, kind: v.kind }]))
    };
})();
