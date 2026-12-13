// --- js/core/reminders.js ---
// REMINDERS: a heads-up when a study window is about to start (5 minutes before, and when it
// starts if no timer is running), when a focus session ends and when a break is over.
//
// Always as a message inside Cortex; as a system notification too when you are not looking at
// Cortex (another window in front, the app minimised, the tab hidden). Desktop app: Windows
// notifications (tauri-plugin-notification). Browser / phone: the browser's notifications, once
// you allow them in Settings → Focus & study. They fire while Cortex is open (no push server).
// Always silent: Cortex makes no sound. The switch is per device (prefs 'notify').

(function () {
    'use strict';

    const SENT_KEY = 'cortex_reminders_sent';
    const CHECK_MS = 30000;
    const AHEAD_MIN = 5;
    let sent = new Set();
    try { sent = new Set(JSON.parse(cortexStore.getItem(SENT_KEY) || '[]')); } catch (e) { /* start empty */ }

    const enabled = () => typeof getPref !== 'function' || getPref('notify') !== false;
    const away = () => document.visibilityState !== 'visible' || !document.hasFocus();
    const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null; };

    function webState() {
        if (window.__TAURI__) return 'granted';
        if (!('Notification' in window)) return 'unsupported';
        return Notification.permission;          // default | granted | denied
    }

    async function system(title, body, tag) {
        const T = window.__TAURI__;
        if (T && T.notification) {
            try {
                let ok = await T.notification.isPermissionGranted();
                if (!ok) ok = (await T.notification.requestPermission()) === 'granted';
                if (ok) { T.notification.sendNotification({ title, body, silent: true }); return true; }
            } catch (e) { console.warn('[reminders] desktop notification', e); }
            return false;
        }
        if (webState() !== 'granted') return false;
        try {
            const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
            if (reg && reg.showNotification) { await reg.showNotification(title, { body, tag, renotify: true, silent: true }); return true; }
        } catch (e) { /* fall back to a page notification */ }
        try { new Notification(title, { body, tag, silent: true }); return true; } catch (e) { return false; }
    }

    function remind(title, body, tag) {
        if (!enabled()) return;
        if (typeof showToast === 'function') showToast(`${title} — ${body}`);
        if (away()) system(title, body, tag);
    }

    // ------------------------------------------------------------------ study windows about to start
    function remember(id) {
        sent.add(id);
        // only today's and yesterday's are worth keeping
        const keep = [...sent].filter(k => k.startsWith(todayStr) || k.startsWith(typeof tomorrowStr !== 'undefined' ? tomorrowStr : '~')).slice(-60);
        sent = new Set(keep);
        cortexStore.setItem(SENT_KEY, JSON.stringify(keep));
    }
    function checkWindows() {
        if (!enabled() || !window.CortexStudy || typeof todayStr === 'undefined') return;
        const now = new Date();
        const cur = now.getHours() * 60 + now.getMinutes();
        const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
        CortexStudy.getWindows(todayStr).forEach(w => {
            const s = toMin(w.start);
            if (s === null) return;
            const left = s - cur;
            const where = w.place && w.place !== 'Study' ? ` · ${w.place}` : '';
            const soonId = `${todayStr}:${w.id}:soon`, nowId = `${todayStr}:${w.id}:start`;
            if (left > 0 && left <= AHEAD_MIN && !sent.has(soonId)) {
                remember(soonId);
                remind(`Study in ${left} min`, `${w.start}–${w.end}${where}`, soonId);
            } else if (left <= 0 && left > -3 && !running && !sent.has(nowId)) {
                remember(nowId);
                remind('Study window starts now', `${w.start}–${w.end}${where}. Press Start study (Alt+Shift+Space on the computer).`, nowId);
            }
        });
    }

    // ------------------------------------------------------------------ focus sessions and breaks (js/modules/focus.js)
    document.addEventListener('cortex:phase-end', (e) => {
        const { phase, next } = e.detail || {};
        if (!phase) return;
        if (phase.type === 'task') {
            // the timer goes on (overstudy, js/modules/focus.js): the break starts when you want it
            const after = next ? (next.type === 'break' ? `take the ${next.duration} min break when you want` : `go to ${next.title} when you want`) : 'or finish';
            remind(`${phase.duration} min done`, `${phase.title || 'Focus'}: counted. Keep going and the rest counts too, ${after}`, 'focus-phase');
        } else if (phase.type === 'break') {
            remind('Break over', next && next.type === 'task' ? `Back to ${next.title}` : 'Back to work', 'focus-phase');
        }
    });

    window.CortexReminders = {
        state: webState,
        // Settings: the browser asks for permission (it has to come from a click)
        async allow() {
            if (window.__TAURI__ || !('Notification' in window)) return webState();
            try { await Notification.requestPermission(); } catch (e) { /* old browsers */ }
            return webState();
        },
        test: () => system('Cortex', 'Notifications are on: this is how a reminder looks.', 'test')
    };
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(checkWindows, 5000);
        setInterval(checkWindows, CHECK_MS);
    });
})();
