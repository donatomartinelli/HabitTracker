// --- js/modules/notes.js ---
// THE NOTES: a web of pages, not a pile of folders.
//   notes_browse (#module-notes-browse)  where things are, the list, the note you are in and what it touches:
//                who links here, what could be linked, what is similar
//   notes_ask    (#module-notes-ask)     questions to your notes        (js/modules/notes-ai.js)
//   notes_graph  (#module-notes-graph)   the web, drawn                 (js/modules/notes-graph.js)
//   notes_write  (#module-notes-write)   a blank sheet, for Today
// What the text means: js/core/notes-store.js. How it is written out: js/modules/notes-md.js.
//
// It opens where you left it. On a wide screen everything is side by side; on the phone the list is the
// page, and a note opens over it (the back gesture brings you back).

// ---------------------------------------------------------------- what the rest of the app uses

function syncNotesCategoriesState() {
    if (!Array.isArray(noteCategories)) noteCategories = [];
    // a folder with notes is always in the list; the two old ones only while something is in them
    const full = Object.keys(notesContent || {}).filter(k => String(notesContent[k] || '').trim());
    noteCategories = [...new Set([...noteCategories, ...full])].filter(c => c && (!['Extracted', 'Registrazioni'].includes(c) || full.includes(c)));
    if (!noteCategories.length) noteCategories = ['Inbox'];
}
// Where a note goes when nobody says: the folder you are in, or the inbox
function getTargetCategoryForWrite() {
    const at = window.CortexNotesUi ? CortexNotesUi.folder() : '';
    const has = (name) => noteCategories.find(c => c.toLowerCase() === name);
    return at || has('inbox') || has('general') || noteCategories[0] || 'Inbox';
}
// One note more, with its day and time: every way of writing one ends here
function addNote(body, folder = getTargetCategoryForWrite(), quiet = false) {
    const dest = String(folder || '').split('/').map(x => x.trim()).filter(Boolean).join(' / ') || getTargetCategoryForWrite();
    const n = CortexNotes.add(notesContent, dest, body);
    if (!n) return null;
    if (!noteCategories.includes(dest)) noteCategories.push(dest);
    saveData();
    if (!quiet) renderNoteCategories();
    return n;
}
// For the import (js/modules/notes-markdown.js)
const parseCategoryIntoCards = (text) => CortexNotes.parse(text).map(c => ({ isHeadered: Boolean(c.head), headerLabel: c.head || null, body: c.body }));
const rebuildCategoryFromCards = (cards) => CortexNotes.join((cards || []).map(c => ({ head: c.isHeadered ? c.headerLabel || '' : '', body: c.body || '' })).filter(c => c.head || c.body.trim()));

function renderNoteCategories() {
    syncNotesCategoriesState();
    renderNotesAtomWrite();
    renderNotesAtomBrowse();
    if (typeof renderNotesAtomGraph === 'function') renderNotesAtomGraph();
    if (typeof renderNotesAtomAsk === 'function') renderNotesAtomAsk();
}
const refreshNotesView = renderNoteCategories;
function renderNotesAtomBrowse() { if (window.CortexNotesUi) CortexNotesUi.render(); }
function openNote(id) { CortexNotesUi.show(); CortexNotesUi.open(id); }
// The notes of a course: its folder, or the notes that name it
function openNotesOf(name) {
    const k = CortexNotes.fold(name), f = noteCategories.find(c => CortexNotes.fold(c) === k) || noteCategories.find(c => CortexNotes.fold(c.split(' / ').pop()) === k);
    if (!f) { noteCategories.push(name); saveData(); }
    CortexNotesUi.show();
    CortexNotesUi.view(`f:${f || name}`, true);
}

(function () {
    'use strict';

    const N = CortexNotes, Md = CortexNoteMd, PLACE = 'cortex_notes_place';
    const esc = (v) => escapeHtml(String(v ?? ''));
    const root = () => document.getElementById('module-notes-browse');
    const $ = (s) => { const r = root(); return r && r.querySelector(s); };
    const phone = () => document.body.classList.contains('mobile-view-mode');
    const ix = () => N.index(notesContent);
    const toast = (t, undo) => (undo && window.cortexActionToast ? cortexActionToast(t, undo) : typeof showToast === 'function' && showToast(t));
    const iconBtn = (act, icon, label, more = '') => `<button type="button" class="hdr-icon" data-do="${act}" aria-label="${label}" title="${label}" ${more}>${cxIcon(icon, 18)}</button>`;

    const st = { view: 'all', q: '', cur: null, hit: 0, picked: new Set(), picking: false, closed: new Set(), side: cortexStore.getItem('cortex_notes_side') !== '0', naming: null, limit: 80 };
    let saveTimer = 0;

    // ---------------------------------------------------------------- names and days

    const dayTitle = (t) => (/^\d{4}-\d{2}-\d{2}$/.test(t) ? parseLocalDate(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(t.slice(0, 4) === todayStr.slice(0, 4) ? {} : { year: 'numeric' }) }) : t);
    const titleOf = (n) => dayTitle(n.title);
    const leaf = (f) => f.split(' / ').pop();
    function ago(when) {
        if (!when) return '';
        const d = when.slice(0, 10), n = Math.round((parseLocalDate(todayStr) - parseLocalDate(d)) / 864e5);
        return n <= 0 ? when.slice(11, 16) || 'today' : n === 1 ? 'yesterday' : n < 7 ? parseLocalDate(d).toLocaleDateString('en-GB', { weekday: 'short' })
            : parseLocalDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.slice(0, 4) === todayStr.slice(0, 4) ? {} : { year: 'numeric' }) });
    }
    function period(when) {
        if (!when) return 'No date';
        const d = when.slice(0, 10), n = Math.round((parseLocalDate(todayStr) - parseLocalDate(d)) / 864e5);
        return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? 'This week' : n < 31 ? 'This month' : parseLocalDate(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    }
    const courseOf = (n) => (typeof uniData !== 'undefined' ? uniData.remainingExams || [] : []).find(c => { const k = N.fold(c.name); return N.fold(n.name) === k || n.folder.split(' / ').some(f => N.fold(f) === k); });
    const snippet = (n) => N.plain(n.text.split('\n').filter(l => l.trim() && !/^\s*(```|\|?\s*:?-{3,}|\$\$)/.test(l)).slice(n.name ? 0 : 1, 5).map(l => N.plain(l.replace(N.TAG, '$1'))).filter(Boolean).join(' · ')).replace(/\s*(→|·)\s*$/, '').slice(0, 180);

    // ---------------------------------------------------------------- saving

    // While you write only the notes are saved; leaving the note closes it as one step you can undo
    function store(step) {
        const was = window.cortexQuietSave;
        window.cortexQuietSave = true;
        try { if (step) saveData(); else persistKeysMap({ tracker_note_cats: noteCategories, tracker_notes: notesContent }); } finally { window.cortexQuietSave = was; }
    }
    function remember() {
        if (window.CortexGuest) return;
        const n = live();
        cortexStore.setItem(PLACE, JSON.stringify({ view: st.view, note: n ? { folder: n.folder, head: n.head, title: n.title } : null }));
    }
    const live = () => (st.cur && st.cur.id ? ix().byId.get(st.cur.id) || null : null);
    const bodyOf = (c) => (c.title && c.title !== c.label ? N.withTitle(c.title, c.text) : N.clean(c.text));
    const load = (n) => { const s = N.splitTitle(n.body); return { id: n.id, folder: n.folder, title: s.title || N.readHead(n.head).label, label: s.title ? '' : N.readHead(n.head).label, text: s.text, saved: n.body, was: n.name }; };

    // What is on the page goes in the data. True when something changed
    function commit() {
        clearTimeout(saveTimer);
        const c = st.cur;
        if (!c) return false;
        const body = bodyOf(c), old = live();
        if (body === c.saved || (!body && !c.id)) return false;
        let n = old && body ? N.change(notesContent, old, { body }) : null;
        // new, or gone meanwhile (deleted on another device while you were writing): what you wrote stays
        if (!n && body) { n = N.add(notesContent, c.folder, body); if (!noteCategories.includes(c.folder)) noteCategories.push(c.folder); }
        if (n) { c.id = n.id; c.saved = n.body; }
        store(false);
        return true;
    }
    function commitSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (commit()) { drawList(); drawRail(); drawMeta(); } }, 700); }
    // Leaving the note: an empty one goes, a new title takes its links with it
    function leave() {
        const c = st.cur;
        if (!c) return;
        const changed = commit(), n = live();
        c.editing = false;
        document.body.classList.remove('nb-writing');
        CortexNotesWriting.hideKeys();
        if (n && !bodyOf(c)) { N.change(notesContent, n, { body: '' }); st.cur = null; store(true); return; }
        retitle();
        if (changed || c.dirty) { c.dirty = false; store(true); }
    }
    function retitle() {
        const c = st.cur, n = live();
        if (!c || !n || !c.was || !n.name || N.fold(c.was) === N.fold(n.name)) { if (c && n) c.was = n.name; return; }
        const from = c.was;
        c.was = n.name;
        if (N.find(ix(), from)) return;                 // another note has the old title: the links are its own now
        const k = N.renameLinks(notesContent, from, n.name), now = live();
        if (now) { c.saved = now.body; c.text = load(now).text; }
        if (k) { c.dirty = true; toast(`Links updated in ${k} note${k === 1 ? '' : 's'}`); }
    }
    // A change to one note from outside its page (pin, move, a checkbox, a link added)
    function edit(n, patch) {
        const c = st.cur;
        if (c && c.id === n.id) commit();
        const now = ix().byId.get(n.id);
        if (!now) return null;
        const next = N.change(notesContent, now, patch);
        if (c && next && c.id === next.id) { const e = c.editing; st.cur = { ...load(next), editing: e }; }
        saveData();
        return next;
    }
    function remove(ids) {
        commit();
        const gone = ids.map(id => ix().byId.get(id)).filter(Boolean), before = JSON.stringify(notesContent);
        gone.forEach(n => { const now = ix().byId.get(n.id); if (now) N.change(notesContent, now, { body: '' }); });
        if (st.cur && ids.includes(st.cur.id)) { st.cur = null; document.body.classList.remove('nb-writing'); }
        store(true);
        st.picked.clear(); st.picking = false;
        stage('list');
        draw();
        toast(gone.length === 1 ? `Deleted “${titleOf(gone[0]).slice(0, 40)}”` : `Deleted ${gone.length} notes`, () => { notesContent = JSON.parse(before); saveData(); renderNoteCategories(); });
    }

    // ---------------------------------------------------------------- where you are

    const VIEWS = { all: 'All notes', pinned: 'Pinned', loose: 'Loose notes' };
    const viewName = (v) => VIEWS[v] || (v[0] === 't' ? `#${v.slice(2)}` : leaf(v.slice(2)));
    const inFolder = (n, f) => n.folder === f || n.folder.startsWith(`${f} / `);
    function shown() {
        const all = ix(), v = st.view;
        // looking for something looks everywhere
        if (st.q.trim()) return N.search(all, st.q);
        const list = v === 'pinned' ? all.newest.filter(n => n.pinned) : v === 'loose' ? N.loose(all) : v[0] === 'f' && v[1] === ':' ? all.newest.filter(n => inFolder(n, v.slice(2)))
            : v[0] === 't' ? all.newest.filter(n => n.tags.some(t => t === v.slice(2) || t.startsWith(`${v.slice(2)}/`))) : all.newest;
        return [...list.filter(n => n.pinned), ...list.filter(n => !n.pinned)].map(note => ({ note, where: '' }));
    }
    const stage = (s) => { const el = $('.nb'); if (el) { el.dataset.stage = s; el.classList.remove('has-rail'); } document.body.classList.toggle('nb-reading', s === 'note' && phone()); };

    // latest: what is open gives way to the last note written in there (on the phone, only the list)
    function view(v, latest) {
        leave();
        st.view = v; st.q = ''; st.limit = 80; st.picked.clear(); st.picking = false;
        if (latest) { const first = shown()[0]; st.cur = first ? load(first.note) : null; }
        stage('list');
        draw();
        const l = $('.nb-rows'); if (l) l.scrollTop = 0;
        remember();
    }
    function open(id, opts = {}) {
        const n = ix().byId.get(id);
        if (!n) return;
        if (!st.cur || st.cur.id !== id) { leave(); st.cur = load(n); }
        if (opts.edit) st.cur.editing = true;
        toPage();
    }
    function toPage() {
        const el = $('.nb');
        // on the phone the back gesture closes the note
        if (phone() && el && el.dataset.stage !== 'note') history.pushState({ cxNote: 1 }, '');
        stage('note');
        draw();
        const p = $('.nb-scroll'); if (p) p.scrollTop = 0;
        if (st.cur && st.cur.editing) focusEditor();
        remember();
    }
    window.addEventListener('popstate', () => { const el = $('.nb'); if (el && el.dataset.stage === 'note' && phone()) closePage(); });
    function closePage() { leave(); stage('list'); draw(); }
    const back = () => { if (history.state && history.state.cxNote) history.back(); else closePage(); };

    function fresh(o = {}) {
        leave();
        st.cur = { id: '', folder: o.folder || getTargetCategoryForWrite(), title: o.title || '', label: '', text: o.text || '', saved: '', was: '', editing: true };
        st.q = '';
        toPage();
        if (!o.title && !phone()) { const t = $('.nb-title'); if (t) t.focus(); }
    }
    // [[something]]: the note, the folder with that name, or a new note
    function follow(title) {
        const n = N.find(ix(), title), k = N.fold(title), f = !n && noteCategories.find(c => N.fold(c) === k || N.fold(leaf(c)) === k);
        if (n) open(n.id); else if (f) view(`f:${f}`); else fresh({ title, folder: st.cur ? st.cur.folder : undefined });
    }
    function daily(date = todayStr) {
        const n = N.find(ix(), date);
        if (n) open(n.id, { edit: !n.text.trim() }); else fresh({ title: date, folder: 'Daily' });
    }
    function show() {
        const r = root();
        if (r && r.offsetParent) return;
        if (window.navState && navState.lastSub) delete navState.lastSub.notes;
        try { navState.lastSub.notes = 'all'; } catch (e) { /* not ready */ }
        if (phone() && typeof mountMobileSingleModule === 'function') { navigateToSection('notes'); mountMobileSingleModule('notes_browse'); if (typeof renderSectionTabs === 'function') renderSectionTabs(); } else navigateToSection('notes');
    }

    // ---------------------------------------------------------------- the frame

    function render() {
        const r = root();
        if (!r) return;
        syncNotesCategoriesState();
        if (!st.placed) place();
        if (!r.querySelector('.nb')) {
            r.innerHTML = `<div class="nb" data-stage="list">
                <nav class="nb-rail" aria-label="Where your notes are"></nav><button type="button" class="nb-veil" data-do="rail" tabindex="-1" aria-label="Close"></button>
                <section class="nb-list"><div class="nb-list-head"></div>
                    <div class="nb-find">${cxIcon('search', 16)}<input type="search" placeholder="Find or start a note" aria-label="Find a note or start one" autocomplete="off" spellcheck="false" enterkeyhint="go"></div>
                    <div class="nb-bar" hidden></div><div class="nb-rows" role="listbox" aria-label="Notes"></div></section>
                <article class="nb-page"></article>
            </div>`;
            wire(r);
        }
        // the note open here changed somewhere else (another device, Claude, undo)
        const n = live(), c = st.cur;
        if (c && c.id && !n && !c.editing) st.cur = null;
        else if (c && n && n.body !== c.saved && bodyOf(c) === c.saved) st.cur = { ...load(n), editing: c.editing };
        if (r.offsetParent) document.body.classList.toggle('nb-reading', phone() && r.querySelector('.nb').dataset.stage === 'note');
        draw();
    }
    // Where you were the last time on this device. The first time: everything, the newest first
    function place() {
        st.placed = true;
        let p = null;
        try { p = JSON.parse(cortexStore.getItem(PLACE) || 'null'); } catch (e) { /* never mind */ }
        const all = ix();
        if (p && p.view && (VIEWS[p.view] || p.view[0] === 't' || noteCategories.includes(p.view.slice(2)))) st.view = p.view;
        const was = p && p.note && (all.notes.find(n => n.folder === p.note.folder && n.head === p.note.head && n.title === p.note.title) || all.notes.find(n => n.title === p.note.title && n.folder === p.note.folder));
        if (!phone() && (was || all.newest[0])) st.cur = load(was || all.newest[0]);
    }
    function draw() { if (!root() || !$('.nb')) return; drawRail(); drawList(); drawPage(); }

    // ---------------------------------------------------------------- folders and tags

    function tree() {
        const out = [];
        // folders in the order they were made, each with its own below it
        const walk = (parent, deep) => {
            const names = [...new Set(noteCategories.filter(c => (parent ? c.startsWith(`${parent} / `) : true)).map(c => (parent ? `${parent} / ` : '') + c.slice(parent ? parent.length + 3 : 0).split(' / ')[0]))];
            names.forEach(path => {
                const kids = noteCategories.some(c => c.startsWith(`${path} / `));
                out.push({ path, deep, kids });
                if (kids && !st.closed.has(path)) walk(path, deep + 1);
            });
        };
        walk('', 0);
        // the archive goes last
        return [...out.filter(f => !/^Archive( \/|$)/.test(f.path)), ...out.filter(f => /^Archive( \/|$)/.test(f.path))];
    }
    function drawRail() {
        const el = $('.nb-rail');
        if (!el || el.contains(document.activeElement) && document.activeElement.matches('input')) return;
        const all = ix(), top = el.scrollTop, count = (k) => (k ? `<span class="nb-n">${k}</span>` : '');
        const row = (v, icon, label, n, more = '') => `<button type="button" class="nb-go ${st.view === v && !st.q ? 'is-on' : ''}" data-view="${esc(v)}" ${more}>${cxIcon(icon, 16)}<span>${esc(label)}</span>${count(n)}</button>`;
        const naming = (deep, value) => `<div class="nb-naming" style="--deep:${deep}"><input type="text" class="form-control form-control-sm" value="${esc(value)}" aria-label="Name of the folder" placeholder="Name"></div>`;
        const pins = all.notes.filter(n => n.pinned).length, loose = N.loose(all).length, tags = [...all.tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 24);
        el.innerHTML = `
            <div class="nb-group">
                <button type="button" class="nb-go" data-do="daily">${cxIcon('day', 16)}<span>Today’s page</span></button>
                ${row('all', 'notes', 'All notes', all.notes.length)}${pins ? row('pinned', 'pin', 'Pinned', pins) : ''}${loose ? row('loose', 'shuffle', 'Loose notes', loose, 'title="No link and no tag: easy to lose"') : ''}
            </div>
            <div class="nb-group"><div class="nb-sub"><span>Folders</span>${iconBtn('folder', 'folderAdd', 'New folder')}</div>
                ${st.naming && st.naming.path === '' ? naming(0, '') : ''}
                ${tree().map(f => (st.naming && st.naming.mode === 'name' && st.naming.path === f.path ? naming(f.deep, leaf(f.path)) : `
                <div class="nb-folder ${st.view === `f:${f.path}` && !st.q ? 'is-on' : ''}" style="--deep:${f.deep}" data-folder="${esc(f.path)}">
                    <button type="button" class="nb-fold" data-fold="${esc(f.path)}" ${f.kids ? '' : 'disabled'} aria-label="${st.closed.has(f.path) ? 'Open' : 'Close'}" aria-expanded="${!st.closed.has(f.path)}">${f.kids ? cxIcon(st.closed.has(f.path) ? 'right' : 'down', 14) : ''}</button>
                    <button type="button" class="nb-go" data-view="f:${esc(f.path)}"><span>${esc(leaf(f.path))}</span>${count(all.notes.filter(n => inFolder(n, f.path)).length)}</button>
                    <button type="button" class="hdr-icon nb-dots" data-folder-menu="${esc(f.path)}" aria-label="Change ${esc(leaf(f.path))}">${cxIcon('more', 16)}</button>
                </div>${st.naming && st.naming.mode === 'in' && st.naming.path === f.path ? naming(f.deep + 1, '') : ''}`)).join('')}
            </div>
            ${tags.length ? `<div class="nb-group"><div class="nb-sub"><span>Tags</span></div><div class="nb-tags">${tags.map(([t, n]) => `<button type="button" class="${st.view === `t:${t}` && !st.q ? 'is-on' : ''}" data-view="t:${esc(t)}">#${esc(t)} <span class="nb-n">${n}</span></button>`).join('')}</div></div>` : ''}
            <div class="nb-group"><button type="button" class="nb-go" data-do="files">${cxIcon('inbox', 16)}<span>Import and export</span></button></div>`;
        el.scrollTop = top;
        const input = el.querySelector('.nb-naming input');
        if (input) { input.focus(); input.select(); }
    }
    function nameFolder(value) {
        const { path, mode } = st.naming, name = value.split('/').map(x => x.trim()).filter(Boolean).join(' / ');
        st.naming = null;
        if (name) {
            if (mode === 'name') {
                const to = [...path.split(' / ').slice(0, -1), name].join(' / ');
                if (to !== path) {
                    leave();
                    noteCategories = N.renameFolder(notesContent, noteCategories, path, to);
                    if (st.view.startsWith(`f:${path}`)) st.view = `f:${to}${st.view.slice(path.length + 2)}`;
                    if (st.cur) { const again = ix().notes.find(n => n.folder === to + st.cur.folder.slice(path.length) && n.body === st.cur.saved); st.cur = again ? load(again) : null; }
                }
            } else {
                const to = path ? `${path} / ${name}` : name;
                if (!noteCategories.includes(to)) noteCategories.push(to);
                st.closed.delete(path);
                st.view = `f:${to}`;
            }
            saveData();
        }
        document.activeElement.blur();
        draw();
    }
    function dropFolder(path) {
        const inside = ix().notes.filter(n => inFolder(n, path)), before = JSON.stringify([notesContent, noteCategories]);
        leave();
        const rest = noteCategories.filter(c => c !== path && !c.startsWith(`${path} / `)), to = rest.find(c => c.toLowerCase() === 'inbox') || rest.find(c => c.toLowerCase() === 'general') || rest[0] || 'Inbox';
        inside.forEach(n => { const now = ix().byId.get(n.id); if (now) N.change(notesContent, now, { folder: to }); });
        Object.keys(notesContent).forEach(f => { if (f === path || f.startsWith(`${path} / `)) delete notesContent[f]; });
        noteCategories = rest.includes(to) ? rest : [...rest, to];
        if (st.view.startsWith(`f:${path}`)) st.view = 'all';
        st.cur = null;
        store(true);
        renderNoteCategories();
        toast(inside.length ? `Folder removed, its ${inside.length} note${inside.length === 1 ? ' is' : 's are'} in ${leaf(to)}` : 'Folder removed', () => { [notesContent, noteCategories] = JSON.parse(before); saveData(); renderNoteCategories(); });
    }

    // ---------------------------------------------------------------- the list

    function drawList() {
        const el = $('.nb-rows');
        if (!el) return;
        const list = shown(), q = st.q.trim(), all = ix(), head = $('.nb-list-head'), bar = $('.nb-bar');
        if (st.hit >= list.length + (q ? 1 : 0)) st.hit = 0;
        head.innerHTML = `<button type="button" class="nb-where" data-do="rail" aria-label="Folders and tags"><b>${esc(q ? 'Everywhere' : viewName(st.view))}</b>${cxIcon('down', 14)}</button><span class="dim">${list.length}</span><span class="u-grow"></span>
            ${st.view === 'loose' && !q && list.length > 1 ? `<button type="button" class="ghost-btn" data-do="sort-out">${cxIcon('wand', 16)} Sort out</button>` : ''}
            ${iconBtn('pick', 'check', st.picking ? 'Stop choosing' : 'Choose notes', `aria-pressed="${st.picking}"`)}${iconBtn('new', 'add', 'New note')}`;
        bar.hidden = !st.picking;
        if (st.picking) {
            const k = st.picked.size, off = k ? '' : 'disabled';
            bar.innerHTML = `<span>${k ? `${k} chosen` : 'Choose some'}</span><span class="u-grow"></span><button type="button" class="btn btn-sm" data-do="move" ${off}>Move</button><button type="button" class="btn btn-sm" data-do="merge" ${k > 1 ? '' : 'disabled'}>Merge</button><button type="button" class="btn btn-sm" data-do="delete-picked" ${off}>Delete</button>`;
        }
        let last = '';
        const exact = q && N.find(all, q);
        const rows = list.slice(0, st.limit).map(({ note: n, where }, i) => {
            const group = q ? '' : n.pinned && st.view !== 'pinned' ? 'Pinned' : period(n.when), title = group !== last ? `<div class="nb-when">${esc(group)}</div>` : '';
            last = group;
            const on = st.cur && st.cur.id === n.id, text = where || snippet(n);
            return `${title}<div class="nb-row ${on ? 'is-on' : ''} ${q && st.hit === i ? 'is-hit' : ''}" role="option" aria-selected="${Boolean(on)}" data-id="${n.id}" tabindex="0" draggable="${!phone()}">
                ${st.picking ? `<span class="check-box ${st.picked.has(n.id) ? 'checked' : ''}" aria-hidden="true"></span>` : ''}
                <div><div class="nb-row-top"><span class="nb-row-title">${esc(titleOf(n))}</span><span class="dim">${esc(ago(n.when))}</span></div>
                ${text ? `<div class="nb-row-text">${esc(text)}</div>` : ''}
                ${st.view[0] === 'f' && !q && `f:${n.folder}` === st.view && !n.tags.length ? '' : `<div class="nb-row-tags">${`f:${n.folder}` === st.view && !q ? '' : `<span>${esc(leaf(n.folder))}</span>`}${n.tags.slice(0, 3).map(t => `<span>#${esc(t)}</span>`).join('')}</div>`}</div>
            </div>`;
        }).join('');
        const start = q && !exact ? `<button type="button" class="nb-start ${st.hit === Math.min(list.length, st.limit) ? 'is-hit' : ''}" data-do="start">${cxIcon('add', 16)}<span>Start “${esc(q)}”</span></button>` : '';
        const top = el.scrollTop;
        el.innerHTML = rows + start + (list.length > st.limit ? `<button type="button" class="ghost-btn" data-do="longer">${list.length - st.limit} more</button>` : '')
            || `<p class="nb-none">${all.notes.length ? 'Nothing here yet.' : 'Write the first one. Put [[double brackets]] around a word and it becomes a link to another note.'}</p>`;
        el.scrollTop = top;
    }

    // ---------------------------------------------------------------- the note

    function drawPage() {
        const el = $('.nb-page');
        if (!el) return;
        const c = st.cur, n = live();
        if (!c) { el.innerHTML = `<div class="nb-scroll">${emptyPage()}</div>`; el.dataset.id = ''; return; }
        // writing: only what is around the text is drawn again
        if (c.editing && el.dataset.id === (c.id || 'new') && el.querySelector('.nb-edit')) {
            const ta = el.querySelector('.nb-edit');
            if (ta.value !== c.text) { ta.value = c.text; grow(ta); }
            drawMeta();
            return;
        }
        const at = el.querySelector('.nb-scroll'), top = at && el.dataset.id === c.id ? at.scrollTop : 0;
        el.dataset.id = c.id || 'new';
        el.innerHTML = `<header class="nb-page-head"></header>
            <div class="nb-scroll"><div class="nb-cols"><div class="nb-paper"><div class="nb-paper-in">
                <textarea class="nb-title" rows="1" placeholder="Title" aria-label="Title" spellcheck="false" enterkeyhint="next">${esc(c.title)}</textarea>
                ${c.editing ? `<textarea class="nb-edit" aria-label="Text" placeholder="Write. [[ links to a note, # makes a tag">${esc(c.text)}</textarea>` : `<div class="nb-ai" hidden></div><div class="md" data-text></div>`}
            </div></div><aside class="nb-side"></aside></div></div>`;
        if (!c.editing) writeOut(el.querySelector('[data-text]'), c.text, n);
        grow(el.querySelector('.nb-title'));
        if (c.editing) grow(el.querySelector('.nb-edit'));
        if (/^\d{4}-\d{2}-\d{2}$/.test(c.title)) { const t = el.querySelector('.nb-title'); t.dataset.day = c.title; t.value = dayTitle(c.title); t.readOnly = true; }
        drawMeta();
        el.querySelector('.nb-scroll').scrollTop = top;
    }
    function drawMeta() {
        const c = st.cur, n = live(), head = $('.nb-page-head');
        if (!c || !head) return;
        head.innerHTML = `${iconBtn('back', 'back', 'Back to the list')}
            <button type="button" class="nb-crumb" data-do="move-this" title="Move to another folder">${cxIcon('folder', 14)}<span>${esc(c.folder)}</span></button>
            <span class="dim nb-edited">${n ? esc(ago(n.when)) : 'new'}</span><span class="u-grow"></span>
            ${c.editing ? '<button type="button" class="btn btn-primary btn-sm" data-do="done">Done</button>' : iconBtn('edit', 'edit', 'Write')}
            ${n && !c.editing ? iconBtn('ai', 'wand', 'Let Gemini work on it') : ''}
            ${iconBtn('side', 'side', st.side ? 'Hide the links' : 'Show the links', `aria-pressed="${st.side}"`)}${n ? iconBtn('menu', 'more', 'More') : ''}`;
        $('.nb').classList.toggle('no-side', !st.side);
        drawSide();
    }
    // Links, tags and days in the text open what they say
    function writeOut(el, text, n, deep = 0) {
        const all = ix();
        el.innerHTML = Md.html(text, {
            resolve: (t) => Boolean(N.find(all, t) || noteCategories.some(c => N.fold(leaf(c)) === N.fold(t))),
            name: (t, shown) => (shown === t ? dayTitle(t) : shown),
            embed: (t) => { const o = deep < 2 && N.find(all, t); if (!o || (n && o.id === n.id)) return ''; const box = document.createElement('div'); writeOut(box, o.text, o, deep + 1); return `<span class="md-embed"><a class="md-link" data-note="${esc(t)}">${esc(titleOf(o))}</a>${box.innerHTML.replace(/data-check="\d+"/g, '')}</span>`; }
        }) || (n ? '<p class="dim">Empty. Click to write.</p>' : '');
        if (!deep) Md.formulas(el);
    }

    // What to do when no note is open: something to take up again
    function emptyPage() {
        const all = ix(), old = all.newest.filter(n => n.when && n.when.slice(0, 10) < formatDate(new Date(parseLocalDate(todayStr).getTime() - 21 * 864e5)) && n.text.length > 60);
        // the same ones all day, others tomorrow
        const day = Number(todayStr.replace(/-/g, '')), again = old.length ? [0, 1, 2].map(i => old[(day * 7 + i * 13) % old.length]).filter((n, i, a) => a.indexOf(n) === i) : [];
        const ghosts = [...all.ghosts.values()].sort((a, b) => b.from.length - a.from.length).slice(0, 5);
        return `<div class="nb-empty"><h2>${all.notes.length ? 'Pick a note, or start one' : 'Your second brain starts here'}</h2>
            <div class="nb-empty-do"><button type="button" class="btn btn-primary" data-do="new">New note</button><button type="button" class="btn" data-do="daily">Today’s page</button></div>
            ${again.length ? `<h3>Worth another look</h3>${again.map(n => sideRow(n, snippet(n))).join('')}` : ''}
            ${ghosts.length ? `<h3>Linked, not written yet</h3><div class="nb-tags">${ghosts.map(g => `<button type="button" data-follow="${esc(g.title)}">${esc(g.title)} <span class="nb-n">${g.from.length}</span></button>`).join('')}</div>` : ''}</div>`;
    }

    // ---------------------------------------------------------------- what the note touches

    const sideRow = (n, text, btn = '') => `<div class="nb-near"><button type="button" data-open="${n.id}"><b>${esc(titleOf(n))}</b>${text ? `<span>${esc(text)}</span>` : ''}</button>${btn}</div>`;
    function drawSide() {
        const el = $('.nb-side'), c = st.cur, n = live();
        if (!el) return;
        if (!c || !n || (c.editing && phone())) { el.innerHTML = ''; return; }
        const all = ix(), from = N.backlinks(all, n), says = N.mentions(all, n).slice(0, 5), could = N.linkable(all, n), like = N.related(all, n, 9).filter(x => !could.includes(x.note) && !says.includes(x.note)).slice(0, 5), heads = Md.headings(c.text);
        const course = courseOf(n), day = /^\d{4}-\d{2}-\d{2}$/.test(n.name) ? n.name : '', link = (act, id) => `<button type="button" class="ghost-btn" data-${act}="${id}" title="Make the link">Link</button>`;
        const part = (title, body) => (body ? `<section><h3>${title}</h3>${body}</section>` : '');
        const on = day && typeof calendarDay === 'function' ? calendarDay(day) : [], wrote = day ? all.newest.filter(o => o !== n && o.date === day) : [];
        const exam = course && typeof nextCourseTest === 'function' ? nextCourseTest(course) : null;
        el.innerHTML = [
            course ? part('Course', `<button type="button" class="nb-course" data-do="course"><b>${esc(course.name)}</b><span>${exam ? `${EXAM_TEST_KINDS[exam.kind] || 'Exam'} ${daysFromToday(exam.date)}` : 'No exam date'} · ${getExamStudiedHours(course.id, course.name).toFixed(0)}h studied</span></button>`) : '',
            day ? part('That day', on.map(x => `<div class="nb-fact"><span class="dim">${x.start || 'all day'}</span>${esc(x.title)}</div>`).join('') + wrote.slice(0, 8).map(o => sideRow(o, '')).join('')) : '',
            heads.length > 2 && !c.editing ? part('In this note', heads.map(h => `<button type="button" class="nb-head" style="--deep:${h.deep - Math.min(...heads.map(x => x.deep))}" data-line="${h.line}">${esc(h.text)}</button>`).join('')) : '',
            part('Linked from', from.map(o => sideRow(o, N.around(o.text, o.links.find(l => N.fold(l) === N.fold(n.name || n.title)) || n.title, 50))).join('')),
            part('Could be links', could.map(o => sideRow(o, 'written in this note', link('link-in', o.id))).join('') + says.map(o => sideRow(o, N.around(o.text, n.name, 40), link('link-from', o.id))).join('')),
            part('Similar', like.map(x => sideRow(x.note, snippet(x.note).slice(0, 80), link('link-add', x.note.id))).join('')),
            (from.length || N.linked(all, n).length) && window.CortexNotesGraph ? '<section><h3>Around it</h3><canvas class="nb-mini"></canvas></section>' : ''
        ].join('');
        const mini = el.querySelector('.nb-mini');
        if (mini) CortexNotesGraph.around(mini, n, (id) => open(id));
    }

    // ---------------------------------------------------------------- writing

    function grow(ta) { if (!ta) return; ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight + 2}px`; }
    function focusEditor(at = null) {
        const ta = $('.nb-edit');
        if (!ta) return;
        document.body.classList.toggle('nb-writing', phone());
        ta.focus({ preventScroll: at === null });
        const p = at === null ? ta.value.length : at;
        ta.setSelectionRange(p, p);
    }
    function write(line = null) {
        const c = st.cur;
        if (!c || c.editing) return;
        c.editing = true;
        const top = $('.nb-scroll').scrollTop;
        drawPage();
        $('.nb-scroll').scrollTop = top;
        focusEditor(line === null ? null : c.text.split('\n').slice(0, line + 1).join('\n').length);
    }
    function done() { leave(); draw(); remember(); }

    // ---------------------------------------------------------------- small menus

    function menu(anchor, items) {
        closeMenu();
        const m = document.createElement('div'), r = anchor.getBoundingClientRect();
        m.className = 'nb-menu ev-pop';
        m.setAttribute('role', 'menu');
        m.innerHTML = items.filter(Boolean).map((it, i) => (it === '-' ? '<hr>' : `<button type="button" role="menuitem" data-i="${i}" class="${it.danger ? 'is-danger' : ''}">${it.icon ? cxIcon(it.icon, 16) : ''}<span>${esc(it.label)}</span></button>`)).join('');
        const all = items.filter(Boolean);
        m.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; closeMenu(); all[Number(b.dataset.i)].run(); });
        m.addEventListener('keydown', (e) => {
            const bs = [...m.querySelectorAll('button')], i = bs.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (d) { e.preventDefault(); bs[(i + d + bs.length) % bs.length].focus(); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); anchor.focus(); }
        });
        document.body.appendChild(m);
        m.style.left = `${Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - Math.min(m.offsetWidth, 200)))}px`;
        m.style.top = `${r.bottom + 6 + m.offsetHeight < innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - m.offsetHeight - 6)}px`;
        m.querySelector('button').focus();
        setTimeout(() => document.addEventListener('pointerdown', outside, true));
    }
    const outside = (e) => { if (!e.target.closest('.nb-menu')) closeMenu(); };
    function closeMenu() { document.querySelectorAll('.nb-menu').forEach(m => m.remove()); document.removeEventListener('pointerdown', outside, true); }
    const folderMenu = (anchor, go) => menu(anchor, [...noteCategories.map(f => ({ icon: 'folder', label: f, run: () => go(f) })), '-', { icon: 'folderAdd', label: 'New folder…', run: () => { const f = prompt('Name of the folder'); const name = String(f || '').split('/').map(x => x.trim()).filter(Boolean).join(' / '); if (name) go(name); } }]);
    function moveTo(ids, f) {
        commit();
        if (!noteCategories.includes(f)) noteCategories.push(f);
        ids.forEach(id => { const n = ix().byId.get(id); if (n && n.folder !== f) edit(n, { folder: f }); });
        st.picked.clear(); st.picking = false;
        saveData(); draw(); remember();
        toast(ids.length === 1 ? `Moved to ${f}` : `${ids.length} notes moved to ${f}`);
    }
    function mergePicked() {
        const list = [...st.picked].map(id => ix().byId.get(id)).filter(Boolean).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
        if (list.length < 2) return;
        leave();
        const [first, ...rest] = list, before = JSON.stringify(notesContent);
        N.change(notesContent, first, { body: [first.body, ...rest.map(n => (n.name && n.name !== N.readHead(n.head).label ? `## ${n.name}\n${n.text}` : n.body))].join('\n\n') });
        rest.forEach(n => { const now = ix().byId.get(n.id); if (now) { if (n.name && first.name) N.renameLinks(notesContent, n.name, first.name); N.change(notesContent, ix().byId.get(n.id), { body: '' }); } });
        st.picked.clear(); st.picking = false; st.cur = null;
        store(true); draw();
        const kept = ix().byId.get(first.id); if (kept) open(kept.id);
        toast(`${list.length} notes became one`, () => { notesContent = JSON.parse(before); saveData(); renderNoteCategories(); });
    }

    // ---------------------------------------------------------------- everything that can be pressed

    const DO = {
        rail() { const el = $('.nb'); el.classList.toggle('has-rail'); },
        new: () => fresh(), daily: () => daily(), back, done,
        start: () => fresh({ title: st.q.trim() }),
        longer() { st.limit += 200; drawList(); },
        folder() { st.naming = { mode: 'in', path: '' }; drawRail(); },
        files: () => openManageNotesModal(),
        pick() { st.picking = !st.picking; st.picked.clear(); drawList(); },
        move: (b) => folderMenu(b, (f) => moveTo([...st.picked], f)),
        merge: mergePicked, 'delete-picked': () => remove([...st.picked]),
        'move-this': (b) => folderMenu(b, (f) => { const c = st.cur; if (live()) moveTo([c.id], f); else { c.folder = f; drawMeta(); } }),
        edit: () => write(),
        ai: (b) => { if (window.CortexNotesAi) CortexNotesAi.menu(b, live(), $('.nb-ai')); },
        'sort-out': () => { if (window.CortexNotesAi) CortexNotesAi.sortOut(N.loose(ix())); },
        side() { st.side = !st.side; cortexStore.setItem('cortex_notes_side', st.side ? '1' : '0'); drawMeta(); },
        course: () => navigateToSection('study', 'uni'),
        menu(b) {
            const n = live();
            if (!n) return;
            menu(b, [
                { icon: 'pin', label: n.pinned ? 'Unpin' : 'Pin', run: () => { edit(n, { pinned: !n.pinned }); draw(); } },
                { icon: 'folder', label: 'Move to a folder', run: () => DO['move-this'](b) },
                { icon: 'link', label: 'Copy the link [[ ]]', run: () => { navigator.clipboard.writeText(`[[${n.name || n.title}]]`); toast('Link copied'); } },
                { icon: 'copy', label: 'Copy the text', run: () => { navigator.clipboard.writeText(n.name ? `# ${n.name}\n\n${n.text}` : n.text); toast('Text copied'); } },
                '-', { icon: 'trash', label: 'Delete', danger: true, run: () => remove([n.id]) }
            ]);
        }
    };

    function wire(r) {
        r.addEventListener('click', (e) => {
            const t = e.target, hit = (s) => t.closest(s);
            let b;
            if ((b = hit('[data-do]'))) { DO[b.dataset.do](b); return; }
            if ((b = hit('[data-fold]'))) { const p = b.dataset.fold; if (st.closed.has(p)) st.closed.delete(p); else st.closed.add(p); drawRail(); return; }
            if ((b = hit('[data-folder-menu]'))) {
                const p = b.dataset.folderMenu;
                menu(b, [{ icon: 'edit', label: 'Rename', run: () => { st.naming = { mode: 'name', path: p }; drawRail(); } }, { icon: 'folderAdd', label: 'New folder inside', run: () => { st.naming = { mode: 'in', path: p }; st.closed.delete(p); drawRail(); } }, '-', { icon: 'trash', label: 'Remove the folder', danger: true, run: () => dropFolder(p) }]);
                return;
            }
            if ((b = hit('[data-view]'))) { view(b.dataset.view); return; }
            if ((b = hit('[data-follow]'))) { follow(b.dataset.follow); return; }
            if ((b = hit('[data-link-in]'))) { linkHere(ix().byId.get(b.dataset.linkIn)); return; }
            if ((b = hit('[data-link-from]'))) { const o = ix().byId.get(b.dataset.linkFrom), n = live(); if (o && n) { edit(o, { body: N.linkUp(o.body, n.name) }); draw(); } return; }
            if ((b = hit('[data-link-add]'))) { seeAlso(ix().byId.get(b.dataset.linkAdd)); return; }
            if ((b = hit('[data-open]'))) { open(b.dataset.open); return; }
            if ((b = hit('.nb-head'))) { const h = r.querySelector(`.md [data-line="${b.dataset.line}"]`); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
            if ((b = hit('.nb-row'))) {
                const id = b.dataset.id;
                if (st.picking || e.ctrlKey || e.metaKey) { st.picking = true; if (st.picked.has(id)) st.picked.delete(id); else st.picked.add(id); drawList(); return; }
                open(id);
                return;
            }
            if (hit('.md')) pageClick(e);
        });
        r.addEventListener('keydown', (e) => {
            const row = e.target.closest('.nb-row, .md-link, .md-tag, .md-day, .md [data-check]');
            if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); return; }
            if (row && row.matches('.nb-row') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                const rows = [...r.querySelectorAll('.nb-row')], next = rows[rows.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
                if (next) next.focus();
            }
            if (e.target.closest('.nb-naming')) {
                if (e.key === 'Enter') { e.preventDefault(); nameFolder(e.target.value); }
                if (e.key === 'Escape') { e.stopPropagation(); st.naming = null; e.target.blur(); drawRail(); }
            }
        });
        r.addEventListener('focusout', (e) => {
            if (e.target.closest('.nb-naming') && st.naming) setTimeout(() => { if (st.naming) { st.naming = null; drawRail(); } });
            if (e.target.matches('.nb-title') && st.cur) { if (commit()) st.cur.dirty = true; retitle(); drawList(); drawMeta(); if (st.cur && !st.cur.editing && st.cur.dirty) { st.cur.dirty = false; store(true); } }
        });

        // looking for a note, or naming one that is not there
        const find = r.querySelector('.nb-find input');
        find.addEventListener('input', () => { st.q = find.value; st.hit = 0; st.limit = 80; drawList(); drawRail(); $('.nb-rows').scrollTop = 0; });
        find.addEventListener('keydown', (e) => {
            const rows = $('.nb-rows').querySelectorAll('.nb-row, .nb-start'), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (d && st.q) { e.preventDefault(); st.hit = (st.hit + d + rows.length) % Math.max(1, rows.length); drawList(); $('.nb-rows').querySelector('.is-hit')?.scrollIntoView({ block: 'nearest' }); }
            if (e.key === 'Enter' && st.q.trim()) { e.preventDefault(); const hit = rows[st.hit]; find.blur(); if (hit) hit.click(); clearFind(); }
            if (e.key === 'Escape') { e.stopPropagation(); clearFind(); find.blur(); }
        });
        function clearFind() { st.q = ''; find.value = ''; drawList(); drawRail(); }

        // title and text
        r.addEventListener('input', (e) => {
            const c = st.cur;
            if (!c) return;
            if (e.target.matches('.nb-title')) { e.target.value = e.target.value.replace(/\n/g, ' '); c.title = e.target.value.trim(); grow(e.target); commitSoon(); }
            if (e.target.matches('.nb-edit')) { c.text = e.target.value; grow(e.target); commitSoon(); }
        });
        r.addEventListener('keydown', (e) => {
            if (e.target.matches('.nb-title') && e.key === 'Enter') { e.preventDefault(); if (st.cur.editing) { const ta = $('.nb-edit'); ta.focus(); ta.setSelectionRange(0, 0); } else write(); }
            if (e.target.matches('.nb-title, .nb-edit') && e.key === 'Escape' && !document.querySelector('.nb-suggest')) { e.preventDefault(); e.stopPropagation(); done(); }
            if (e.target.matches('.nb-edit') && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(); }
        });
        CortexNotesWriting.help(r, '.nb-edit');

        // a note dragged onto a folder goes there
        let dragged = null;
        r.addEventListener('dragstart', (e) => {
            const row = e.target.closest && e.target.closest('.nb-row');
            if (!row) return;
            dragged = st.picked.has(row.dataset.id) ? [...st.picked] : [row.dataset.id];
            const n = ix().byId.get(row.dataset.id);
            e.dataTransfer.effectAllowed = 'copyMove';
            e.dataTransfer.setData('text/plain', `[[${n.name || n.title}]]`);       // dropped in a text it becomes a link
        });
        const target = (e) => dragged && e.target.closest('[data-folder]');
        r.addEventListener('dragover', (e) => { const f = target(e); r.querySelectorAll('.is-over').forEach(x => x !== f && x.classList.remove('is-over')); if (f) { e.preventDefault(); f.classList.add('is-over'); } });
        r.addEventListener('drop', (e) => { const f = target(e); if (f) { e.preventDefault(); moveTo(dragged, f.dataset.folder); } dragged = null; });
        r.addEventListener('dragend', () => { dragged = null; r.querySelectorAll('.is-over').forEach(x => x.classList.remove('is-over')); });
    }

    // In the text: a link goes, a box is ticked, anywhere else you write (with a finger: the pencil, or twice)
    function pageClick(e) {
        const t = e.target, a = t.closest('[data-note]'), tag = t.closest('[data-tag]'), day = t.closest('[data-day]'), box = t.closest('[data-check]');
        if (a) { e.preventDefault(); follow(a.dataset.note); return; }
        if (tag) { view(`t:${tag.dataset.tag}`); return; }
        if (day) { const d = typeof resolveDateToken === 'function' ? resolveDateToken(day.dataset.day) : day.dataset.day; if (d) { jumpToDate(d); navigateToSection('plan', 'plan'); } return; }
        if (box && box.closest('.nb-paper')) { const c = st.cur; c.text = Md.toggle(c.text, Number(box.dataset.check)); commit(); store(true); drawPage(); return; }
        if (t.closest('a, pre, .nb-ai') || !t.closest('.nb-paper') || String(getSelection())) return;
        if (e.pointerType === 'touch' || phone()) { if (e.detail < 2) return; }
        // the line you pressed is where the cursor goes
        const word = (t.closest('h2, h3, h4, li, p, td, blockquote') || t).textContent.trim().slice(0, 24), lines = st.cur.text.split('\n'), at = word ? lines.findIndex(l => N.plain(l).startsWith(word.split('\n')[0].slice(0, 12))) : -1;
        write(at >= 0 ? at : null);
    }
    const linkHere = (o) => { const n = live(); if (!o || !n) return; edit(n, { body: N.linkUp(n.body, o.name) }); redraw(); };
    // "See also" at the end of the note, one line for all
    function seeAlso(o) {
        const n = live();
        if (!o || !n) return;
        commit();
        const now = live(), link = `[[${o.name || o.title}]]`, lines = now.body.split('\n'), last = lines.length - 1;
        edit(now, { body: /^See also:/.test(lines[last]) ? `${now.body}, ${link}` : `${now.body}\n\nSee also: ${link}` });
        redraw();
    }
    function redraw() { const ta = $('.nb-edit'); if (ta && st.cur) { ta.value = st.cur.text; grow(ta); } draw(); }

    // N on this page starts a note here; anywhere else it opens the quick sheet
    document.addEventListener('keydown', (e) => {
        if (!CortexKeys.appKeys()) return;     // in the dock and the widgets N is a letter, nothing more
        const quick = e.altKey && (e.key === 'n' || e.key === 'N');
        if (!quick && (CortexKeys.isTyping(e) || e.ctrlKey || e.altKey || e.metaKey || !/^n$/i.test(e.key))) return;
        if (!quick && [...document.querySelectorAll('.modal-overlay')].some(m => m.style.display === 'flex')) return;
        e.preventDefault();
        if (!quick && root() && root().offsetParent && !document.querySelector('.study-overlay, .td-board #module-notes-browse')) fresh(); else openQuickNoteModal();
    });
    // closing the window while writing
    window.addEventListener('pagehide', () => { if (st.cur && commit()) store(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && st.cur && commit()) drawList(); });

    window.CortexNotesUi = {
        render, open, view, show, fresh, daily, follow, edit, menu, writeOut, titleOf, snippet, ago, redraw, ix, live, sideRow, courseOf,
        folder: () => (st.view.startsWith('f:') && !st.q ? st.view.slice(2) : ''),
        find(q) { st.q = q; draw(); const i = $('.nb-find input'); if (i) i.value = q; stage('list'); },
        away: () => { if (st.cur && st.cur.editing) { leave(); } document.body.classList.remove('nb-writing', 'nb-reading'); }
    };
})();

// ---------------------------------------------------------------- import and export

function openManageNotesModal() {
    closeModals();
    document.getElementById('manageNotesModal').style.display = 'flex';
}
function renderNotesManager() { /* the folders are changed where they are */ }
