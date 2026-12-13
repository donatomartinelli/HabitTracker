// --- js/core/cards.js ---
// WHERE THE CARDS GO: only arithmetic, no page (tested in tests/cards.test.js).
// js/core/arrange.js moves things with these answers, js/modules/today.js draws Overview with pack().
//
//   Overview is a board of 12 columns. A card has a first column (x), a width in columns (w) and is as
//   tall as what it holds; every card sits as high as the ones above it let it. Dragging asks place()
//   for the new order, the edges ask resize().
//   The other pages fill the window with panes: a tree of splits, as saved since the first version.
//   Dragging a pane asks slots() for every place it could take, and nearest() for the one under it.

(function (root) {
    'use strict';

    const COLS = 12, MIN_W = 3;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    // ------------------------------------------------------------------
    // The board
    // ------------------------------------------------------------------
    const across = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w;
    const beside = (a, b) => a.y < b.y + b.h && b.y < a.y + a.h;

    // cards: [{ key, x, w }] in order; heightOf(card) in pixels. One column when `single`
    function pack(cards, heightOf, { gap = 12, single = false } = {}) {
        const rects = {}, done = [];
        let height = 0;
        cards.forEach(c => {
            const r = single ? { key: c.key, x: 0, w: COLS } : { key: c.key, x: c.x, w: c.w };
            r.h = heightOf(c);
            r.y = done.reduce((y, d) => (across(r, d) ? Math.max(y, d.y + d.h + gap) : y), 0);
            done.push(r);
            rects[c.key] = r;
            height = Math.max(height, r.y + r.h);
        });
        return { rects, height };
    }

    // The order your eye follows: from the top down, left before right
    function inOrder(cards, rects) {
        return cards.slice().sort((a, b) => rects[a.key].y - rects[b.key].y || rects[a.key].x - rects[b.key].x);
    }

    // The column a card of that width goes to: the edges of the page and of the other cards pull it
    function column(want, w, others) {
        const top = COLS - w;
        const pulls = [0, top];
        others.forEach(o => pulls.push(o.x, o.x + o.w, o.x - w, o.x + o.w - w));
        const near = pulls.filter(x => x >= 0 && x <= top).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
        return Math.abs(near - want) <= 1.25 ? near : clamp(Math.round(want), 0, top);
    }

    // A card held at want = { x: columns (with decimals), y: pixels }: the new list of cards
    function place(cards, key, want, heightOf, { gap = 12, single = false } = {}) {
        const me = cards.find(c => c.key === key);
        if (!me) return cards;
        const others = cards.filter(c => c !== me);
        const moved = Object.assign({}, me, single ? {} : { x: column(want.x, me.w, others) });
        let best = null;
        for (let i = 0; i <= others.length; i++) {
            const list = [...others.slice(0, i), moved, ...others.slice(i)];
            const p = pack(list, heightOf, { gap, single });
            const off = Math.abs(p.rects[key].y - want.y);
            if (!best || off < best.off - 0.5) best = { off, list, rects: p.rects };
        }
        return single ? best.list : inOrder(best.list, best.rects);
    }

    // Pulling the right ('r') or left ('l') edge of a card to a column. The card that touches that edge
    // gives or takes the room, down to its smallest width; pull further and it goes below.
    function resize(cards, key, edge, to, rects) {
        const me = cards.find(c => c.key === key);
        if (!me) return cards;
        const end = me.x + me.w, mine = rects[key];
        const right = edge === 'r';
        const touching = cards.filter(c => c !== me && rects[c.key] && beside(rects[c.key], mine) && (right ? c.x === end : c.x + c.w === me.x));
        let at = right ? clamp(Math.round(to), me.x + MIN_W, COLS) : clamp(Math.round(to), 0, end - MIN_W);
        const limit = right ? Math.min(...touching.map(c => c.x + c.w - MIN_W)) : Math.max(...touching.map(c => c.x + MIN_W));
        const over = touching.length && (right ? at > limit : at < limit);
        if (over && Math.abs(to - limit) < 1.6) at = limit;
        const share = touching.length > 0 && (right ? at <= limit : at >= limit);
        return cards.map(c => {
            if (c === me) return Object.assign({}, c, right ? { w: at - me.x } : { x: at, w: end - at });
            if (!share || !touching.includes(c)) return c;
            return Object.assign({}, c, right ? { x: at, w: c.x + c.w - at } : { w: at - c.x });
        });
    }

    // ------------------------------------------------------------------
    // The panes: { type: 'pane', id, module } | { type: 'split', id, dir: 'row'|'col', ratio, children }
    // ------------------------------------------------------------------
    const copy = (node) => (node ? JSON.parse(JSON.stringify(node)) : null);
    const leaves = (node) => (!node ? [] : node.type === 'pane' ? [node] : (node.children || []).flatMap(leaves));
    const find = (node, id) => leaves(node).find(l => l.id === id) || null;

    function without(node, id) {
        if (!node) return null;
        if (node.type === 'pane') return node.id === id ? null : copy(node);
        const [a, b] = node.children.map(c => without(c, id));
        if (!a || !b) return a || b;
        return Object.assign({}, node, { children: [a, b] });
    }
    let made = 0;
    const split = (dir, a, b) => ({ type: 'split', id: `split_${Date.now().toString(36)}${(made++).toString(36)}`, dir, ratio: 0.5, children: [a, b] });
    // `pane` next to the node `id`, on that side
    function nextTo(node, id, side, pane) {
        if (node.id === id) {
            const dir = side === 'left' || side === 'right' ? 'row' : 'col';
            return side === 'left' || side === 'top' ? split(dir, copy(pane), copy(node)) : split(dir, copy(node), copy(pane));
        }
        if (node.type === 'pane') return copy(node);
        return Object.assign({}, node, { children: node.children.map(c => nextTo(c, id, side, pane)) });
    }
    function swapped(node, a, b) {
        const A = find(node, a), B = find(node, b);
        const go = (n) => (n.type === 'pane' ? copy(n.id === a ? B : n.id === b ? A : n) : Object.assign({}, n, { children: n.children.map(go) }));
        return go(node);
    }

    // Every pane and every divider in pixels
    function rects(tree, W, H, gap = 12) {
        const panes = {}, dividers = [];
        const walk = (node, x, y, w, h) => {
            if (!node) return;
            if (node.type === 'pane') { panes[node.id] = { id: node.id, module: node.module, x, y, w, h }; return; }
            const ratio = clamp(Number(node.ratio) || 0.5, 0.12, 0.88), row = (node.dir || 'row') === 'row';
            const room = (row ? w : h) - gap, first = Math.round(room * ratio);
            const [a, b] = node.children;
            if (row) {
                walk(a, x, y, first, h); walk(b, x + first + gap, y, room - first, h);
                dividers.push({ id: node.id, dir: 'row', x: x + first, y, w: gap, h, from: x, room });
            } else {
                walk(a, x, y, w, first); walk(b, x, y + first + gap, w, room - first);
                dividers.push({ id: node.id, dir: 'col', x, y: y + first, w, h: gap, from: y, room });
            }
        };
        walk(tree, 0, 0, W, H);
        return { panes, dividers };
    }

    // Every place the pane could take: where it is, next to each other pane, in place of one, along a whole side
    function slots(tree, id, W, H, { gap = 12, minOf = () => ({ w: 200, h: 140 }) } = {}) {
        const me = find(tree, id), base = without(tree, id);
        const out = [{ tree: copy(tree), stay: true }];
        if (me && base) {
            const sides = ['left', 'right', 'top', 'bottom'];
            leaves(base).forEach(l => sides.forEach(side => out.push({ tree: nextTo(base, l.id, side, me) })));
            leaves(tree).filter(l => l.id !== id).forEach(l => out.push({ tree: swapped(tree, id, l.id) }));
            if (base.type === 'split') sides.forEach(side => out.push({ tree: nextTo(base, base.id, side, me), whole: side }));
        }
        const seen = new Set();
        return out.map(s => {
            const r = rects(s.tree, W, H, gap).panes;
            const all = Object.values(r);
            return Object.assign(s, {
                slot: r[id], panes: r,
                shape: all.map(p => [p.id, Math.round(p.x), Math.round(p.y), Math.round(p.w), Math.round(p.h)].join()).sort().join('|'),
                fits: all.every(p => { const m = minOf(p.module); return p.w >= m.w && p.h >= m.h; })
            });
        }).filter(s => s.slot && !seen.has(s.shape) && seen.add(s.shape));
    }
    // The one under the pointer. The place it has now holds on a little, so it never flickers between two
    function nearest(list, px, py, W, H, current = null) {
        const edge = { left: px / W, right: 1 - px / W, top: py / H, bottom: 1 - py / H };
        let best = null;
        list.forEach(s => {
            let score = Math.hypot(px - (s.slot.x + s.slot.w / 2), py - (s.slot.y + s.slot.h / 2));
            if (s.whole) { if (edge[s.whole] > 0.07) return; score = 0; }
            if (!s.fits) score += 400;
            if (current && s.shape === current.shape) score -= 28;
            if (!best || score < best.score) best = { score, s };
        });
        return best ? best.s : null;
    }

    root.CortexCards = { COLS, MIN_W, pack, inOrder, column, place, resize, leaves, find, without, nextTo, swapped, rects, slots, nearest, copy };
})(typeof window !== 'undefined' ? window : globalThis);
