// --- js/core/notes-store.js ---
// WHAT THE NOTES KNOW. No screen here: only text and what can be worked out from it.
//
// A folder is one text (notesContent[folder]), its notes one after the other, each under a header:
//     === [2026-12-14 | 10:35 | pinned | edited 2026-12-15 09:10] ===
//     [[Title]]
//     the text, in Markdown
// The Claude connector (supabase/functions/claude/tools.js) and the import read and write the same thing.
// [[Title]] links to a note, #word is a tag, @2026-12-14 a day.
//
// CortexNotes.index(notesContent) gives everything at once: the notes, who links to whom, the tags,
// the links to notes that do not exist yet. The rest works on that.

(function (root) {
    'use strict';

    const HEADER = /^===\s*\[(.*?)\]\s*===\s*\n?([\s\S]*)$/;
    const LINK = /(!?)\[\[([^\[\]\n]+?)\]\]/g;
    const TAG = /(^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]+)/gu;
    const DAY = /^\d{4}-\d{2}-\d{2}$/;

    // ---------------------------------------------------------------- text ⇄ notes

    function parse(text) {
        const cards = [];
        String(text || '').trim().split(/\n\n+/).forEach(chunk => {
            const t = chunk.trim(), h = HEADER.exec(t), last = cards[cards.length - 1];
            if (!t) return;
            if (h) cards.push({ head: h[1].trim(), body: (h[2] || '').trim() });
            else if (last && last.head) last.body = last.body ? `${last.body}\n\n${t}` : t;
            else cards.push({ head: '', body: t });
        });
        return cards;
    }
    // (the old ones with no header go first: after one that has it, they would become part of it)
    const join = (cards) => [...cards.filter(c => !c.head), ...cards.filter(c => c.head)].map(c => (c.head ? `=== [${c.head}] ===\n${c.body.trim()}` : c.body.trim())).filter(Boolean).join('\n\n');
    // A line that looks like a header would cut the note in two
    const clean = (body) => String(body || '').replace(/\r\n?/g, '\n').replace(/^===(?=\s*\[)/gm, '==').trim();

    // The header: the day and the time, then what else is known. An imported note can have a name there instead
    function readHead(head) {
        const out = { date: '', time: '', pinned: false, edited: '', label: '' };
        String(head || '').split('|').map(s => s.trim()).filter(Boolean).forEach((p, i) => {
            if (i === 0 && DAY.test(p)) out.date = p;
            else if (i === 1 && out.date && /^\d{1,2}:\d{2}$/.test(p)) out.time = p;
            else if (p === 'pinned') out.pinned = true;
            else if (/^edited /.test(p)) out.edited = p.slice(7);
            else out.label = out.label ? `${out.label} | ${p}` : p;
        });
        return out;
    }
    const writeHead = (h) => [h.date, h.date && h.time, h.label, h.pinned && 'pinned', h.edited && `edited ${h.edited}`].filter(Boolean).join(' | ');

    // The same thing written in different ways: "Analisi 2", "analisi  2", "Análisi 2"
    const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const plain = (s) => String(s || '').replace(LINK, (m, e, t) => shownOf(t)).replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s+/, '').replace(/^\[!(\w+)\][+-]?\s*/, '')
        .replace(/\$(?![\s$])([^$\n]*?[^\s\\$])\$(?!\d)/g, '$1').replace(/[*`~]+|==|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '').trim();
    const targetOf = (inner) => inner.split('|')[0].split('#')[0].trim();
    const shownOf = (inner) => (inner.includes('|') ? inner.split('|').slice(1).join('|') : inner).trim();

    // A note starting with [[Title]] has that title; "[[Physics]] is hard" is a sentence that starts with a link
    function splitTitle(body) {
        const m = /^\[\[([^\[\]\n]+?)\]\][ \t]*([^\n]*)/.exec(body || '');
        if (m && !/^[\p{Ll},.;:!?)']/u.test(m[2])) return { title: targetOf(m[1]) || m[1], text: (m[2] ? `${m[2]}${body.slice(m[0].length)}` : body.slice(m[0].length)).replace(/^\n+/, '') };
        return { title: '', text: body || '' };
    }
    const withTitle = (title, text) => clean(title.trim() ? `[[${title.trim().replace(/[\[\]|#\n]+/g, ' ').replace(/\s+/g, ' ').trim()}]]\n${text}` : text);

    const linksIn = (text) => [...String(text || '').matchAll(LINK)].map(m => targetOf(m[2])).filter(Boolean);
    function tagsIn(text) {
        const body = String(text || '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
        return [...new Set([...body.matchAll(TAG)].map(m => m[2].toLowerCase()).filter(t => !/^\d+$/.test(t)))];
    }

    // ---------------------------------------------------------------- the index

    let known = new Map();      // folder → { text, notes }: a folder not changed is not read again
    let serial = 0;
    const newId = () => `n${++serial}`;

    function readFolder(folder, text) {
        const old = known.get(folder);
        if (old && old.text === text) return old.notes;
        const before = old ? [...old.notes] : [];
        const notes = parse(text).map((c, at) => {
            const h = readHead(c.head), { title, text: rest } = splitTitle(c.body);
            const first = rest.split('\n').map(plain).find(Boolean) || '';
            const name = title || h.label || (/^#\s+\S/.test(rest) ? plain(rest.split('\n')[0]) : '');
            return {
                id: '', folder, at, head: c.head, body: c.body, text: rest, date: h.date, time: h.time, pinned: h.pinned, edited: h.edited,
                name, title: name || (first.length > 70 ? `${first.slice(0, 68).trim()}…` : first) || 'Empty note',
                when: h.edited || [h.date, h.time].filter(Boolean).join(' '),
                links: linksIn(title ? rest : c.body), tags: tagsIn(rest)
            };
        });
        // the same note keeps its id when the folder changes around it, or its own text does
        const take = (n, same) => { const i = before.findIndex(o => o && same(o)); if (i < 0) return; n.id = before[i].id; before[i] = null; };
        notes.forEach(n => take(n, o => o.head === n.head && o.body === n.body));
        const day = (x) => x.head.split('|').slice(0, 2).join('|').trim();
        notes.forEach(n => { if (!n.id) take(n, o => n.head && day(o) === day(n)); });
        notes.forEach(n => { if (!n.id) take(n, o => o.name && o.name === n.name); });
        notes.forEach(n => { if (!n.id) n.id = newId(); });
        known.set(folder, { text, notes });
        return notes;
    }

    let last = null;
    function index(content) {
        const folders = Object.keys(content || {}).filter(f => typeof content[f] === 'string' && content[f].trim());
        [...known.keys()].forEach(f => { if (!folders.includes(f)) known.delete(f); });
        const parts = folders.map(f => readFolder(f, content[f]));
        // nothing changed: the same answer
        if (last && last.parts.length === parts.length && parts.every((p, i) => p === last.parts[i])) return last;
        const notes = parts.flat(), byId = new Map(notes.map(n => [n.id, n])), byTitle = new Map(), from = new Map(), ghosts = new Map(), tags = new Map();
        const newer = (a, b) => (b.when || '').localeCompare(a.when || '') || b.at - a.at;
        // two notes with one title: the link goes to the one changed last
        [...notes].sort(newer).forEach(n => { const k = fold(n.name || n.title); if (k && !byTitle.has(k)) byTitle.set(k, n); });
        notes.forEach(n => {
            n.tags.forEach(t => tags.set(t, (tags.get(t) || 0) + 1));
            new Set(n.links.map(fold)).forEach(k => {
                const to = byTitle.get(k);
                if (to) { if (to !== n) from.set(to.id, [...(from.get(to.id) || []), n]); }
                else ghosts.set(k, { title: n.links.find(l => fold(l) === k), from: [...((ghosts.get(k) || {}).from || []), n] });
            });
        });
        last = { parts, notes, byId, byTitle, from, ghosts, tags, newest: [...notes].sort(newer), words: null };
        return last;
    }

    const find = (ix, title) => ix.byTitle.get(fold(title)) || null;
    const backlinks = (ix, n) => ix.from.get(n.id) || [];
    const linked = (ix, n) => [...new Set(n.links.map(l => find(ix, l)).filter(x => x && x !== n))];
    // Nobody links to it and it links to nobody, no tag: easy to lose
    const loose = (ix) => ix.newest.filter(n => !DAY.test(n.name) && !n.tags.length && !linked(ix, n).length && !backlinks(ix, n).length);

    // The words around something: to show where it was found
    function around(text, word, size = 70) {
        const flat = plain(String(text || '').replace(/\n+/g, ' · ')), i = fold(flat).indexOf(fold(word));
        if (i < 0) return flat.slice(0, size * 2);
        const a = Math.max(0, i - size);
        return `${a ? '…' : ''}${flat.slice(a, i + word.length + size)}${i + word.length + size < flat.length ? '…' : ''}`;
    }

    // Notes that say the title of this one without linking to it
    const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wholeWord = (title) => new RegExp(`(^|[^\\p{L}\\p{N}\\[])(${escapeRe(title)})(?![\\p{L}\\p{N}\\]|])`, 'iu');
    function mentions(ix, n) {
        if (!n.name || n.name.length < 4) return [];
        const re = wholeWord(n.name), k = fold(n.name);
        return ix.newest.filter(o => o !== n && !o.links.some(l => fold(l) === k) && re.test(o.text));
    }
    // The titles written in a text that are not links yet
    function linkable(ix, n) {
        const have = new Set(n.links.map(fold));
        return [...ix.byTitle.values()].filter(o => o !== n && o.name && o.name.length >= 4 && !have.has(fold(o.name)) && wholeWord(o.name).test(n.text)).slice(0, 8);
    }
    // Puts [[ ]] around the first time a title is written
    const linkUp = (body, title) => {
        const start = splitTitle(body).title ? body.indexOf(']]') + 2 : 0;
        return body.slice(0, start) + body.slice(start).replace(wholeWord(title), (m, before, hit) => `${before}[[${fold(hit) === fold(title) && hit !== title ? `${title}|${hit}` : hit}]]`);
    };

    // ---------------------------------------------------------------- alike, and search

    const STOP = new Set(('il lo la i gli le un uno una di a da in con su per tra fra e o ma se non che chi cui come dove quando quindi anche piu del dello della dei degli delle al allo alla ai agli alle dal dalla dai nel nella nei nelle sul sulla sui sono sei siamo essere ha ho hai hanno avere si ci vi ne mi ti questo questa questi queste quello quella ogni tutto tutti molto poi gia ancora solo sempre puo fare fatto era quale quanto '
        + 'the an and or but if not of to from at by for with on into over about as is are was were be been being it its this that these those there here he she they we you my your our their what which who when where how why can could should would will just also more most some any all each than then so do does did done have has had one two').split(' '));
    const wordsOf = (text) => fold(String(text || '').replace(/\$[^$]*\$/g, ' ')).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
        .map(w => (w.length > 5 ? w.replace(/(zioni|zione|mente|ing|ed|es|s|[aeio])$/, '') : w.length > 4 ? w.replace(/[aeios]$/, '') : w));

    // Every note as the weight of its words: rare words say more
    function vectors(ix) {
        if (ix.words) return ix.words;
        const counts = ix.notes.map(n => {
            const m = new Map(), add = (w, k) => m.set(w, (m.get(w) || 0) + k);
            wordsOf(n.text).forEach(w => add(w, 1));
            wordsOf(n.name).forEach(w => add(w, 3));
            n.tags.forEach(t => add(`#${t}`, 4));
            return m;
        });
        const inNotes = new Map();
        counts.forEach(m => m.forEach((_, w) => inNotes.set(w, (inNotes.get(w) || 0) + 1)));
        const total = ix.notes.length, idf = (w) => Math.log((1 + total) / (1 + (inNotes.get(w) || 0))) + 0.1;
        const of = new Map();
        counts.forEach((m, i) => {
            let sum = 0;
            m.forEach((c, w) => { const v = (1 + Math.log(c)) * idf(w); m.set(w, v); sum += v * v; });
            of.set(ix.notes[i].id, { m, size: Math.sqrt(sum) || 1 });
        });
        ix.words = { of, idf };
        return ix.words;
    }
    function likeness(a, b, least = 1) {
        const [s, l] = a.m.size < b.m.size ? [a, b] : [b, a];
        let dot = 0, same = 0;
        s.m.forEach((v, w) => { const o = l.m.get(w); if (o) { dot += v * o; same += w[0] === '#' ? 2 : 1; } });
        return same < Math.min(least, s.m.size) ? 0 : dot / (a.size * b.size);
    }
    // The notes closest to this one that are not linked to it yet (one word in common is chance)
    function related(ix, n, max = 5) {
        const { of } = vectors(ix), me = of.get(n.id), near = new Set([n, ...linked(ix, n), ...backlinks(ix, n)]);
        if (!me) return [];
        return ix.notes.filter(o => !near.has(o)).map(o => ({ note: o, score: likeness(me, of.get(o.id), 2) })).filter(x => x.score > 0.09).sort((a, b) => b.score - a.score).slice(0, max);
    }
    // The notes a question is about: not all the words have to be there
    function about(ix, question, max = 12) {
        const { of, idf } = vectors(ix), m = new Map();
        wordsOf(question).forEach(w => m.set(w, idf(w)));
        tagsIn(` ${question}`).forEach(t => m.set(`#${t}`, 4));
        const me = { m, size: Math.sqrt([...m.values()].reduce((a, v) => a + v * v, 0)) || 1 };
        const hits = ix.notes.map(o => ({ note: o, score: likeness(me, of.get(o.id)) })).filter(x => x.score > 0.03).sort((a, b) => b.score - a.score).slice(0, max);
        // and what they link to: often the answer is one step away
        const got = new Set(hits.map(h => h.note));
        hits.slice(0, 3).flatMap(h => linked(ix, h.note)).forEach(n => { if (got.size < max && !got.has(n)) { got.add(n); hits.push({ note: n, score: 0.02 }); } });
        return hits;
    }

    // "limits #analysis" → every word and every tag must be there; first where the title says it
    function search(ix, query) {
        const tags = tagsIn(` ${query}`), words = fold(String(query || '').replace(TAG, ' ')).split(' ').filter(Boolean);
        if (!tags.length && !words.length) return ix.newest.map(note => ({ note, score: 0, where: '' }));
        return ix.newest.map((n, i) => {
            if (!tags.every(t => n.tags.some(x => x === t || x.startsWith(`${t}/`)))) return null;
            const title = fold(n.title), text = fold(n.text), place = fold(n.folder), tag = n.tags.join(' ');
            let score = 0, where = '';
            for (const w of words) {
                if (title === w) score += 30;
                else if (title.startsWith(w)) score += 20;
                else if (title.includes(w)) score += 12;
                else if (tag.includes(w)) score += 8;
                else if (text.includes(w)) { score += 4; where = where || around(n.text, w); }
                else if (place.includes(w)) score += 2;
                else return null;
            }
            if (words.length > 1 && title.includes(words.join(' '))) score += 15;
            return { note: n, score: score + (n.pinned ? 2 : 0) - i / (ix.notes.length + 1), where };
        }).filter(Boolean).sort((a, b) => b.score - a.score);
    }

    // ---------------------------------------------------------------- changes: they write in `content` and say where

    const stamp = (now) => { const p = (n) => String(n).padStart(2, '0'); return [`${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`, `${p(now.getHours())}:${p(now.getMinutes())}`]; };
    function add(content, folder, body, now = new Date(), more = {}) {
        const [date, time] = stamp(now), b = clean(body), cards = parse(content[folder]);
        if (!b) return null;
        content[folder] = join([...cards, { head: writeHead({ date, time, ...more }), body: b }]);
        const notes = readFolder(folder, content[folder]);
        return notes[notes.length - 1];
    }
    // patch: { body, folder, pinned }. The text left empty deletes the note
    function change(content, n, patch, now = new Date()) {
        const cards = parse(content[n.folder]), k = cards[n.at] && cards[n.at].head === n.head && cards[n.at].body === n.body ? n.at : cards.findIndex(c => c.head === n.head && c.body === n.body);
        if (k < 0) return null;
        const h = readHead(cards[k].head), body = patch.body === undefined ? cards[k].body : clean(patch.body);
        const to = patch.folder === undefined ? n.folder : patch.folder;
        if (patch.pinned !== undefined) h.pinned = patch.pinned;
        if (body !== cards[k].body) {
            const [date, time] = stamp(now);
            if (!h.date && !h.label) { h.date = date; h.time = time; }
            else if (`${date} ${time}` !== `${h.date} ${h.time}`) h.edited = `${date} ${time}`;
        }
        // without a header it would end up inside the note above it
        if (!h.date && !h.label) [h.date, h.time] = stamp(now);
        const next = { head: writeHead(h), body };
        if (!body) cards.splice(k, 1);
        else if (to === n.folder) cards[k] = next;
        else cards.splice(k, 1);
        content[n.folder] = join(cards);
        if (!body) return null;
        if (to === n.folder) { const same = readFolder(to, content[to]).filter(x => x.head === next.head && x.body === next.body); return same.find(x => x.id === n.id) || same[0] || null; }
        content[to] = join([...parse(content[to]), next]);
        readFolder(n.folder, content[n.folder]);
        const moved = readFolder(to, content[to]);
        moved[moved.length - 1].id = n.id;
        return moved[moved.length - 1];
    }
    // A title changed: the links to it follow. Gives back how many notes were touched
    function renameLinks(content, from, to) {
        const k = fold(from);
        let touched = 0;
        Object.keys(content).forEach(f => {
            if (typeof content[f] !== 'string' || !content[f].includes('[[')) return;
            let any = false;
            const cards = parse(content[f]).map(c => {
                // its own title is not a link
                const own = splitTitle(c.body).title ? c.body.indexOf(']]') + 2 : 0;
                const rest = c.body.slice(own).replace(LINK, (m, e, inner) => (fold(targetOf(inner)) === k ? `${e}[[${to}${inner.slice(inner.split(/[|#]/)[0].length)}]]` : m));
                if (rest === c.body.slice(own)) return c;
                any = true; touched++;
                return { head: c.head, body: c.body.slice(0, own) + rest };
            });
            if (any) content[f] = join(cards);
        });
        return touched;
    }
    // A folder changes name, with the ones inside it
    function renameFolder(content, categories, from, to) {
        const move = (f) => (f === from ? to : f.startsWith(`${from} / `) ? `${to}${f.slice(from.length)}` : f);
        Object.keys(content).forEach(f => {
            const t = move(f);
            if (t === f) return;
            content[t] = join([...parse(content[t]), ...parse(content[f])]);
            delete content[f];
        });
        return [...new Set(categories.map(move))];
    }

    // ---------------------------------------------------------------- two devices wrote in the same folder

    // The notes are put together one by one. Both changed the same one: `localWins` says which stays,
    // and `lost` is told about the other
    function merge(base, local, remote, localWins, lost) {
        const keyed = (text) => {
            const seen = {};
            return new Map(parse(text).map(c => { const k = c.head ? c.head.split('|').slice(0, 2).join('|').trim() : `~${c.body}`; seen[k] = (seen[k] || 0) + 1; return [`${k}#${seen[k]}`, c]; }));
        };
        const B = keyed(base), L = keyed(local), R = new Map();
        // written in the same minute on the two devices: they are two notes
        keyed(remote).forEach((c, k) => R.set(!B.has(k) && L.has(k) && L.get(k).body !== c.body ? `${k}+` : k, c));
        const eq = (a, b) => a === b || Boolean(a && b && a.head === b.head && a.body === b.body);
        const pick = (k) => {
            const b = B.get(k), l = L.get(k), r = R.get(k);
            if (!l) return b && eq(r, b) ? null : r;
            if (!r) return b && eq(l, b) ? null : l;
            if (eq(l, r)) return l;
            if (b && eq(l, b)) return r;
            if (b && eq(r, b)) return l;
            if (l.body === r.body || (b && r.body === b.body)) return l;
            if (b && l.body === b.body) return r;
            const [keep, drop] = localWins ? [l, r] : [r, l];
            if (lost) lost(k.replace(/#\d+\+?$/, ''), keep.body, drop.body);
            return keep;
        };
        return join([...L.keys(), ...[...R.keys()].filter(k => !L.has(k))].map(pick).filter(Boolean));
    }

    // ---------------------------------------------------------------- one file for each note, as Obsidian keeps them

    // A link in Obsidian goes to the name of the file: the file has the title of the note. What a file cannot
    // say (the day, the pin, a title with characters no file name can have) goes in the lines between --- on top
    const safe = (s) => String(s).replace(/[\\/:*?"<>|#^\[\]]+/g, '-').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 100).trim() || 'Untitled';
    function toFiles(content) {
        const taken = new Set();
        return index(content).notes.map(n => {
            const dir = ['Cortex', ...n.folder.split(' / ').map(safe)].join('/'), base = safe(n.name || n.title.replace(/…$/, ''));
            let name = base, i = 1;
            while (taken.has(`${dir}/${name}`.toLowerCase())) name = `${base} ${++i}`;
            taken.add(`${dir}/${name}`.toLowerCase());
            const top = [n.date && `created: ${[n.date, n.time].filter(Boolean).join(' ')}`, n.edited && `updated: ${n.edited}`, n.pinned && 'pinned: true',
                n.name !== name && `title: ${JSON.stringify(n.name)}`, n.name && n.name !== name && `aliases: [${JSON.stringify(n.name)}]`].filter(Boolean);
            return { path: `${dir}/${name}.md`, when: n.when, text: `${top.length ? `---\n${top.join('\n')}\n---\n\n` : ''}${n.text}\n` };
        });
    }

    function frontMatter(text) {
        const m = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text), out = {};
        if (!m) return { top: out, rest: text };
        let key = '';
        const bare = (v) => { const t = v.trim(); if (/^".*"$/.test(t)) { try { return JSON.parse(t); } catch (e) { /* as it is */ } } return t.replace(/^(['"])(.*)\1$/, '$2'); };
        m[1].split('\n').forEach(line => {
            const kv = /^([\w][\w -]*):\s*(.*)$/.exec(line), item = /^\s*-\s+(.+)$/.exec(line);
            if (kv) { key = kv[1].trim().toLowerCase(); out[key] = /^\[.*\]$/.test(kv[2]) ? kv[2].slice(1, -1).split(',').map(bare).filter(Boolean) : bare(kv[2]); }
            else if (item && key) out[key] = [].concat(out[key] || [], bare(item[1]));
        });
        return { top: out, rest: text.slice(m[0].length) };
    }
    const moment = (v) => { const m = /^(\d{4}-\d{2}-\d{2})(?:[T ]+(\d{1,2}:\d{2}))?/.exec(String(v || '')); return m ? [m[1], m[2] ? m[2].padStart(5, '0') : ''] : null; };
    // Notion puts a number of 32 characters after every name
    const pageName = (s) => String(s).replace(/\.(md|markdown|txt)$/i, '').replace(/\s+[0-9a-f]{32}$/i, '').trim();

    // A file of Obsidian, Notion, or of Cortex itself → a note ready to be put in its folder. `when` is the day of the file
    function fromFile(path, raw, when = '') {
        const segs = path.split('/').filter(Boolean).filter((x, i) => !(i === 0 && /^Export-[0-9a-f-]+$/i.test(x))), file = segs.pop() || '';
        const ours = segs[0] === 'Cortex', { top, rest } = frontMatter(String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
        let text = rest.trim(), title = typeof top.title === 'string' && ours ? top.title : pageName(file);
        const h1 = /^#[ \t]+(.+)(?:\n+|$)/.exec(text), notion = pageName(file) !== file.replace(/\.(md|markdown|txt)$/i, '').trim();
        // the title written again as the first line (Notion cuts it short in the name of the file)
        if (h1 && !ours && (notion || fold(h1[1]) === fold(title))) { title = plain(h1[1]); text = text.slice(h1[0].length).trim(); }
        // [words](Another%20page.md) is a link between notes too
        text = text.replace(/\[([^\]\n]*)\]\((?![a-z]+:)([^)\s]+\.md)\)/gi, (m, words, to) => {
            let name = to; try { name = decodeURIComponent(to); } catch (e) { /* as it is */ }
            name = pageName(name.split('/').pop());
            return words && fold(words) !== fold(name) ? `[[${name}|${words}]]` : `[[${name}]]`;
        });
        const tags = [].concat(top.tags || [], top.tag || []).flatMap(t => String(t).split(/[,\s]+/)).map(t => t.replace(/^#/, '')).filter(Boolean), have = tagsIn(text);
        const missing = ours ? [] : tags.filter(t => !have.includes(t.toLowerCase()) && tagsIn(`#${t}`).length);
        if (missing.length) text = `${text}\n\n${missing.map(t => `#${t}`).join(' ')}`.trim();
        const made = moment(top.created || top.date || top['creation date']) || moment(when), changed = moment(top.updated || top.modified);
        return {
            folder: (ours ? segs.slice(1) : ['Imported', ...segs]).map(pageName).join(' / ') || 'Imported',
            body: withTitle(title, text), pinned: String(top.pinned) === 'true', date: made ? made[0] : '', time: made ? made[1] || '00:00' : '', edited: changed && changed[1] ? changed.join(' ') : ''
        };
    }
    // Puts in the ones that are not there already; gives back how many
    function takeIn(content, items, now = new Date()) {
        const open = new Map();     // folder → its notes, read once and written once (a vault has thousands)
        let many = 0;
        items.forEach(x => {
            if (!open.has(x.folder)) { const cards = parse(content[x.folder]); open.set(x.folder, { cards, have: new Set(cards.map(c => c.body)) }); }
            const { cards, have } = open.get(x.folder), body = parse(clean(x.body)).map(c => c.body).join('\n\n');
            if (!body || have.has(body)) return;
            const [date, time] = x.date ? [x.date, x.time] : stamp(now);
            cards.push({ head: writeHead({ date, time, pinned: x.pinned, edited: x.edited }), body });
            have.add(body);
            many++;
        });
        open.forEach(({ cards }, f) => { if (cards.length) content[f] = join(cards); });
        return many;
    }

    root.CortexNotes = {
        parse, join, clean, readHead, writeHead, splitTitle, withTitle, linksIn, tagsIn, fold, plain, targetOf, shownOf,
        index, find, backlinks, linked, loose, around, mentions, linkable, linkUp, related, about, search,
        add, change, renameLinks, renameFolder, merge, toFiles, fromFile, takeIn, LINK, TAG
    };
})(typeof window !== 'undefined' ? window : globalThis);
