// --- js/core/desk.js ---
// THE GRID OVER A SCREEN while you arrange its widgets (desk.html; src-tauri/src/widgets.rs: desk_edit).
// The widgets of this screen are in front of it: you move and size them themselves, and Windows snaps
// their edges to the grid. Here: Add (any view of Cortex, put on this screen) and Done (or Esc).
// What can be added comes from the main window, on the channel of the widgets (js/core/widgets.js).

(function () {
    'use strict';

    const D = window.__CORTEX_DESK__ || {};
    const T = window.__TAURI__;
    const $ = (id) => document.getElementById(id);
    const list = $('dk-list'), add = $('dk-add');
    const ch = typeof BroadcastChannel === 'function' ? new BroadcastChannel('cortex-desktop') : null;
    const post = (m) => { if (ch) ch.postMessage(Object.assign({ from: 'desk' }, m)); };

    document.documentElement.style.setProperty('--g', `${Number(D.grid) || 24}px`);
    const where = !D.name ? 'this screen' : D.name === 'Main screen' ? 'the main screen' : D.name;
    $('dk-name').textContent = `Arranging ${where}`;

    // The bar where no widget is: at the top, at the bottom, or in the middle of the screen. It stays
    // where it is while nothing covers it, and never moves while the list is open.
    let barY = null;
    function placeBar() {
        if (!T || !T.core || !list.hidden) return;
        T.core.invoke('widgets_info').then((i) => {
            const bar = document.querySelector('.dk-bar').getBoundingClientRect();
            const H = innerHeight, W = innerWidth, bw = bar.width + 24, bh = bar.height + 16;
            const boxes = Object.values(i.widgets || {}).filter(w => w && w.on && w.screen === D.screen).map(w => ({ x: w.x, y: w.y, w: w.w, h: w.folded ? 36 : w.h }));
            const at = (y) => {
                const x = (W - bw) / 2;
                return boxes.reduce((sum, b) => sum + Math.max(0, Math.min(x + bw, b.x + b.w) - Math.max(x, b.x)) * Math.max(0, Math.min(y + bh, b.y + b.h) - Math.max(y, b.y)), 0);
            };
            if (barY !== null && at(barY) === 0) return;
            const best = [10, H - bh - 10, (H - bh) / 2].map(y => ({ y, over: at(y) })).sort((a, b) => a.over - b.over)[0];
            barY = best.y;
            document.documentElement.style.setProperty('--bar-y', `${Math.round(best.y + 8)}px`);
            document.documentElement.style.setProperty('--list-y', `${Math.round(best.y + bh + 8)}px`);
            document.documentElement.toggleAttribute('data-low', best.y > H / 2);
        }).catch(() => {});
    }
    placeBar();
    setInterval(placeBar, 1500);

    const done = () => { if (T && T.core) T.core.invoke('desk_edit', { screen: null }).catch(() => {}); };
    const close = () => { list.hidden = true; add.setAttribute('aria-expanded', 'false'); };
    $('dk-done').addEventListener('click', done);
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        if (!list.hidden) close(); else done();
    });

    let asked = 0;
    add.addEventListener('click', () => {
        if (!list.hidden) { close(); return; }
        list.hidden = false;
        add.setAttribute('aria-expanded', 'true');
        list.textContent = 'Looking…';
        const n = ++asked;
        post({ t: 'desk-catalog?' });
        // the main window answers; while it is starting there is no one to
        setTimeout(() => { if (n === asked && !list.hidden && list.textContent === 'Looking…') list.textContent = 'Cortex is starting: try again in a moment.'; }, 2500);
    });

    if (ch) ch.onmessage = (e) => {
        const m = e.data || {};
        if (m.t !== 'desk-catalog' || list.hidden || !Array.isArray(m.items)) return;
        list.textContent = '';
        for (const g of m.groups || []) {
            const items = m.items.filter(i => i.group === g);
            if (!items.length) continue;
            const sec = document.createElement('section');
            sec.className = 'dk-group';
            const h = document.createElement('h3');
            h.textContent = g;
            const row = document.createElement('div');
            row.className = 'dk-items';
            for (const i of items) {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = i.name;
                if (i.on) { b.classList.add('is-on'); b.title = 'On the desktop: it comes to this screen'; }
                b.addEventListener('click', () => { post({ t: 'desk-put', key: i.key, screen: D.screen }); close(); });
                row.appendChild(b);
            }
            sec.append(h, row);
            list.appendChild(sec);
        }
    };
})();
