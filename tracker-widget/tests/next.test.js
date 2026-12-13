// What to do now (src/js/modules/next.js): the sentence at the top of Today and the gaps of the day.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../src/js/modules/next.js', import.meta.url), 'utf8'), ctx);
const N = ctx.window.CortexNext;
const plain = (v) => JSON.parse(JSON.stringify(v));

const at = (h, m = 0) => h * 60 + m;
const lab = { start: at(15, 30), end: at(16, 30), title: 'Lab group' };
const gym = { start: at(18, 30), end: at(19, 45), title: 'Gym' };
const todo = [
    { id: 'ana', title: 'Real Analysis', left: 90, exam: 'Real Analysis', examDays: 49 },
    { id: 'alg', title: 'Linear Algebra · theory', left: 120, exam: 'Linear Algebra', examDays: 28 },
    { id: 'spa', title: 'Spanish', left: 15 }
];

test('free before something: how long, and the subject with the closest exam', () => {
    const s = N.look({ blocks: [gym, lab], now: at(14, 20), dayEnd: 1440, todo });
    assert.equal(s.kind, 'free');
    assert.equal(s.title, '70 minutes free before Lab group');
    assert.equal(s.line, 'Linear Algebra fits. The exam is in 28 days.');
    assert.deepEqual(plain(s.options.map(o => [o.id, o.minutes])), [['alg', 60], ['ana', 60], ['spa', 15]]);
});

test('in the middle of something: until when, and what comes after', () => {
    const s = N.look({ blocks: [lab, gym], now: at(15, 45), dayEnd: 1440, todo });
    assert.equal(s.title, 'Lab group, until 16:30');
    assert.equal(s.line, 'Then 2 hours free before Gym.');
    const back = N.look({ blocks: [lab, { start: at(16, 30), end: at(17), title: 'Tea' }], now: at(16), dayEnd: 1440, todo });
    assert.equal(back.line, 'Then Tea at 16:30.');
});

test('a few minutes before something: no proposal, just when it starts', () => {
    const s = N.look({ blocks: [lab], now: at(15, 22), dayEnd: 1440, todo });
    assert.equal(s.kind, 'soon');
    assert.equal(s.title, 'Lab group in 8 minutes');
    assert.equal(s.options.length, 0);
});

test('nothing else at a set time, everything done, the day is over', () => {
    assert.equal(N.look({ blocks: [lab], now: at(17), dayEnd: 1440, todo }).title, 'Nothing else at a set time today');
    assert.equal(N.look({ blocks: [lab], now: at(17), dayEnd: 1440, todo: [] }).title, 'The rest of the day is yours');
    const over = N.look({ blocks: [], now: at(23, 55), dayEnd: 1440, todo });
    assert.equal(over.kind, 'over');
    assert.equal(over.line, '3 things left for another day.');
});

test('the gaps from now on, around what overlaps', () => {
    const g = N.gaps([lab, { start: at(16), end: at(17), title: 'Call' }, gym], at(14, 20), at(23), 30);
    assert.deepEqual(plain(g.map(x => [N.hhmm(x.start), N.hhmm(x.end)])), [['14:20', '15:30'], ['17:00', '18:30'], ['19:45', '23:00']]);
    assert.equal(N.gaps([], at(22, 50), at(23), 30).length, 0);
});

test('what fits: never longer than the gap nor than what is left', () => {
    assert.deepEqual(plain(N.fits(40, todo).map(o => o.minutes)), [30, 30, 15]);
    assert.equal(N.fits(10, todo).length, 0);
    assert.deepEqual(plain(N.fits(60, [{ id: 'x', title: 'X', left: 10 }]).map(o => o.minutes)), [10]);
});

test('lengths in words', () => {
    assert.equal(N.words(1), '1 minute');
    assert.equal(N.words(70), '70 minutes');
    assert.equal(N.words(120), '2 hours');
    assert.equal(N.words(150), '2 h 30');
    assert.equal(N.short(90), '90 min');
});
