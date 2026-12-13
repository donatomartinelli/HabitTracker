// Hours studied for a course (src/js/modules/links.js): one count for Today, University, the review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';

function setup() {
    const sb = cortexCore({ now: '2026-12-10T10:00:00' });
    sb.run(`
        uniData.remainingExams = [{ id: 'alg', name: 'Linear Algebra', cfu: 9 }, { id: 'ana', name: 'Real Analysis', cfu: 12 }];
        templates.length = 0;
        templates.push(
            { id: 't1', title: 'Theory', category: 'Linear Algebra', uniExamId: 'alg', timerMinutes: 30 },
            { id: 't2', title: 'Exercises', category: 'Other name', uniExamId: 'ana', timerMinutes: 30 }
        );
        function getTaskDurationMinutes(t) { return t.timerMinutes; }
        focusLogs = [];
        logs = {};
    `);
    sb.load('js/modules/links.js');
    return sb;
}
const mins = (sb, ...a) => sb.ctx.CortexLinks.studiedMinutesFor(...a);

test('the timer and the ticks of the same task are not added up: the larger counts', () => {
    const sb = setup();
    sb.run(`focusLogs = [{ date: '2026-12-08', templateId: 't1', title: 'Theory', minutes: 50 }]; logs = { '2026-12-08': { t1: [true, false] } };`);
    assert.equal(mins(sb, 'Linear Algebra'), 50);
    sb.run(`logs = { '2026-12-08': { t1: [true, true, true] } };`);
    assert.equal(mins(sb, 'Linear Algebra'), 90);
});

test('days add up, and a range or one day can be asked', () => {
    const sb = setup();
    sb.run(`focusLogs = [{ date: '2026-12-01', templateId: 't1', minutes: 60 }, { date: '2026-12-09', templateId: 't1', minutes: 45 }];`);
    assert.equal(mins(sb, 'Linear Algebra'), 105);
    assert.equal(mins(sb, 'Linear Algebra', '2026-12-05'), 45);
    assert.equal(mins(sb, 'Linear Algebra', null, '2026-12-01'), 60);
});

test('a session on the course itself counts too; a task tied to the exam counts whatever its category', () => {
    const sb = setup();
    sb.run(`focusLogs = [{ date: '2026-12-09', title: 'Real Analysis', minutes: 40 }, { date: '2026-12-09', templateId: 't2', title: 'Exercises', minutes: 25 }];`);
    assert.equal(mins(sb, 'Real Analysis'), 65);
    assert.equal(mins(sb, 'Linear Algebra'), 0);
});
