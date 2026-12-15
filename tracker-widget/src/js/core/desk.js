// --- js/core/desk.js ---
// EDIT MODE, over one screen (desk.html; src-tauri/src/widgets.rs: desk_edit). The widgets and the dock of
// the desktop are in front of this page: you move and size the widgets themselves, and Windows snaps them
// to the grid drawn here. This page has the bar (the screen, primary or not, + and ✓), the places the
// dock can go (on the primary screen), and the gallery: a view of Cortex, its size, compact or whole, Add.
// What can be added comes from the main window, on the channel of the widgets (js/core/widgets.js).

(function () {
    'use strict';

    const D = window.__CORTEX_DESK__ || {};
    const T = window.__TAURI__;
    const $ = (id) => document.getElementById(id);
    const invoke = (cmd, args) => (T && T.core ? T.core.invoke(cmd, args) : Promise.reject(new Error('no app')));
    const icon = (name, size) => (window.cxIcon ? cxIcon(name, size) : '');
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const ch = typeof BroadcastChannel === 'function' ? new BroadcastChannel('cortex-desktop') : null;
    const post = (m) => { if (ch) ch.postMessage(Object.assign({ from: 'desk' }, m)); };
    const gallery = $('dk-gallery'), add = $('dk-add');

    document.documentElement.style.setProperty('--g', `${Number(D.grid) || 24}px`);
    let info = null;

    // ------------------------------------------------------------------ the bar and the places of the dock
    function paint() {
        if (!info) return;
        const S = info.screens || [];
        const me = S.find(s => s.id === D.screen);
        const primary = info.primary === D.screen;
        $('dk-name').textContent = S.length > 1 && me ? me.name : '';
        $('dk-name').hidden = !(S.length > 1 && me);
        const chip = $('dk-primary');
        chip.innerHTML = primary ? `${icon('check', 14)}Primary screen` : 'Make it the primary screen';
        chip.classList.toggle('is-on', primary);
        chip.disabled = primary;
        chip.hidden = S.length < 2;
        $('dk-sit').textContent = primary ? info.name : '';
        $('dk-sit').hidden = !primary;
        slots(primary, me);
        placeBar();
    }

    // On the primary screen: a dashed place on each edge the dock can go to (not the taskbar's, not its own)
    function slots(primary, me) {
        const box = $('dk-slots');
        box.textContent = '';
        if (!primary || !me) return;
        for (const edge of ['left', 'right', 'top', 'bottom']) {
            if (edge === me.bar || edge === info.dock) continue;
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `dk-slot is-${edge}`;
            b.textContent = 'Dock here';
            b.addEventListener('click', () => invoke('desk_dock', { edge }).then(took).catch(() => {}));
            box.appendChild(b);
        }
    }

    // The bar where no widget is: at the top, at the bottom, or in the middle of the screen. It stays
    // where it is while nothing covers it, and never moves while the gallery is open.
    let barY = null;
    function placeBar() {
        if (!info || !gallery.hidden) return;
        const bar = document.querySelector('.dk-bar').getBoundingClientRect();
        const H = innerHeight, W = innerWidth, bw = bar.width + 24, bh = bar.height + 16;
        // the widgets of this screen, and the places of the dock
        const boxes = Object.values(info.widgets || {}).filter(w => w && w.screen === D.screen)
            .concat([...document.querySelectorAll('.dk-slot')].map(el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
        const at = (y) => {
            const x = (W - bw) / 2;
            return boxes.reduce((sum, b) => sum + Math.max(0, Math.min(x + bw, b.x + b.w) - Math.max(x, b.x)) * Math.max(0, Math.min(y + bh, b.y + b.h) - Math.max(y, b.y)), 0);
        };
        if (barY !== null && at(barY) === 0) return;
        const best = [10, 76, H - bh - 76, H - bh - 10, (H - bh) / 2].map(y => ({ y, over: at(y) })).sort((a, b) => a.over - b.over)[0];
        barY = best.y;
        document.documentElement.style.setProperty('--bar-y', `${Math.round(best.y + 8)}px`);
    }

    function took(i) { if (i) { info = i; paint(); } }
    const load = () => invoke('desk_info').then(took).catch(() => {});
    load();
    setInterval(load, 3000);
    if (T && T.event) T.event.listen('desk-changed', load).catch(() => {});

    $('dk-primary').addEventListener('click', () => invoke('desk_primary', { screen: D.screen }).then(took).catch(() => {}));
    const done = () => invoke('desk_edit', { on: false }).catch(() => {});
    $('dk-done').addEventListener('click', done);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); if (!gallery.hidden) close(); else done(); }
        else if (e.key === 'Enter' && !gallery.hidden && pick.key) { e.preventDefault(); put(); }
    });

    // ------------------------------------------------------------------ the gallery
    let cat = null;
    const pick = { key: null, kind: 'whole', size: 'l' };
    const close = () => { gallery.hidden = true; add.setAttribute('aria-expanded', 'false'); add.focus(); };
    let asked = 0;
    add.addEventListener('click', () => {
        if (!gallery.hidden) { close(); return; }
        gallery.hidden = false;
        add.setAttribute('aria-expanded', 'true');
        $('dk-list').innerHTML = '<p class="dk-wait">Looking…</p>';
        $('dk-detail').textContent = '';
        const n = ++asked;
        post({ t: 'desk-catalog?' });
        // the main window answers; while it is starting there is no one to
        setTimeout(() => { if (n === asked && !gallery.hidden && !cat) $('dk-list').innerHTML = '<p class="dk-wait">Cortex is starting: try again in a moment.</p>'; }, 2500);
    });
    gallery.addEventListener('click', (e) => { if (e.target === gallery) close(); });

    if (ch) ch.onmessage = (e) => {
        const m = e.data || {};
        if (m.t !== 'desk-catalog' || gallery.hidden || !Array.isArray(m.items)) return;
        cat = m;
        list();
        choose((m.items.find(i => i.key === pick.key) || m.items[0] || {}).key);
    };

    function list() {
        const box = $('dk-list');
        box.textContent = '';
        for (const g of cat.groups || []) {
            const items = cat.items.filter(i => i.group === g);
            if (!items.length) continue;
            const h = document.createElement('h3');
            h.textContent = g;
            box.appendChild(h);
            for (const i of items) {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'dk-item';
                b.setAttribute('role', 'option');
                b.dataset.key = i.key;
                b.innerHTML = `${icon(i.icon, 16)}<span>${esc(i.name)}</span>${i.on ? '<i class="dk-on" title="On the desktop"></i>' : ''}`;
                b.addEventListener('click', () => choose(i.key));
                box.appendChild(b);
            }
        }
    }

    function choose(key) {
        const i = cat && cat.items.find(x => x.key === key);
        if (!i) return;
        if (pick.key !== key) {
            pick.key = key;
            pick.kind = i.kinds[0];
            pick.size = i.size;
        }
        if (!i.sizes[pick.kind].includes(pick.size)) pick.size = i.sizes[pick.kind][Math.min(1, i.sizes[pick.kind].length - 1)];
        document.querySelectorAll('.dk-item').forEach(b => { const on = b.dataset.key === key; b.classList.toggle('is-picked', on); b.setAttribute('aria-selected', String(on)); });
        const kinds = i.kinds.length > 1 ? `
            <div class="dk-seg" role="radiogroup" aria-label="Compact or whole">
                ${i.kinds.map(k => `<button type="button" role="radio" aria-checked="${k === pick.kind}" class="${k === pick.kind ? 'is-on' : ''}" data-kind="${k}">${k === 'whole' ? 'Whole' : 'Compact'}</button>`).join('')}
            </div>` : `<p class="dk-note">${i.kinds[0] === 'compact' ? 'A card of Today: compact only.' : ''}</p>`;
        const sizes = i.sizes[pick.kind].map(s => {
            const [w, h] = cat.sizes[s];
            return `<button type="button" class="dk-size ${s === pick.size ? 'is-on' : ''}" data-size="${s}" aria-pressed="${s === pick.size}">
                <span class="dk-prev" style="width:${Math.round(w / 3)}px;height:${Math.round(h / 3)}px">${icon(i.icon, 16)}${pick.kind === 'compact' ? '<i></i><i></i>' : '<i></i><i></i><i></i>'}</span>
                <span>${esc(cat.sizeNames[s])}</span></button>`;
        }).join('');
        $('dk-detail').innerHTML = `
            <h2>${esc(i.name)}</h2>
            <p class="dk-desc">${esc(i.desc)}</p>
            ${kinds}
            <div class="dk-sizes" role="group" aria-label="Size">${sizes}</div>
            <div class="dk-foot">
                <span class="dk-note">${i.on ? 'It is on the desktop: it comes to this screen.' : 'Then size it as you like, on the grid.'}</span>
                <button type="button" class="dk-put" data-put>${i.on ? 'Move it here' : 'Add widget'}</button>
            </div>`;
        $('dk-detail').querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { pick.kind = b.dataset.kind; choose(key); }));
        $('dk-detail').querySelectorAll('[data-size]').forEach(b => b.addEventListener('click', () => { pick.size = b.dataset.size; choose(key); }));
        $('dk-detail').querySelector('[data-put]').addEventListener('click', put);
    }

    function put() {
        const [w, h] = cat.sizes[pick.size] || [360, 384];
        invoke('widget_add', { key: pick.key, screen: D.screen, w, h, compact: pick.kind === 'compact' }).then((i) => { took(i); cat = null; close(); }).catch(() => {});
    }

    if (window.CortexIcons) CortexIcons.fill();
})();
