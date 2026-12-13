// Where the cards and the panes go (src/js/core/cards.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/js/core/cards.js';
const C = globalThis.CortexCards;

const H = { a: 300, b: 200, c: 100, d: 150 };
const h = (c) => H[c.key];
const board = () => [{ key: 'a', x: 0, w: 7 }, { key: 'b', x: 7, w: 5 }, { key: 'c', x: 7, w: 5 }, { key: 'd', x: 0, w: 12 }];
const overlaps = (r) => {
    const all = Object.values(r);
    return all.some((p, i) => all.slice(i + 1).some(q => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h));
};

test('pack: every card sits as high as the ones above it let it', () => {
    const { rects, height } = C.pack(board(), h, { gap: 10 });
    assert.equal(rects.a.y, 0);
    assert.equal(rects.b.y, 0);
    assert.equal(rects.c.y, 210);
    assert.equal(rects.d.y, 320);          // under the lower of the two columns (b + c = 310)
    assert.equal(height, 470);
    assert.ok(!overlaps(rects));
});

test('pack: one column on the phone, in order', () => {
    const { rects } = C.pack(board(), h, { gap: 10, single: true });
    assert.deepEqual(['a', 'b', 'c', 'd'].map(k => rects[k].y), [0, 310, 520, 630]);
});

test('place: a card goes where you hold it, the others make room', () => {
    // c to the top of the left column
    const list = C.place(board(), 'c', { x: 0.3, y: 5 }, h, { gap: 10 });
    const { rects } = C.pack(list, h, { gap: 10 });
    assert.equal(rects.c.x, 0);
    assert.equal(rects.c.y, 0);
    assert.equal(rects.a.y, 110);
    assert.ok(!overlaps(rects));
    assert.deepEqual(list.map(c => c.key).sort(), ['a', 'b', 'c', 'd']);
});

test('place: held where it already is, nothing changes', () => {
    const list = C.place(board(), 'c', { x: 7.1, y: 212 }, h, { gap: 10 });
    assert.deepEqual(C.pack(list, h, { gap: 10 }).rects, C.pack(board(), h, { gap: 10 }).rects);
});

test('place: on the phone only the order changes', () => {
    const list = C.place(board(), 'd', { x: 0, y: 0 }, h, { gap: 10, single: true });
    assert.deepEqual(list.map(c => c.key), ['d', 'a', 'b', 'c']);
    assert.deepEqual(list.find(c => c.key === 'd'), { key: 'd', x: 0, w: 12 });
});

test('resize: the card next to it gives the room, down to its smallest width', () => {
    const { rects } = C.pack(board(), h, { gap: 10 });
    const wider = C.resize(board(), 'a', 'r', 8.2, rects);
    assert.deepEqual(wider.find(c => c.key === 'a'), { key: 'a', x: 0, w: 8 });
    assert.deepEqual(wider.find(c => c.key === 'b'), { key: 'b', x: 8, w: 4 });
    const edge = C.resize(board(), 'a', 'r', 10, rects);
    assert.equal(edge.find(c => c.key === 'a').w, 9);
    assert.equal(edge.find(c => c.key === 'b').w, 3);
    // all the way: it takes the whole row and the other one goes below, as wide as before
    const full = C.resize(board(), 'a', 'r', 12, rects);
    assert.equal(full.find(c => c.key === 'a').w, 12);
    assert.equal(full.find(c => c.key === 'b').w, 5);
    assert.ok(!overlaps(C.pack(full, h).rects));
    const left = C.resize(board(), 'b', 'l', 5, rects);
    assert.deepEqual(left.find(c => c.key === 'b'), { key: 'b', x: 5, w: 7 });
    assert.equal(left.find(c => c.key === 'a').w, 5);
});

const pane = (id) => ({ type: 'pane', id, module: `m_${id}` });
const tree = () => ({ type: 'split', id: 's1', dir: 'row', ratio: 0.5, children: [pane('a'), { type: 'split', id: 's2', dir: 'col', ratio: 0.5, children: [pane('b'), pane('c')] }] });

test('panes: they fill the page with the same gap between them', () => {
    const { panes, dividers } = C.rects(tree(), 1012, 612, 12);
    assert.deepEqual([panes.a.w, panes.a.h], [500, 612]);
    assert.deepEqual([panes.c.x, panes.c.y, panes.c.w, panes.c.h], [512, 312, 500, 300]);
    assert.equal(dividers.length, 2);
});

test('panes: every place keeps all of them, once', () => {
    const list = C.slots(tree(), 'a', 1012, 612);
    assert.ok(list.length > 6);
    list.forEach(s => {
        assert.deepEqual(C.leaves(s.tree).map(l => l.id).sort(), ['a', 'b', 'c']);
        assert.ok(!overlaps(s.panes));
    });
    assert.deepEqual(C.leaves(tree()).map(l => l.id), ['a', 'b', 'c']);
});

test('panes: the place under the pointer', () => {
    const list = C.slots(tree(), 'a', 1012, 612);
    const at = (x, y) => C.nearest(list, x, y, 1012, 612).slot;
    assert.deepEqual([at(250, 306).x, at(250, 306).w], [0, 500]);            // where it is
    const swap = at(762, 462);                                               // the middle of c: they change places
    assert.deepEqual([swap.x, swap.y], [512, 312]);
    const whole = at(1000, 300);                                             // the right edge: the whole side
    assert.ok(whole.x > 500 && whole.h === 612);
});

test('panes: the only one left has nowhere to go', () => {
    assert.equal(C.slots(pane('a'), 'a', 800, 600).length, 1);
    assert.equal(C.without(pane('a'), 'a'), null);
});
