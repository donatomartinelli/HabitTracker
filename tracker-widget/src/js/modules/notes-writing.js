// --- js/modules/notes-writing.js ---
// HELP WHILE YOU WRITE A NOTE, in any field given to CortexNotesWriting.help(host, selector):
//   [[ lists your notes, # your tags; Enter in a list goes on with the list, Tab moves it inside;
//   Ctrl+B and Ctrl+I; on the phone a row of keys above the keyboard.
// Also the two small sheets: the quick note (N anywhere) and the blank one for Today (notes_write).

(function () {
    'use strict';

    const N = CortexNotes, esc = (v) => escapeHtml(String(v ?? ''));
    const phone = () => document.body.classList.contains('mobile-view-mode');
    let box = null, items = [], at = 0, field = null;

    // Written as if typed: the browser's own undo keeps working
    function type(ta, text, from = ta.selectionStart, to = ta.selectionEnd) {
        ta.focus();
        ta.setSelectionRange(from, to);
        let done = false;
        try { done = document.execCommand(text ? 'insertText' : 'delete', false, text); } catch (e) { /* below */ }
        if (!done) { ta.setRangeText(text, from, to, 'end'); ta.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    const lineAt = (ta) => { const p = ta.selectionStart, a = ta.value.lastIndexOf('\n', p - 1) + 1, e = ta.value.indexOf('\n', p); return { a, e: e < 0 ? ta.value.length : e, text: ta.value.slice(a, e < 0 ? undefined : e) }; };
    function wrap(ta, mark) {
        const { selectionStart: a, selectionEnd: b } = ta, s = ta.value.slice(a, b);
        if (s.startsWith(mark) && s.endsWith(mark) && s.length > mark.length * 2) { type(ta, s.slice(mark.length, -mark.length)); return; }
        type(ta, `${mark}${s}${mark}`);
        if (!s) ta.setSelectionRange(a + mark.length, a + mark.length); else ta.setSelectionRange(a, a + s.length + mark.length * 2);
    }
    // Puts a mark at the start of the line, changes it, or takes it away
    function start(ta, mark, like) {
        const l = lineAt(ta), m = like.exec(l.text), indent = /^\s*/.exec(l.text)[0], rest = l.text.slice(indent.length).replace(/^([-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|#{1,6}\s+)/, '');
        const to = ta.selectionStart, next = m ? `${indent}${rest}` : `${indent}${mark}${rest}`;
        type(ta, next, l.a, l.e);
        const p = Math.max(l.a, to + next.length - l.text.length);
        ta.setSelectionRange(p, p);
    }

    // ---------------------------------------------------------------- [[ and #

    function wanted(ta) {
        const before = ta.value.slice(0, ta.selectionStart), link = /\[\[([^\[\]\n|#]{0,60})$/.exec(before);
        if (link) return { kind: 'note', q: link[1], from: ta.selectionStart - link[1].length };
        const tag = /(^|[\s(])#([\p{L}\p{N}_/-]{1,40})$/u.exec(before);
        return tag ? { kind: 'tag', q: tag[2], from: ta.selectionStart - tag[2].length } : null;
    }
    function suggest(ta) {
        const w = ta.selectionStart === ta.selectionEnd && wanted(ta);
        if (!w) { hide(); return; }
        const ix = N.index(notesContent), q = N.fold(w.q);
        if (w.kind === 'note') {
            const rank = (n) => { const t = N.fold(n.name || n.title); return t === q ? 0 : t.startsWith(q) ? 1 : t.split(' ').some(x => x.startsWith(q)) ? 2 : t.includes(q) ? 3 : 9; };
            const seen = new Set();
            items = ix.newest.map(n => [rank(n), n]).filter(([r, n]) => { const t = N.fold(n.name || n.title), ok = r < 9 && !seen.has(t); seen.add(t); return ok; }).sort((a, b) => a[0] - b[0]).slice(0, 7).map(([, n]) => ({ put: n.name || n.title.replace(/…$/, ''), show: CortexNotesUi.titleOf(n), sub: n.folder }));
            [...ix.ghosts.values()].forEach(g => { if (q && N.fold(g.title).includes(q) && items.length < 8) items.push({ put: g.title, show: g.title, sub: 'not written yet' }); });
            if (w.q.trim() && !items.some(i => N.fold(i.put) === q)) items.push({ put: w.q.trim(), show: w.q.trim(), sub: 'new note' });
        } else items = [...ix.tags.keys()].filter(t => t.startsWith(w.q.toLowerCase()) && t !== w.q.toLowerCase()).slice(0, 7).map(t => ({ put: t, show: `#${t}`, sub: `${ix.tags.get(t)}` }));
        if (!items.length) { hide(); return; }
        if (!box) { box = document.createElement('div'); box.className = 'nb-suggest ev-pop'; box.setAttribute('role', 'listbox'); box.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); choose(Number(b.dataset.i)); } }); document.body.appendChild(box); }
        field = ta; at = 0; box.want = w;
        paint();
        if (phone()) { box.style.left = box.style.top = ''; return; }
        const p = caret(ta, w.from);
        box.style.left = `${Math.round(Math.min(innerWidth - box.offsetWidth - 12, p.x))}px`;
        box.style.top = `${Math.round(p.y + p.h + 6 + box.offsetHeight < innerHeight - 8 ? p.y + p.h + 6 : p.y - box.offsetHeight - 6)}px`;
    }
    function paint() { box.innerHTML = items.map((it, i) => `<button type="button" role="option" tabindex="-1" data-i="${i}" aria-selected="${i === at}"><span>${esc(it.show)}</span><small>${esc(it.sub)}</small></button>`).join(''); }
    function hide() { if (box) box.remove(); box = null; items = []; }
    function choose(i) {
        const it = items[i], w = box.want, ta = field, after = ta.value.slice(ta.selectionStart);
        hide();
        type(ta, w.kind === 'note' ? `${it.put}${after.startsWith(']]') ? '' : ']]'}` : `${it.put} `, w.from, ta.selectionStart);
        if (w.kind === 'note' && after.startsWith(']]')) ta.setSelectionRange(ta.selectionStart + 2, ta.selectionStart + 2);
        hide();
    }
    // Where a letter of the field is on the screen: the same text in a box with the same shape
    function caret(ta, pos) {
        const s = getComputedStyle(ta), m = document.createElement('div'), mark = document.createElement('span');
        ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'padding', 'border', 'boxSizing', 'tabSize'].forEach(k => { m.style[k] = s[k]; });
        Object.assign(m.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', width: `${ta.offsetWidth}px`, left: '0', top: '0' });
        m.textContent = ta.value.slice(0, pos);
        mark.textContent = '|';
        m.appendChild(mark);
        document.body.appendChild(m);
        const r = ta.getBoundingClientRect(), out = { x: r.left + mark.offsetLeft, y: r.top + mark.offsetTop - ta.scrollTop, h: mark.offsetHeight };
        m.remove();
        return out;
    }

    // ---------------------------------------------------------------- the keys

    function keys(e) {
        const ta = e.target;
        if (box) {
            const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (d) { e.preventDefault(); at = (at + d + items.length) % items.length; paint(); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); choose(at); return; }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); return; }
        }
        const mod = e.ctrlKey || e.metaKey;
        if (mod && !e.altKey && /^[bi]$/i.test(e.key)) { e.preventDefault(); e.stopPropagation(); wrap(ta, e.key.toLowerCase() === 'b' ? '**' : '*'); return; }
        // a list goes on by itself, and ends on an empty line
        if (e.key === 'Enter' && !e.shiftKey && !mod && !e.isComposing && ta.selectionStart === ta.selectionEnd) {
            const l = lineAt(ta), m = /^(\s*)([-*+]|(\d+)([.)]))\s+(\[[ xX]\]\s+)?/.exec(l.text);
            if (!m || ta.selectionStart < l.a + m[0].length) return;
            e.preventDefault();
            if (l.text.length === m[0].length) type(ta, '', l.a, l.e);
            else type(ta, `\n${m[1]}${m[3] ? `${Number(m[3]) + 1}${m[4]}` : m[2]} ${m[5] ? '[ ] ' : ''}`);
        }
        if (e.key === 'Tab' && !mod) {
            const l = lineAt(ta);
            if (!/^\s*([-*+]|\d+[.)])\s/.test(l.text)) return;
            e.preventDefault();
            const p = ta.selectionStart, out = e.shiftKey ? l.text.replace(/^( {1,2}|\t)/, '') : `  ${l.text}`;
            type(ta, out, l.a, l.e);
            ta.setSelectionRange(Math.max(l.a, p + out.length - l.text.length), Math.max(l.a, p + out.length - l.text.length));
        }
    }

    // ---------------------------------------------------------------- the phone: a row above the keyboard

    const ROW = [['link', 'link', 'Link to a note'], ['tag', 'tag', 'Tag'], ['todo', 'todo', 'To do'], ['list', 'list', 'List'], ['heading', 'heading', 'Heading'], ['bold', 'bold', 'Bold'], ['undo', 'undo', 'Undo']];
    const PRESS = {
        link: (ta) => { const s = ta.value.slice(ta.selectionStart, ta.selectionEnd); if (s) { type(ta, `[[${s}]]`); return; } const p = ta.selectionStart; type(ta, '[[]]'); ta.setSelectionRange(p + 2, p + 2); suggest(ta); },
        tag: (ta) => type(ta, /(^|\s)$/.test(ta.value.slice(0, ta.selectionStart)) ? '#' : ' #'),
        todo: (ta) => start(ta, '- [ ] ', /^\s*[-*+]\s+\[[ xX]\]\s/), list: (ta) => start(ta, '- ', /^\s*[-*+]\s+(?!\[[ xX]\]\s)/), heading: (ta) => start(ta, '## ', /^#{1,6}\s/),
        bold: (ta) => wrap(ta, '**'), undo: () => document.execCommand('undo')
    };
    let row = null;
    function showRow(ta) {
        if (!phone()) return;
        if (!row) {
            row = document.createElement('div');
            row.className = 'nb-keys';
            row.innerHTML = ROW.map(([k, icon, label]) => `<button type="button" data-key="${k}" aria-label="${label}">${cxIcon(icon, 20)}</button>`).join('') + `<span class="u-grow"></span><button type="button" data-key="done" class="nb-keys-done">Done</button>`;
            // the field keeps the focus, or the keyboard would go down
            row.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-key]'); if (!b) return; e.preventDefault(); if (b.dataset.key === 'done') { row.for.blur(); row.for.dispatchEvent(new CustomEvent('nb-done', { bubbles: true })); } else PRESS[b.dataset.key](row.for); });
            document.body.appendChild(row);
        }
        row.for = ta;
        row.hidden = false;
        document.body.classList.add('nb-keys-on');
        lift();
    }
    function hideRow() { if (row) row.hidden = true; document.body.classList.remove('nb-keys-on'); }
    function lift() {
        const v = window.visualViewport, up = v ? Math.max(0, innerHeight - v.height - v.offsetTop) : 0;
        document.documentElement.style.setProperty('--kb', `${Math.round(up)}px`);
    }
    if (window.visualViewport) ['resize', 'scroll'].forEach(ev => visualViewport.addEventListener(ev, () => { if (row && !row.hidden) lift(); }));

    function help(host, selector) {
        const mine = (e) => e.target.matches && e.target.matches(selector);
        host.addEventListener('input', (e) => { if (mine(e)) { suggest(e.target); if (!row || row.hidden) showRow(e.target); } });
        host.addEventListener('keydown', (e) => { if (mine(e)) keys(e); }, true);
        host.addEventListener('click', (e) => { if (mine(e)) suggest(e.target); });
        host.addEventListener('focusin', (e) => { if (mine(e)) showRow(e.target); });
        host.addEventListener('focusout', (e) => { if (mine(e)) { setTimeout(hide, 120); hideRow(); } });
    }

    // ---------------------------------------------------------------- a blank sheet

    const folders = (sel) => `<select class="form-control form-control-sm" data-folder aria-label="Folder">${noteCategories.map(c => `<option value="${esc(c)}" ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;

    // For Today: what you are writing is kept until it is saved, even if the card is drawn again
    let draft = '';
    window.renderNotesAtomWrite = function () {
        const root = document.getElementById('module-notes-write');
        if (!root || (document.activeElement && root.contains(document.activeElement))) return;
        root.innerHTML = `<div class="nw module-body-padded"><div class="section-header-row u-mb-0"><span class="section-label">Write a note</span></div>
            <textarea class="nw-text form-control" placeholder="Enter saves, Shift+Enter goes to a new line" aria-label="Note">${esc(draft)}</textarea>
            <div class="nw-foot">${folders(getTargetCategoryForWrite())}<button type="button" class="btn btn-primary btn-sm">Save</button></div></div>`;
        const ta = root.querySelector('.nw-text');
        const save = () => {
            const n = ta.value.trim() && addNote(ta.value, root.querySelector('[data-folder]').value, true);
            if (!n) return;
            draft = ta.value = '';
            ta.blur();
            renderNoteCategories();
            if (window.cortexActionToast) cortexActionToast(`Saved in ${n.folder}`, () => openNote(n.id), 'Open');
        };
        ta.addEventListener('input', () => { draft = ta.value; });
        ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.defaultPrevented && !phone()) { e.preventDefault(); save(); } });
        root.querySelector('.btn').addEventListener('click', save);
    };

    // N, or the pencil of the small window: write and go on with what you were doing
    window.openQuickNoteModal = function () {
        let m = document.getElementById('quickNoteModal');
        if (!m) {
            m = document.createElement('div');
            m.id = 'quickNoteModal';
            m.className = 'modal-overlay';
            m.addEventListener('mousedown', (e) => { if (e.target === m) closeModals(); });
            (document.getElementById('modals-root') || document.body).appendChild(m);
            help(m, '.nw-text');
            m.addEventListener('nb-done', () => m.querySelector('[data-save]').click());
        }
        if (typeof setHudTemporaryExpansion === 'function') setHudTemporaryExpansion(true);
        closeModals();
        if (typeof setHudTemporaryExpansion === 'function') setHudTemporaryExpansion(true);
        syncNotesCategoriesState();
        m.innerHTML = `<div class="modal-content nw-sheet" role="dialog" aria-modal="true" aria-label="Quick note">
            <textarea class="nw-text form-control" placeholder="Write. [[ links to a note, # makes a tag" aria-label="Note"></textarea>
            <div class="nw-foot">${folders(getTargetCategoryForWrite())}<span class="u-grow"></span><button type="button" class="btn btn-sm" data-cancel>Cancel</button><button type="button" class="btn btn-sm" data-save="open">Save and open</button><button type="button" class="btn btn-primary btn-sm" data-save>Save</button></div></div>`;
        const ta = m.querySelector('.nw-text');
        const save = (open) => {
            const n = ta.value.trim() && addNote(ta.value, m.querySelector('[data-folder]').value);
            closeModals();
            hide(); hideRow();
            if (n && open) openNote(n.id); else if (n && window.cortexActionToast) cortexActionToast(`Saved in ${n.folder}`, () => openNote(n.id), 'Open');
        };
        m.querySelectorAll('[data-save]').forEach(b => b.addEventListener('click', () => save(b.dataset.save === 'open')));
        m.querySelector('[data-cancel]').addEventListener('click', () => { closeModals(); hide(); hideRow(); });
        ta.addEventListener('keydown', (e) => { if (e.defaultPrevented) return; if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } if (e.key === 'Escape') { e.stopPropagation(); closeModals(); } });
        m.style.display = 'flex';
        setTimeout(() => ta.focus(), 25);
    };

    window.CortexNotesWriting = { help, type, hideKeys: () => { hide(); hideRow(); } };
})();
