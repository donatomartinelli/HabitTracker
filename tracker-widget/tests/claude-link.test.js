// Cortex inside the Claude app: the connector's tools and protocol (supabase/functions/claude) and the
// app's side (js/core/claude-link.js). Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeOn, addDays, callTool, cardsOf, listTools, ToolError } from '../../supabase/functions/claude/tools.js';
import { answer } from '../../supabase/functions/claude/mcp.js';
import { cortexCore } from './helpers/sandbox.js';

const NOW = Date.UTC(2026, 11, 9, 9, 30);          // Wednesday 9 December 2026, 10:30 in Rome
const SECRET = 'SECRET-DO-NOT-SHOW';
const clone = (v) => JSON.parse(JSON.stringify(v));

function data() {
    return {
        timeZone: 'Europe/Rome', liveKey: SECRET, icloudIcsUrl: `https://${SECRET}`, calendarFeeds: [{ url: SECRET }], bridgeWebAppUrl: SECRET,
        appleShortcuts: { on: true, key: SECRET }, mBank: { key: SECRET, accounts: [{ iban: SECRET }] }, uiPrefs: { x: SECRET }, devices: { phone: { label: SECRET } },
        claudeLink: { on: true, key: SECRET, gym: { '2026-12-10': 'Pull' } },
        categoryOrder: ['Algebra', 'Habits'],
        templates: [
            { id: 't_alg', title: 'Theory', category: 'Algebra', instances: 2, timerMinutes: 60, frequency: 'weekdays', startDate: '2026-11-01', endDate: null, type: 'untimed', timeWindows: [] },
            { id: 't_walk', title: 'Walk', category: 'Habits', instances: 1, noTimer: true, frequency: 'all', startDate: '2026-11-01', type: 'untimed', timeWindows: [] },
            { id: 't_call', title: 'Call mum', category: 'General To-Do', isTodo: true, instances: 1, noTimer: true, frequency: 'specific', daysOfWeek: [3], startDate: '2026-12-09', endDate: '2026-12-09', type: 'untimed', timeWindows: [] },
            { id: 't_exam', title: 'Exercises', category: 'Algebra', uniExamId: 'c1', uniRole: 'plan_b1', instances: 1, timerMinutes: 45, frequency: 'all', startDate: '2026-11-01', type: 'untimed', timeWindows: [] },
            { id: 't_gym_routine', isGymTask: true, title: 'Gym', category: 'Gym', instances: 1, noTimer: true, frequency: 'specific', daysOfWeek: [1, 3, 4], type: 'timed', startDate: '2026-11-01', timeWindows: [{ days: [1, 3, 4], start: '19:00', end: '20:30' }] }
        ],
        logs: { '2026-12-09': { t_alg: [true, false] } },
        specificEvents: [
            { id: 'e_1', title: 'Dentist', date: '2026-12-10', start: '15:00', end: '16:00', color: '#fff' },
            { id: 'e_2', title: '[EXAM] Algebra', uniAppealId: 'a1', date: '2027-01-20', start: '09:00', end: '11:00' }
        ],
        ephemeralData: { '2026-12-09': [{ id: 'st_1', templateId: 't_alg', title: 'Theory', start: '10:00', end: '11:00', studyWindowId: 'sw_1' }] },
        studyPlans: { '2026-12-09': { windows: [{ id: 'sw_1', place: 'Library', start: '10:00', end: '12:00' }], targets: {} } },
        plannerExceptions: {}, dailyPriorities: { 'week:2026-12-07': { items: [{ text: 'Chapter 4', done: true }, { text: 'Rest', done: false }], reviewedAt: '2026-12-06' } },
        focusLogs: [{ id: 'f1', date: '2026-12-08', category: 'Algebra', title: 'Theory', minutes: 60 }, { id: 'f2', date: '2026-12-09', category: 'Algebra', title: 'Theory', minutes: 45 }],
        uniData: { targetCfu: 180, passedExams: [{ name: 'Calculus', cfu: 12, grade: 30, laude: true }, { name: 'Physics', cfu: 6, grade: 24 }], remainingExams: [{ id: 'c1', name: 'Algebra', cfu: 9, preparing: true }], appeals: [{ id: 'a1', examName: 'Algebra', date: '2027-01-20', time: '09:00' }] },
        noteCategories: ['Inbox', 'Maths'],
        notesContent: { Inbox: 'A loose line', Maths: '=== [2026-12-01 | 18:20] ===\n[[Kernel]]\nWhat goes to zero. #algebra\n\nSecond paragraph\n\n=== [2026-12-02 | 09:00] ===\n[[Rank]]\nSee [[Kernel]].' },
        mBalance: 1000, mCategories: ['Generale', 'Food'], mBudgets: { Food: 200 }, mRecurring: [{ id: 'r', title: 'Phone', amount: 7.99, dayOfMonth: '18' }], mVaults: [], mWishlist: [],
        mTransactions: [
            { id: 'm1', type: 'out', amount: 12.5, category: 'Food', desc: 'Pizza', date: '2026-12-05' },
            { id: 'm2', type: 'out', amount: 40, category: 'Food', desc: 'Groceries', date: '2026-12-06', source: 'bank' },
            { id: 'm3', type: 'in', amount: 300, category: 'Entrata', desc: 'Tutoring', date: '2026-12-01' }
        ],
        gymPlan: { 1: [{ id: 'g1', group: 'Chest', name: 'Bench press', repStr: '4x5-8', currentReps: 6 }], 2: [{ id: 'g2', group: 'Back', name: 'Row', repStr: '8-8-6' }] },
        gymRoutine: { splitNames: { 1: 'Push', 2: 'Pull' } }, gymSessions: { '2026-12-07': { split: 1, done: true, at: 1, ex: { g1: { kg: [60, 60], reps: 6 } } } }, savedGymWeights: {},
        dietData: [{ id: 'm_l', type: 'Lunch', time: '13:00', 3: 'Rice 100g\nTuna 80g' }, { id: 'm_d', type: 'Dinner', time: '20:00', 3: '' }], dietLogs: {}, dietRules: '',
        foodDb: [{ name: 'Rice', kcal: 360, p: 7, c: 79, f: 0.6, defaultG: 80 }, { name: 'Tuna', kcal: 116, p: 25, c: 0, f: 1, defaultG: 80 }],
        bodyLogs: [{ id: 'b1', date: '2026-12-01', weight: 72.4, note: '' }]
    };
}
const call = (d, name, args = {}, now = NOW) => callTool(d, name, args, now).result;
const refuses = (fn, re) => assert.throws(fn, (e) => e instanceof ToolError && re.test(e.message));

// ---------------------------------------------------------------- reading
test('a day: events, tasks with their state, study windows, the gym with its workout, priorities', () => {
    const r = call(data(), 'get_days', { date: 'today', days: 2 });
    assert.equal(r.now, '2026-12-09 10:30');
    assert.deepEqual(r.week_priorities, [{ text: 'Chapter 4', done: true }, { text: 'Rest', done: false }]);
    const [wed, thu] = r.days;
    assert.deepEqual([wed.date, wed.weekday, wed.today, wed.focus_minutes], ['2026-12-09', 'Wednesday', true, 45]);
    assert.deepEqual(wed.tasks.map(t => t.id), ['t_alg', 't_walk', 't_call', 't_exam', 't_gym_routine']);
    assert.deepEqual([wed.tasks[0].times, wed.tasks[0].done, wed.tasks[0].minutes], ['1/2', false, 120]);
    assert.deepEqual(wed.study_windows, [{ start: '10:00', end: '12:00', place: 'Library', sessions: ['10:00–11:00 Theory'] }]);
    assert.equal(thu.events[0].title, 'Dentist');
    const gym = thu.tasks.find(t => t.kind === 'gym');
    assert.deepEqual([gym.title, gym.at], ['Gym · Pull', '19:00–20:30']);
});

test('study, money, gym and food add up', () => {
    const d = data(), s = call(d, 'get_study', { days: 7 }), m = call(d, 'get_money'), b = call(d, 'get_body');
    assert.deepEqual([s.total_minutes, s.minutes_by_subject.Algebra, s.exams[0].days_left, s.weighted_average, s.cfu], [105, 105, 42, 28, '18 of 180']);
    assert.deepEqual([m.balance, m.income, m.spent, m.spent_by_category.Food], [1000, 300, 52.5, 52.5]);
    assert.deepEqual(m.movements.map(x => x.amount), [-40, -12.5, 300]);
    assert.deepEqual(b.done[0], { date: '2026-12-07', workout: 'Push', weights: { 'Bench press': '60/60 kg × 6' } });
    assert.deepEqual([b.meals.meals[0].planned, b.meals.planned_total.kcal, b.next_workouts['2026-12-10']], ['Rice 100g, Tuna 80g', 453, 'Pull']);
});

test('which tasks fall on a day: the same answer as the app', () => {
    const sb = cortexCore({ now: '2026-12-09T10:30:00' });
    const T = (id, o) => Object.assign({ id, title: id, instances: 1, startDate: '2026-11-03', endDate: null, type: 'untimed', timeWindows: [], daysOfWeek: [] }, o);
    const d = {
        templates: [
            T('all', { frequency: 'all' }), T('week', { frequency: 'weekdays', exceptions: ['2026-12-08'] }), T('end', { frequency: 'weekends', endDate: '2026-12-13' }),
            T('spec', { frequency: 'specific', daysOfWeek: [0, 4] }), T('int', { frequency: 'interval', intervalDays: 3 }), T('late', { frequency: 'all', startDate: '2026-12-11' }),
            T('timed', { type: 'timed', frequency: 'specific', timeWindows: [{ days: [2, 4], start: '09:00', end: '10:00' }, { days: [4], start: '15:00', end: '16:00' }] }), T('empty', { type: 'timed' })
        ],
        plannerExceptions: { 'timed_2026-12-08_09:00': true, 'timed_2026-12-10_09:00': true, 'timed_2026-12-15_09:00': true },
        ephemeralData: { '2026-12-15': [{ id: 'b', templateId: 'timed', start: '11:00', end: '12:00' }] }
    };
    sb.run(`templates = ${JSON.stringify(d.templates)}; plannerExceptions = ${JSON.stringify(d.plannerExceptions)}; ephemeralData = ${JSON.stringify(d.ephemeralData)};`);
    for (let i = 0; i < 40; i++) {
        const day = addDays('2026-11-25', i);
        const app = sb.run(`templates.filter(t => isTaskActiveOnDate(t, '${day}')).map(t => t.id).join()`);
        assert.equal(d.templates.filter(t => activeOn(d, t, day)).map(t => t.id).join(), app, day);
    }
});

test('keys, links and device settings never come out', () => {
    const d = data();
    listTools(d).filter(t => t.annotations.readOnlyHint).forEach(t => {
        const out = JSON.stringify(call(d, t.name, t.name === 'search' ? { query: 'e' } : {}));
        assert.equal(out.includes(SECRET), false, t.name);
    });
    assert.equal(JSON.stringify(listTools(d)).includes(SECRET), false);
});

// ---------------------------------------------------------------- changing
const CHANGES = [
    ['add_event', { title: 'Lab', date: 'tomorrow', start: '9:00' }],
    ['add_task', { title: 'Buy bread' }],
    ['add_task', { title: 'Spanish', repeat: 'custom', weekdays: [1, 3], start: '18:00', end: '18:30', minutes: 30, category: 'Languages' }],
    ['complete_task', { task: 'call' }],
    ['complete_task', { task: 't_alg', done: true }],
    ['change_item', { id: 'e_1', date: '2026-12-11', start: '17:00' }],
    ['change_item', { id: 't_call', date: 'tomorrow', start: '12:00', title: 'Call home' }],
    ['remove_item', { id: 'e_1' }],
    ['remove_item', { id: 't_walk' }],
    ['remove_item', { id: 't_alg', date: 'today' }],
    ['remove_item', { id: 't_gym_routine', date: 'today' }],
    ['log_study', { minutes: 50, subject: 'algebra' }],
    ['set_week_priorities', { items: ['chapter 4', 'Two mock exams'] }],
    ['add_note', { text: 'New idea\n\nwith two paragraphs', folder: 'Ideas' }],
    ['add_money', { amount: 8.9, description: 'Book', category: 'Study' }],
    ['add_money', { kind: 'income', amount: 20, description: 'Gift' }],
    ['change_money', { id: 'm1', amount: 15, category: 'food', description: 'Pizza for two' }],
    ['change_money', { id: 'm1', delete: true }],
    ['change_money', { id: 'm2', category: 'Home', note: 'for the party' }],
    ['log_weight', { kg: 71.96 }],
    ['log_meal', { meal: 'lunch' }],
    ['log_meal', { meal: 'extra', foods: [{ name: 'Tiramisu', grams: 120, kcal: 300, protein: 5, carbs: 30, fat: 17 }] }],
    ['log_workout', { workout: 1, exercises: [{ exercise: 'bench', kg: [62.5, 62.5, 60], reps: 7 }] }]
];
// What undo is allowed to leave behind: an empty day made to hold the change
const tidy = (d) => { const x = clone(d); delete x.claudeLink; ['logs', 'dietLogs', 'plannerExceptions'].forEach(k => Object.keys(x[k] || {}).forEach(day => { const v = x[k][day]; if (v && typeof v === 'object') { Object.keys(v).forEach(m => { if (v[m] && typeof v[m] === 'object' && !Object.keys(v[m]).length) delete v[m]; }); if (!Object.keys(v).length) delete x[k][day]; } })); if (x.notesContent.Ideas === '') delete x.notesContent.Ideas; return x; };
const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().reverse().map(k => [k, sorted(v[k])])) : v;

test('every change is listed, and undo puts back exactly what was there', () => {
    CHANGES.forEach(([name, args]) => {
        const d = data(), before = tidy(d), label = `${name} ${JSON.stringify(args)}`;
        const r = call(d, name, args);
        assert.ok(r.ok && r.change_id, label);
        assert.notDeepEqual(tidy(d), before, label);
        assert.equal(d.claudeLink.log[r.change_id].what, r.ok);
        // the database gives the keys back in another order
        const back = sorted(d), u = callTool(back, 'undo', {}, NOW + 1000);
        assert.equal(u.changed, true);
        const after = tidy(back);
        assert.deepEqual(after, before, label);
        refuses(() => call(back, 'undo'), /nothing to undo/);
    });
});

test('what it writes has the shape the app writes', () => {
    const d = data();
    const ev = call(d, 'add_event', { title: 'Lab', date: 'tomorrow', start: '9:00' }).id;
    assert.deepEqual(d.specificEvents.find(e => e.id === ev), { id: ev, title: 'Lab', date: '2026-12-10', start: '09:00', end: '10:00', color: '#b84b4b' });
    const added = (args) => { const { id } = call(d, 'add_task', args); return d.templates.find(t => t.id === id); };
    const td = added({ title: 'Buy bread' });
    assert.deepEqual([td.isTodo, td.category, td.startDate, td.endDate, td.daysOfWeek[0], td.noTimer, td.frequency], [true, 'General To-Do', '2026-12-09', '2026-12-09', 3, true, 'specific']);
    const sp = added({ title: 'Spanish', repeat: 'daily', minutes: 20 });
    assert.deepEqual([sp.isTodo, sp.frequency, sp.endDate, sp.timerMinutes, sp.noTimer], [undefined, 'all', null, 20, false]);
    call(d, 'log_meal', { meal: 'Lunch' });
    assert.deepEqual(d.dietLogs['2026-12-09'].meals.m_l, { status: 'eaten', items: [{ name: 'Rice', g: 100 }, { name: 'Tuna', g: 80 }], skipped: [] });
    call(d, 'log_meal', { meal: 'Lunch', foods: [{ name: 'rice', grams: 120 }] });
    assert.deepEqual(d.dietLogs['2026-12-09'].meals.m_l, { status: 'partial', items: [{ name: 'Rice', g: 120 }], skipped: ['Tuna'] });
    call(d, 'log_workout', { workout: 2, exercises: [{ exercise: 'Row', kg: [50, 50] }] });
    assert.deepEqual([d.gymSessions['2026-12-09'].split, d.gymSessions['2026-12-09'].done, d.logs['2026-12-09'].t_gym_routine, d.savedGymWeights.gw_g2_0], [2, true, [true], '50']);
    call(d, 'set_week_priorities', { items: ['Chapter 4', 'New'] });
    assert.deepEqual(d.dailyPriorities['week:2026-12-07'], { items: [{ text: 'Chapter 4', done: true }, { text: 'New', done: false }], reviewedAt: '2026-12-06' });
});

test('money: the balance follows, and bank movements stay the bank’s', () => {
    const d = data();
    call(d, 'add_money', { amount: 12.345, description: 'Coffee' });
    assert.equal(d.mBalance, 987.65);
    call(d, 'change_money', { id: 'm1', amount: 10 });
    assert.equal(d.mBalance, 990.15);
    refuses(() => call(d, 'change_money', { id: 'm2', delete: true }), /bank/);
    refuses(() => call(d, 'add_money', { amount: -3, description: 'x' }), /more than 0/);
    // an expense written in the app in the meantime stays in the balance when the older one is undone
    const id = Object.entries(d.claudeLink.log).find(([, e]) => /Coffee/.test(e.what))[0];
    d.mBalance = 900;
    call(d, 'undo', { id });
    assert.equal(d.mBalance, 912.35);
});

test('notes: one by one, found again by their id, whatever is written next to them', () => {
    const d = data();
    const all = call(d, 'get_notes', { folder: 'maths' });
    assert.deepEqual(all.notes.map(n => n.title), ['Rank', 'Kernel']);
    assert.match(all.notes[1].text, /Second paragraph/);
    const id = call(d, 'get_notes', { query: 'zero algebra' }).notes[0].id;
    const r = call(d, 'edit_note', { id, text: '[[Kernel]]\nRewritten\n\n=== [x] ===\nstill the same note' });
    assert.equal(cardsOf(d.notesContent.Maths).length, 2);
    refuses(() => call(d, 'edit_note', { id, text: 'again' }), /changed/);
    d.notesContent.Maths += '\n\n=== [2026-12-09 | 11:00] ===\nWritten on the phone';
    call(d, 'undo', { id: r.change_id });
    assert.match(d.notesContent.Maths, /What goes to zero/);
    assert.match(d.notesContent.Maths, /Written on the phone/);
    const n = call(d, 'add_note', { text: 'Loose' });
    assert.match(d.notesContent.Inbox, /^A loose line\n\n=== \[2026-12-09 \| 10:30\] ===\nLoose$/);
    call(d, 'edit_note', { id: n.id, folder: 'Maths' });
    assert.equal(d.notesContent.Inbox, 'A loose line');
    assert.match(d.notesContent.Maths, /Loose$/);
});

test('undo stops when the same thing was changed again afterwards', () => {
    const d = data(), r = call(d, 'change_item', { id: 'e_1', start: '17:00' });
    d.specificEvents.find(e => e.id === 'e_1').start = '18:00';
    refuses(() => call(d, 'undo', { id: r.change_id }), /changed again/);
    assert.equal(d.specificEvents.find(e => e.id === 'e_1').start, '18:00');
});

test('what it must not touch, and what it must ask', () => {
    const d = data();
    refuses(() => call(d, 'change_item', { id: 'e_2', date: '2027-01-21' }), /University/);
    refuses(() => call(d, 'remove_item', { id: 't_exam' }), /plan of an exam/);
    refuses(() => call(d, 'complete_task', { task: 'Gym' }), /log_workout/);
    refuses(() => call(d, 'complete_task', { task: 'nothing like this' }), /No task/);
    refuses(() => call(d, 'add_event', { title: 'x', date: '2026-02-30' }), /YYYY-MM-DD/);
    refuses(() => call(d, 'add_event', { title: 'x', date: 'today', start: '18:00', end: '17:00' }), /after start/);
    refuses(() => call(d, 'log_meal', { meal: 'lunch', foods: [{ name: 'Ramen', grams: 300 }] }), /not in the food list/);
    d.templates.push({ ...d.templates[1], id: 't_walk2', title: 'Walk the dog' });
    assert.equal(call(d, 'complete_task', { task: 'walk' }).id, 't_walk');         // the exact title wins
    refuses(() => call(d, 'complete_task', { task: 'wal' }), /More than one.*t_walk2/);
    assert.equal(Object.keys(d.claudeLink.log).length, 1);                           // a refusal is not a change
});

test('a part switched off is neither shown nor usable; the list of changes stays short', () => {
    const d = data();
    d.claudeLink.areas = { money: false };
    assert.equal(listTools(d).some(t => /money/.test(t.name)), false);
    refuses(() => call(d, 'get_money'), /switched off/);
    assert.equal('movements' in call(d, 'search', { query: 'pizza' }), false);
    for (let i = 0; i < 30; i++) call(d, 'log_weight', { kg: 70 + i / 10 }, NOW + i * 1000);
    assert.equal(Object.keys(d.claudeLink.log).length, 20);
});

// ---------------------------------------------------------------- the protocol
const V = 'io.modelcontextprotocol/protocolVersion';
function server(d = data()) {
    const store = { read: async () => d, change: async (run) => run(d) };
    return (method, params, headers = {}, id = 1) => answer({ jsonrpc: '2.0', method, ...(id === null ? {} : { id }), ...(params ? { params } : {}) }, (h) => headers[h] ?? null, store);
}

test('the handshake used until 2025, and requests after it', async () => {
    const ask = server();
    const hi = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } });
    assert.deepEqual([hi.status, hi.body.result.protocolVersion, hi.body.result.serverInfo.name], [200, '2025-06-18', 'cortex']);
    assert.equal((await ask('initialize', { protocolVersion: '1999-01-01' })).body.result.protocolVersion, '2025-11-25');
    assert.deepEqual(await ask('notifications/initialized', undefined, {}, null), { status: 202, body: null });
    const list = (await ask('tools/list')).body.result;
    assert.equal('resultType' in list, false);
    list.tools.forEach(t => {
        assert.match(t.name, /^[a-z_]{1,64}$/);
        assert.ok(t.title && t.description.length > 30 && t.inputSchema.type === 'object', t.name);
        assert.equal(typeof t.annotations.readOnlyHint, 'boolean', t.name);
    });
    const r = (await ask('tools/call', { name: 'get_days', arguments: {} })).body.result;
    assert.equal(r.isError, false);
    assert.ok(JSON.parse(r.content[0].text).days.length === 1);
    const bad = (await ask('tools/call', { name: 'add_event', arguments: { title: 'x' , date: 'someday' } })).body.result;
    assert.deepEqual([bad.isError, /YYYY-MM-DD/.test(bad.content[0].text)], [true, true]);
    assert.equal((await ask('tools/call', { name: 'nope' })).body.error.code, -32602);
    assert.deepEqual([(await ask('resources/list')).status, (await ask('resources/list')).body.error.code], [200, -32601]);
});

test('the protocol of July 2026: no handshake, the version in every request', async () => {
    const ask = server(), m = (v = '2026-07-28') => ({ _meta: { [V]: v } });
    const hi = (await ask('server/discover', m())).body.result;
    assert.deepEqual([hi.resultType, hi.supportedVersions, hi.cacheScope], ['complete', ['2026-07-28'], 'private']);
    const list = (await ask('tools/list', m(), { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list' })).body.result;
    assert.ok(list.resultType === 'complete' && list.ttlMs > 0 && list.tools.length > 15);
    assert.equal((await ask('tools/call', { ...m(), name: 'get_days' })).body.result.resultType, 'complete');
    const old = await ask('tools/list', m('2027-01-01'));
    assert.deepEqual([old.status, old.body.error.code, old.body.error.data.requested], [400, -32022, '2027-01-01']);
    const mix = await ask('tools/list', m(), { 'mcp-protocol-version': '2025-11-25' });
    assert.deepEqual([mix.status, mix.body.error.code], [400, -32020]);
    assert.equal((await ask('initialize', m())).status, 404);
});

test('a fault of the server is said without its details', async () => {
    const r = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_days' } }, () => null, { change: async () => { throw new Error('database 500: ' + SECRET); } });
    assert.equal(r.body.result.isError, true);
    assert.equal(JSON.stringify(r.body).includes(SECRET), false);
    assert.equal((await answer('hello', () => null, {})).status, 400);
});

// ---------------------------------------------------------------- the app's side
test('the app: on, off, new link, what Claude sees of the next workouts, what it did', () => {
    const sb = cortexCore({ now: '2026-12-09T10:30:00', extra: { crypto: globalThis.crypto } });
    sb.load('js/core/sync-merge.js', 'js/modules/gym.js', 'js/core/claude-link.js');
    sb.run(`gymPlan = ${JSON.stringify(data().gymPlan)}; gymRoutine = { enabled: true, splitNames: { 1: 'Push', 2: 'Pull' }, timeWindows: [{ days: [1, 3, 4], start: '19:00', end: '20:30' }] };
        gymStartDate = '2026-11-01'; nextWorkoutDay = 1; syncGymRoutineTask(false); migrateExistingGymPlanStructure();`);
    assert.equal(sb.run('CortexClaude.isOn()'), false);
    assert.equal(sb.run('CortexClaude.refresh()'), false);
    sb.run('CortexClaude.enable()');
    const key = sb.run('claudeLink.key');
    assert.match(sb.run('CortexClaude.link()'), /\/functions\/v1\/claude\/[0-9a-f]{40}$/);
    assert.deepEqual(JSON.parse(sb.run('JSON.stringify(claudeLink.gym)'))['2026-12-09'], 'Push');
    assert.equal(sb.run('CortexClaude.refresh()'), false);                     // nothing new, nothing written
    sb.run(`CortexClaude.newKey(); CortexClaude.setArea('money', false)`);
    assert.notEqual(sb.run('claudeLink.key'), key);
    sb.run('CortexClaude.disable()');
    assert.deepEqual(JSON.parse(sb.run('JSON.stringify([CortexClaude.isOn(), claudeLink.key || null, claudeLink.areas])')), [false, null, { money: false }]);
    const news = (n) => sb.run(`CortexClaude.news({ claudeLink: { log: { a: { at: 1, what: 'Old' } } } }, { claudeLink: { log: { a: { at: 1, what: 'Old' }${n ? `, ${['b: { at: 2, what: "Added X" }', 'c: { at: 3, what: "Added Y" }'].slice(0, n).join(', ')}` : ''} } } })`);
    assert.deepEqual([news(0), news(1), news(2)], ['', 'Claude: Added X', 'Claude made 2 changes']);
});
