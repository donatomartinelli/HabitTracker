// The gym knows which split you train on which day (js/modules/gym.js). Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';

// Saturday 5 December 2026, 10:00. Schedule: Mon, Tue, Thu 19:45 and Sat 16:00.
function gym(opts = {}) {
    const sb = cortexCore({ now: opts.now || '2026-12-05T10:00:00' });
    sb.load('js/modules/gym.js');
    sb.run(`
        gymPlan = {
            1: [{ id: 'a1', group: 'Pettorali', name: 'Panca', repStr: '4x5-8', sets: 4, currentReps: 5 },
                { id: 'a2', group: 'Spalle', name: 'Lento', repStr: '3x5-8', sets: 3, currentReps: 5 }],
            2: [{ id: 'b1', group: 'Dorsali', name: 'Lat Machine', repStr: '4x5-8', sets: 4, currentReps: 5 },
                { id: 'b2', group: 'Gambe', name: 'Leg Press', repStr: '3x5-8', sets: 3, currentReps: 5 }]
        };
        gymRoutine = { enabled: true, timeWindows: [{ days: [1, 2, 4], start: '19:45', end: '21:15' }, { days: [6], start: '16:00', end: '17:30' }] };
        gymStartDate = '2026-11-01';
        nextWorkoutDay = ${opts.pointer || 2};
        syncGymRoutineTask(false);
    `);
    if (opts.lastDone) sb.run(`logs['${opts.lastDone}'] = { [gymTask().id]: [true] };`);
    sb.run('migrateExistingGymPlanStructure(); refreshNextWorkoutPointer();');
    return sb;
}
const ups = (sb, n = 6) => sb.run(`JSON.stringify(gymUpcoming(${n}).map(u => [u.date, u.split, u.status]))`);

test('the old "next split" pointer carries over: today Sat gets it, then A/B alternate on the schedule', () => {
    const sb = gym({ lastDone: '2026-12-03', pointer: 2 });
    assert.equal(sb.run(`gymSessions['2026-12-03'].split`), 1);           // the last workout = the split before the pointer
    assert.deepEqual(JSON.parse(ups(sb)), [
        ['2026-12-05', 2, 'today'], ['2026-12-07', 1, 'planned'], ['2026-12-08', 2, 'planned'],
        ['2026-12-10', 1, 'planned'], ['2026-12-12', 2, 'planned'], ['2026-12-14', 1, 'planned']
    ]);
    assert.equal(sb.run(`gymInfoOn('2026-12-06')`), null);                // Sunday: rest
    assert.equal(sb.run(`gymInfoOn('2026-12-09')`), null);
});

test('a missed workout does not use up its split: it moves to the next training day', () => {
    const sb = gym({ now: '2026-12-08T10:00:00', lastDone: '2026-12-03', pointer: 2 });
    // Sat 5 and Mon 7 were planned but not ticked
    assert.deepEqual(JSON.parse(sb.run(`JSON.stringify(gymInfoOn('2026-12-05'))`)), { split: 2, status: 'missed' });
    assert.deepEqual(JSON.parse(sb.run(`JSON.stringify(gymInfoOn('2026-12-07'))`)), { split: 2, status: 'missed' });
    assert.equal(sb.run(`gymInfoOn('2026-12-08').split`), 2);              // still the one you skipped
    assert.equal(sb.run(`gymInfoOn('2026-12-10').split`), 1);
});

test('done with another split, a different split for one day, skip, train on a day off', () => {
    const sb = gym({ lastDone: '2026-12-03', pointer: 2 });
    // today you did A instead of B: what follows starts again from A
    sb.run(`finalizeGymWorkoutCompletion(1, '2026-12-05', { ex: { a1: { kg: [40, 40, 37.5, 35], reps: 6 } }, reps: { a1: 6 } })`);
    assert.equal(sb.run(`gymInfoOn('2026-12-05').status`), 'done');
    assert.equal(sb.run(`gymInfoOn('2026-12-07').split`), 2);
    assert.equal(sb.run(`gymPlan[1][0].currentReps`), 6);
    assert.deepEqual(JSON.parse(sb.run(`JSON.stringify(gymLastSetsFor('a1', '2026-12-07'))`)), { date: '2026-12-05', kg: [40, 40, 37.5, 35], reps: 6 });
    assert.ok(sb.run(`logs['2026-12-05'][gymTask().id][0]`));

    // Monday you want A again
    sb.run(`gymSetSplitOn('2026-12-07', 1)`);
    assert.equal(sb.run(`gymInfoOn('2026-12-07').split`), 1);
    assert.equal(sb.run(`gymInfoOn('2026-12-08').split`), 2);

    // skip Tuesday: B goes to Thursday
    sb.run(`gymSkipOn('2026-12-08')`);
    assert.equal(sb.run(`gymInfoOn('2026-12-08')`), null);
    assert.equal(sb.run(`gymSkippedOn('2026-12-08')`), true);
    assert.equal(sb.run(`gymInfoOn('2026-12-10').split`), 2);
    sb.run(`gymUnskipOn('2026-12-08')`);
    assert.equal(sb.run(`gymInfoOn('2026-12-08').split`), 2);

    // an extra workout on Wednesday takes the next split, Thursday the one after
    sb.run(`gymAddExtraOn('2026-12-09')`);
    assert.equal(sb.run(`gymInfoOn('2026-12-09').split`), 1);
    assert.equal(sb.run(`gymInfoOn('2026-12-10').split`), 2);
    assert.equal(sb.run(`gymTimeOn('2026-12-09').start`), '19:45');

    // un-tick today: back to planned, the weights you typed stay as a draft
    sb.run(`gymMarkNotDone('2026-12-05')`);
    assert.equal(sb.run(`gymInfoOn('2026-12-05').status`), 'today');
    assert.ok(sb.run(`gymSessions['2026-12-05'].draft.a1`));
});

test('the planner, Today and Apple Calendar say which workout it is', () => {
    const sb = gym({ lastDone: '2026-12-03', pointer: 2 });
    assert.equal(sb.run(`taskTitleOn(gymTask(), '2026-12-05')`), 'Palestra · Dorsali · Gambe');
    assert.equal(sb.run(`taskTitleOn(gymTask(), '2026-12-07')`), 'Palestra · Pettorali · Spalle');
    sb.run(`gymRoutine.splitNames = { 1: 'Push' }`);
    assert.equal(sb.run(`taskTitleOn(gymTask(), '2026-12-07')`), 'Palestra · Push');
    assert.match(sb.run(`gymNotesForDate('2026-12-07')`), /Split A\n• Panca \(4x5-8\)/);
});

test('three splits rotate in the order you set, and "from this day the next is…" restarts it', () => {
    const sb = gym({ lastDone: '2026-12-03', pointer: 2 });
    sb.run(`gymPlan[3] = [{ id: 'c1', group: 'Gambe', name: 'Squat', repStr: '3x5-8', sets: 3 }]; gymRoutine.rotation = [1, 2, 3];`);
    assert.deepEqual(JSON.parse(ups(sb, 4)).map(u => u[1]), [2, 3, 1, 2]);
    sb.run(`gymSetNextFrom('2026-12-07', 3)`);
    assert.deepEqual(JSON.parse(ups(sb, 4)).map(u => u[1]), [2, 3, 1, 2]);   // today stays, Monday starts from C
    sb.run(`gymSetNextFrom('2026-12-05', 1)`);
    assert.deepEqual(JSON.parse(ups(sb, 4)).map(u => u[1]), [1, 2, 3, 1]);
    assert.equal(sb.run(`gymSplitLetter(3)`), 'C');
});

test('a new user with no history starts from the first split', () => {
    const sb = gym({ pointer: 1 });
    assert.deepEqual(JSON.parse(ups(sb, 3)).map(u => u[1]), [1, 2, 1]);
});
