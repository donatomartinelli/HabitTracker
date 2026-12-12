// The Help page (js/core/help.js) must stay true: every example in it is something Cortex really
// understands, and every command, Settings section, tab, Today card, HUD card and global shortcut
// is in it. When Cortex grows, this test says what the Help is missing. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cortexCore } from './helpers/sandbox.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

// The text of a declaration that starts with `marker`, up to its matching closing brace
function block(src, marker) {
    const a = src.indexOf(marker);
    assert.ok(a >= 0, `not found: ${marker}`);
    const open = src.indexOf(marker.trim().endsWith('[') ? '[' : '{', a + marker.length - 1);
    const [o, c] = src[open] === '[' ? ['[', ']'] : ['{', '}'];
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === o) depth++;
        else if (src[i] === c && --depth === 0) return src.slice(a, i + 1);
    }
    throw new Error(`unclosed: ${marker}`);
}

const workspace = read('js/core/workspace.js');
const sb = cortexCore({ now: '2026-12-07T10:00:00' });
sb.run(block(workspace, 'const dashboardModules = {') + '; const ALL_MODULE_KEYS = Object.keys(dashboardModules);');
sb.run(block(workspace, 'function resolveModuleKeyFromText(rawText) {'));
sb.run('customAliases = {}; workspacePresets = [];');
sb.load('js/core/nl-parser.js', 'js/core/dsl.js', 'js/core/help.js');
const { ctx } = sb;
const { CHAPTERS, search } = ctx.CortexHelp;

// A little of your data, so that "move dentist…" and "fatto anal" have something to find
const items = [
    { id: 'e_1', kind: 'event', title: 'Dentist', date: '2026-12-08', start: 900, end: 960 },
    { id: 'e_2', kind: 'event', title: 'Dentista', date: '2026-12-11', start: 600, end: 660 },
    { id: 't_1', kind: 'task', title: 'Studio analisi', date: '2026-12-07', done: false },
    { id: 't_2', kind: 'task', title: 'Duolingo', date: '2026-12-07', done: false },
    { id: 't_3', kind: 'todo', title: 'Pagare affitto', date: '2026-12-07', done: false }
];
const nlCtx = { today: '2026-12-07', now: 600, items, busyOn: () => [], noteCategories: ['Ideas', 'Idee'] };

const rows = [];
CHAPTERS.forEach(ch => ch.groups.forEach(g => g.rows.forEach(r => rows.push({ ch, g, r }))));
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const allText = fold(CHAPTERS.map(ch => [ch.title, ch.intro, ...ch.groups.map(g => [g.title, g.note, ...g.rows.map(r => [r.k, r.c, r.d, ...r.ex, ...r.aka].join(' '))].join(' '))].join(' ')).join(' '));

test('every example is something Cortex understands', () => {
    const bad = [];
    rows.forEach(({ ch, r }) => r.ex.forEach(ex => {
        if (ctx.isValidDslCommand(ex)) return;
        const parsed = ctx.CortexNL.interpret(ex, nlCtx);
        if (!parsed.length || !parsed[0].cmd) bad.push(`${ch.title}: "${ex}"`);
    }));
    assert.deepEqual(bad, [], 'examples nothing understands');
});

test('every command is in the Help', () => {
    const dsl = read('js/core/dsl.js');
    const fn = dsl.slice(dsl.indexOf('function isValidDslCommand'), dsl.indexOf('function getContextualSuggestions'));
    const verbs = [...fn.matchAll(/case '([^']+)':/g)].map(m => m[1]);
    assert.ok(verbs.length > 40, 'the command list was read');
    const known = new Set();
    rows.forEach(({ r }) => {
        if (r.c) known.add(r.c.split(/\s+/)[0].toLowerCase());
        r.aka.forEach(a => known.add(a.toLowerCase()));
        r.ex.forEach(x => known.add(x.split(/\s+/)[0].toLowerCase()));
    });
    const missing = verbs.filter(v => !known.has(v));
    assert.deepEqual(missing, [], 'commands the Help does not mention');
    const specVerbs = [...sb.run('DSL_COMMAND_SPECS')].map(s => s.verb).filter(v => !known.has(v));
    assert.deepEqual(specVerbs, [], 'completions the Help does not mention');
    ['help', 'aiuto', 'guida', '?'].forEach(w => assert.ok(known.has(w), w));
});

test('every Settings section is in the Help', () => {
    const settings = CHAPTERS.find(c => c.id === 'settings');
    const labels = new Set(settings.groups.flatMap(g => g.rows.map(r => r.k)));
    const sections = [...block(read('js/core/settings-page.js'), 'const SECTIONS = [').matchAll(/label:\s*'([^']+)'/g)].map(m => m[1]);
    assert.ok(sections.length >= 12);
    assert.deepEqual(sections.filter(s => !labels.has(s)), []);
});

test('every section has its chapter, and every tab its part', () => {
    sb.run(block(read('js/core/navigator.js'), 'const NAV_SECTIONS = {') + ';');
    const nav = sb.run('NAV_SECTIONS');
    const missing = [];
    Object.values(nav).forEach(sec => {
        const ch = CHAPTERS.find(c => c.title === sec.label);
        if (!ch) { missing.push(sec.label); return; }
        sec.tabs.forEach(t => { if (!ch.groups.some(g => g.title === t.label)) missing.push(`${sec.label} → ${t.label}`); });
    });
    assert.deepEqual(missing, []);
});

test('every Today card, HUD card and global shortcut is in the Help', () => {
    const prefs = read('js/core/prefs.js');
    const today = CHAPTERS.find(c => c.id === 'today').groups.find(g => g.title === 'Overview');
    const todayCards = [...block(prefs, 'const TODAY_CARD_DEFS = [').matchAll(/label:\s*'([^']+)'/g)].map(m => m[1]);
    assert.deepEqual(todayCards.filter(l => !today.rows.some(r => r.k === l)), [], 'Today cards');
    const hudCards = [...block(prefs, 'const HUD_CARD_DEFS = [').matchAll(/label:\s*'([^']+)'/g)].map(m => m[1]);
    assert.deepEqual(hudCards.filter(l => !allText.includes(fold(l))), [], 'HUD cards');
    const keys = CHAPTERS.find(c => c.id === 'keys');
    const shortcuts = [...read('js/core/desktop.js').matchAll(/\{ keys: '([^']+)'/g)].map(m => m[1]);
    assert.ok(shortcuts.length >= 3);
    assert.deepEqual(shortcuts.filter(k => !keys.groups.some(g => g.rows.some(r => r.k === `{${k}}`))), [], 'global shortcuts');
});

test('search: any word, accents or not', () => {
    assert.ok(search('sfondo').some(h => h.r.k === 'Background'));
    assert.equal(search('siri').length, 0);      // gone from Cortex
    assert.ok(search('lunedi').some(h => h.r.ex.includes('ogni lunedì alle 18 palestra')));
    assert.ok(search('piggy bank').length >= 1);
    assert.equal(search('   ').length, 0);
    assert.equal(search('zzzqqq').length, 0);
    // in Italian too
    assert.ok(search('sveglia').some(h => h.r.k === '“Cortex Sera”'));
    assert.ok(search('salvadanaio').some(h => h.r.k === 'Piggy banks'));
    assert.ok(search('annulla').length >= 2);
});

test('help, aiuto, guida and ? open it; a word searches it', () => {
    assert.equal(ctx.parseHelpCommand('?'), '');
    assert.equal(ctx.parseHelpCommand('help'), '');
    assert.equal(ctx.parseHelpCommand('Aiuto'), '');
    assert.equal(ctx.parseHelpCommand('guida sveglia'), 'sveglia');
    assert.equal(ctx.parseHelpCommand('helpful'), null);
    assert.equal(ctx.parseHelpCommand('call mum'), null);
    assert.ok(ctx.isValidDslCommand('help piggy bank'));
});

test('a sentence that starts like a command is still a sentence', () => {
    // "gym", "domani", "today"… alone are commands; followed by anything else they are sentences
    ['gym every monday and thursday at 6pm', 'domani dentista alle 15', 'today call mum', 'money for the trip 40€', 'plan the week']
        .forEach(s => assert.equal(ctx.isValidDslCommand(s), false, s));
    assert.equal(ctx.CortexNL.interpret('domani dentista alle 15', nlCtx)[0].cmd, 'event @2026-12-08 15:00-16:00 dentista');
    ['gym', 'gym done', 'domani', 'today', 'hud off', 'red on', 'plan', 'plan tomorrow', 'diet @domani', 'schedule @2026-12-24', 'uni info', 'read 20', 'money']
        .forEach(s => assert.equal(ctx.isValidDslCommand(s), true, s));
});
