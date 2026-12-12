// The moving background (js/modules/backdrop-engine.js, backdrop.js): the fields change into one
// another without a jump, the functions on the lattice, and what is saved. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';

// A canvas that counts instead of drawing
function fakeCanvas() {
    const seen = { clears: 0, strokes: 0 };
    const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'clearRect' ? () => { seen.clears++; } : k === 'stroke' ? () => { seen.strokes++; } : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
    return { width: 0, height: 0, getContext: () => ctx, seen };
}
function load() {
    class Path2D { moveTo() {} lineTo() {} rect() {} }
    const sb = cortexCore({ extra: { Path2D, performance } });
    sb.load('js/modules/backdrop-engine.js', 'js/modules/backdrop.js');
    return sb;
}
const cfgOf = (sb, over) => sb.run(`CortexBackdrop.normalize(${JSON.stringify(Object.assign({ on: true }, over))})`);
function engine(sb, over) {
    const canvas = fakeCanvas();
    const e = sb.run('CortexBackdropEngine').createEngine(canvas);
    e.configure(cfgOf(sb, over));
    e.size(1200, 800, 1);
    return { e, canvas };
}

test('the dipole is gone, and who had it finds the pendulum', () => {
    const sb = load();
    assert.ok(!sb.run('CortexBackdrop.FIELD_NAMES').includes('dipolo'));
    assert.equal(cfgOf(sb, { field: 'dipolo' }).field, 'pendolo');
    assert.equal(cfgOf(sb, {}).scene, 'field');
});

test('a new field grows inside the old one: no clearing, no particle thrown elsewhere', () => {
    const sb = load();
    const { e, canvas } = engine(sb, { field: 'sella', mouse: 'nessuno', life: 800, speed: 1 });
    for (let i = 0; i < 60; i++) e.step(1 / 45);
    const at = (x, y) => e.peek().at(x, y);
    const start = at(0.7, 0.4);
    assert.ok(Math.abs(start[0] - 0.7) < 1e-6 && Math.abs(start[1] + 0.4) < 1e-6);
    const clears = canvas.seen.clears;

    e.configure(cfgOf(sb, { field: 'spirale', mouse: 'nessuno', life: 800, speed: 1 }), null, 12);
    let before = Float32Array.from(e.peek().xs), prev = at(0.7, 0.4), thrown = 0, moved = 0, jump = 0;
    for (let i = 0; i < 45 * 12; i++) {
        e.step(1 / 45);
        const p = e.peek();
        p.xs.forEach((x, k) => { moved++; if (Math.abs(x - before[k]) > 0.2) thrown++; });
        before = Float32Array.from(p.xs);
        const v = at(0.7, 0.4);
        jump = Math.max(jump, Math.hypot(v[0] - prev[0], v[1] - prev[1]));
        prev = v;
        const sum = p.weights.reduce((a, w) => a + w[1], 0);
        assert.ok(Math.abs(sum - 1) < 1e-9, `weights ${sum}`);
    }
    e.step(1 / 45);
    assert.equal(canvas.seen.clears, clears);                   // nothing was wiped
    assert.ok(jump < 0.02, `the vector jumps by ${jump}`);      // 12 s from one to the other
    assert.ok(thrown / moved < 0.02, `${thrown} of ${moved}`);  // only the ones that left the screen or got old
    assert.deepEqual(Array.from(e.peek().weights, w => Array.from(w)), [['spirale', 1]]);
    const end = at(0.7, 0.4);
    assert.ok(Math.abs(end[0] - (-0.14 - 0.4)) < 1e-6);
});

test('a third field picked halfway starts from the blend on screen', () => {
    const sb = load();
    const { e } = engine(sb, { field: 'sella', mouse: 'nessuno' });
    e.configure(cfgOf(sb, { field: 'spirale', mouse: 'nessuno' }), null, 10);
    for (let i = 0; i < 225; i++) e.step(1 / 45);
    const half = e.peek().at(0.5, 0.5);
    e.configure(cfgOf(sb, { field: 'onde', mouse: 'nessuno' }), null, 10);
    const same = e.peek().at(0.5, 0.5);
    assert.deepEqual(Array.from(same), Array.from(half));
    for (let i = 0; i < 460; i++) e.step(1 / 45);
    assert.deepEqual(Array.from(e.peek().weights, w => w[0]), ['onde']);
});

test('every function on the lattice is finite and stays in its height', () => {
    const sb = load();
    const L = sb.run('CortexBackdropEngine.LATTICES'), gcd = sb.run('CortexBackdropEngine.gcd');
    assert.equal(gcd(12, -18), 6);
    assert.equal(gcd(0, 5), 5);
    Object.entries(L).forEach(([name, fn]) => {
        if (!fn.f) return;
        for (const t of [0, 1.7, 40]) for (let m = -45; m <= 45; m += 5) for (let n = -45; n <= 45; n += 3) {
            const z = fn.f(m, n, t, gcd(m, n));
            assert.ok(Number.isFinite(z) && Math.abs(z) <= 3, `${name}(${m},${n},${t}) = ${z}`);
        }
    });
});

test('from the field to the lattice: one leaves, the other comes in', () => {
    const sb = load();
    const { e } = engine(sb, { scene: 'field' });
    for (let i = 0; i < 90; i++) e.step(1 / 45);
    e.configure(cfgOf(sb, { scene: 'lattice' }), null, 0);
    e.step(1 / 45);
    assert.equal(e.peek().scene, 'field');                      // still fading
    for (let i = 0; i < 120; i++) e.step(1 / 45);
    assert.equal(e.peek().scene, 'lattice');
    assert.equal(e.peek().veil, 1);
});

test('your own formulas: maths only', () => {
    const sb = load();
    const check = (over) => sb.run('CortexBackdropEngine').check(cfgOf(sb, over));
    assert.equal(check({ field: 'personalizzato', fx: 'y', fy: '-x^3 + sin(t)' }), '');
    assert.match(check({ field: 'personalizzato', fx: 'alert(1)', fy: 'x' }), /unknown: alert/);
    assert.equal(check({ scene: 'lattice', latFn: 'custom', latF: 'cos(gcd(m,n) - t) / (1 + r)' }), '');
    assert.match(check({ scene: 'lattice', latFn: 'custom', latF: 'window' }), /unknown/);
    assert.match(check({ scene: 'lattice', latFn: 'custom', latF: 'm +' }), /./);
});
