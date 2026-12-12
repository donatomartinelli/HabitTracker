// --- js/modules/focus-view.js ---
// FOCUS MODE, what you see while the timer runs. The timer itself is js/modules/focus.js.
//
// A number that counts down pulls your eyes to it, so by default it is not there: something calm
// moves instead, and a tap shows the time for three seconds. Four animations (Settings → Focus &
// study), the same in full screen and, small, in Today's card:
//   breath   a circle of light that grows and shrinks, about five breaths a minute
//   field    the moving background alone, at the pace of a slow breath
//   waves    rings that open from the centre, like water
//   orbit    a dot on a thin ring, one turn a minute, no numbers
// In full screen the moving background (js/modules/backdrop.js) can stay behind all of them.
// There are no sounds: when a session ends a ring of light crosses the screen.

(function () {
    'use strict';

    const ANIMS = [
        { id: 'breath', label: 'Breath', desc: 'A circle of light that grows and shrinks, five slow breaths a minute.' },
        { id: 'field', label: 'Breathing field', desc: 'Your moving background alone: it slows down and picks up again, like a breath.' },
        { id: 'waves', label: 'Waves', desc: 'Rings that open from the centre, like water.' },
        { id: 'orbit', label: 'Orbit', desc: 'A dot on a thin ring, one turn a minute.' }
    ];
    const PEEK_MS = 3000, IDLE_MS = 3000;
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const running = () => typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
    const phaseNow = () => (running() ? focusPlaylist[currentPlaylistIndex] : null);
    const anim = () => { const a = getPref('focusAnim'); return ANIMS.some(x => x.id === a) ? a : 'breath'; };
    const reduced = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // the ghost HUD is a timer you cannot click: there the number stays
    const hiddenHome = () => getPref('focusShowTimeHome') !== true && !document.body.classList.contains('hud-ghost');
    const hiddenFull = () => getPref('focusShowTime') !== true;

    // ------------------------------------------------------------------ the animations (css/focus.css)
    // Every copy starts at the same point of the same clock, so drawing a card again never makes it jump
    let frozen = null;
    function clock() {
        const paused = typeof isPomodoroPaused !== 'undefined' && isPomodoroPaused;
        if (!paused) { frozen = null; return (Date.now() % 60000) / 1000; }
        if (frozen === null) frozen = (Date.now() % 60000) / 1000;
        return frozen;
    }
    function animHtml(kind = anim(), color = '') {
        const body = {
            breath: '<i></i><i></i><i></i>',
            waves: '<i></i><i></i><i></i><i></i><b></b>',
            orbit: '<i></i><u><s></s><b></b></u>',
            field: '<span data-fx-field></span>'
        }[kind] || '';
        return `<span class="fx fx-${kind}" style="--fx-d:-${clock().toFixed(2)}s;${color ? `--fx-c:${esc(color)}` : ''}" aria-hidden="true">${body}</span>`;
    }

    // ---- the field in a small circle: one canvas, moved into whichever card is on screen
    let mini = null;
    function mountField(slot, size) {
        if (!window.CortexBackdropEngine || reduced()) return;
        if (!mini) {
            const canvas = document.createElement('canvas');
            canvas.className = 'fx-field-canvas';
            mini = { canvas, engine: CortexBackdropEngine.createEngine(canvas), size: 0, key: '', slot: null };
            mini.engine.breathe(true);
            mini.engine.limit(30);
        }
        if (mini.canvas.parentElement !== slot) slot.replaceChildren(mini.canvas);
        mini.slot = slot;
        const B = window.CortexBackdrop, own = B ? B.get() : {};
        const cfg = B ? B.normalize(Object.assign({}, own, { on: true, scene: 'field', particles: 150, zoom: 0.24, fade: 0.05, alpha: 0.9, width: 1, arrows: false, mouse: 'nessuno', fps: 30, life: 160, speed: 1.2 })) : null;
        const color = B ? B.themeHex() : '#ffffff', key = JSON.stringify(cfg) + color;
        if (cfg && key !== mini.key) { mini.key = key; mini.engine.configure(cfg, color, 2); }
        if (mini.size !== size) { mini.size = size; mini.engine.size(size, size, window.devicePixelRatio || 1); }
        tickField();
    }
    function tickField() {
        if (!mini) return;
        const seen = mini.canvas.isConnected && mini.canvas.getClientRects().length > 0 && !document.hidden && !isPomodoroPaused && !document.body.classList.contains('fv-open');
        mini.engine.run(seen || (mini.canvas.isConnected && Boolean(mini.canvas.closest('.cx-fx-demo'))));
    }
    // the canvas is one: when the place it was in is gone (Settings closed), it goes where it is wanted
    setInterval(() => {
        if (running() && anim() === 'field' && (!mini || !mini.canvas.isConnected || !mini.canvas.getClientRects().length)) {
            const slot = [...document.querySelectorAll('.today-now [data-fx-field]')].find(x => x.getClientRects().length);
            if (slot) { mount(slot.parentElement); return; }
        }
        tickField();
    }, 1000);

    // after a card with an animation is drawn
    function mount(root) {
        if (!root) return;
        root.querySelectorAll('[data-fx-field]').forEach(slot => {
            if (slot.closest('#pomodoroOverlay')) return;
            mountField(slot, Math.round(slot.getBoundingClientRect().width) || 64);
        });
    }

    // ------------------------------------------------------------------ Today's card and the HUD's
    let peekHomeUntil = 0, peekHomeT = 0;
    const peekingHome = () => Date.now() < peekHomeUntil;
    function peekHome() {
        peekHomeUntil = Date.now() + PEEK_MS;
        const set = (on) => document.querySelectorAll('.today-now.is-calm').forEach(c => c.classList.toggle('is-peek', on));
        set(true);
        clearTimeout(peekHomeT);
        peekHomeT = setTimeout(() => set(false), PEEK_MS);
    }
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-fx-peek]')) peekHome(); });

    const timeText = () => {
        const s = Math.abs(timeRemaining || 0), p = (n) => String(n).padStart(2, '0');
        return `${timeRemaining < 0 ? '-' : ''}${p(Math.floor(s / 60))}:${p(s % 60)}`;
    };
    // The running card without a countdown: the animation, what you are doing, three buttons
    function homeCard(from) {
        const phase = phaseNow();
        if (!phase) return '';
        const paused = isPomodoroPaused, rest = phase.type === 'break';
        return `
            <div class="today-now is-live is-calm ${rest ? 'is-break' : ''} ${paused ? 'is-paused' : ''} ${peekingHome() ? 'is-peek' : ''}">
                <button type="button" class="fx-mini" data-fx-peek title="Show the time left for 3 seconds" aria-label="Show the time left for 3 seconds">
                    ${animHtml(anim(), rest ? '' : phase.color)}
                    <span class="today-now-time">${timeText()}</span>
                </button>
                <div class="today-now-calm">
                    <span class="today-now-label">${paused ? 'PAUSED' : rest ? 'BREAK' : 'FOCUS'}${from || ''}</span>
                    <div class="today-now-title">${esc(rest ? 'Take a break' : phase.title)}${phase.phaseLabel ? ` <span class="dim">· ${esc(phase.phaseLabel)}</span>` : ''}</div>
                    <div class="today-now-actions">
                        <button type="button" class="btn btn-sm" onclick="togglePomodoroPause(); renderTodayModule();">${paused ? '[RESUME]' : '[PAUSE]'}</button>
                        <button type="button" class="btn btn-sm" onclick="skipPomodoroPhase(); renderTodayModule();">[SKIP]</button>
                        <button type="button" class="ghost-btn" onclick="openFullscreenFocusOverlay()">Fullscreen</button>
                        <button type="button" class="ghost-btn danger" onclick="stopPomodoro(); renderTodayModule();" aria-label="Stop focus">Stop</button>
                    </div>
                </div>
            </div>`;
    }

    // ------------------------------------------------------------------ full screen
    let open = false, drawn = '', idleT = 0, peekT = 0, holding = '';
    const view = () => document.getElementById('pomodoroOverlay');

    function background() {
        const B = window.CortexBackdrop;
        if (!B) return false;
        const kind = anim(), want = kind === 'field' || getPref('focusBackdrop') !== false;
        if (!open || !want) { if (holding) { B.release(); holding = ''; } return false; }
        const breath = kind === 'field' && !isPomodoroPaused;
        const key = `${kind}|${breath}`;
        if (holding !== key) {
            if (!B.hold({ breath, show: kind === 'field' ? 0.95 : 0.4 })) return false;
            holding = key;
        }
        return true;
    }

    // Called by focus.js whenever the phase, the pause or the open/closed state changes
    function sync() {
        const el = view();
        document.body.classList.toggle('focus-calm', running() && hiddenHome());
        if (!el) return;
        const want = running() && Boolean(isFullscreenFocusOpen);
        if (want !== open) {
            open = want;
            document.body.classList.toggle('fv-open', open);
            if (open) wake(); else { clearTimeout(idleT); el.classList.remove('is-idle', 'is-peek'); drawn = ''; }
            tickField();
        }
        const onField = background();
        if (!open) return;
        const phase = phaseNow(), rest = phase.type === 'break';
        const kind = anim() === 'field' && !onField ? 'breath' : anim();
        el.classList.toggle('on-field', onField);
        el.classList.toggle('is-field', kind === 'field');
        el.classList.toggle('is-paused', isPomodoroPaused);
        el.classList.toggle('is-break', rest);
        el.classList.toggle('is-timed', !hiddenFull());
        const key = [kind, currentPlaylistIndex, rest, phase.color, hiddenFull(), isPomodoroPaused].join('|');
        if (key !== drawn) {
            drawn = key;
            el.querySelector('#fv-anim').innerHTML = kind === 'field' || !hiddenFull() ? '' : animHtml(kind, rest ? '' : phase.color);
            el.querySelector('#fv-sub').textContent = isPomodoroPaused ? 'Paused' : rest ? `Break · ${phase.duration} minutes` : (phase.phaseLabel ? `${phase.phaseLabel[0].toUpperCase()}${phase.phaseLabel.slice(1)}` : '');
        }
    }

    // Controls, queue and cursor leave when you stop moving
    function wake() {
        const el = view();
        if (!el) return;
        el.classList.remove('is-idle');
        clearTimeout(idleT);
        idleT = setTimeout(() => { if (open && !el.contains(document.activeElement && document.activeElement.matches(':focus-visible') ? document.activeElement : null)) el.classList.add('is-idle'); }, IDLE_MS);
    }
    function peek() {
        const el = view();
        if (!el || !hiddenFull()) return;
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

    // The end of a session or of a break, without a sound: a ring of light crosses the screen
    document.addEventListener('cortex:phase-end', () => {
        const el = view();
        if (!open || !el) return;
        const ring = document.createElement('span');
        ring.className = 'fv-bell';
        ring.setAttribute('aria-hidden', 'true');
        el.appendChild(ring);
        setTimeout(() => ring.remove(), 2600);
        wake();
    });

    bind();
    document.addEventListener('DOMContentLoaded', () => { bind(); sync(); });

    window.CortexFocusView = { ANIMS, sync, mount, homeCard, animHtml, hiddenHome, hiddenFull, anim };
})();
