// --- js/modules/backdrop.js ---
// BACKGROUND: a vector field ("campo vettoriale"), or a real function on the integer lattice, behind
// the whole app.
//
// This file owns the settings (Settings → Background, prefs.backdrop, per device), the canvas under
// everything and the events; what is drawn is in js/modules/backdrop-engine.js, which runs in a
// worker so the app stays quick. When the background is on, the app's surfaces turn into veils so it
// shows through (same look as the transparent window, see css/base.css). Off by default. It pauses
// when the window is hidden and does not run at all with "reduce motion" on.
// Focus mode borrows it as its own background: CortexBackdrop.hold() / release().
// Started from the Lively wallpaper "Campo vettoriale" (same fields, same options).

(function () {
    'use strict';
    const { min, max } = Math;
    const E = () => window.CortexBackdropEngine;
    const FIELDS = E().FIELDS, LATTICES = E().LATTICES;
    const FIELD_NAMES = Object.keys(FIELDS), LATTICE_NAMES = Object.keys(LATTICES);

    // What Settings shows for each stored value (the values stay as they were: they are saved)
    const LABELS = {
        pendolo: 'Pendulum', 'van-der-pol': 'Van der Pol', sella: 'Saddle', spirale: 'Spiral', lineare: 'Linear',
        kepler: 'Kepler', newton: 'Newton', vortici: 'Vortices', onde: 'Waves', duffing: 'Duffing', 'lotka-volterra': 'Lotka–Volterra',
        personalizzato: 'Your own', mono: 'One colour', 'velocità': 'Two colours', direzione: 'Rainbow',
        vortice: 'Vortex', 'vortice inverso': 'Reverse vortex', attrattore: 'Pull in', repulsore: 'Push away', nessuno: 'Nothing',
        esplosione: 'Burst', 'inverti verso': 'Reverse the flow',
        field: 'Vector field', lattice: 'Function on a lattice',
        ripple: 'Ripple', wave: 'Plane wave', product: 'Egg box', interference: 'Two sources', gaussian: 'Moving hills', drum: 'Drum',
        chirp: 'Quadratic phase', gcd: 'Greatest common divisor', saddle: 'Saddle', custom: 'Your own',
        both: 'Net and points', mesh: 'Net', points: 'Points', stems: 'Points on stems',
        up: 'Lifts it', down: 'Presses it', none: 'Nothing',
        around: 'Around the cards', through: 'Through the cards'
    };
    const CYCLES = { field: FIELD_NAMES.filter(n => n !== 'personalizzato'), lattice: LATTICE_NAMES.filter(n => n !== 'custom') };

    // ------------------------------------------------------------------ settings (the shape of prefs.backdrop)
    const DEFAULTS = {
        on: false, scene: 'field',
        field: 'pendolo', fx: 'sin(y) - 0.1*x', fy: '-sin(x) + 0.4*cos(t)',
        latFn: 'ripple', latF: 'cos(r/2 - t) * sin(m/6)', latN: 46, latHeight: 2.6, latSpeed: 1, latTurn: 1, latTilt: 38, latDraw: 'both', latMouse: 'up',
        particles: 1200, speed: 1, life: 200, fade: 0.06, width: 1, alpha: 0.75, zoom: 0.16,
        themeColor: true, colorMode: 'mono', color: '#ffffff', color2: '#4da3ff', arrows: false,
        mouse: 'vortice', strength: 1.6, radius: 0.25, click: 'nessuno',
        label: false, cycle: 0, morph: 12, fps: 45, show: 0.55, where: 'around'
    };
    const F = (c) => c.scene === 'field', L = (c) => c.scene === 'lattice';
    // What Settings → Background shows, in order (sec = a group title)
    const SCHEMA = [
        { sec: 'What moves' },
        { k: 'scene', t: 'select', l: 'Draw', d: 'Particles along a field, or a surface z = f(m, n, t) over the integers m and n.', o: ['field', 'lattice'] },
        { k: 'field', t: 'select', l: 'Field', o: FIELD_NAMES, show: F },
        { k: 'fx', t: 'text', l: "x' =", d: 'Your own field. Use x, y, t, numbers and sin, cos, exp, sqrt…', show: (c) => F(c) && c.field === 'personalizzato' },
        { k: 'fy', t: 'text', l: "y' =", show: (c) => F(c) && c.field === 'personalizzato' },
        { k: 'latFn', t: 'select', l: 'Function', o: LATTICE_NAMES, show: L },
        { k: 'latF', t: 'text', l: 'f(m,n,t) =', d: 'Use m, n, t, r = |(m,n)|, gcd(m,n), numbers and sin, cos, exp, sqrt…', show: (c) => L(c) && c.latFn === 'custom' },
        { k: 'cycle', t: 'range', l: 'Change every', d: 'Seconds; 0 = never.', min: 0, max: 300, step: 5, unit: 's' },
        { k: 'morph', t: 'range', l: 'The change takes', d: 'One becomes the other slowly, nothing disappears. When you pick it yourself it takes at most 4 s.', min: 0, max: 40, step: 1, unit: 's' },
        { k: 'label', t: 'check', l: 'Show the equation', d: 'Small, in the bottom right corner. On the phone and the tablet only for a few seconds when it changes.' },
        { sec: 'Surface' },
        { k: 'latDraw', t: 'select', l: 'Drawn as', o: ['both', 'mesh', 'points', 'stems'], show: L },
        { k: 'latN', t: 'range', l: 'Points across', min: 16, max: 90, step: 2, show: L },
        { k: 'latHeight', t: 'range', l: 'Height', min: 0.4, max: 8, step: 0.2, show: L },
        { k: 'latSpeed', t: 'range', l: 'Speed', min: 0.1, max: 3, step: 0.05, show: L },
        { k: 'latTurn', t: 'range', l: 'Turning', d: '0 = it stands still.', min: 0, max: 5, step: 0.1, show: L },
        { k: 'latTilt', t: 'range', l: 'Seen from', d: 'Low: from the side. High: from above.', min: 14, max: 80, step: 1, unit: '°', show: L },
        { sec: 'Particles' },
        { k: 'particles', t: 'range', l: 'How many', min: 100, max: 6000, step: 100, show: F },
        { k: 'speed', t: 'range', l: 'Speed', min: 0.1, max: 4, step: 0.05, show: F },
        { k: 'life', t: 'range', l: 'Life', d: 'In frames.', min: 20, max: 800, step: 10, show: F },
        { k: 'fade', t: 'range', l: 'Trail fade', min: 0.01, max: 0.4, step: 0.005, show: F },
        { k: 'zoom', t: 'range', l: 'Scale', min: 0.04, max: 0.5, step: 0.01, show: F },
        { k: 'arrows', t: 'check', l: 'Arrow grid', show: F },
        { sec: 'Lines and colours' },
        { k: 'where', t: 'select', l: 'Where', d: 'Around your cards: no lines behind what you read. Through them: the glass lets it all pass.', o: ['around', 'through'] },
        { k: 'show', t: 'range', l: 'How much it shows', min: 0.15, max: 1, step: 0.05, pct: true },
        { k: 'width', t: 'range', l: 'Line width', min: 0.5, max: 4, step: 0.1 },
        { k: 'alpha', t: 'range', l: 'Line opacity', min: 0.1, max: 1, step: 0.05 },
        { k: 'themeColor', t: 'check', l: 'Theme colour', d: 'Lines in the colour of your theme.' },
        { k: 'colorMode', t: 'select', l: 'Colouring', d: 'Two colours: from slow to fast on the field, from low to high on the lattice.', o: ['mono', 'velocità', 'direzione'], show: (c) => !c.themeColor },
        { k: 'color', t: 'color', l: 'Colour', show: (c) => !c.themeColor },
        { k: 'color2', t: 'color', l: 'Second colour', show: (c) => !c.themeColor && c.colorMode === 'velocità' },
        { sec: 'Cursor' },
        { k: 'mouse', t: 'select', l: 'Cursor effect', o: ['vortice', 'vortice inverso', 'attrattore', 'repulsore', 'nessuno'], show: F },
        { k: 'latMouse', t: 'select', l: 'Cursor effect', o: ['up', 'down', 'none'], show: L },
        { k: 'strength', t: 'range', l: 'Strength', min: 0, max: 6, step: 0.1, show: (c) => (F(c) ? c.mouse !== 'nessuno' : c.latMouse !== 'none') },
        { k: 'radius', t: 'range', l: 'Radius', min: 0.05, max: 1.5, step: 0.05, show: (c) => (F(c) ? c.mouse !== 'nessuno' : c.latMouse !== 'none') },
        { k: 'click', t: 'select', l: 'On click', o: ['esplosione', 'inverti verso', 'nessuno'], show: F },
        { sec: 'Performance' },
        { k: 'fps', t: 'range', l: 'Max frames per second', d: 'At most 20 while Cortex is not the window you are using, or on battery.', min: 15, max: 144, step: 1 }
    ];

    function normalize(raw) {
        const c = Object.assign({}, DEFAULTS, raw && typeof raw === 'object' ? raw : {});
        c.on = c.on === true;
        SCHEMA.forEach(it => {
            if (!it.k) return;
            if (it.t === 'range') { const v = Number(c[it.k]); c[it.k] = Number.isFinite(v) ? max(it.min, min(it.max, v)) : DEFAULTS[it.k]; }
            if (it.t === 'select' && !it.o.includes(c[it.k])) c[it.k] = DEFAULTS[it.k];     // also a field that is gone (the dipole)
            if (it.t === 'check') c[it.k] = Boolean(c[it.k]);
            if (it.t === 'color' && !/^#[0-9a-f]{6}$/i.test(String(c[it.k]))) c[it.k] = DEFAULTS[it.k];
            if (it.t === 'text') c[it.k] = String(c[it.k] || '').slice(0, 160);
        });
        return c;
    }
    const prefCfg = () => normalize(typeof getPref === 'function' ? getPref('backdrop') : null);
    const reduced = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    // ------------------------------------------------------------------ state
    let cfg = prefCfg();
    let canvas = null, labelEl = null, worker = null, local = null, booting = false;
    let queue = [];                    // what was asked before the worker was ready
    let held = null;                   // focus mode has the background: { breath }
    let running = false, shownLoad = -1, cycleId = 0, labelId = 0, sizeId = 0, moveId = 0, move = null;
    let onBattery = false;
    if (navigator.getBattery) {
        navigator.getBattery().then(b => {
            const upd = () => { onBattery = !b.charging; pace(); };
            upd();
            b.addEventListener('chargingchange', upd);
        }).catch(() => {});
    }

    // One call for both homes of the engine
    function tell(what, ...args) {
        if (local) local[what](...args);
        else if (worker) worker.postMessage({ do: what, args });
        else queue.push([what, args]);
    }

    function newCanvas() {
        const old = document.getElementById('cx-backdrop');
        canvas = document.createElement('canvas');
        canvas.id = 'cx-backdrop';
        canvas.setAttribute('aria-hidden', 'true');
        if (old) old.replaceWith(canvas); else document.body.prepend(canvas);
    }
    function onLoad(v) {
        const load = min(1, v * cfg.show);
        if (Math.abs(load - shownLoad) < 0.02) return;      // restyling the whole page is not free
        shownLoad = load;
        if (cfg.on) document.documentElement.style.setProperty('--field-load', load.toFixed(3));
    }
    function startLocal() {
        worker = null;
        if (!canvas) newCanvas();
        local = E().createEngine(canvas, { onLoad });
        queue.splice(0).forEach(([w, a]) => local[w](...a));
    }
    function boot() {
        if (booting) return;
        booting = true;
        labelEl = document.createElement('span');
        labelEl.id = 'cx-backdrop-label';
        labelEl.setAttribute('aria-hidden', 'true');
        document.body.prepend(labelEl);
        newCanvas();
        bindEvents();
        if (typeof Worker !== 'function' || typeof canvas.transferControlToOffscreen !== 'function') { startLocal(); return; }
        let w = null;
        try { w = new Worker('js/modules/backdrop-engine.js'); } catch (e) { startLocal(); return; }
        // no worker (an old browser, offline before the first visit): the page draws it itself
        const giveUp = setTimeout(() => { if (!worker && !local) { w.terminate(); startLocal(); } }, 4000);
        w.onerror = () => { if (!worker && !local) { clearTimeout(giveUp); w.terminate(); startLocal(); } };
        w.onmessage = (e) => {
            if (e.data.load !== undefined) { onLoad(e.data.load); return; }
            if (!e.data.ready || local) return;
            clearTimeout(giveUp);
            let off = null;
            try { off = canvas.transferControlToOffscreen(); } catch (err) { w.terminate(); startLocal(); return; }
            worker = w;
            w.postMessage({ do: 'start', canvas: off }, [off]);
            queue.splice(0).forEach(([what, args]) => tell(what, ...args));
        };
    }

    // ------------------------------------------------------------------ events
    // (in focus mode too: the mouse and a click stir it as they do everywhere)
    const point = (p) => { move = p; if (!moveId) moveId = requestAnimationFrame(() => { moveId = 0; if (running) tell('pointer', move); }); };
    function pace() { if (running) tell('limit', (!document.hasFocus() || onBattery) ? 20 : 144); }
    function fit() { if (canvas) tell('size', innerWidth, innerHeight, window.devicePixelRatio || 1); }
    function bindEvents() {
        // while the window is being resized the picture just stretches; it is drawn anew when it stops
        window.addEventListener('resize', () => { clearTimeout(sizeId); sizeId = setTimeout(() => { if (running) fit(); }, 140); });
        document.addEventListener('pointermove', (e) => { if (running) point([e.clientX, e.clientY]); }, { passive: true });
        document.addEventListener('pointerdown', (e) => {
            if (!running) return;
            point([e.clientX, e.clientY]);
            // clicks on buttons and fields are for the app, not the field
            if (e.target.closest && e.target.closest('button, a, input, select, textarea, label, [contenteditable], [role="button"]')) return;
            if (F(cfg) && cfg.click !== 'nessuno') tell('click', e.clientX, e.clientY);
        }, { passive: true });
        // a finger that lifts, or that the browser takes over to scroll: the field lets go at once
        const lift = (e) => { if (e.pointerType !== 'mouse') point(null); };
        document.addEventListener('pointerup', lift);
        document.addEventListener('pointercancel', lift);
        document.documentElement.addEventListener('mouseleave', () => point(null));
        window.addEventListener('blur', () => { point(null); pace(); });
        window.addEventListener('focus', pace);
        document.addEventListener('visibilitychange', () => { if (running) tell('run', !document.hidden); });
    }

    // the theme's text colour as #rrggbb
    function themeHex() {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text-main)';
        document.body.appendChild(probe);
        const rgb = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) || ['255', '255', '255'];
        probe.remove();
        return '#' + rgb.slice(0, 3).map(v => Math.round(Number(v)).toString(16).padStart(2, '0')).join('');
    }

    // ------------------------------------------------------------------ the equation in the corner
    const slug = (v) => (LABELS[v] || v).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const nameOf = (c) => (F(c) ? c.field : c.latFn);
    function equation(name) { return (FIELDS[name] || LATTICES[name] || { eq: '' }).eq; }
    function writeLabel(before, secs) {
        if (!labelEl) return;
        clearTimeout(labelId);
        labelEl.hidden = !cfg.label || !cfg.on;
        // small screens have no empty corner: the equation shows up and goes
        labelEl.style.animation = 'none';
        void labelEl.offsetWidth;
        labelEl.style.animation = '';
        labelEl.style.setProperty('--label-s', `${(secs || 0) + 6}s`);
        const own = { personalizzato: `x' = ${cfg.fx}   y' = ${cfg.fy}`, custom: `f(m,n) = ${cfg.latF}` };
        const still = () => { labelEl.textContent = `$ ${F(cfg) ? 'field' : 'lattice'} --${slug(nameOf(cfg))}   ${own[nameOf(cfg)] || equation(nameOf(cfg))}`; };
        if (before && before !== nameOf(cfg) && secs > 0) {
            labelEl.textContent = `$ ${F(cfg) ? 'field' : 'lattice'} --${slug(before)} → ${slug(nameOf(cfg))}   (1 - s) ${F(cfg) ? 'F + s G' : 'f + s g'}`;
            labelId = setTimeout(still, secs * 1000);
        } else still();
    }

    function startCycle() {
        clearInterval(cycleId);
        if (!running || !(cfg.cycle > 0)) return;
        // a change is over before the next one starts
        cycleId = setInterval(() => {
            if (document.hidden) return;
            const key = F(cfg) ? 'field' : 'latFn', list = CYCLES[cfg.scene];
            set(key, list[(list.indexOf(cfg[key]) + 1) % list.length], { save: false, secs: cfg.morph });
        }, max(cfg.cycle, cfg.morph + 2) * 1000);
    }

    // ------------------------------------------------------------------ on / off
    function apply() {
        cfg = prefCfg();
        sync();
    }
    function sync() {
        const want = (cfg.on || Boolean(held)) && !reduced();
        const root = document.documentElement;
        root.toggleAttribute('data-backdrop', cfg.on && !reduced());
        root.toggleAttribute('data-through', cfg.on && cfg.where === 'through' && !reduced());
        if (!cfg.on) { root.style.removeProperty('--field-load'); shownLoad = -1; }
        if (!want) {
            if (running) { running = false; clearInterval(cycleId); tell('run', false); tell('clear'); }
            if (canvas) canvas.hidden = true;
            writeLabel();
            return;
        }
        boot();
        canvas.hidden = false;
        canvas.style.opacity = String(held ? max(cfg.show, held.show) : cfg.show);
        tell('configure', cfg, themeHex(), 0);
        fit();
        tell('breathe', Boolean(held && held.breath));
        const was = running;
        running = true;
        pace();
        if (!was) { tell('run', !document.hidden); startCycle(); }
        writeLabel();
    }

    // Focus mode in full screen: the background alone, at full strength, also when it is off in Settings
    function hold(opts = {}) { held = { breath: opts.breath === true, show: opts.show || 0.9 }; point(null); sync(); return !reduced(); }
    function release() { if (!held) return; held = null; sync(); }

    // One setting changed (Settings → Background): applied at once, saved with the other prefs
    function set(k, v, opts = {}) {
        const before = nameOf(cfg);
        const next = normalize(Object.assign({}, cfg, { [k]: v }));
        if (opts.save !== false && typeof setPref === 'function') setPref('backdrop', next, { rerender: false });
        cfg = next;
        if (k === 'on' || k === 'where') { sync(); return; }
        if (!running) return;
        const changes = ['field', 'latFn', 'fx', 'fy', 'latF'].includes(k);
        const secs = !changes ? 0 : opts.secs !== undefined ? opts.secs : min(4, cfg.morph);
        tell('configure', cfg, themeHex(), secs);
        if (k === 'show') canvas.style.opacity = String(held ? max(cfg.show, held.show) : cfg.show);
        if (k === 'cycle' || k === 'morph' || k === 'scene' || (changes && opts.save !== false)) startCycle();
        if (changes || k === 'label' || k === 'scene') writeLabel(k === 'scene' ? null : before, secs);
    }

    // The theme changed: lines in its colour
    function themeChanged() { if (running && cfg.themeColor) tell('configure', cfg, themeHex(), 0); }

    window.CortexBackdrop = {
        SCHEMA, DEFAULTS, FIELD_NAMES, LATTICE_NAMES, apply, set, themeChanged, normalize, equation, hold, release, themeHex,
        label: (v) => LABELS[v] || v,
        get: () => Object.assign({}, cfg),
        error: () => E().check(cfg),
        where: () => (local ? 'page' : worker ? 'worker' : 'starting')
    };
    window.addEventListener('DOMContentLoaded', apply);
})();
