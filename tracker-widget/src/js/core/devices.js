// --- js/core/devices.js ---
// YOUR DEVICES: where you use Cortex, and which of them are open right now.
//
// The list lives in your synced data ('devices': one entry per device, written only by that
// device: a name, what it is, when it was last used), so it needs nothing on the server.
// "Open now" comes live from the realtime channel (js/core/realtime.js): a device is open while
// it is connected there. Settings → Appearance and Account & sync show the list: your data syncs
// on all of them, the looks stay on each one (js/core/prefs.js).

let cortexDevices = {};          // synced: { [deviceId]: { label, kind, lastSeen } }

(function () {
    'use strict';

    const ID_KEY = 'cortex_device_id';
    const NAME_KEY = 'cortex_device_name';
    const STORE_KEY = 'cortex_devices';
    const SEEN_EVERY_MS = 30 * 60000;      // "last used" is refreshed at most every 30 minutes (each one is a sync)
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));

    try { const saved = JSON.parse(cortexStore.getItem(STORE_KEY) || '{}'); if (saved && typeof saved === 'object' && !Array.isArray(saved)) cortexDevices = saved; } catch (e) { /* start empty */ }

    function deviceId() {
        let id = cortexStore.getItem(ID_KEY);
        if (!id) {
            id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
            cortexStore.setItem(ID_KEY, id);
        }
        return id;
    }

    // What this device is, from the browser: kind for the icon, a readable name
    function detect() {
        const ua = navigator.userAgent || '';
        const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
        const iphone = /iPhone|iPod/.test(ua);
        const android = /Android/.test(ua);
        const kind = window.__TAURI__ ? 'desktop'
            : (ipad || (android && !/Mobile/.test(ua))) ? 'tablet'
            : (iphone || (android && /Mobile/.test(ua))) ? 'phone' : 'computer';
        const os = /Windows/.test(ua) ? 'Windows' : ipad ? 'iPad' : iphone ? 'iPhone'
            : android ? (kind === 'tablet' ? 'Android tablet' : 'Android phone')
            : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'device';
        const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
            : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
        const installed = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
        const label = window.__TAURI__ ? `Desktop app · ${os}` : `${installed ? 'Installed app' : browser} · ${os}`;
        return { kind, label };
    }
    const customName = () => (cortexStore.getItem(NAME_KEY) || '').trim();
    const thisName = () => customName() || detect().label;
    const signedIn = () => Boolean(window.CortexAccount && CortexAccount.isSignedIn());

    function persist() { cortexStore.setItem(STORE_KEY, JSON.stringify(cortexDevices)); }

    // This device's own entry: written when it is new, renamed, or not seen for a while
    function touch(force = false) {
        if (!signedIn()) return;
        const id = deviceId();
        const me = cortexDevices[id];
        const d = detect();
        const label = thisName().slice(0, 60);
        if (!force && me && me.label === label && me.kind === d.kind && Date.now() - (me.lastSeen || 0) < SEEN_EVERY_MS) return;
        cortexDevices = Object.assign({}, cortexDevices, { [id]: { label, kind: d.kind, lastSeen: Date.now() } });
        persist();
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    }

    // Cloud sync hands over the merged list (js/core/cloud-sync.js)
    function applySynced(obj) {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
        cortexDevices = obj;
        persist();
        repaint();
    }

    function forget(id) {
        if (!cortexDevices[id]) return;
        const next = Object.assign({}, cortexDevices);
        delete next[id];
        cortexDevices = next;
        persist();
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    }

    const online = () => (window.CortexRealtime ? CortexRealtime.online() : {});   // { deviceId: {label, kind} }
    const live = () => Boolean(window.CortexRealtime && CortexRealtime.connected());

    // Everything known, open ones first; a device that is open but not in the list yet shows too
    function rows() {
        const on = online();
        const me = deviceId();
        const all = Object.assign({}, cortexDevices);
        Object.keys(on).forEach(id => { if (!all[id]) all[id] = { label: on[id].label, kind: on[id].kind, lastSeen: Date.now() }; });
        if (!all[me]) all[me] = { label: thisName(), kind: detect().kind, lastSeen: Date.now() };
        return Object.entries(all).map(([id, d]) => ({
            id, label: id === me ? thisName() : (d.label || 'Device'), kind: d.kind,
            lastSeen: d.lastSeen || 0, me: id === me, open: id === me || Boolean(on[id])
        })).sort((a, b) => (b.me - a.me) || (b.open - a.open) || (b.lastSeen - a.lastSeen));
    }

    function ago(ms) {
        const m = Math.round((Date.now() - ms) / 60000);
        if (!Number.isFinite(m)) return '';
        if (m < 2) return 'just now';
        if (m < 60) return `${m} min ago`;
        const h = Math.round(m / 60);
        if (h < 24) return `${h} h ago`;
        const d = Math.round(h / 24);
        return d === 1 ? 'yesterday' : `${d} days ago`;
    }
    const ICON = { desktop: '▣', computer: '▭', tablet: '▯', phone: '▮' };

    function summary() {
        const r = rows();
        return { total: r.length, open: r.filter(x => x.open).length };
    }

    // ------------------------------------------------------------------ the list in Settings
    function html() {
        if (!signedIn()) {
            return '<div class="cx-empty">Not signed in: this device is on its own. Sign in (Account &amp; sync) to see your other devices and keep them in sync.</div>';
        }
        const list = rows();
        const open = list.filter(x => x.open).length;
        const head = `<div class="cx-dev-count"><b>${list.length}</b> ${list.length === 1 ? 'device' : 'devices'} · <b>${open}</b> open now
            <span class="cx-dev-live ${live() ? 'is-on' : ''}">${live() ? 'live sync on' : 'live sync connecting…'}</span></div>`;
        const body = list.map(d => `
            <div class="cx-list-row cx-dev ${d.open ? 'is-open' : ''}">
                <span class="cx-dev-main">
                    <span class="cx-dev-icon" aria-hidden="true">${ICON[d.kind] || ICON.computer}</span>
                    <span class="cx-dev-text">
                        <span class="cx-dev-name">${esc(d.label)}${d.me ? ' <span class="cx-dev-me">this device</span>' : ''}</span>
                        <span class="cx-dev-sub">${d.open ? '<span class="cx-dev-dot" aria-hidden="true"></span>open now' : `last used ${esc(ago(d.lastSeen))}`}</span>
                    </span>
                </span>
                <span class="cx-list-actions">
                    ${d.me ? '<button type="button" class="cx-btn is-quiet" data-dev-rename>Rename</button>'
                           : (d.open ? '' : `<button type="button" class="cx-btn is-quiet" data-dev-forget="${esc(d.id)}" title="Remove it from this list (it comes back if it opens Cortex again)">Forget</button>`)}
                </span>
            </div>`).join('');
        return `${head}<div class="cx-list">${body}</div>`;
    }

    const boxes = new Set();
    function repaint() { boxes.forEach(el => { if (el.isConnected) el.innerHTML = html(); else boxes.delete(el); }); }

    // Fills a [data-devices] box and keeps it current while it is on screen
    function fill(el) {
        if (!el) return;
        boxes.add(el);
        touch();
        el.innerHTML = html();
        if (el.dataset.wired) return;
        el.dataset.wired = '1';
        el.addEventListener('click', (e) => {
            const fg = e.target.closest('[data-dev-forget]');
            if (fg) { forget(fg.dataset.devForget); repaint(); return; }
            if (e.target.closest('[data-dev-rename]')) {
                const name = window.prompt('Name of this device (empty = automatic)', thisName());
                if (name === null) return;
                const clean = name.trim().slice(0, 40);
                if (!clean || clean === detect().label) cortexStore.removeItem(NAME_KEY); else cortexStore.setItem(NAME_KEY, clean);
                touch(true);
                if (window.CortexRealtime) CortexRealtime.retrack();
                repaint();
            }
        });
    }

    window.CortexDevices = {
        fill, repaint, touch, applySynced, forget, summary, deviceId,
        name: thisName, kind: () => detect().kind,
        registry: () => cortexDevices
    };
    window.addEventListener('DOMContentLoaded', () => setTimeout(() => touch(), 4000));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touch(); });
})();
