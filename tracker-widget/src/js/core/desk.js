// --- js/core/desk.js ---
// EDIT MODE, over one screen (desk.html; src-tauri/src/widgets.rs: desk_edit). The widgets and the dock of
// the desktop are in front of this page: you move and size the widgets themselves, and Windows snaps them
// to the grid drawn here. There is no bar: the dock is it (js/core/widgets.js: Add, the next screen, Done),
// so nothing covers the dock on any edge. This page has the places the dock can go (on every screen: a
// place on another screen makes that one the primary screen) and, on the primary screen, the gallery the
// dock's Add opens: a view of Cortex, its size, compact or whole, Add. What can be added comes from the
// main window, on the channel of the widgets.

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
    const gallery = $('dk-gallery');

    document.documentElement.style.setProperty('--g', `${Number(D.grid) || 24}px`);
    let info = null;
    const primary = () => Boolean(info && info.primary === D.screen);

    // ------------------------------------------------------------------ the places of the dock
    // A dashed place on each edge the dock can go to: not the taskbar's, not the one it is on. On a screen
    // that is not the primary one, the dock goes there and that screen becomes the primary one.
    function paint() {
        if (!info) return;
        const me = (info.screens || []).find(s => s.id === D.screen);
        const box = $('dk-slots');
        box.textContent = '';
        // the gallery keeps clear of the dock
        if (primary()) document.documentElement.dataset.dock = info.dock; else delete document.documentElement.dataset.dock;
        if (!me) return;
        for (const edge of ['left', 'right', 'top', 'bottom']) {
            if (edge === me.bar || (primary() && edge === info.dock)) continue;
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `dk-slot is-${edge}`;
            b.textContent = 'Dock here';
            b.addEventListener('click', () => {
                const go = primary() ? Promise.resolve() : invoke('desk_primary', { screen: D.screen });
                go.then(() => invoke('desk_dock', { edge })).then(took).catch(() => {});
            });
            box.appendChild(b);
        }
    }

    function took(i) { if (i) { info = i; paint(); } }
    const load = () => invoke('desk_info').then(took).catch(() => {});
    load();
    setInterval(load, 3000);
    if (T && T.event) T.event.listen('desk-changed', load).catch(() => {});

    const done = () => invoke('desk_edit', { on: false }).catch(() => {});
    // Esc: the gallery first, then edit mode. Here, or from the dock (where the keyboard usually is)
    const escape = () => { if (!gallery.hidden) close(); else done(); };
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); escape(); }
        else if (e.key === 'Enter' && !gallery.hidden && pick.key) { e.preventDefault(); put(); }
    });

    // ------------------------------------------------------------------ the gallery
    let cat = null;
    const pick = { key: null, kind: 'whole', size: 'l' };
    const close = () => { gallery.hidden = true; document.body.classList.remove('is-gallery'); };
    let asked = 0;
    // the dock's Add: the gallery opens on the primary screen (pressed again, it closes)
    function openGallery() {
        if (!gallery.hidden) { close(); return; }
        gallery.hidden = false;
        document.body.classList.add('is-gallery');
        $('dk-list').innerHTML = '<p class="dk-wait">Looking…</p>';
        $('dk-detail').textContent = '';
        const n = ++asked;
        post({ t: 'desk-catalog?' });
        // the main window answers; while it is starting there is no one to
        setTimeout(() => { if (n === asked && !gallery.hidden && !cat) $('dk-list').innerHTML = '<p class="dk-wait">Cortex is starting: try again in a moment.</p>'; }, 2500);
    }
    gallery.addEventListener('click', (e) => { if (e.target === gallery) close(); });

    if (ch) ch.onmessage = (e) => {
        const m = e.data || {};
        // from the dock: only the primary screen answers, so one gallery opens and Esc acts once
        if (m.t === 'desk-gallery') { if (primary()) openGallery(); return; }
        if (m.t === 'desk-esc') { if (primary()) escape(); return; }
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
