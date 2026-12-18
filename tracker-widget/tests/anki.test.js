// Anki (js/modules/anki.js): subjects, chapters, ground covered, due today, minutes, the days. Anki is a
// fake AnkiConnect here, with the shapes the real one answers. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';

const H = 3600000;
const NOW = new Date('2026-12-18T15:00:00').getTime();
const DAY = 86400000;

// cards 1..10: Algebra (6, of which 2 in Fondamentale), 11..14 Algebra-Dimostrazioni chapters, 20..21 Geometria
const DECKS = {
    'Algebra': [1, 2, 3, 4],
    'Algebra-Fondamentale': [5, 6],
    'Algebra-Dimostrazioni': [],
    'Algebra-Dimostrazioni::01 Gruppi': [11, 12],
    'Algebra-Dimostrazioni::02 Anelli': [13, 14],
    'Geometria': [20, 21],
    'Default': []
};
const NEW = [3, 4, 13, 14, 21];
// [id(ms), cardId, usn, ease, ivl, lastIvl, factor, timeMs, kind]
const REV = {
    'Algebra': [
        [NOW - 2 * DAY, 1, 0, 3, 1, 0, 2500, 60000, 0],
        [NOW - 2 * DAY + 1000, 2, 0, 3, 1, 0, 2500, 60000, 0],
        [NOW - 1 * H, 1, 0, 1, 1, 1, 2500, 30000, 1],     // review, Again
        [NOW - 1 * H + 1000, 2, 0, 3, 3, 1, 2500, 30000, 1], // review, Good
        [NOW - 1 * H + 2000, 5, 0, 3, 1, 0, 2500, 120000, 0], // card 5 (Fondamentale) new today
        [NOW - 1 * H + 3000, 6, 0, 3, 1, 0, 2500, 60000, 0]
    ],
    'Algebra-Fondamentale': [],
    'Algebra-Dimostrazioni': [[NOW - 1 * DAY, 11, 0, 3, 1, 0, 2500, 60000, 0], [NOW - 1 * DAY + 1, 12, 0, 3, 1, 0, 2500, 60000, 0]],
    'Geometria': [[NOW - 3 * DAY, 20, 0, 3, 1, 0, 2500, 600000, 0]],
    'Default': []
};
const STATS = {
    'Algebra': [0, 3, 2], 'Algebra-Fondamentale': [0, 1, 0], 'Algebra-Dimostrazioni': [2, 0, 1],
    'Algebra-Dimostrazioni::01 Gruppi': [0, 0, 1], 'Algebra-Dimostrazioni::02 Anelli': [2, 0, 0], 'Geometria': [1, 0, 0], 'Default': [0, 0, 0]
};

function fakeAnki(calls) {
    const call = async (action, p) => {
        calls.push(action);
        if (action === 'deckNames') return Object.keys(DECKS);
        if (action === 'findCards') return p.query === 'is:new' ? NEW : Object.values(DECKS).flat();
        if (action === 'getDecks') return DECKS;
        if (action === 'getDeckStats') return Object.fromEntries(p.decks.map((n, i) => [i, { name: n, new_count: STATS[n][0], learn_count: STATS[n][1], review_count: STATS[n][2] }]));
        if (action === 'cardReviews') {
            if (!(p.deck in DECKS)) throw new Error('would create a deck: ' + p.deck);
            return REV[p.deck].filter(r => r[0] >= p.startID);
        }
        throw new Error('unexpected ' + action);
    };
    return { can: true, call, multi: async (a) => Promise.all(a.map(x => call(x.action, x.params))), status: async () => ({ ready: true }), whenReady: async () => true };
}

async function anki(exams = [{ id: 'ex_alg', name: 'Algebra', color: '#c33' }, { id: 'ex_geo', name: 'Geometria 1' }]) {
    const calls = [];
    const sb = cortexCore({ now: '2026-12-18T15:00:00', extra: { requestAnimationFrame: (f) => f() } });
    sb.ctx.CortexAnki = fakeAnki(calls);
    sb.run(`uniData.remainingExams = ${JSON.stringify(exams)}; uniData.appeals = [{ examId: 'ex_alg', date: '2027-01-20' }];
        function nextCourseTest(c) { return uniData.appeals.find(a => a.examId === c.id) || null; }
        window.CortexLinks = { daysBetween: (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000) };`);
    sb.load('js/modules/anki.js');
    await sb.run('CortexAnkiView.refresh()');
    return { sb, calls };
}
const J = (sb, code) => JSON.parse(sb.run(`JSON.stringify(${code})`));

test('decks become subjects: -Fondamentale and -Dimostrazioni go with their subject', async () => {
    const { sb } = await anki();
    const subj = J(sb, 'CortexAnkiView.subjects().map(s => [s.name, s.seen, s.total, s.due])');
    // Algebra: 10 cards (1-6, 11-14), new 3,4,13,14 → 6 seen; due = tops only: 5 + 1 + 3
    assert.deepEqual(subj, [['Algebra', 6, 10, 9], ['Geometria', 1, 2, 1]]);
});

test('chapters are the subdecks, with their ground covered', async () => {
    const { sb } = await anki();
    assert.deepEqual(J(sb, `CortexAnkiView.subjects()[0].chapters`), [{ n: '01 Gruppi', k: 'proof', total: 2, seen: 2 }, { n: '02 Anelli', k: 'proof', total: 2, seen: 0 }]);
});

test('a subject goes with the exam of the same name; by hand it can change', async () => {
    const { sb } = await anki();
    assert.deepEqual(J(sb, 'CortexAnkiView.subjects().map(s => [s.name, s.exam, s.days])'), [['Algebra', 'ex_alg', 33], ['Geometria', 'ex_geo', null]]);
    sb.run(`ankiData.links = { Geometria: '' }`);
    assert.equal(sb.run('CortexAnkiView.subjects()[1].exam'), null);
    const n = J(sb, 'CortexAnkiView.nearest()');
    assert.equal(n.exam, 'ex_alg');
    assert.equal(n.cov, 60);
});

test('today: reviews, minutes from the log, new cards, retention of the review answers', async () => {
    const { sb } = await anki();
    const snap = J(sb, 'ankiData.snap');
    assert.equal(snap.revToday, 4);
    assert.equal(snap.minToday, 4);         // 30 + 30 + 120 + 60 seconds
    assert.equal(snap.newToday, 2);         // cards 5 and 6 answered for the first time today
    assert.equal(snap.ret, 50);             // one Again, one Good
    assert.equal(sb.run(`CortexAnkiView.minutesToday('ex_alg')`), 4);
    assert.equal(sb.run(`CortexAnkiView.minutesToday('ex_geo')`), 0);
});

test('one point a day, worked out from the log: coverage grows as cards are first seen', async () => {
    const { sb } = await anki();
    const days = J(sb, 'ankiData.days');
    // 12 cards: 20 seen on the 15th, 1-2 on the 16th, 11-12 on the 17th, 5-6 today (3,4,13,14,21 new)
    assert.deepEqual(Object.keys(days).sort(), ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
    assert.deepEqual(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'].map(d => days[d].cov), [8, 25, 42, 58]);
    assert.equal(days['2026-12-18'].ex.ex_alg.min, 4);
    assert.equal(days['2026-12-15'].min, 10);
    assert.equal(days['2026-12-18'].new, 2);
});

test('the log is asked only for decks Anki has (cardReviews would create a missing one), then only what is new', async () => {
    const { sb, calls } = await anki();
    assert.equal(calls.filter(c => c === 'cardReviews').length, 5);
    await sb.run('CortexAnkiView.refresh()');
    assert.equal(J(sb, 'ankiData.snap.revToday'), 4);      // not counted twice
});

test('the Anki task of an exam ticks itself with the minutes of Anki, never untick one done by hand', async () => {
    const { sb } = await anki();
    sb.run(`templates = [
        { id: 't_a', uniExamId: 'ex_alg', uniRole: 'anki', title: 'Anki', instances: 3, timerMinutes: 2, frequency: 'all', daysOfWeek: [], startDate: '2026-12-01', endDate: null, exceptions: [] },
        { id: 't_p', uniExamId: 'ex_alg', uniRole: 'plan_b1', title: 'Anki', instances: 1, timerMinutes: 10, frequency: 'all', daysOfWeek: [], startDate: '2026-12-01', endDate: null, exceptions: [] },
        { id: 't_s', uniExamId: 'ex_alg', uniRole: 'studio', title: 'Studio', instances: 2, timerMinutes: 2, frequency: 'all', daysOfWeek: [], startDate: '2026-12-01', endDate: null, exceptions: [] }];
        logs = {};`);
    assert.equal(sb.run('CortexAnkiView.tickTasks()'), true);
    // 4 minutes today: 2 boxes of 2 minutes; 10 minutes not reached; Studio is not Anki
    assert.deepEqual(J(sb, `logs['2026-12-18']`), { t_a: [true, true, false] });
    sb.run(`logs['2026-12-18'].t_a[2] = true`);
    assert.equal(sb.run('CortexAnkiView.tickTasks()'), false);
    assert.deepEqual(J(sb, `logs['2026-12-18'].t_a`), [true, true, true]);
    assert.equal(sb.run(`CortexAnkiView.minutesOn('2026-12-18', 'ex_alg')`), 4);
});
