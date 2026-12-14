// What the notes know: links, search, changes, two devices (src/js/core/notes-store.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/js/core/notes-store.js';
import '../src/js/core/sync-merge.js';
const N = globalThis.CortexNotes, M = globalThis.CortexMerge;

const at = (d, t = '10:00') => new Date(`${d}T${t}:00`);
const world = () => {
    const c = {};
    N.add(c, 'Analysis', '[[Limits]]\nA limit says where a function goes.\n\nSee [[Continuity]] #analysis', at('2026-12-01'));
    N.add(c, 'Analysis', '[[Continuity]]\nA function with no jumps. It uses limits at every point. #analysis', at('2026-12-02'));
    N.add(c, 'Ideas', 'Try spaced repetition for theorems\n- [ ] cards for [[Limits|the limits]]\n- [ ] ask [[Derivatives]]', at('2026-12-03'));
    N.add(c, 'Ideas', 'Buy a lamp', at('2026-12-04'));
    return c;
};

test('a text is read and written back the same, blank lines included', () => {
    const t = '=== [2026-12-14 | 10:35] ===\n[[Title]]\none\n\ntwo\n\n=== [2026-12-14 | 11:00 | pinned] ===\nthree';
    assert.equal(N.parse(t).length, 2);
    assert.equal(N.join(N.parse(t)), t);
    assert.equal(N.parse('old one\n\nold two').length, 2);
});

test('the header keeps the day, the pin and the last change, and the name of an imported note', () => {
    const h = N.readHead('2026-12-14 | 10:35 | pinned | edited 2026-12-15 09:10');
    assert.deepEqual([h.date, h.time, h.pinned, h.edited], ['2026-12-14', '10:35', true, '2026-12-15 09:10']);
    assert.equal(N.writeHead(h), '2026-12-14 | 10:35 | pinned | edited 2026-12-15 09:10');
    assert.equal(N.readHead('Chapter 1 | intro').label, 'Chapter 1 | intro');
});

test('the title is the link at the start, not a sentence that starts with a link', () => {
    assert.deepEqual(N.splitTitle('[[Limits]]\ntext'), { title: 'Limits', text: 'text' });
    assert.deepEqual(N.splitTitle('[[Limits]] Text on the same line'), { title: 'Limits', text: 'Text on the same line' });
    assert.equal(N.splitTitle('[[Physics]] is hard').title, '');
    assert.equal(N.withTitle('A [b] | c', 'x'), '[[A b c]]\nx');
});

test('links, who links here, and links to notes not written yet', () => {
    const ix = N.index(world()), limits = N.find(ix, 'LIMITS'), cont = N.find(ix, 'continuity');
    assert.equal(limits.title, 'Limits');
    assert.deepEqual(N.linked(ix, limits), [cont]);
    assert.deepEqual(N.backlinks(ix, cont), [limits]);
    assert.equal(N.backlinks(ix, limits).length, 1);
    assert.deepEqual([...ix.ghosts.values()].map(g => g.title), ['Derivatives']);
    assert.equal(ix.tags.get('analysis'), 2);
    assert.deepEqual(N.loose(ix).map(n => n.title), ['Buy a lamp']);
});

test('a title written without a link is found, and can become one', () => {
    const c = world(), ix = N.index(c), limits = N.find(ix, 'Limits'), cont = N.find(ix, 'Continuity');
    assert.deepEqual(N.mentions(ix, limits), [cont]);
    assert.deepEqual(N.linkable(ix, cont), [limits]);
    const next = N.change(c, cont, { body: N.linkUp(cont.body, 'Limits') }, at('2026-12-05'));
    assert.match(next.body, /It uses \[\[Limits\|limits\]\] at/);
    assert.equal(N.mentions(N.index(c), N.find(N.index(c), 'Limits')).length, 0);
});

test('tags: words only, not headings, code or numbers', () => {
    assert.deepEqual(N.tagsIn('# Title\n#maths and #uni/first, `#no` #12\n```\n#no2\n```'), ['maths', 'uni/first']);
});

test('search: every word and tag must be there, the title comes first', () => {
    const ix = N.index(world());
    assert.deepEqual(N.search(ix, 'limit').map(r => r.note.title)[0], 'Limits');
    assert.deepEqual(N.search(ix, '#analysis jumps').map(r => r.note.title), ['Continuity']);
    assert.equal(N.search(ix, 'zzz').length, 0);
    assert.equal(N.search(ix, '').length, 4);
});

test('alike and about: notes on the same thing come out first', () => {
    const c = {};
    N.add(c, 'A', '[[Chain rule]]\nThe derivative of a composed function is the product of the derivatives.', at('2026-01-01'));
    N.add(c, 'A', '[[Product rule]]\nThe derivative of a product of two functions.', at('2026-01-02'));
    N.add(c, 'B', '[[Pasta]]\nBoil the water, add salt, cook for nine minutes.', at('2026-01-03'));
    N.add(c, 'B', '[[Train to Milan]]\nLeaves at nine, seat by the window.', at('2026-01-04'));
    const ix = N.index(c);
    assert.equal(N.related(ix, N.find(ix, 'Chain rule'))[0].note.title, 'Product rule');
    assert.equal(N.about(ix, 'how do I find the derivative of a product?')[0].note.title, 'Product rule');
    assert.equal(N.about(ix, 'what is pasta good for?')[0].note.title, 'Pasta');
    assert.deepEqual(N.related(ix, N.find(ix, 'Train to Milan')), []);      // "nine" alone is chance
});

test('a change keeps the note in its place, with its id, and says when', () => {
    const c = world(), n = N.find(N.index(c), 'Limits');
    const m = N.change(c, n, { body: '[[Limits]]\nnew text\n\n=== [not a header]' }, at('2026-12-09', '08:30'));
    assert.equal(m.id, n.id);
    assert.equal(m.edited, '2026-12-09 08:30');
    assert.equal(N.parse(c.Analysis).length, 2);
    const p = N.change(c, m, { pinned: true });
    assert.ok(p.pinned && p.edited === '2026-12-09 08:30');
    const moved = N.change(c, p, { folder: 'Ideas' });
    assert.equal(moved.id, n.id);
    assert.equal(moved.folder, 'Ideas');
    assert.deepEqual([N.parse(c.Analysis).length, N.parse(c.Ideas).length], [1, 3]);
    assert.equal(N.change(c, moved, { body: '' }), null);
    assert.equal(N.parse(c.Ideas).length, 2);
});

test('an old note without a header gets one when it changes, or it would stick to the one above', () => {
    const c = { A: 'first\n\nsecond' }, ix = N.index(c);
    N.change(c, ix.notes[0], { body: 'first\n\nwith a blank line' }, at('2026-12-09'));
    assert.deepEqual(N.parse(c.A).map(x => x.body), ['second', 'first\n\nwith a blank line']);
    assert.ok(N.parse(c.A)[1].head.startsWith('2026-12-09'));
});

test('a new title takes its links with it', () => {
    const c = world();
    assert.equal(N.renameLinks(c, 'Limits', 'Limits of functions'), 1);
    assert.match(c.Ideas, /\[\[Limits of functions\|the limits\]\]/);
    assert.match(c.Analysis, /^=== .*\n\[\[Limits\]\]/);      // its own title is changed by who renames it
});

test('a folder renamed takes the ones inside with it', () => {
    const c = { Uni: 'a', 'Uni / Maths': 'b', University: 'c' };
    const cats = N.renameFolder(c, ['Uni', 'Uni / Maths', 'University'], 'Uni', 'Study');
    assert.deepEqual(cats, ['Study', 'Study / Maths', 'University']);
    assert.deepEqual(Object.keys(c).sort(), ['Study', 'Study / Maths', 'University']);
});

test('two devices in the same folder: both notes stay', () => {
    const base = { notesContent: { A: '=== [2026-12-01 | 10:00] ===\none' } };
    const phone = { notesContent: { A: `${base.notesContent.A}\n\n=== [2026-12-02 | 09:00] ===\nfrom the phone` } };
    const pc = { notesContent: { A: '=== [2026-12-01 | 10:00 | edited 2026-12-02 09:00] ===\none, changed\n\n=== [2026-12-02 | 09:00] ===\nfrom the computer' } };
    const { merged, conflicts } = M.mergeStates(base, pc, phone, { localWins: true });
    assert.deepEqual(N.parse(merged.notesContent.A).map(c => c.body), ['one, changed', 'from the computer', 'from the phone']);
    assert.equal(conflicts.length, 0);
});

test('two devices on the same note: one stays, the other is kept among the conflicts; a deleted note stays deleted', () => {
    const base = { notesContent: { A: '=== [2026-12-01 | 10:00] ===\none\n\n=== [2026-12-01 | 11:00] ===\ntwo' } };
    const a = { notesContent: { A: '=== [2026-12-01 | 10:00] ===\none A\n\n=== [2026-12-01 | 11:00] ===\ntwo' } };
    const b = { notesContent: { A: '=== [2026-12-01 | 10:00] ===\none B' } };
    const { merged, conflicts } = M.mergeStates(base, a, b, { localWins: false });
    assert.deepEqual(N.parse(merged.notesContent.A).map(c => c.body), ['one B']);
    assert.equal(conflicts[0].discarded, 'one A');
});

// ---------------------------------------------------------------- files

test('out as files and back in: the same notes, with day, pin, title and links', () => {
    const c = world();
    N.add(c, 'Analysis / Exercises', '[[What is f/g?]]\nA quotient', at('2026-12-05'), { pinned: true });
    N.add(c, 'Ideas', 'Buy a lamp', at('2026-12-06'));      // the same words twice: two files
    const files = N.toFiles(c), back = {};
    assert.equal(files.length, 6);
    assert.equal(new Set(files.map(f => f.path.toLowerCase())).size, 6);
    assert.ok(files.some(f => f.path === 'Cortex/Analysis/Limits.md'));
    assert.ok(files.some(f => f.path === 'Cortex/Analysis/Exercises/What is f-g-.md' && /aliases: \["What is f\/g\?"\]/.test(f.text)));
    const items = files.map(f => N.fromFile(f.path, f.text, f.when));
    assert.equal(N.takeIn(back, items), 5);                 // (the second lamp says nothing new)
    ['Analysis', 'Analysis / Exercises'].forEach(f => assert.equal(back[f], c[f]));
    const idea = N.index(back).notes.find(n => n.title === 'Buy a lamp');
    assert.equal(idea.name, '');
    assert.equal(N.takeIn(back, items), 0);
});

test('a note of Obsidian: its name is the title, the properties become tags and day, --- does not cut it', () => {
    const x = N.fromFile('Vault/Maths/Limits.md', '---\ntags:\n  - analysis\n  - week-3\ncreated: 2026-10-02T09:15:00\n---\n# Limits\n\nSee [[Continuity]].\n\n---\n\nMore. #analysis\n');
    assert.deepEqual([x.folder, x.date, x.time], ['Imported / Vault / Maths', '2026-10-02', '09:15']);
    assert.equal(x.body, '[[Limits]]\nSee [[Continuity]].\n\n---\n\nMore. #analysis\n\n#week-3');
    // a first heading that is not the title stays, and the file has its own day
    const y = N.fromFile('Proof.md', '# Step one\nGo', '2026-09-01 18:00');
    assert.deepEqual([y.body, y.date, y.time], ['[[Proof]]\n# Step one\nGo', '2026-09-01', '18:00']);
});

test('a page of Notion: no long number in the name, links between pages become links', () => {
    const id = '0123456789abcdef0123456789abcdef';
    const x = N.fromFile(`Export-12ab-34/Study ${id}/A very long ti ${id}.md`, `# A very long title\n\nGo to [that one](Study%20${id}/Other%20page%20${id}.md) or [out](https://example.com/a.md)`);
    assert.equal(x.folder, 'Imported / Study');
    assert.equal(x.body, '[[A very long title]]\nGo to [[Other page|that one]] or [out](https://example.com/a.md)');
});
