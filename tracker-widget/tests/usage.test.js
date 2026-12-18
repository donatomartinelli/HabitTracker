// What you use (js/core/usage.js): counting, "Usually now", "Less used" and the phone's two places.
// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeSandbox } from './helpers/sandbox.js';

// The real sections and modules, read from js/core/navigator.js
const nav = fs.readFileSync(new URL('../src/js/core/navigator.js', import.meta.url), 'utf8');
const navBlock = nav.slice(nav.indexOf('const NAV_SECTIONS = {'), nav.indexOf('const NAV_ORDER'));
const SECTIONS = Object.fromEntries([...navBlock.matchAll(/^ {4}(\w+):.*tabs: \[(.*)\]/gm)].map(m => [m[1], [...m[2].matchAll(/key: '(\w+)'/g)].map(k => k[1])]));
const ALL = Object.values(SECTIONS).flat().filter(k => k !== 'today');
const plain = (v) => JSON.parse(JSON.stringify(v));

// The browser bits the counter needs, with sections that are all switched on
function usage({ now = '2026-12-11T10:00:00', store = {}, prefs = { adapt: true } } = {}) {
    const toasts = [];
    const sb = makeSandbox({
        now, store,
        extra: {
            NAV_ORDER: Object.keys(SECTIONS),
            NAV_SECTIONS: Object.fromEntries(Object.entries(SECTIONS).map(([k, t]) => [k, { label: k, tabs: t.map(x => ({ key: x, label: x })) }])),
            visibleSections: () => Object.keys(SECTIONS),
            visibleTabs: (s) => SECTIONS[s].map(key => ({ key })),
            getPref: (k) => prefs[k], cortexActionToast: (m, fn, l) => toasts.push({ m, fn, l }), renderNavChrome() { sb.drawn = (sb.drawn || 0) + 1; }
        }
    });
    sb.ctx.document.hidden = false;
    sb.ctx.setTimeout = (f) => { f(); return 0; };
    sb.load('js/core/usage.js');
    return Object.assign(sb, { U: sb.ctx.CortexUsage, L: sb.ctx.CortexUsage.logic, toasts, prefs });
}
const { L } = usage();
const at = (s) => new Date(s);
// visits: [[module, 'YYYY-MM-DDTHH:MM', minutes]]
const history = (visits, since) => {
    const d = L.normalize(null);
    visits.forEach(([k, t, min = 5]) => L.add(d, k, at(t), { opens: 1, seconds: min * 60 }));
    if (since) d.since = since;
    return d;
};
const days = (from, n, step = 1) => Array.from({ length: n }, (_, i) => {
    const d = new Date(`${from}T12:00:00`); d.setDate(d.getDate() + i * step);
    return L.dayOf(d);
});

test('the sections are the ones of the app', () => {
    assert.deepEqual(Object.keys(SECTIONS), ['today', 'plan', 'notes', 'study', 'anki', 'money', 'gym', 'food', 'ai']);
    assert.ok(SECTIONS.study.includes('uni') && SECTIONS.plan.length === 3);
});

test('a visit counts after five seconds, and only while you are there', () => {
    const { U, ctx, mem } = usage();
    U.enter('money');
    ctx.document.hidden = true; U.tick(5); U.tick(5);
    assert.equal(mem.cortex_usage, undefined, 'nothing while hidden');
    ctx.document.hidden = false; U.tick(5);
    U.enter('gym');                                  // one look, gone at once
    U.enter('notes'); U.tick(5); U.tick(5);
    U.enter('today');
    const day = JSON.parse(mem.cortex_usage).days['2026-12-11'];
    assert.deepEqual([day.money.o, day.notes.o, day.notes.s, day.gym], [1, 1, 10, undefined]);
});

test('the same module twice in a row is one visit', () => {
    const { U, mem } = usage();
    U.enter('money'); U.tick(5);
    U.enter('money'); U.tick(5); U.tick(5);
    assert.equal(JSON.parse(mem.cortex_usage).days['2026-12-11'].money.o, 1);
});

test('usually now: what you open at this time, on at least three days', () => {
    const d = history([
        ...days('2026-12-07', 4).map(x => ['uni', `${x}T09:30`, 40]),   // Mon–Thu morning
        ...days('2026-12-07', 4).map(x => ['money', `${x}T21:00`, 10]),        // evenings
        ...days('2026-12-09', 2).map(x => ['gym', `${x}T08:00`, 60])           // two mornings only
    ]);
    assert.deepEqual(plain(L.usual(d, at('2026-12-11T10:00:00'), ALL)), ['uni']);
    assert.deepEqual(plain(L.usual(d, at('2026-12-11T21:30:00'), ALL)), ['money']);
    assert.deepEqual(plain(L.usual(d, at('2026-12-11T17:00:00'), ALL)), []);
    assert.deepEqual(plain(L.usual(d, at('2026-12-11T10:00:00'), ['money'])), [], 'modules that are off never come up');
});

test('usually now does not move because of what you are doing today', () => {
    const d = history(days('2026-12-08', 3).map(x => ['notes', `${x}T10:00`]));
    const before = plain(L.usual(d, at('2026-12-11T10:00:00'), ALL));
    for (let i = 0; i < 20; i++) L.add(d, 'diet', at('2026-12-11T09:00:00'), { opens: 1, seconds: 600 });
    assert.deepEqual(plain(L.usual(d, at('2026-12-11T10:00:00'), ALL)), before);
});

test('less used: three weeks without opening a section, never Today, never after a holiday', () => {
    const busy = days('2026-11-10', 31).flatMap(x => [['today', `${x}T09:00`], ['plan', `${x}T09:05`], ['uni', `${x}T15:00`]]);
    const d = history([...busy, ['gym', '2026-11-15T18:00'], ['money', '2026-12-01T18:00'], ['notes', '2026-12-09T18:00']], '2026-11-10');
    assert.deepEqual(plain(L.quiet(d, '2026-12-11', SECTIONS)), ['gym', 'food']);
    d.keep = ['gym', 'food'];
    assert.deepEqual(plain(L.quiet(d, '2026-12-11', SECTIONS)), [], 'one you asked to keep');
    // counting for two weeks only: too early to say
    assert.deepEqual(plain(L.quiet(history(busy, '2026-11-28'), '2026-12-11', SECTIONS)), []);
    // a new section (AI, December 2026) is not folded before it is three weeks old, then it can be
    const later = history(days('2026-12-10', 31).flatMap(x => [['today', `${x}T09:00`], ['plan', `${x}T09:05`], ['uni', `${x}T15:00`], ['gym', `${x}T18:00`], ['diet', `${x}T13:00`], ['notes', `${x}T10:00`], ['money', `${x}T20:00`]]), '2026-12-10');
    assert.deepEqual(plain(L.quiet(later, '2027-01-05', SECTIONS)), [], 'AI is twenty days old');
    assert.deepEqual(plain(L.quiet(later, '2027-01-08', SECTIONS)), ['anki', 'ai'], 'three weeks and never opened (Anki too, born 2026-12-18)');
    // two months away, one day back
    const away = history([['plan', '2026-10-10T09:00'], ['plan', '2026-12-11T09:00']], '2026-10-01');
    assert.deepEqual(plain(L.quiet(away, '2026-12-11', SECTIONS)), []);
});

test('phone bar: the two most used, and a place changes hands only for a clear winner', () => {
    const d = history([
        ...days('2026-12-01', 10).map(x => ['plan', `${x}T09:00`, 5]),
        ...days('2026-12-01', 10).map(x => ['money', `${x}T20:00`, 10]),
        ['notes', '2026-12-02T10:00']
    ]);
    assert.deepEqual(plain(L.slots(d, '2026-12-11', SECTIONS, null)), ['plan', 'money'], 'money takes the place of notes, plan stays put');
    const close = history([
        ...days('2026-12-01', 10).map(x => ['plan', `${x}T09:00`]), ...days('2026-12-01', 10).map(x => ['notes', `${x}T09:00`]),
        ...days('2026-11-30', 11).map(x => ['money', `${x}T09:00`])
    ]);
    assert.deepEqual(plain(L.slots(close, '2026-12-11', SECTIONS, ['plan', 'notes'])), ['plan', 'notes'], 'a little more is not enough');
    assert.deepEqual(plain(L.slots(L.normalize(null), '2026-12-11', SECTIONS, null)), ['plan', 'gym'], 'first day: as always');
    const noNotes = Object.fromEntries(Object.entries(SECTIONS).filter(([k]) => k !== 'notes'));
    assert.deepEqual(plain(L.slots(L.normalize(null), '2026-12-11', noNotes, ['plan', 'notes'])), ['plan', 'gym'], 'notes switched off on the phone: gym takes its place');
    assert.deepEqual(plain(L.slots(L.normalize(null), '2026-12-11', { today: ['today'], study: ['reading'] }, null)), ['study'], 'sections that are off leave no hole');
});

test('a folded section says so once, and comes back as soon as you open it', () => {
    const d = history(days('2026-11-10', 31).flatMap(x => ['plan', 'notes', 'uni', 'money'].map(k => [k, `${x}T09:00`])), '2026-11-10');
    const { U, toasts, mem } = usage({ store: { cortex_usage: JSON.stringify(d) } });
    assert.deepEqual(plain(U.quietSections()), ['gym', 'food']);
    U.quietSections();
    assert.equal(toasts.length, 1);
    U.enter('diet');
    assert.deepEqual(plain(U.quietSections()), ['gym']);
    // "Keep it there"
    const again = usage({ store: { cortex_usage: JSON.stringify(d) } });
    again.U.quietSections();
    again.toasts[0].fn();
    assert.deepEqual(plain(again.U.quietSections()), []);
    assert.deepEqual(JSON.parse(again.mem.cortex_usage).keep, ['gym', 'food']);
    assert.ok(mem.cortex_usage);
});

test('on the phone a place that changes hands says so, and can be put back for good', () => {
    const d = history(days('2026-12-01', 10).flatMap(x => [['plan', `${x}T09:00`], ['money', `${x}T20:00`, 20]]));
    const store = { cortex_usage: JSON.stringify(d) };
    const { U, ctx, toasts, mem } = usage({ store });
    ctx.document.body.classList.contains = () => true;
    assert.deepEqual(plain(U.slots()), ['plan', 'money']);
    assert.match(toasts[0].m, /^money is in the bar now/);
    toasts[0].fn();
    assert.deepEqual(plain(U.slots()), ['plan', 'gym']);
    assert.deepEqual(plain(usage({ now: '2026-12-12T10:00:00', store: { cortex_usage: mem.cortex_usage } }).U.slots()), ['plan', 'gym'], 'tomorrow too');
});

test('switched off, nothing moves; broken data starts again from zero', () => {
    const d = history(days('2026-11-10', 31).flatMap(x => ['money', 'uni'].map(k => [k, `${x}T10:00`])), '2026-11-10');
    const { U } = usage({ store: { cortex_usage: JSON.stringify(d) }, prefs: { adapt: false } });
    assert.deepEqual([plain(U.usualNow()), plain(U.quietSections()), plain(U.slots())], [[], [], ['plan', 'gym']]);
    assert.ok(U.summary().money.opens > 20, 'the numbers are still there in Settings');
    for (const bad of ['', 'nope', '[]', '{"days":[],"plan":7,"keep":{}}', 'null']) {
        const b = usage({ store: { cortex_usage: bad } });
        assert.deepEqual(plain(b.U.slots()), ['plan', 'gym'], bad);
    }
});

test('health, from before gym and food were two sections, becomes both', () => {
    const old = { since: '2026-11-01', days: {}, keep: ['health'], plan: { day: '2026-12-11', quiet: ['health'], slots: ['plan', 'health'] } };
    const n = L.normalize(old);
    assert.deepEqual(plain([n.keep, n.plan.quiet, n.plan.slots]), [['gym', 'food'], ['gym', 'food'], ['plan', 'gym']]);
});

test('old days are dropped, the numbers are never synced', () => {
    const d = history([['plan', '2026-09-01T10:00'], ['plan', '2026-12-10T10:00']]);
    assert.deepEqual(Object.keys(L.trim(d, '2026-12-11').days), ['2026-12-10']);
    const read = (f) => fs.readFileSync(new URL(`../src/js/core/${f}`, import.meta.url), 'utf8');
    assert.ok(read('cloud-sync.js').includes('version: SYNC_PAYLOAD_VERSION'), 'the sync payload is built there');
    assert.ok(!read('cloud-sync.js').includes('cortex_usage'));
    assert.match(read('prefs.js'), /LOOK_KEYS = \[[^\]]*'adapt'/, 'and the switch is per device too');
});
