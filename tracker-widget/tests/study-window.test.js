// Study windows (js/modules/study.js): meals never break a session, and a window that gets longer or
// shorter takes its tasks and its totals along. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';

const DAY = '2026-12-07';

function cortex({ now = '2026-12-05T10:00:00', extra = {} } = {}) {
    const sb = cortexCore({ now, extra });
    sb.load('js/modules/study.js');
    sb.run(`
        templates.push({ id: 'alg', title: 'Algebra 2', category: 'Uni', type: 'untimed', frequency: 'all', instances: 2, timerMinutes: 60, load: 'deep', startDate: '2026-11-01' });
        templates.push({ id: 'ana', title: 'Analisi', category: 'Uni', type: 'untimed', frequency: 'all', instances: 3, timerMinutes: 30, load: 'practice', startDate: '2026-11-01' });
        templates.push({ id: 'anki', title: 'Anki', category: 'Uni', type: 'untimed', frequency: 'all', instances: 1, timerMinutes: 30, load: 'light', startDate: '2026-11-01' });
    `);
    return sb;
}
const J = (sb, code) => JSON.parse(sb.run(`JSON.stringify(${code})`));
const make = (sb, w) => sb.run(`CortexStudy.saveWindow('${DAY}', ${JSON.stringify(Object.assign({ place: 'Home', len: 60 }, w))}).win.id`);
const total = (sb, id) => sb.run(`CortexStudy.windowStudy('${DAY}', '${id}')`);

test('meals are not busy time: a snack in the middle of a session changes nothing', () => {
    const CortexMeals = { getMealBlocks: () => [{ id: 'm1', title: 'Spuntino', start: 10 * 60 + 30, end: 10 * 60 + 45 }, { id: 'm2', title: 'Pranzo', start: 13 * 60, end: 14 * 60 }] };
    const sb = cortex({ extra: { CortexMeals } });
    assert.equal(J(sb, `CortexStudy.busyIntervals('${DAY}')`).length, 0);
    const id = make(sb, { start: '10:00', end: '13:30', subjects: ['alg', 'anki'], split: { alg: 120, anki: 30 } });
    const ses = J(sb, `CortexStudy.sessionsOf('${DAY}', '${id}').map(b => [b.start, b.end, b.templateId])`);
    // 60 + 15 of break + 60 + 20 (two hours done) + 30, straight through 10:30 and 13:00
    assert.deepEqual(ses, [['10:00', '11:00', 'alg'], ['11:15', '12:15', 'alg'], ['12:35', '13:05', 'anki']]);
});

test('a longer window: the extra time goes to the tasks that still need it, in their order', () => {
    const sb = cortex();
    const id = make(sb, { start: '09:00', end: '10:00', subjects: ['alg', 'ana'], split: { alg: 60, ana: 0 } });
    assert.equal(total(sb, id), 60);
    const win = `CortexStudy.findWindow('${DAY}', '${id}')`;
    const r = J(sb, `CortexStudy.resplit('${DAY}', ${win}, '09:00', '13:00')`);
    assert.equal(r.split.alg, 120);                 // all it needs that day
    assert.ok(r.split.ana > 0 && r.split.ana <= 90, `ana ${r.split.ana}`);
    assert.equal(r.gained, 60 + r.split.ana);
    // what is saved is what was shown, and the totals follow
    sb.run(`CortexStudy.saveWindow('${DAY}', Object.assign({}, ${win}, { end: '13:00', split: ${JSON.stringify(r.split)} }))`);
    assert.equal(total(sb, id), r.split.alg + r.split.ana);
    assert.equal(sb.run(`CortexStudy.dayStudy('${DAY}').total`), total(sb, id));
    const last = J(sb, `CortexStudy.sessionsOf('${DAY}', '${id}').slice(-1)[0]`);
    assert.ok(last.end <= '13:00');
});

test('earlier start counts like a later end; nothing left to do leaves the time free', () => {
    const sb = cortex();
    const id = make(sb, { start: '15:00', end: '15:30', subjects: ['anki'], split: { anki: 30 } });
    const win = `CortexStudy.findWindow('${DAY}', '${id}')`;
    const full = J(sb, `CortexStudy.resplit('${DAY}', ${win}, '14:00', '15:30')`);
    assert.deepEqual([full.gained, full.split.anki], [0, 30]);      // Anki already has its 30 minutes
    const id2 = make(sb, { start: '17:00', end: '18:00', subjects: ['alg'], split: { alg: 60 } });
    const r = J(sb, `CortexStudy.resplit('${DAY}', CortexStudy.findWindow('${DAY}', '${id2}'), '15:30', '18:00')`);
    assert.equal(r.split.alg, 120);
});

test('time planned in another window is not given twice', () => {
    const sb = cortex();
    make(sb, { start: '09:00', end: '10:30', subjects: ['alg'], split: { alg: 60 } });
    const id = make(sb, { start: '15:00', end: '15:30', subjects: ['alg'], split: { alg: 30 } });
    const r = J(sb, `CortexStudy.resplit('${DAY}', CortexStudy.findWindow('${DAY}', '${id}'), '15:00', '18:00')`);
    assert.equal(r.split.alg, 60);                  // 2h of the day − 1h in the morning
});

test('a shorter window: the last tasks give their time back first', () => {
    const sb = cortex();
    const id = make(sb, { start: '09:00', end: '13:00', subjects: ['alg', 'ana'], split: { alg: 120, ana: 60 } });
    assert.equal(total(sb, id), 180);
    const r = J(sb, `CortexStudy.resplit('${DAY}', CortexStudy.findWindow('${DAY}', '${id}'), '09:00', '12:00')`);
    assert.equal(r.split.alg, 120);
    assert.ok(r.split.ana < 60);
    assert.deepEqual(r.cut, ['ana']);
    assert.equal(r.lost, 60 - r.split.ana);
});

test('deleting a window takes its sessions away at once', () => {
    const sb = cortex();
    const id = make(sb, { start: '09:00', end: '11:00', subjects: ['alg'], split: { alg: 60 } });
    sb.run(`CortexStudy.deleteWindow('${DAY}', '${id}')`);
    assert.equal(sb.run(`(ephemeralData['${DAY}'] || []).length`), 0);
    assert.equal(sb.run(`CortexStudy.getWindows('${DAY}').length`), 0);
});
