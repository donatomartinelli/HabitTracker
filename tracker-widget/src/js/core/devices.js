// --- js/core/devices.js ---
// YOUR DEVICES: the phone, the tablet and the computer. Three places at most, never a history.
//
// Every browser, installed app or desktop program you open Cortex in is one of the three: the desktop
// app and a browser on the same computer are "the computer". The list lives in your synced data
// ('devices', one entry for each kind: what it is, how big its screen is, when it was last used).
// "Open now" comes live from the realtime channel (js/core/realtime.js).
// How each one looks is in js/core/prefs.js; the computer can change the other two (device-view.js).

const DEVICE_KINDS = ['phone', 'tablet', 'computer'];
let cortexDevices = {};          // synced: { phone | tablet | computer: { label, w, h, dock, lastSeen } }

(function () {
    'use strict';

    const ID_KEY = 'cortex_device_id';
    const STORE_KEY = 'cortex_devices';
    const SEEN_EVERY_MS = 30 * 60000;      // "last used" is refreshed at most every 30 minutes (each one is a sync)
    const NAMES = { phone: 'Phone', tablet: 'Tablet', computer: 'Computer' };
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const plain = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));

    // Before there was an entry for every browser that had ever opened Cortex: of each kind the last one used stays
    const kindOf = (key, d) => (DEVICE_KINDS.includes(key) ? key : d.kind === 'desktop' ? 'computer' : DEVICE_KINDS.includes(d.kind) ? d.kind : 'computer');
    function fold(obj) {
        const out = {};
        Object.entries(plain(obj) ? obj : {}).forEach(([key, d]) => {
            if (!plain(d)) return;
            const k = kindOf(key, d), was = out[k];
            if (was && (was.lastSeen || 0) >= (d.lastSeen || 0)) return;
            out[k] = { label: String(d.label || ''), lastSeen: Number(d.lastSeen) || 0 };
            if (d.w > 0 && d.h > 0) Object.assign(out[k], { w: d.w, h: d.h });
            if (Array.isArray(d.dock)) out[k].dock = d.dock;
        });
        return out;
    }
    const tidy = (obj) => Object.keys(obj).every(k => DEVICE_KINDS.includes(k));

    let messy = false;
    try {
        const saved = JSON.parse(cortexStore.getItem(STORE_KEY) || '{}');
        if (plain(saved)) { messy = !tidy(saved); cortexDevices = fold(saved); }
    } catch (e) { /* start empty */ }

    // This browser, for the live channel and for what only one computer does (bank, Apple Calendar)
    function deviceId() {
        let id = cortexStore.getItem(ID_KEY);
        if (!id) {
            id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
            cortexStore.setItem(ID_KEY, id);
        }
        return id;
    }

    // What this is, from the browser
    function detect() {
        if (window.CortexGuest) return { kind: CortexGuest.kind, label: '' };
        const ua = navigator.userAgent || '';
        const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
        const iphone = /iPhone|iPod/.test(ua);
        const android = /Android/.test(ua);
        const kind = window.__TAURI__ ? 'computer'
            : (ipad || (android && !/Mobile/.test(ua))) ? 'tablet'
            : (iphone || (android && /Mobile/.test(ua))) ? 'phone' : 'computer';
        const label = /Windows/.test(ua) ? 'Windows' : ipad ? 'iPad' : iphone ? 'iPhone' : android ? 'Android'
            : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
        return { kind, label };
    }
    const signedIn = () => Boolean(window.CortexAccount && CortexAccount.isSignedIn());
    const persist = () => cortexStore.setItem(STORE_KEY, JSON.stringify(cortexDevices));

    // This device's own entry: written when it is new, when something about it changed, or every half hour
    function touch(force = false) {
        if (window.CortexGuest || window.CortexWidget || !signedIn()) return;     // the main window speaks for this computer
        const { kind, label } = detect();
        const was = cortexDevices[kind] || {};
        const me = { label, w: was.w, h: was.h, lastSeen: was.lastSeen || 0 };
        // the computer shows the other two at their real size (not while the keyboard covers half of it)
        const typing = document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
        if (kind !== 'computer' && !typing && innerWidth > 0) Object.assign(me, { w: innerWidth, h: innerHeight });
        if (typeof dockSections === 'function' && kind !== 'computer') me.dock = dockSections().slots;
        const same = ['label', 'w', 'h', 'dock'].every(k => JSON.stringify(me[k]) === JSON.stringify(was[k]));
        if (!force && !messy && same && Date.now() - me.lastSeen < SEEN_EVERY_MS) return;
        me.lastSeen = Date.now();
        messy = false;
        cortexDevices = Object.assign({}, cortexDevices, { [kind]: JSON.parse(JSON.stringify(me)) });
        persist();
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    }

    // Cloud sync hands over the merged list (js/core/cloud-sync.js)
    function applySynced(obj) {
        if (!plain(obj)) return;
        if (!tidy(obj)) { messy = true; setTimeout(() => touch(), 3000); }
        cortexDevices = fold(obj);
        persist();
        repaint();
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

    function rows() {
        const me = detect().kind;
        const on = new Set(Object.values(window.CortexRealtime ? CortexRealtime.online() : {}).map(o => kindOf('', o)));
        return DEVICE_KINDS.map(kind => {
            const d = cortexDevices[kind];
            return { kind, name: NAMES[kind], label: kind === me ? detect().label : d ? d.label : '', me: kind === me, known: kind === me || Boolean(d) || on.has(kind),
                open: kind === me || on.has(kind), lastSeen: d ? d.lastSeen : 0, w: d && d.w, h: d && d.h };
        });
    }

    // ------------------------------------------------------------------ the list in Settings
    function html() {
        const canEdit = detect().kind === 'computer' && window.CortexDeviceView;
        return `<div class="cx-list">${rows().map(d => `
            <div class="cx-list-row cx-dev ${d.open ? 'is-open' : ''} ${d.known ? '' : 'is-new'}">
                <span class="cx-dev-main">
                    <span class="cx-dev-icon">${window.cxIcon ? cxIcon(d.kind, 20) : ''}</span>
                    <span class="cx-dev-text">
                        <span class="cx-dev-name">${d.name}</span>
                        <span class="cx-dev-sub">${[esc(d.label), d.me ? 'this one' : d.open ? 'open now' : d.known ? esc(ago(d.lastSeen)) : 'not used yet'].filter(Boolean).join(' · ')}</span>
                    </span>
                </span>
                ${canEdit && !d.me ? `<span class="cx-list-actions"><button type="button" class="cx-btn" data-dev-edit="${d.kind}">Edit</button></span>` : ''}
            </div>`).join('')}</div>`;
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
            const ed = e.target.closest('[data-dev-edit]');
            if (ed) CortexDeviceView.open(ed.dataset.devEdit);
        });
    }

    window.CortexDevices = {
        fill, repaint, touch, applySynced, deviceId, rows,
        kind: () => detect().kind,
        name: () => detect().label || NAMES[detect().kind],
        nameOf: (kind) => NAMES[kind] || '',
        get: (kind) => cortexDevices[kind] || null
    };
    window.addEventListener('DOMContentLoaded', () => setTimeout(() => touch(), 4000));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touch(); });
})();
