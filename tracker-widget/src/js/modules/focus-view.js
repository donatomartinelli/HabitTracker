// --- js/modules/focus-view.js ---
// FOCUS MODE, full screen. The timer itself is js/modules/focus.js.
//
// A number that counts down pulls your eyes to it, so here it is not there: the moving background
// breathes (js/modules/backdrop.js, also when it is off in Settings) behind what you are doing, and a
// tap shows the time for three seconds, small. The mouse and the tap stir the field as they do
// everywhere. Under the title: what comes next. T makes the window glass here too (css/focus.css). The controls leave when you stop moving and come back as soon
// as you move. Past the end the session goes on (overstudy) and the buttons to finish stay in sight.
// The card on Overview has no animation: the time, plain.

(function () {
    'use strict';

    const IDLE_MS = 3000, PEEK_MS = 3000;
    const running = () => typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
    const view = () => document.getElementById('pomodoroOverlay');
    let open = false, idleT = 0, peekT = 0, holding = '';

    const clockAt = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    // Under the title: what comes next, after a pause or the minutes past the plan.
    // The time of the end is with the time (a tap away)
    function nextStep() {
        const next = focusPlaylist[currentPlaylistIndex + 1];
        if (!next) return 'the last one';
        if (next.type === 'break') return `then a ${next.duration} min break`;
        return `then ${typeof focusTitleWithSubject === 'function' ? focusTitleWithSubject(next) : next.title}`;
    }
    function where(phase) {
        const state = isPomodoroPaused ? 'Paused' : isOverstudy() ? `Overstudy, ${phase.credited} min counted` : '';
        const line = [state, nextStep()].filter(Boolean).join(' · ');
        return line[0].toUpperCase() + line.slice(1);
    }

    // The background of the session: held at full strength, at the pace of a slow breath; still when you pause
    function background() {
        const B = window.CortexBackdrop;
        if (!B) return false;
        if (!open) { if (holding) { B.release(); holding = ''; } return false; }
        const key = isPomodoroPaused ? 'still' : 'breath';
        if (holding !== key) {
            if (!B.hold({ breath: key === 'breath', show: 0.95 })) return false;      // "reduce motion" is on
            holding = key;
        }
        return true;
    }

    // Called by focus.js whenever the phase, the pause or the open/closed state changes
    function sync() {
        const el = view();
        if (!el) return;
        const want = running() && Boolean(isFullscreenFocusOpen);
        if (want !== open) {
            open = want;
            document.body.classList.toggle('fv-open', open);
            if (open) wake(); else { clearTimeout(idleT); clearTimeout(peekT); el.classList.remove('is-idle', 'is-peek'); }
        }
        const onField = background();
        if (!open) return;
        const phase = focusPlaylist[currentPlaylistIndex];
        el.classList.toggle('on-field', onField);
        el.classList.toggle('is-paused', isPomodoroPaused);
        el.classList.toggle('is-break', phase.type === 'break');
        el.classList.toggle('is-over', isOverstudy());
        el.style.setProperty('--c', phase.type === 'task' && phase.color ? phase.color : 'var(--text-main)');
        const stop = el.querySelector('[data-focus-stop]');
        if (stop) stop.hidden = focusNextLabel() === 'Finish';
        el.querySelector('#fv-sub').textContent = where(phase);
        el.querySelector('#fv-until').textContent = isPomodoroPaused ? 'Paused' : isOverstudy() ? 'past the plan' : `until ${clockAt(phaseEndTimeMs)}`;
    }

    // Controls, queue and cursor leave when you stop moving
    function wake() {
        const el = view();
        if (!el) return;
        el.classList.remove('is-idle');
        clearTimeout(idleT);
        idleT = setTimeout(() => { if (open && !el.contains(document.activeElement && document.activeElement.matches(':focus-visible') ? document.activeElement : null)) el.classList.add('is-idle'); }, IDLE_MS);
    }
    // The time, for three seconds
    function peek() {
        const el = view();
        if (!el) return;
        el.classList.add('is-peek');
        clearTimeout(peekT);
        peekT = setTimeout(() => el.classList.remove('is-peek'), PEEK_MS);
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
        el.addEventListener('click', (e) => {
            wake();
            if (!e.target.closest('button, #focus-live-queue')) peek();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (!open || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); toggleWidgetMode(); return; }
        if (e.target && e.target.closest && e.target.closest('button, input, textarea')) return;
        if (e.key === ' ') { e.preventDefault(); togglePomodoroPause(); wake(); }
        else if (e.key === 'Enter') { e.preventDefault(); wake(); peek(); }
    }, true);

    // The planned time is over, or a break is: without a sound, the controls come back
    document.addEventListener('cortex:phase-end', () => { if (open) { sync(); wake(); } });

    bind();
    document.addEventListener('DOMContentLoaded', () => { bind(); sync(); });

    window.CortexFocusView = { sync, peek };
})();
