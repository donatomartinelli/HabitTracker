// --- js/modules/notes-graph.js ---
// THE WEB OF THE NOTES, DRAWN.
//   notes_graph (#module-notes-graph)        all of it: pull, zoom, press a note to read what it is
//   CortexNotesGraph.around(canvas, n, go)   a small one: the note in the middle, what touches it around
//
// A line is a link that is written in a note. Tags can be shown as small dots that hold their notes
// together; a hollow dot is a note someone links to that is not written yet.

(function () {
    'use strict';

    const N = CortexNotes, KEEP = 'cortex_notes_graph', esc = (v) => escapeHtml(String(v ?? ''));
    const root = () => document.getElementById('module-notes-graph');
    const leaf = (f) => f.split(' / ').pop();
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

    const opt = Object.assign({ tags: false, ghosts: true, loose: true, folder: '' }, (() => { try { return JSON.parse(cortexStore.getItem(KEEP) || '{}'); } catch (e) { return {}; } })());
    const cam = { x: 0, y: 0, z: 1, fit: true };
    const spots = new Map();        // where each one was: the web does not jump when a note changes
    let nodes = [], edges = [], near = new Map(), heat = 0, raf = 0, hot = null, picked = null, seen = null, size = [0, 0], find = '';

    function colours() {
        const s = getComputedStyle(document.documentElement), v = (n, d) => s.getPropertyValue(n).trim() || d;
        return { main: v('--text-main', '#fff'), muted: v('--text-muted', '#bbb'), dim: v('--text-dim', '#888'), mark: v('--accent-gold', '#e3c069'), font: getComputedStyle(document.body).fontFamily };
    }

    // ---------------------------------------------------------------- what is in it

    function build() {
        const ix = N.index(notesContent), list = [], by = new Map(), lines = new Set(), pairs = [];
        const put = (id, o) => { if (!by.has(id)) { const n = Object.assign({ id, n: 0 }, o); by.set(id, n); list.push(n); } return by.get(id); };
        const join = (a, b) => { const k = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`; if (a === b || lines.has(k)) return; lines.add(k); pairs.push([a, b]); a.n++; b.n++; };
        const inside = ix.notes.filter(n => !opt.folder || n.folder === opt.folder || n.folder.startsWith(`${opt.folder} / `));
        inside.forEach(n => put(n.id, { kind: 'note', label: CortexNotesUi.titleOf(n), note: n }));
        inside.forEach(n => N.linked(ix, n).forEach(o => { const b = by.get(o.id); if (b) join(by.get(n.id), b); }));
        if (opt.ghosts) ix.ghosts.forEach((g, k) => g.from.forEach(n => { const a = by.get(n.id); if (a) join(a, put(`?${k}`, { kind: 'ghost', label: g.title, title: g.title })); }));
        if (opt.tags) inside.forEach(n => n.tags.forEach(t => join(by.get(n.id), put(`#${t}`, { kind: 'tag', label: `#${t}`, tag: t }))));
        const keep = opt.loose ? list : list.filter(n => n.n);
        // a new one starts next to what it is linked to
        keep.forEach((n, i) => {
            const was = spots.get(n.id), a = i * 2.39996, r = 16 * Math.sqrt(i + 1);
            Object.assign(n, was ? { x: was.x, y: was.y } : { x: Math.cos(a) * r, y: Math.sin(a) * r }, { vx: 0, vy: 0, r: n.kind === 'tag' ? 3 : Math.min(13, 4 + Math.sqrt(n.n) * 1.9) });
        });
        const fresh = keep.filter(n => !spots.has(n.id)).length, same = keep.length === nodes.length && !fresh && pairs.length === edges.length;
        nodes = keep; edges = pairs; near = new Map(keep.map(n => [n, new Set()]));
        pairs.forEach(([a, b]) => { if (near.has(a) && near.has(b)) { near.get(a).add(b); near.get(b).add(a); } });
        if (picked) picked = nodes.find(n => n.id === picked.id) || null;
        hot = null;
        if (!same) heat = Math.max(heat, spots.size && fresh < 5 ? 0.35 : 1);
    }

    // One step: they push each other away, the lines pull, everything leans to the middle
    function step() {
        const k = heat, far = 420 * 420, wide = Math.max(0.35, Math.min(1, size[1] / (size[0] || 1)));
        for (let i = 0; i < nodes.length; i++) {
            const a = nodes[i];
            for (let j = i + 1; j < nodes.length; j++) {
                const b = nodes[j];
                let dx = a.x - b.x, dy = a.y - b.y, d = dx * dx + dy * dy;
                if (d > far) continue;
                if (d < 1) { dx = (i % 3) - 1 || 0.5; dy = (j % 3) - 1 || 0.5; d = 1; }
                const f = Math.min(7, 2100 / d) * k / Math.sqrt(d);
                a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
            }
            // wider than tall when the room is
            const pull = a.n ? 0.01 : 0.014;
            a.vx -= a.x * pull * wide * k; a.vy -= a.y * pull * k;
        }
        edges.forEach(([a, b]) => {
            const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1, want = 62 + a.r + b.r, f = (d - want) / d * 0.08 * k;
            const wa = 1 / Math.max(1, Math.sqrt(a.n)), wb = 1 / Math.max(1, Math.sqrt(b.n));
            a.vx += dx * f * wa; a.vy += dy * f * wa; b.vx -= dx * f * wb; b.vy -= dy * f * wb;
        });
        nodes.forEach(n => { if (n === held) { n.vx = n.vy = 0; } else { n.x += n.vx; n.y += n.vy; n.vx *= 0.78; n.vy *= 0.78; } spots.set(n.id, { x: n.x, y: n.y }); });
        heat = held ? Math.max(heat, 0.25) : heat * 0.982;
    }

    // ---------------------------------------------------------------- drawing

    function fit() {
        if (!nodes.length) return;
        const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const [w, h] = size, z = Math.min(1.7, Math.max(0.2, Math.min((w - 90) / Math.max(60, x1 - x0), (h - 110) / Math.max(60, y1 - y0))));
        cam.z = z; cam.x = -(x0 + x1) / 2; cam.y = -(y0 + y1) / 2;
    }
    const toScreen = (n) => [(n.x + cam.x) * cam.z + size[0] / 2, (n.y + cam.y) * cam.z + size[1] / 2];
    const toWorld = (x, y) => [(x - size[0] / 2) / cam.z - cam.x, (y - size[1] / 2) / cam.z - cam.y];

    function dot(g, c, n, x, y, r, on) {
        g.beginPath(); g.arc(x, y, r, 0, 7);
        if (n.kind === 'ghost') { g.strokeStyle = on ? c.main : c.dim; g.lineWidth = 1.2; g.setLineDash([2.5, 2.5]); g.stroke(); g.setLineDash([]); }
        else { g.fillStyle = n.kind === 'tag' ? c.mark : on ? c.main : c.muted; g.fill(); }
    }
    function paint(canvas) {
        const g = canvas.getContext('2d'), dpr = window.devicePixelRatio || 1, c = colours(), [w, h] = size;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        const focus = hot || picked, with_ = focus ? near.get(focus) || new Set() : null, q = N.fold(find);
        const lit = (n) => (q ? N.fold(n.label).includes(q) || (n.note && n.note.tags.some(t => t.includes(q.replace('#', '')))) : !focus || n === focus || with_.has(n));
        g.lineWidth = 1;
        edges.forEach(([a, b]) => {
            if (!near.has(a) || !near.has(b)) return;
            const on = focus && (a === focus || b === focus), [x1, y1] = toScreen(a), [x2, y2] = toScreen(b);
            g.globalAlpha = on ? 0.85 : focus || q ? 0.08 : 0.28;
            g.strokeStyle = on ? c.main : c.muted;
            g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
        });
        nodes.forEach(n => { const [x, y] = toScreen(n); if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return; g.globalAlpha = lit(n) ? 1 : 0.18; dot(g, c, n, x, y, Math.max(2, n.r * Math.sqrt(cam.z)), n === focus); });
        // names: those that matter first, and none over another
        const dots = nodes.map(n => { const [x, y] = toScreen(n), r = n.r * Math.sqrt(cam.z); return [n, [x - r, y - r, x + r, y + r]]; }), boxes = [], room = cam.z > 1.25 ? 999 : cam.z > 0.7 ? 60 : 24;
        g.textAlign = 'center'; g.textBaseline = 'top';
        [...nodes].sort((a, b) => (b === focus) - (a === focus) || (with_ ? with_.has(b) - with_.has(a) : 0) || b.n - a.n).slice(0, Math.max(room, with_ ? with_.size + 1 : 0)).forEach(n => {
            if (!lit(n) && (focus || q)) return;
            const [sx, y] = toScreen(n), px = n === focus ? 13 : 11.5, text = n.label.length > 30 ? `${n.label.slice(0, 28)}…` : n.label;
            g.font = `${n === focus ? 600 : 400} ${px}px ${c.font}`;
            const tw = g.measureText(text).width, x = sx > 0 && sx < w ? Math.max(tw / 2 + 5, Math.min(w - tw / 2 - 5, sx)) : sx, over = (b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1], top = y + Math.max(2, n.r * Math.sqrt(cam.z)) + 4, box = [x - tw / 2 - 3, top - 1, x + tw / 2 + 3, top + px + 3];
            if (n !== focus && (boxes.some(over) || dots.some(([o, b]) => o !== n && lit(o) && over(b)))) return;
            boxes.push(box);
            g.globalAlpha = n === focus || (with_ && with_.has(n)) ? 1 : 0.82;
            g.fillStyle = n === focus ? c.main : c.muted;
            g.fillText(text, x, top);
        });
        g.globalAlpha = 1;
    }
    function frame() {
        raf = 0;
        const r = root(), canvas = r && r.querySelector('canvas');
        if (!canvas || !r.offsetParent) return;
        if (heat > 0.02) { step(); if (cam.fit) fit(); }
        paint(canvas);
        if (heat > 0.02 || held) wake();
    }
    const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

    // ---------------------------------------------------------------- hands on it

    let held = null;
    function hands(canvas) {
        const down = new Map();
        let from = null, moved = false, apart = 0;
        const at = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
        const under = (x, y, slack) => { let best = null, dist = 1e9; nodes.forEach(n => { const [a, b] = toScreen(n), d = Math.hypot(a - x, b - y); if (d < n.r * Math.sqrt(cam.z) + slack && d < dist) { best = n; dist = d; } }); return best; };
        const zoom = (x, y, k) => { const [wx, wy] = toWorld(x, y); cam.z = Math.max(0.15, Math.min(4, cam.z * k)); cam.x = (x - size[0] / 2) / cam.z - wx; cam.y = (y - size[1] / 2) / cam.z - wy; cam.fit = false; wake(); };
        canvas.addEventListener('pointerdown', (e) => {
            canvas.setPointerCapture(e.pointerId);
            down.set(e.pointerId, at(e));
            if (down.size === 2) { const [a, b] = [...down.values()]; apart = Math.hypot(a[0] - b[0], a[1] - b[1]); held = null; moved = true; return; }
            from = at(e); moved = false;
            held = under(...from, e.pointerType === 'mouse' ? 6 : 16);
        });
        canvas.addEventListener('pointermove', (e) => {
            const p = at(e), was = down.get(e.pointerId);
            if (!was) { const n = under(...p, 6); if (n !== hot) { hot = n; canvas.style.cursor = n ? 'pointer' : 'grab'; wake(); } return; }
            down.set(e.pointerId, p);
            if (down.size === 2) { const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (apart) zoom((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / apart); apart = d; return; }
            if (!moved && Math.hypot(p[0] - from[0], p[1] - from[1]) < 5) return;
            moved = true;
            cam.fit = false;
            if (held) { [held.x, held.y] = toWorld(...p); heat = Math.max(heat, 0.25); } else { cam.x += (p[0] - was[0]) / cam.z; cam.y += (p[1] - was[1]) / cam.z; }
            wake();
        });
        const up = (e) => {
            const n = held, click = !moved && down.size === 1 && e.type === 'pointerup';
            down.delete(e.pointerId); apart = 0; held = null;
            if (click) { pick(n); }
            wake();
        };
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', up);
        canvas.addEventListener('pointerleave', () => { if (!down.size && hot) { hot = null; wake(); } });
        canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(...at(e), Math.exp(-e.deltaY * 0.0014)); }, { passive: false });
        canvas.addEventListener('dblclick', (e) => { const n = under(...at(e), 8); if (n && n.note) openNote(n.note.id); else { cam.fit = true; fit(); wake(); } });
    }

    // The note you pressed: what it is, and the way in
    function pick(n) {
        picked = n || null;
        const card = root().querySelector('.ng-card');
        card.hidden = !n;
        if (n) {
            const links = near.get(n).size;
            card.innerHTML = n.kind === 'note' ? `<b>${esc(n.label)}</b><span class="dim">${esc(n.note.folder)} · ${links} link${links === 1 ? '' : 's'}</span><p>${esc(CortexNotesUi.snippet(n.note))}</p><button type="button" class="btn btn-sm" data-open>Open</button>`
                : n.kind === 'tag' ? `<b>${esc(n.label)}</b><span class="dim">${links} note${links === 1 ? '' : 's'}</span><button type="button" class="btn btn-sm" data-open>See them</button>`
                    : `<b>${esc(n.label)}</b><span class="dim">Not written yet, ${links} note${links === 1 ? '' : 's'} link${links === 1 ? 's' : ''} to it</span><button type="button" class="btn btn-sm" data-open>Write it</button>`;
            card.querySelector('[data-open]').onclick = () => {
                if (n.kind === 'note') { openNote(n.note.id); return; }
                CortexNotesUi.show();
                if (n.kind === 'tag') CortexNotesUi.view(`t:${n.tag}`); else CortexNotesUi.fresh({ title: n.title });
            };
        }
        wake();
    }

    window.renderNotesAtomGraph = function () {
        const r = root();
        if (!r || !r.offsetParent) return;
        if (opt.folder && !noteCategories.includes(opt.folder)) opt.folder = '';
        if (!r.querySelector('.ng')) {
            r.innerHTML = `<div class="ng"><canvas aria-label="Your notes and the links between them"></canvas>
                <div class="ng-bar"></div><div class="ng-card" hidden></div><p class="ng-none" hidden></p></div>`;
            hands(r.querySelector('canvas'));
            if (seen) seen.disconnect();
            seen = new ResizeObserver(() => requestAnimationFrame(measure));
            seen.observe(r.querySelector('.ng'));
        }
        const bar = r.querySelector('.ng-bar'), toggle = (k, label, title) => `<button type="button" data-opt="${k}" aria-pressed="${opt[k]}" title="${title}">${label}</button>`;
        if (!bar.contains(document.activeElement)) {
            bar.innerHTML = `<select class="form-control form-control-sm" aria-label="Folder"><option value="">All folders</option>${noteCategories.map(f => `<option value="${esc(f)}" ${f === opt.folder ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
                <input type="search" class="form-control form-control-sm" placeholder="Find" aria-label="Find in the graph" value="${esc(find)}">
                <span class="ng-opts">${toggle('tags', 'Tags', 'Show the tags and the notes they hold together')}${toggle('ghosts', 'Not written', 'Notes someone links to that do not exist yet')}${toggle('loose', 'Loose', 'Notes with no link')}</span>`;
            bar.querySelector('select').onchange = (e) => { opt.folder = e.target.value; e.target.blur(); change(); };
            bar.querySelector('input').oninput = (e) => { find = e.target.value; wake(); };
            bar.querySelectorAll('[data-opt]').forEach(b => { b.onclick = () => { opt[b.dataset.opt] = !opt[b.dataset.opt]; b.blur(); change(); }; });
        }
        build();
        const none = r.querySelector('.ng-none');
        none.hidden = edges.length > 0;
        none.textContent = nodes.length ? 'No links yet. Write [[the title of another note]] in a note and a line appears here.' : 'No notes here yet.';
        if (!picked) r.querySelector('.ng-card').hidden = true;
        measure();
        // it is already settled when it appears, then it only breathes a little
        if (heat === 1) { for (let i = 0; i < (nodes.length > 400 ? 60 : 160) && heat > 0.05; i++) step(); if (reduced()) heat = 0; fit(); wake(); }
    };
    function change() { cortexStore.setItem(KEEP, JSON.stringify(opt)); picked = null; cam.fit = true; renderNotesAtomGraph(); heat = Math.max(heat, 0.5); wake(); }
    function measure() {
        const r = root(), canvas = r && r.querySelector('.ng canvas');
        if (!canvas || !r.offsetParent) return;
        const b = canvas.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
        if (b.width < 20 || b.height < 20) return;
        if (Math.abs(size[0] - b.width) > 1 || Math.abs(size[1] - b.height) > 1 || canvas.width !== Math.round(b.width * dpr)) {
            size = [b.width, b.height];
            canvas.width = Math.round(b.width * dpr); canvas.height = Math.round(b.height * dpr);
            if (cam.fit) fit();
        }
        wake();
    }

    // ---------------------------------------------------------------- the small one, beside a note

    function around(canvas, n, go) {
        const ix = N.index(notesContent), out = N.linked(ix, n), to = N.backlinks(ix, n), ring = [...new Set([...out, ...to])].slice(0, 12), w = canvas.clientWidth || 220, h = canvas.clientHeight || 170, dpr = window.devicePixelRatio || 1;
        canvas.width = w * dpr; canvas.height = h * dpr;
        const spot = new Map([[n, [w / 2, h / 2 - 6]]]);
        ring.forEach((o, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / ring.length + (ring.length === 2 ? Math.PI / 2 : 0); spot.set(o, [w / 2 + Math.cos(a) * (w / 2 - 44), h / 2 - 6 + Math.sin(a) * (h / 2 - 26)]); });
        let on = null;
        const draw = () => {
            const g = canvas.getContext('2d'), c = colours();
            g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
            const line = (a, b, alpha) => { g.globalAlpha = alpha; g.strokeStyle = c.muted; g.beginPath(); g.moveTo(...spot.get(a)); g.lineTo(...spot.get(b)); g.stroke(); };
            ring.forEach((o, i) => { ring.slice(i + 1).forEach(p => { if (N.linked(ix, o).includes(p) || N.linked(ix, p).includes(o)) line(o, p, 0.15); }); line(n, o, on === o ? 0.9 : 0.4); });
            g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'top'; g.font = `11px ${c.font}`;
            spot.forEach(([x, y], o) => {
                g.beginPath(); g.arc(x, y, o === n ? 6 : 4, 0, 7); g.fillStyle = o === n || on === o ? c.main : c.muted; g.fill();
                if (o === n || (ring.length > 8 && on !== o)) return;
                const t = CortexNotesUi.titleOf(o), s = t.length > 15 ? `${t.slice(0, 14)}…` : t, half = g.measureText(s).width / 2;
                g.fillText(s, Math.max(half + 2, Math.min(w - half - 2, x)), y + 7);
            });
        };
        const hit = (e) => { const b = canvas.getBoundingClientRect(); let best = null, d = 26; ring.forEach(o => { const [x, y] = spot.get(o), k = Math.hypot(x - e.clientX + b.left, y + 4 - e.clientY + b.top); if (k < d) { d = k; best = o; } }); return best; };
        canvas.onpointermove = (e) => { const o = hit(e); if (o !== on) { on = o; canvas.style.cursor = o ? 'pointer' : ''; draw(); } };
        canvas.onpointerleave = () => { on = null; draw(); };
        canvas.onclick = (e) => { const o = hit(e); if (o) go(o.id); };
        draw();
    }

    window.CortexNotesGraph = { around };
})();
