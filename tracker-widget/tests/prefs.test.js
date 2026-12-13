// What you choose (js/core/prefs.js): the cards of Today never show twice, old looks fall back.
// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSandbox } from './helpers/sandbox.js';

function prefs(saved = {}, device = {}) {
    const sb = makeSandbox({ store: { cortex_prefs: JSON.stringify(saved), cortex_prefs_device: JSON.stringify(device) } });
    sb.ctx.document.documentElement = { dataset: {}, style: { setProperty() {} }, toggleAttribute() {} };
    sb.load('js/core/prefs.js');
    return (key) => JSON.parse(JSON.stringify(sb.ctx.getPref(key) ?? null));
}
const DEFAULT = prefs()('todayCards');
const keysOf = (list) => list.map(c => c.key);

test('a list where every card is there twice shows each one once', () => {
    const twice = [
        ...keysOf(DEFAULT).map(key => ({ key, on: true })),
        ...keysOf(DEFAULT).map((key, i) => ({ key, on: true, col: i % 2 ? 'main' : 'side' })),
        { key: 'now', on: true }
    ];
    const list = prefs({ todayCards: twice })('todayCards');
    assert.equal(new Set(keysOf(list)).size, list.length);
    assert.deepEqual(keysOf(list).sort(), keysOf(DEFAULT).sort());
});

test('the two columns of before become places on the board', () => {
    const list = prefs({ todayCards: [{ key: 'now', on: true }, { key: 'tasks', on: true, col: 'side' }, { key: 'study', on: false, col: 'main' }] })('todayCards');
    const by = Object.fromEntries(list.map(c => [c.key, c]));
    assert.deepEqual([by.tasks.x, by.tasks.w], [7, 5]);
    assert.deepEqual([by.study.x, by.study.w, by.study.on], [0, 7, false]);
    assert.deepEqual(keysOf(list).sort(), keysOf(DEFAULT).sort());
});

test('a view of another section stays on the board, what is not a card does not', () => {
    const list = prefs({ todayCards: [{ key: 'mod:review', on: true, x: 20, w: 40, h: 9 }, { key: 'nonsense', on: true }, null] })('todayCards');
    const view = list.find(c => c.key === 'mod:review');
    assert.ok(view.w <= 12 && view.x + view.w <= 12 && view.h >= 120);
    assert.ok(!list.some(c => c.key === 'nonsense'));
});

test('the looks that are gone fall back to Terminal and leave nothing behind', () => {
    ['amber', 'phosphor', 'ice', 'graphite'].forEach(theme => assert.equal(prefs({}, { theme })('theme'), 'terminal', theme));
    assert.equal(prefs({}, { theme: 'glass' })('theme'), 'glass');
    const get = prefs({}, { accent: '#ff0000', nav: 'rail', focusAnim: 'waves' });
    ['accent', 'nav', 'focusAnim'].forEach(k => assert.equal(get(k), null, k));
});
