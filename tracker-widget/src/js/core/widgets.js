// --- js/core/widgets.js ---
// CORTEX ON THE DESKTOP (the Windows app): widgets, start with Windows, Settings → Desktop.
//
// A widget is a module of the app on the desktop, in a glass window of its own that stays below the
// other windows and out of the taskbar. src-tauri/src/widgets.rs makes the windows and remembers where
// each one is, screen by screen (unplug a screen: its widgets wait on the main one, then go back).
//
//   day    the Day plan (Plan → Day, as in the app)
//   timer  the focus timer (the Now card of Today: start what comes next, pause, skip, stop)
//   today  the Today page
//
// A widget's page is the whole app started as a satellite (js/core/boot.js: window.CortexWidget). It reads
// your data from this computer and saves nothing itself. The windows talk on one channel (BroadcastChannel,
// same site): what changes in one goes to the others as the synced state (buildLocalSyncState, the same one
// your phone gets) and is merged three ways like a sync (js/core/sync-merge.js), so two changes made at the
// same moment both stay. The main window saves it and syncs it. When the main window starts again (a new
// version, a restored backup) the widgets ask it for the state again; after an update they reload.
//
// With a widget on, closing the main window only hides it: Cortex stays, next to the clock (src-tauri/src/lib.rs).

(function () {
    'use strict';

    const T = window.__TAURI__;
    const ME = window.CortexWidget || 'main';
    const IS_WIDGET = ME !== 'main';
    const KINDS = [
        { key: 'day', name: 'Day', desc: 'The day plan, as in Plan.', sec: 'plan', tab: 'plan', mod: 'plan' },
        { key: 'timer', name: 'Timer', desc: 'The focus timer: start what comes next, pause, skip, stop.', sec: 'today', tab: 'today' },
        { key: 'today', name: 'Today', desc: 'The Today page.', sec: 'today', tab: 'today', mod: 'today' }
    ];

    if (!T || !T.core || typeof BroadcastChannel !== 'function') {
        window.CortexWidgets = { available: false, kinds: KINDS, changed() {}, live: () => false, applying: () => false, reloadAll() {} };
        return;
    }
    const invoke = (cmd, args) => T.core.invoke(cmd, args);
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const icon = (name, size) => (window.cxIcon ? cxIcon(name, size) : '');

    // ------------------------------------------------------------------
    // The channel between the windows
    // ------------------------------------------------------------------
    const ch = new BroadcastChannel('cortex-desktop');
    const post = (m) => { try { ch.postMessage(Object.assign({ from: ME }, m)); } catch (e) { console.warn('[widgets]', e); } };

    let agreed = null;        // the state last received from another window: what we have in common (the merge base)
    let lastSent = null;
    let applyingNow = false;
    let sendTimer = null;
    const live = new Set();   // main window: the widgets that are up

    const stateNow = () => (typeof buildLocalSyncState === 'function' ? buildLocalSyncState() : null);
    const same = (a, b) => (window.CortexMerge ? CortexMerge.same(a, b) : JSON.stringify(a) === JSON.stringify(b));

    // Something changed here (a save, or a sync with your other devices): the others get it, a moment later
    function changed() {
        if (applyingNow) return;
        if (!IS_WIDGET && !live.size) return;
        clearTimeout(sendTimer);
        sendTimer = setTimeout(() => send(false), 80);
    }
    function send(force) {
        clearTimeout(sendTimer);
        sendTimer = null;
        const now = stateNow();
        if (!now) return;
        if (!force && ((agreed && same(now, agreed)) || (lastSent && same(now, lastSent)))) return;
        lastSent = now;
        post({ t: 'state', data: now });
    }

    function receive(data) {
        if (!data || typeof data !== 'object' || typeof applyFullCortexCloudPayload !== 'function') return;
        const local = stateNow();
        // changed here too since the last state from the others: both kept
        const mine = Boolean(agreed && local && !same(local, agreed));
        const next = mine && window.CortexMerge ? CortexMerge.mergeStates(agreed, local, data, { localWins: false }).merged : data;
        let applied = false;
        if (!local || !same(next, local)) {
            applyingNow = true;
            try { applied = applyFullCortexCloudPayload({ data: next }) !== false; } finally { applyingNow = false; }
        }
        agreed = stateNow();
        // the merge has something the sender did not: it gets it back
        if (mine && !same(next, data)) { lastSent = agreed; post({ t: 'state', data: agreed }); }
        if (applied && !IS_WIDGET && typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();   // saved, and to your other devices
        if (applied && IS_WIDGET) redraw();
    }

    ch.onmessage = (e) => {
        const m = e.data || {};
        if (!m || m.from === ME) return;
        if (m.t === 'state') { receive(m.data); return; }
        if (IS_WIDGET) {
            if (m.t === 'main-up') post({ t: 'hello' });
            else if (m.t === 'reload') setTimeout(() => location.reload(), 300 + Math.random() * 700);
            return;
        }
        // the main window
        if (m.t === 'hello') { live.add(m.from); send(true); }
        else if (m.t === 'bye') live.delete(m.from);
        else if (m.t === 'show') showHere(m);
    };

    // A widget asked for the whole app: this window comes forward, on that page
    function showHere(m) {
        invoke('show_main_window').catch(() => {});
        if (typeof isHudMode !== 'undefined' && isHudMode && typeof toggleHudMode === 'function') toggleHudMode(false);
        if (m.focus) { if (typeof openFullscreenFocusOverlay === 'function') openFullscreenFocusOverlay(); return; }
        if (m.timer) { if (typeof openTimerModal === 'function') openTimerModal(); return; }
        if (m.settings) { if (typeof openSettingsPage === 'function') openSettingsPage(m.settings); return; }
        if (m.sec && typeof navigateToSection === 'function') navigateToSection(m.sec, m.tab || null);
    }

    // ------------------------------------------------------------------
    // A widget
    // ------------------------------------------------------------------
    let redraw = () => {};

    // laid out like the computer whatever its width: a narrow window is not a phone (js/core/navigator.js)
    if (IS_WIDGET) {
        window.applyResponsiveMode = () => {
            if (typeof isMobileViewMode !== 'undefined') isMobileViewMode = false;
            document.body.classList.remove('mobile-view-mode');
        };
    }

    function mountWidget() {
        const kind = KINDS.find(k => k.key === ME);
        if (!kind) return;
        const root = document.documentElement;
        root.dataset.widget = ME;
        document.body.classList.add('cx-widget');
        // always glass: the desktop is behind it (at the tint chosen for the app, Settings → Appearance)
        window.isTransparentOn = () => true;
        if (typeof applyPrefs === 'function') applyPrefs();

        const bar = document.createElement('div');
        bar.className = 'wg-bar';
        bar.setAttribute('data-tauri-drag-region', '');
        bar.innerHTML = `
            <span class="wg-name" data-tauri-drag-region>${esc(kind.name)}</span>
            <button type="button" class="wg-btn" data-wg-open title="Open in Cortex" aria-label="Open in Cortex">${icon('open', 14)}</button>
            <button type="button" class="wg-btn" data-wg-close title="Take it off the desktop" aria-label="Take ${esc(kind.name)} off the desktop">${icon('close', 14)}</button>`;
        document.body.prepend(bar);
        bar.querySelector('[data-wg-open]').addEventListener('click', () => openInMain({ sec: kind.sec, tab: kind.tab }));
        bar.querySelector('[data-wg-close]').addEventListener('click', () => {
            post({ t: 'bye' });
            invoke('widget_set', { key: ME, on: false }).catch(() => {});
        });

        // what needs the whole app opens in it
        window.navigateToSection = (sec, tab) => openInMain({ sec, tab });
        window.openFullscreenFocusOverlay = () => openInMain({ focus: true });
        window.openSettingsPage = (sec) => openInMain({ settings: sec || 'general' });
        window.openSettingsModal = (sec) => openInMain({ settings: sec || 'general' });

        // the timer is too small for the window that picks what to focus on: that opens in Cortex
        if (ME === 'timer') { window.openTimerModal = () => openInMain({ timer: true }); mountTimer(); }
        else mountModule(kind.mod);

        window.addEventListener('pagehide', () => post({ t: 'bye' }));
        post({ t: 'hello' });
    }

    function openInMain(m) {
        invoke('show_main_window').catch(() => {});
        post(Object.assign({ t: 'show' }, m));
    }

    // Day and Today: the module itself, alone in the window
    function mountModule(mod) {
        const put = () => {
            if (typeof makePaneNode !== 'function' || typeof renderQuadrantLayout !== 'function') return;
            layoutTree = makePaneNode(mod);
            document.body.classList.remove('tiles-mode');
            renderQuadrantLayout();
        };
        window.mountModuleForNav = put;
        put();
        redraw = () => { const m = dashboardModules[mod]; if (m && typeof m.render === 'function') m.render(); };
    }

    // The timer: the Now card of Today (the HUD's card), redrawn when the minute or the timer changes
    function mountTimer() {
        window.renderQuadrantLayout = () => {};     // nothing else is drawn in this window
        const wrap = document.getElementById('app-content-wrapper');
        if (!wrap) return;
        wrap.innerHTML = '<div id="wg-timer" class="wg-timer"></div>';
        let sig = '';
        const draw = (force) => {
            const box = document.getElementById('wg-timer');
            if (!box || !window.CortexToday) return;
            const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
            const now = running
                ? `${typeof focusSessionId !== 'undefined' ? focusSessionId : ''}:${currentPlaylistIndex}:${isPomodoroPaused}:${typeof isOverstudy === 'function' && isOverstudy()}`
                : 'idle';
            const next = `${new Date().getMinutes()}|${now}`;
            if (!force && next === sig) { if (running) CortexToday.liveTick(box); return; }
            sig = next;
            box.innerHTML = `<div class="today-card hud-card" data-card="now">${CortexToday.cardHtml('now')}</div>`;
            CortexToday.bindCards(box);
        };
        redraw = () => draw(true);
        draw(true);
        setInterval(() => draw(false), 1000);
        wrap.addEventListener('click', () => setTimeout(() => draw(true), 0));
    }

    // ------------------------------------------------------------------
    // The main window: Settings → Desktop, quitting, the widgets after a reload
    // ------------------------------------------------------------------
    let info = null;          // src-tauri/src/widgets.rs: { screens, widgets: { key: { on, screen, x, y, w, h } }, autostart }
    let infoAt = 0;

    async function refresh() {
        try { info = await invoke('widgets_info'); infoAt = Date.now(); } catch (e) { info = null; }
        return info;
    }
    async function setOn(key, on) {
        info = await invoke('widget_set', { key, on });
        if (!on) live.delete(key);
        return info;
    }
    async function place(key, screen, x, y) {
        info = await invoke('widget_place', { key, screen, x, y });
        return info;
    }
    async function setAutostart(on) {
        const now = await invoke('autostart_set', { on });
        if (info) info.autostart = now;
        return now;
    }

    // Settings → Desktop (js/core/settings-page.js calls these two)
    function settingsHtml() {
        if (!info) return '<p class="cx-group-note">Looking at your screens…</p>';
        const sw = (id, on, attrs) => `<label class="cx-switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${attrs || ''}><span class="cx-switch-track" aria-hidden="true"></span></label>`;
        const row = (name, desc, control) => `
            <div class="cx-row"><div class="cx-row-text"><div class="cx-row-name">${name}</div>${desc ? `<div class="cx-row-desc">${desc}</div>` : ''}</div>
            <div class="cx-row-control">${control}</div></div>`;
        const group = (title, inner, note) => `<section class="cx-group">${title ? `<h3 class="cx-group-title">${title}</h3>` : ''}<div class="cx-group-body">${inner}</div>${note ? `<p class="cx-group-note">${note}</p>` : ''}</section>`;
        return `
            ${group('', row('Start with Windows', 'When you sign in Cortex opens hidden: your widgets and the icon next to the clock are there.', sw('cx-autostart', info.autostart)))}
            ${group('Widgets', KINDS.map(k => row(esc(k.name), esc(k.desc), sw(`cx-wg-${k.key}`, info.widgets[k.key] && info.widgets[k.key].on, `data-wg-on="${k.key}"`))).join(''),
                'Each one is the module as it is in the app. Move it by its top edge, resize it from its sides. With a widget on, closing this window keeps Cortex next to the clock.')}
            ${group('Your screens', mapHtml(), 'Drag a widget onto a screen. It remembers its place on every screen; if a screen is unplugged it waits on the main one, and goes back when the screen does.')}
        `;
    }

    // The screens as they are arranged in Windows, and the widgets on them, to scale
    function mapHtml() {
        const S = info.screens || [];
        if (!S.length) return '<p class="cx-group-note">No screen found.</p>';
        const minX = Math.min(...S.map(s => s.x)), minY = Math.min(...S.map(s => s.y));
        const maxX = Math.max(...S.map(s => s.x + s.w)), maxY = Math.max(...S.map(s => s.y + s.h));
        const W = maxX - minX, H = maxY - minY;
        const pc = (v, of) => `${(v / of * 100).toFixed(3)}%`;
        const named = S.slice().sort((a, b) => (b.primary - a.primary) || (a.x - b.x));
        const screens = named.map((s, i) => `
            <div class="wg-screen ${s.primary ? 'is-main' : ''}" data-screen="${esc(s.id)}" style="left:${pc(s.x - minX, W)};top:${pc(s.y - minY, H)};width:${pc(s.w, W)};height:${pc(s.h, H)}">
                <span class="wg-screen-name">${s.primary ? 'Main screen' : `Screen ${i + 1}`}</span>
            </div>`).join('');
        const boxes = KINDS.map(k => {
            const w = info.widgets[k.key];
            const s = w && S.find(x => x.id === w.screen);
            if (!w || !w.on || !s) return '';
            const x = s.x + w.x * s.scale - minX, y = s.y + w.y * s.scale - minY;
            return `<button type="button" class="wg-box" data-wg-box="${k.key}" style="left:${pc(x, W)};top:${pc(y, H)};width:${pc(w.w * s.scale, W)};height:${pc(w.h * s.scale, H)}" aria-label="${esc(k.name)}: drag it to another place">${esc(k.name)}</button>`;
        }).join('');
        return `<div class="wg-map" style="aspect-ratio:${W} / ${H};max-width:calc(260px * ${(W / H).toFixed(4)})" data-wg-map data-min-x="${minX}" data-min-y="${minY}" data-w="${W}" data-h="${H}">${screens}${boxes}</div>`;
    }

    function bindSettings(page, rerender) {
        const main = page.querySelector('.cx-main') || page;
        // the screens may have changed since last time
        if (!info || Date.now() - infoAt > 1500) {
            const before = JSON.stringify(info);
            refresh().then(() => { if (JSON.stringify(info) !== before) rerender(); });
        }
        if (!info) return;
        const fail = (e) => { if (typeof showToast === 'function') showToast(String(e && e.message || e)); rerender(); };
        main.querySelector('#cx-autostart')?.addEventListener('change', (e) => { setAutostart(e.target.checked).then(rerender, fail); });
        main.querySelectorAll('[data-wg-on]').forEach(t => t.addEventListener('change', () => { setOn(t.dataset.wgOn, t.checked).then(rerender, fail); }));

        const map = main.querySelector('[data-wg-map]');
        if (!map) return;
        map.querySelectorAll('[data-wg-box]').forEach(box => box.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const key = box.dataset.wgBox;
            const r = map.getBoundingClientRect(), b = box.getBoundingClientRect();
            const grabX = e.clientX - b.left, grabY = e.clientY - b.top;
            box.setPointerCapture(e.pointerId);
            box.classList.add('is-moving');
            const move = (ev) => {
                box.style.left = `${ev.clientX - grabX - r.left}px`;
                box.style.top = `${ev.clientY - grabY - r.top}px`;
            };
            const up = (ev) => {
                box.removeEventListener('pointermove', move);
                box.removeEventListener('pointerup', up);
                box.removeEventListener('pointercancel', up);
                // from map pixels to real ones: the screen under the pointer, the widget's top left on it
                const kx = Number(map.dataset.w) / r.width, ky = Number(map.dataset.h) / r.height;
                const px = Number(map.dataset.minX) + (ev.clientX - r.left) * kx, py = Number(map.dataset.minY) + (ev.clientY - r.top) * ky;
                const S = info.screens;
                const inside = S.find(s => px >= s.x && py >= s.y && px < s.x + s.w && py < s.y + s.h);
                const s = inside || S.slice().sort((a, c) => Math.hypot(px - a.x - a.w / 2, py - a.y - a.h / 2) - Math.hypot(px - c.x - c.w / 2, py - c.y - c.h / 2))[0];
                const left = px - grabX * kx, top = py - grabY * ky;
                place(key, s.id, (left - s.x) / s.scale, (top - s.y) / s.scale).then(rerender, fail);
            };
            box.addEventListener('pointermove', move);
            box.addEventListener('pointerup', up);
            box.addEventListener('pointercancel', up);
        }));
    }

    // Quit from the icon next to the clock: what is not written yet is written first
    if (!IS_WIDGET && T.event && typeof T.event.listen === 'function') {
        T.event.listen('cortex-quit', async () => {
            try { if (window.cortexStore && cortexStore.flush) await cortexStore.flush(); } catch (e) { /* closing anyway */ }
            invoke('app_quit').catch(() => {});
        }).catch(() => {});
    }

    window.CortexWidgets = {
        available: true,
        kinds: KINDS,
        changed,
        // the main window is hidden but its widgets are up: it keeps syncing for them (js/core/cloud-sync.js)
        live: () => live.size > 0,
        applying: () => applyingNow,
        // before the main window reloads for a new version: the widgets too
        reloadAll: () => post({ t: 'reload' }),
        refresh, settingsHtml, bindSettings
    };

    window.addEventListener('DOMContentLoaded', () => {
        if (IS_WIDGET) { setTimeout(mountWidget, 0); return; }
        // the main window is up (again): the widgets ask for the state
        post({ t: 'main-up' });
        refresh();
    });
})();
