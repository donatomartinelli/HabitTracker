// --- js/core/desktop.js ---
// DESKTOP APP EXTRAS (Tauri only): shortcuts that work from any app, and the ghost HUD.
//
//   Alt+Shift+H      show Cortex as the HUD, on top of everything (again: back to the whole app)
//   Alt+Shift+Space  pause / resume the focus timer; if none is running, start what comes next
//   Alt+Shift+G      ghost HUD: only the timer, see-through, and clicks go to the window below
//   Alt+Shift+D      the desktop widgets in front of your windows, until you click elsewhere
//   Alt+Shift+E      arrange the widgets on the screen the pointer is on (again: done) (js/core/widgets.js)
//
// Registered with Windows through tauri-plugin-global-shortcut (src-tauri/src/lib.rs). A shortcut
// another program already owns is reported in Settings → HUD instead of failing silently.

(function () {
    'use strict';

    const T = window.__TAURI__;
    const SHORTCUTS = [
        { keys: 'Alt+Shift+H', label: 'Show the HUD on top of everything (again: back to the whole app)' },
        { keys: 'Alt+Shift+Space', label: 'Pause or resume the timer; with none running, start what comes next' },
        { keys: 'Alt+Shift+G', label: 'Ghost HUD: only the timer, see-through, clicks go to the window below' },
        { keys: 'Alt+Shift+D', label: 'Your desktop widgets in front of your windows, until you click elsewhere' },
        { keys: 'Alt+Shift+E', label: 'Arrange the widgets on the screen the pointer is on (again: done)' }
    ];
    const status = {};               // keys → 'on' | 'taken'
    let ghost = false;

    if (!T || !T.window) {
        window.CortexDesktop = { shortcuts: () => [], ghost: () => false, setGhost: async () => {} };
        return;
    }
    const win = () => T.window.getCurrentWindow();
    const say = (msg) => { if (typeof showToast === 'function') showToast(msg); };
    const timerRunning = () => typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;

    async function bringToFront() {
        const w = win();
        try { if (await w.isMinimized()) await w.unminimize(); } catch (e) { /* not allowed or not minimized */ }
        try { await w.show(); await w.setFocus(); } catch (e) { /* stays where it is */ }
    }

    async function hudKey() {
        if (ghost) { await setGhost(false); await bringToFront(); return; }
        let focused = false;
        try { focused = await win().isFocused(); } catch (e) { /* assume not */ }
        if (isHudMode && focused) { toggleHudMode(false); return; }
        await bringToFront();
        if (!isHudMode) await toggleHudMode(true);
    }

    async function timerKey() {
        if (timerRunning()) {
            togglePomodoroPause();
            if (typeof renderTodayModule === 'function') renderTodayModule();
            say(isPomodoroPaused ? '[⏸] Timer paused' : '[▶] Timer running');
            return;
        }
        await bringToFront();
        const study = document.querySelector('.hud-pod-body [data-now-study], #module-today [data-now-study]');
        if (study) study.click();
        else if (typeof openTimerModal === 'function') openTimerModal();
    }

    // Ghost: the HUD keeps only the timer, fades, and lets the mouse through to what is below
    async function setGhost(on) {
        on = Boolean(on);
        if (on === ghost) return;
        if (on && !isHudMode) await toggleHudMode(true);
        ghost = on;
        document.body.classList.toggle('hud-ghost', on);
        try { await win().setIgnoreCursorEvents(on); } catch (e) { console.warn('[desktop] click-through', e); }
        if (typeof renderHudPod === 'function') { hudLastSig = ''; renderHudPod(); }
        say(on ? '[◌] Ghost HUD: clicks go through it. Alt+Shift+G brings it back.' : '[◌] HUD back');
    }

    const desk = (what) => () => (window.CortexWidgets && CortexWidgets.available ? CortexWidgets[what]() : null);
    const RUN = { 'Alt+Shift+H': hudKey, 'Alt+Shift+Space': timerKey, 'Alt+Shift+G': () => setGhost(!ghost), 'Alt+Shift+D': desk('peek'), 'Alt+Shift+E': desk('arrangeHere') };

    async function registerAll() {
        const gs = T.globalShortcut;
        if (!gs || typeof gs.register !== 'function') { SHORTCUTS.forEach(s => { status[s.keys] = 'missing'; }); return; }
        for (const s of SHORTCUTS) {
            try {
                if (await gs.isRegistered(s.keys)) await gs.unregister(s.keys);     // left over from a reload
                await gs.register(s.keys, (e) => {
                    if (e && e.state && e.state !== 'Pressed') return;               // fires on press and on release
                    Promise.resolve(RUN[s.keys]()).catch(err => console.warn('[desktop] shortcut', s.keys, err));
                });
                status[s.keys] = 'on';
            } catch (e) {
                status[s.keys] = 'taken';
                console.warn('[desktop] shortcut not available', s.keys, e);
            }
        }
    }

    window.CortexDesktop = {
        shortcuts: () => SHORTCUTS.map(s => Object.assign({}, s, { status: status[s.keys] || 'pending' })),
        ghost: () => ghost,
        setGhost
    };
    window.addEventListener('DOMContentLoaded', () => {
        document.querySelectorAll('[data-ghost-btn]').forEach(b => { b.hidden = false; });
        registerAll();
    });
})();
