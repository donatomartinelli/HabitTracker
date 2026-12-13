// --- js/modules/focus-view.js ---
// FOCUS MODE, full screen: the time, what you are doing, one thin line that fills up, nothing else
// that moves. The timer itself is js/modules/focus.js. Past the end the time goes on with a plus in
// front (overstudy). The controls leave when you stop moving and come back as soon as you move.
//
// While a session runs the moving background rests everywhere in Cortex (Settings → Background →
// While you focus keeps it on), and it is back when the session ends.

(function () {
    'use strict';

    const IDLE_MS = 3000;
    const running = () => typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
    const view = () => document.getElementById('pomodoroOverlay');
    let open = false, idleT = 0;

    const clockAt = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    // The line under the title: where you are in the session
    function where(phase) {
        const part = phase.phaseLabel ? `${phase.phaseLabel[0].toUpperCase()}${phase.phaseLabel.slice(1)}` : '';
        if (isPomodoroPaused) return 'Paused';
        if (isOverstudy()) return `Overstudy. ${phase.credited} min are counted, the rest counts as you go`;
        if (phase.type === 'break') return `${phase.duration} minutes, until ${clockAt(phaseEndTimeMs)}`;
        return [part, `until ${clockAt(phaseEndTimeMs)}`].filter(Boolean).join(', ');
    }

    // Called by focus.js whenever the phase, the pause or the open/closed state changes
    function sync() {
        if (window.CortexBackdrop) CortexBackdrop.rest(running() && getPref('fieldInFocus') !== true);
        const el = view();
        if (!el) return;
        const want = running() && Boolean(isFullscreenFocusOpen);
        if (want !== open) {
            open = want;
            document.body.classList.toggle('fv-open', open);
            if (open) wake(); else { clearTimeout(idleT); el.classList.remove('is-idle'); }
        }
        if (!open) return;
        const phase = focusPlaylist[currentPlaylistIndex];
        el.classList.toggle('is-paused', isPomodoroPaused);
        el.classList.toggle('is-break', phase.type === 'break');
        el.classList.toggle('is-over', isOverstudy());
        el.style.setProperty('--c', phase.type === 'task' && phase.color ? phase.color : 'var(--text-main)');
        const stop = el.querySelector('[data-focus-stop]');
        if (stop) stop.hidden = focusNextLabel() === 'Finish';
        el.querySelector('#fv-sub').textContent = where(phase);
    }

    // Controls, queue and cursor leave when you stop moving
    function wake() {
        const el = view();
        if (!el) return;
        el.classList.remove('is-idle');
        clearTimeout(idleT);
        idleT = setTimeout(() => { if (open && !el.contains(document.activeElement && document.activeElement.matches(':focus-visible') ? document.activeElement : null)) el.classList.add('is-idle'); }, IDLE_MS);
    }
    function bind() {
        const el = view();
        if (!el || el.dataset.fv) return;
        el.dataset.fv = '1';
        let at = null;
        el.addEventListener('pointermove', (e) => {
            // a mouse that did not really move (the window under it changed) wakes nothing
            if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 4) return;
            at = [e.clientX, e.clientY];
            wake();
        });
        el.addEventListener('click', wake);
    }
    document.addEventListener('keydown', (e) => {
        if (!open || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); toggleWidgetMode(); return; }
        if (e.target && e.target.closest && e.target.closest('button, input, textarea')) return;
        if (e.key === ' ') { e.preventDefault(); togglePomodoroPause(); wake(); }
    }, true);

    // The planned time is over, or a break is: without a sound, the controls come back
    document.addEventListener('cortex:phase-end', () => { if (open) { sync(); wake(); } });

    bind();
    document.addEventListener('DOMContentLoaded', () => { bind(); sync(); });

    window.CortexFocusView = { sync };
})();
