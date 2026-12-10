// --- js/core/motion.js ---
// MOTION: small, quick animations that show what just happened.
//
// Cortex redraws its views from scratch (Today every minute, after every action), so nothing could
// move: things simply jumped. These helpers make the changes visible without making the page dance:
//   transition(fn)   → runs fn (which redraws) as a view transition: rows that move slide to their
//                      new place (a ticked task goes to the bottom), the rest stays still
//   mark(kind, id)   → "this just changed": the next drawing gives it its one-off animation
//                      (the box pops, the line strikes through, the meal flashes green)
//   snapshot(root) / replay(root, snap) → around a redraw: bars glide from their old width and
//                      numbers count up from their old value, instead of jumping
//   leave(el, hide)  → what closes (a modal, Settings, a panel) fades out instead of vanishing
//   shake(el)        → "that didn't work": a short shake with a red edge
//   pending(el, p)   → a call that may be slow: a scanning line if it takes more than 400 ms
// Only real changes animate: the automatic redraw every minute keeps everything still.
// Timings come from the motion tokens in base.css (--ease-*, --dur-*).
// With "reduce motion" on in the system, none of this runs (base.css also stops CSS animations).

(function () {
    'use strict';

    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const reduced = () => Boolean(mq && mq.matches);

    // ------------------------------------------------------------------
    // Slide what moved (View Transitions, where the browser has them)
    // ------------------------------------------------------------------
    let busy = false;
    function transition(fn) {
        if (reduced() || busy || typeof document.startViewTransition !== 'function' || document.visibilityState !== 'visible') {
            fn();
            return;
        }
        busy = true;
        // The change must happen even when the browser paints nothing (window minimised, hidden):
        // if the transition has not started within 150 ms, it is applied right away
        let ran = false;
        const once = () => { if (ran) return; ran = true; fn(); };
        const safety = setTimeout(() => { once(); busy = false; }, 150);
        try {
            const vt = document.startViewTransition(() => { clearTimeout(safety); once(); });
            vt.finished.finally(() => { clearTimeout(safety); busy = false; });
        } catch (e) {
            clearTimeout(safety);
            busy = false;
            once();
        }
    }
    // A name for view-transition-name (letters, digits, - and _ only)
    const vtName = (kind, id) => `${kind}-${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;

    // ------------------------------------------------------------------
    // "Just changed" marks, read by the next drawing
    // ------------------------------------------------------------------
    const marks = new Map();
    function mark(kind, id) { marks.set(`${kind}:${id}`, Date.now()); }
    function isJust(kind, id) {
        const at = marks.get(`${kind}:${id}`);
        if (!at) return false;
        if (Date.now() - at > 1500) { marks.delete(`${kind}:${id}`); return false; }
        return true;
    }

    // ------------------------------------------------------------------
    // Bars that glide, numbers that count
    // ------------------------------------------------------------------
    // Bars:    an element with data-glide="key" whose first child (or itself, with data-glide-self) has a width in %
    // Numbers: an element with data-count="key" data-count-to="123" data-count-fmt="dur|num"
    function snapshot(root) {
        const snap = { bars: new Map(), counts: new Map() };
        if (!root) return snap;
        root.querySelectorAll('[data-glide]').forEach(el => {
            const fill = el.hasAttribute('data-glide-self') ? el : el.firstElementChild;
            if (fill && fill.style.width) snap.bars.set(el.dataset.glide, fill.style.width);
        });
        root.querySelectorAll('[data-count]').forEach(el => {
            const v = parseFloat(el.dataset.countTo);
            if (Number.isFinite(v)) snap.counts.set(el.dataset.count, v);
        });
        return snap;
    }

    const fmtDur = (m) => {
        m = Math.max(0, Math.round(m));
        if (m < 60) return `${m}m`;
        const h = Math.floor(m / 60), r = m % 60;
        return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
    };
    const fmtNum = (n) => Math.round(n).toLocaleString('en-US');

    function replay(root, snap) {
        if (!root || !snap || reduced()) return;
        root.querySelectorAll('[data-glide]').forEach(el => {
            const fill = el.hasAttribute('data-glide-self') ? el : el.firstElementChild;
            const from = snap.bars.get(el.dataset.glide);
            if (!fill || !from || from === fill.style.width) return;
            const to = fill.style.width;
            fill.style.transition = 'none';
            fill.style.width = from;
            void fill.offsetWidth;                       // start from the old width
            fill.style.transition = '';
            fill.classList.add('is-gliding');
            fill.style.width = to;
            setTimeout(() => fill.classList.remove('is-gliding'), 500);
        });
        root.querySelectorAll('[data-count]').forEach(el => {
            const from = snap.counts.get(el.dataset.count);
            const to = parseFloat(el.dataset.countTo);
            if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return;
            const fmt = el.dataset.countFmt === 'dur' ? fmtDur : fmtNum;
            const final = el.textContent;
            const t0 = performance.now();
            const step = (t) => {
                if (!el.isConnected) return;
                const k = Math.min(1, (t - t0) / 400);
                const v = from + (to - from) * (1 - Math.pow(1 - k, 3));
                el.textContent = k < 1 ? fmt(v) : final;
                if (k < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        });
    }

    // Redraw a view with all of the above: what moved slides, bars glide, numbers count
    function redraw(root, draw) {
        const snap = snapshot(root);
        draw();
        replay(root, snap);
    }

    // ------------------------------------------------------------------
    // Timing, read once from the tokens in base.css (one source of truth)
    // ------------------------------------------------------------------
    const tokens = {};
    function tok(name, fallback) {
        if (!(name in tokens)) tokens[name] = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return tokens[name] || fallback;
    }
    function ms(name, fallback) {
        const v = tok(name, '');
        const n = parseFloat(v);
        if (!Number.isFinite(n)) return fallback;
        return /ms$/.test(v) ? n : n * 1000;
    }

    // ------------------------------------------------------------------
    // Leaving: what closes plays a short exit instead of vanishing
    // ------------------------------------------------------------------
    // leave(el, hide): `hide` hides or removes el right away, exactly as before, so nothing in the
    // app ever waits for an animation (a modal is closed the moment you close it). A copy of el,
    // which can't be clicked or focused, stays on top for ~140 ms and fades out, its panel dropping
    // a few pixels (on the phone, the sheet slides down).
    const PANELS = '.modal-content, .cx-settings, .ob-panel';
    function leave(el, hide, opts = {}) {
        const done = typeof hide === 'function' ? hide : () => {};
        const shown = el && el.isConnected && el.getClientRects().length > 0;
        if (!shown || reduced() || typeof el.animate !== 'function') { done(); return; }
        let ghost = null;
        try {
            const cs = getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            const nodes = [el, ...el.querySelectorAll('*')];
            const scrolled = [];
            nodes.forEach((n, i) => { if (n.scrollTop || n.scrollLeft) scrolled.push([i, n.scrollTop, n.scrollLeft]); });
            ghost = el.cloneNode(true);
            ghost.classList.add('cx-ghost');
            ghost.setAttribute('aria-hidden', 'true');
            ghost.inert = true;
            // The copy must never pass for the real thing: no ids (getElementById would find it
            // once the original is removed), no names (radios in it would uncheck the real ones),
            // and not display "flex" (the app reads style.display === 'flex' as "a modal is open";
            // the copy is fixed, so inline-flex draws exactly the same)
            [ghost, ...ghost.querySelectorAll('[id]')].forEach(n => n.removeAttribute('id'));
            ghost.querySelectorAll('[name]').forEach(n => n.removeAttribute('name'));
            ghost.querySelectorAll('[autofocus]').forEach(n => n.removeAttribute('autofocus'));
            if (ghost.style.display === 'flex') ghost.style.display = 'inline-flex';
            if (cs.position !== 'fixed' && cs.position !== 'absolute') {
                Object.assign(ghost.style, {
                    position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`,
                    width: `${rect.width}px`, height: `${rect.height}px`, margin: '0', boxSizing: 'border-box'
                });
            }
            el.after(ghost);
            if (scrolled.length) {
                const copy = [ghost, ...ghost.querySelectorAll('*')];
                scrolled.forEach(([i, top, left]) => { if (copy[i]) { copy[i].scrollTop = top; copy[i].scrollLeft = left; } });
            }
        } catch (e) {
            if (ghost) ghost.remove();
            ghost = null;
        }
        done();
        if (!ghost) return;

        const dur = opts.duration || ms('--dur-fast', 120) + 20;
        const easing = tok('--ease-in', 'cubic-bezier(0.4, 0, 1, 1)');
        const phone = document.body.classList.contains('mobile-view-mode');
        const panel = ghost.querySelector(opts.panel || PANELS);
        const anims = [];
        try {
            anims.push(ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing, fill: 'forwards' }));
            if (panel) {
                anims.push(panel.animate(
                    [{ translate: '0 0', scale: '1' }, { translate: phone ? '0 32px' : '0 6px', scale: phone ? '1' : '0.985' }],
                    { duration: dur, easing, fill: 'forwards' }
                ));
            }
        } catch (e) { /* no Web Animations: the copy just goes */ }
        const end = () => ghost.remove();
        if (anims.length) Promise.all(anims.map(a => a.finished)).then(end, end);
        setTimeout(end, dur + 400);
    }

    // ------------------------------------------------------------------
    // "That didn't work": a short shake that dies down, with a red edge
    // ------------------------------------------------------------------
    // With reduce motion on, the red edge stays (it isn't movement), the shake doesn't.
    function shake(el) {
        if (!el) return;
        el.classList.remove('cx-shake');
        void el.offsetWidth;                             // restart if it is already shaking
        el.classList.add('cx-shake');
        clearTimeout(el._cxShakeT);
        el._cxShakeT = setTimeout(() => el.classList.remove('cx-shake'), 450);
        try { if (navigator.vibrate) navigator.vibrate([12, 40, 12]); } catch (e) { /* not allowed */ }
    }

    // ------------------------------------------------------------------
    // Waiting (Doherty threshold, 400 ms)
    // ------------------------------------------------------------------
    // pending(el, promise) → the same promise. el gets .cx-waiting at once (progress cursor,
    // aria-busy); its scanning line only appears after 400 ms (CSS delay), so a quick answer
    // shows nothing extra. Once the line has shown it stays at least 300 ms, so it never flickers.
    function pending(el, work) {
        const p = Promise.resolve(work);
        if (!el) return p;
        const t0 = performance.now();
        el.classList.add('cx-waiting');
        el.setAttribute('aria-busy', 'true');
        const off = () => {
            const age = performance.now() - t0;
            const wait = age < 400 ? 0 : Math.max(0, 700 - age);
            setTimeout(() => { el.classList.remove('cx-waiting'); el.removeAttribute('aria-busy'); }, wait);
        };
        p.then(off, off);
        return p;
    }

    window.CortexMotion = { reduced, transition, vtName, mark, isJust, snapshot, replay, redraw, leave, shake, pending };
})();
