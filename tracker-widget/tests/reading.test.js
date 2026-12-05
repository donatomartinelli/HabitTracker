// Reading (js/modules/reading.js): pages per night, logged the morning after. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';

function reading(now = '2026-12-05T09:30:00') {
    const sb = cortexCore({ now });
    sb.load('js/modules/reading.js');
    sb.run(`readingData.goal.pagesPerDay = 20; CortexReading.saveBook({ title: 'Atomic Habits', author: 'James Clear', pages: 320 });`);
    return sb;
}
const R = (sb, code) => sb.run(`JSON.stringify(${code})`) === undefined ? undefined : JSON.parse(sb.run(`JSON.stringify(${code})`));

test('in the morning the log is for last night; in the evening for tonight', () => {
    assert.equal(reading('2026-12-05T09:30:00').run('CortexReading.defaultLogDay()'), '2026-12-04');
    assert.equal(reading('2026-12-05T14:59:00').run('CortexReading.defaultLogDay()'), '2026-12-04');
    assert.equal(reading('2026-12-05T23:40:00').run('CortexReading.defaultLogDay()'), '2026-12-05');
});

test('say where you stopped, or how many pages: Cortex knows where you were', () => {
    const sb = reading();
    const id = sb.run('CortexReading.current().id');
    sb.run(`CortexReading.addLog('2026-12-03', '${id}', { to: 24 })`);
    sb.run(`CortexReading.addLog('2026-12-04', '${id}', { from: 24, to: 52 })`);
    assert.equal(sb.run('CortexReading.bookmark(CortexReading.current())'), 52);
    assert.deepEqual(R(sb, `readingData.log['2026-12-04'].map(e => [e.from, e.to, e.pages])`), [[24, 52, 28]]);
    sb.run(`CortexReading.addLog('2026-12-05', '${id}', { pages: 10 })`);
    assert.equal(sb.run('CortexReading.bookmark(CortexReading.current())'), 62);
    assert.equal(typeof sb.run(`CortexReading.addLog('2026-12-05', '${id}', { to: 40 })`), 'string');   // behind the bookmark
});

test('streak, week, and when the book ends at the goal and at your pace', () => {
    const sb = reading('2026-12-05T09:30:00');
    const id = sb.run('CortexReading.current().id');
    // Mon 30 Nov … Fri 4 Dec, 20 pages a night except Wednesday (none)
    [['2026-11-30', 20], ['2026-12-01', 40], ['2026-12-03', 60], ['2026-12-04', 80]].forEach(([d, to]) => sb.run(`CortexReading.addLog('${d}', '${id}', { to: ${to} })`));
    sb.run(`CortexReading.markNone('2026-12-02')`);
    const st = R(sb, 'CortexReading.stats()');
    assert.equal(st.streak, 2);           // Thu + Fri (today not over yet)
    assert.equal(st.best, 2);
    assert.equal(st.week, 80);            // Mon 30 Nov → today
    assert.equal(st.avg7, Math.round((80 / 7) * 10) / 10);
    const fc = R(sb, 'CortexReading.forecast(CortexReading.current())');
    assert.equal(fc.left, 240);
    assert.equal(fc.atGoal, '2026-12-16');   // 12 nights from tonight (5 Dec)
    assert.ok(fc.atPace > fc.atGoal);
});

test('the last page finishes the book; deleting that night opens it again', () => {
    const sb = reading();
    const id = sb.run('CortexReading.current().id');
    sb.run(`CortexReading.saveBook({ title: 'Next one', pages: 200 })`);
    assert.equal(sb.run(`readingData.books.find(b => b.title === 'Next one').status`), 'queue');
    sb.run(`CortexReading.addLog('2026-12-04', '${id}', { to: 400 })`);         // capped at the last page
    const b = R(sb, `readingData.books.find(b => b.id === '${id}')`);
    assert.equal(b.status, 'done');
    assert.equal(b.finishedAt, '2026-12-04');
    assert.equal(sb.run(`readingData.log['2026-12-04'][0].to`), 320);
    assert.match(sb.run('toasts[toasts.length - 1]'), /Finished "Atomic Habits".*Next up: Next one/);
    sb.run(`CortexReading.removeLog('2026-12-04', readingData.log['2026-12-04'][0].id)`);
    assert.equal(sb.run(`readingData.books.find(b => b.id === '${id}').status`), 'reading');
});

test('the command bar understands Italian and English', () => {
    const sb = reading();
    const p = (s) => R(sb, `CortexReading.parseCommand(${JSON.stringify(s)})`);
    assert.deepEqual(p('20'), { date: null, pages: 20 });
    assert.deepEqual(p('20 pagine ieri'), { date: '2026-12-04', pages: 20 });
    assert.deepEqual(p('fino a pagina 150'), { date: null, to: 150 });
    assert.deepEqual(p('da 132 a 150 ieri sera'), { date: '2026-12-04', from: 132, to: 150 });
    assert.deepEqual(p('to page 88 tonight'), { date: '2026-12-05', to: 88 });
    assert.deepEqual(p('p. 10-30'), { date: null, from: 10, to: 30 });
    assert.deepEqual(p('niente'), { date: null, none: true });
    assert.equal(sb.run(`CortexReading.fromCommand('fino a 35')`), true);
    assert.equal(sb.run(`readingData.log['2026-12-04'][0].pages`), 35);
});

test('the reading slot goes to Apple Calendar, one target page per night', () => {
    const sb = reading('2026-12-05T09:30:00');
    sb.run(`readingData.goal.time = '23:00'; readingData.goal.minutes = 30;`);
    const items = R(sb, `CortexReading.agendaItems('2026-12-05', '2026-12-07')`);
    assert.deepEqual(items.map(i => [i.date, i.start, i.end, i.title]), [
        ['2026-12-05', '23:00', '23:30', '📖 Atomic Habits → p. 20'],
        ['2026-12-06', '23:00', '23:30', '📖 Atomic Habits → p. 40'],
        ['2026-12-07', '23:00', '23:30', '📖 Atomic Habits → p. 60']
    ]);
});
