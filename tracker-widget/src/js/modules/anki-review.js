// --- js/modules/anki-review.js ---
// THE REVIEW IN CORTEX (only on the computer): Anki's own reviewer, driven from here, with Anki's window out
// of sight. Anki decides which card comes, the daily limits of new cards and reviews, the learning steps,
// and keeps the time of each answer; Cortex shows the card and sends your answer (AnkiConnect: guiDeckReview,
// guiCurrentCard, guiStartCardTimer, guiShowAnswer, guiAnswerCard; checked on 2026-12-18: it works with
// the window hidden, while answerCards would save every review with 0 seconds).
//
// Front → Space (or the button) shows the answer → 1 Again · 2 Hard · 3 Good · 4 Easy. Esc ends: Anki goes
// back to its list of decks. The formulas, \( \) and \[ \], are drawn with KaTeX (js/modules/notes-md.js).

(function () {
    'use strict';

    const L = () => window.CortexAnki;
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const icon = (n, s) => (typeof cxIcon === 'function' ? cxIcon(n, s) : '');
    const say = (m) => { if (typeof showToast === 'function') showToast(m); };
    const NAMES = ['Again', 'Hard', 'Good', 'Easy'];

    let st = null;      // { root, host, deck, card, side, busy, done, counts, answered, started }

    // ------------------------------------------------------------------ the card's HTML
    // Anki's HTML for the card, without its <style> and anything that runs; formulas become KaTeX
    const decode = (s) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    function texify(html) {
        return String(html)
            .replace(/\\\[([\s\S]*?)\\\]/g, (m, tex) => `<span class="md-tex" data-block data-tex="${esc(decode(tex))}">${esc(decode(tex))}</span>`)
            .replace(/\\\(([\s\S]*?)\\\)/g, (m, tex) => `<span class="md-tex" data-tex="${esc(decode(tex))}">${esc(decode(tex))}</span>`);
    }
    function clean(html) {
        const doc = new DOMParser().parseFromString(`<div>${String(html || '')}</div>`, 'text/html');
        const box = doc.body.firstElementChild;
        box.querySelectorAll('style, script, iframe, object, embed, link, meta, audio, video').forEach(n => n.remove());
        box.querySelectorAll('*').forEach(n => [...n.attributes].forEach(a => {
            if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
        }));
        return texify(box.innerHTML);
    }
    // The answer as Anki shows it: the front, a line, the back. Its front part gets the front's class.
    function answerHtml(card) {
        const a = clean(card.answer);
        return a.replace(/<hr id="?answer"?>/i, '<hr>');
    }

    // ------------------------------------------------------------------ talking to Anki
    async function current() {
        try { return await L().call('guiCurrentCard'); } catch (e) { return null; }
    }
    async function counts() {
        try {
            const s = Object.values(await L().call('getDeckStats', { decks: [st.deck] }) || {})[0];
            st.counts = s ? [s.new_count, s.learn_count, s.review_count] : null;
        } catch (e) { st.counts = null; }
    }
    async function next() {
        st.card = await current();
        st.side = 'question';
        if (!st.card) { st.done = true; await counts(); draw(); return; }
        // the time Anki keeps starts now, when you see it
        L().call('guiStartCardTimer').catch(() => {});
        await counts();
        draw();
    }

    async function open(root, deck) {
        if (!L() || !L().can) { window.open('https://ankiweb.net/decks', '_blank', 'noopener'); return; }
        const host = root.querySelector('.ak-review-host');
        if (!host) return;
        const snap = window.CortexAnkiView ? CortexAnkiView.snap() : null;
        const tops = snap ? snap.decks.filter(d => !d.n.includes('::') && d.nw + d.lrn + d.rev > 0).sort((a, b) => (b.nw + b.lrn + b.rev) - (a.nw + a.lrn + a.rev)) : [];
        deck = deck || (tops[0] && tops[0].n);
        if (!deck) { say('Nothing to review in Anki now'); return; }
        st = { root, host, deck, card: null, side: 'question', busy: true, done: false, counts: null, answered: 0, started: Date.now(), tops: tops.map(d => d.n) };
        host.hidden = false;
        draw();
        const ok = await L().whenReady(30000);
        if (!ok) { st.busy = false; st.error = 'Anki does not answer.'; draw(); return; }
        try { await L().call('guiDeckReview', { name: deck }); } catch (e) { st.error = String(e.message || e); }
        await new Promise(r => setTimeout(r, 250));
        await next();
        st.busy = false;
        draw();
        host.focus();
    }

    async function show() {
        if (!st || st.busy || !st.card || st.side !== 'question') return;
        st.busy = true;
        const ok = await L().call('guiShowAnswer').catch(() => false);
        if (!ok) {
            // the reviewer was closed meanwhile (Anki's own window, a sync): it opens again on the deck
            await L().call('guiDeckReview', { name: st.deck }).catch(() => {});
            await L().call('guiShowAnswer').catch(() => {});
        }
        st.side = 'answer';
        st.busy = false;
        draw();
    }

    async function answer(ease) {
        if (!st || st.busy || !st.card) return;
        if (st.side !== 'answer') { show(); return; }
        if (!st.card.buttons.includes(ease)) return;
        st.busy = true;
        const ok = await L().call('guiAnswerCard', { ease }).catch(() => false);
        if (!ok) { st.busy = false; say('Anki did not take the answer: try again'); draw(); return; }
        st.answered++;
        await new Promise(r => setTimeout(r, 120));
        await next();
        st.busy = false;
        draw();
    }

    async function close() {
        if (!st) return;
        const s = st;
        st = null;
        s.host.hidden = true;
        s.host.innerHTML = '';
        if (L() && L().can) L().call('guiDeckBrowser').catch(() => {});
        if (s.answered) say(`Anki: ${s.answered} ${s.answered === 1 ? 'card' : 'cards'} in ${Math.max(1, Math.round((Date.now() - s.started) / 60000))} min`);
        if (window.CortexAnkiView) CortexAnkiView.refresh();
        if (typeof renderAnkiModule === 'function') renderAnkiModule();
    }

    async function switchDeck(deck) {
        if (!st || st.busy || !deck || deck === st.deck) return;
        st.deck = deck; st.busy = true; st.done = false;
        draw();
        await L().call('guiDeckReview', { name: deck }).catch(() => {});
        await new Promise(r => setTimeout(r, 250));
        await next();
        st.busy = false;
        draw();
    }

    // ------------------------------------------------------------------ drawing it
    function draw() {
        if (!st) return;
        const h = st.host;
        const c = st.counts;
        const deckSel = st.tops.length > 1
            ? `<select class="form-control form-control-sm akr-deck-pick" data-akr-deck aria-label="Deck">${st.tops.concat(st.tops.includes(st.deck) ? [] : [st.deck]).map(n => `<option${n === st.deck ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`
            : `<span class="akr-deck">${esc(st.deck)}</span>`;
        const head = `
            <div class="akr-head">
                ${deckSel}<span class="akr-sp"></span>
                ${c ? `<span class="akr-counts" title="new · learning · to review"><span>${c[0]}</span><span>${c[1]}</span><span>${c[2]}</span></span>` : ''}
                <span class="dim">${st.answered} done</span>
                <button type="button" class="ghost-btn" data-akr-close aria-label="End the review (Esc)" title="End (Esc)">${icon('close', 16)}</button>
            </div>`;
        let body, foot = '';
        if (st.error && !st.card) {
            body = `<div class="akr-msg"><b>Could not start</b><span>${esc(st.error)}</span></div>`;
        } else if (!st.card && st.busy) {
            body = `<div class="akr-msg"><span>Asking Anki…</span></div>`;
        } else if (st.done || !st.card) {
            body = `<div class="akr-msg"><b>${st.answered ? 'Done for now' : 'Nothing due here'}</b><span>${st.answered ? `${st.answered} ${st.answered === 1 ? 'card' : 'cards'} in ${Math.max(1, Math.round((Date.now() - st.started) / 60000))} min.` : ''} Anki has no more cards for ${esc(st.deck)} today.</span>
                <button type="button" class="btn btn-sm" data-akr-close>Back</button></div>`;
        } else {
            const html = st.side === 'answer' ? answerHtml(st.card) : clean(st.card.question);
            body = `<div class="akr-card" data-side="${st.side}">${html}</div>`;
            foot = st.side === 'question'
                ? `<div class="akr-foot"><button type="button" class="akr-btn is-show" data-akr-show ${st.busy ? 'disabled' : ''}><b>Show answer</b><kbd>Space</kbd></button></div>`
                : `<div class="akr-foot">${st.card.buttons.map((ease, i) => `
                    <button type="button" class="akr-btn ${ease === 1 ? 'is-again' : ''}" data-akr-ease="${ease}" ${st.busy ? 'disabled' : ''}>
                        <small>${esc((st.card.nextReviews || [])[i] || '')}</small><b>${NAMES[ease - 1] || ease}</b><kbd>${ease}</kbd></button>`).join('')}</div>`;
        }
        h.innerHTML = head + (body.startsWith('<div class="akr-card"') ? body : `<div class="akr-card">${body}</div>`) + foot;
        h.tabIndex = -1;
        // the front of the card is its first line, centred (the template "Matematica LaTeX")
        const cardEl = h.querySelector('.akr-card');
        if (cardEl && window.CortexNoteMd) CortexNoteMd.formulas(cardEl);
        h.querySelectorAll('[data-akr-close]').forEach(b => b.addEventListener('click', close));
        const s = h.querySelector('[data-akr-show]'); if (s) s.addEventListener('click', show);
        h.querySelectorAll('[data-akr-ease]').forEach(b => b.addEventListener('click', () => answer(Number(b.dataset.akrEase))));
        const d = h.querySelector('[data-akr-deck]'); if (d) d.addEventListener('change', () => switchDeck(d.value));
        const btn = h.querySelector('[data-akr-show], [data-akr-ease="3"]');
        if (btn && document.activeElement && !h.contains(document.activeElement)) h.focus();
    }

    // Space shows the answer (and is Good once it shows, as in Anki), 1-4 answer, Esc ends
    // on the window, capturing: before the one-letter keys of Cortex
    window.addEventListener('keydown', (e) => {
        if (!st || st.host.hidden) return;
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (st.side === 'question') show(); else answer(3); return; }
        if (/^[1-4]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); answer(Number(e.key)); }
    }, true);

    // The panel was drawn again under the review: the review goes back on top
    function restore(root) {
        if (!st || st.root !== root) return;
        const host = root.querySelector('.ak-review-host');
        if (!host) return;
        st.host = host;
        host.hidden = false;
        draw();
    }

    window.CortexAnkiReview = { open, close, restore, active: () => Boolean(st || mt), clean };

    // ------------------------------------------------------------------ math-tex → Anki (the computer)
    // A course of math-tex and its chapters → Try (nothing written) → what would change → Apply. Cortex runs
    // math-tex's tools/anki_sync.py (src-tauri/src/anki.rs: anki_mathtex) and does not redo its logic.
    let mt = null;     // { root, host, courses, course, chosen: Set, struttura, mazzo, step, result, busy, log }
    const TIPI = { nuova: 'new', aggiornata: 'updated', spostata: 'moved', rimossa: 'removed', ricreata: 'made again in order', errore: 'errors' };
    const run = (args) => window.__TAURI__.core.invoke('anki_mathtex', { args });

    async function mathtex(root) {
        const host = root.querySelector('.ak-review-host');
        if (!host || !L() || !L().can) return;
        mt = { root, host, courses: [], course: null, chosen: new Set(), struttura: 'unico', step: 'pick', result: null, busy: true, log: '' };
        host.hidden = false;
        mdraw();
        try {
            const r = await run(['--elenco', '--json']);
            const j = JSON.parse(r.out || '{}');
            if (!j.ok) throw new Error(j.errore || r.err || 'anki_sync.py did not answer');
            mt.courses = j.corsi || [];
            const n = window.CortexAnkiView ? CortexAnkiView.nearest() : null;
            pickCourse((n && mt.courses.find(c => c.title.toLowerCase().startsWith(String(n.name).toLowerCase().split(' ')[0]))) || mt.courses[0]);
        } catch (e) { mt.error = String(e.message || e); }
        mt.busy = false;
        mdraw();
    }
    // a course: every chapter chosen; the structure Anki has now (Deck::Chapter subdecks or one deck)
    function pickCourse(c) {
        if (!mt || !c) return;
        mt.course = c;
        mt.chosen = new Set(c.capitoli.map((_, i) => i + 1));
        const snap = window.CortexAnkiView ? CortexAnkiView.snap() : null;
        mt.struttura = snap && snap.decks.some(d => d.n.startsWith(c.mazzo + '::')) ? 'capitoli' : 'unico';
        mt.step = 'pick'; mt.result = null;
    }
    function chaptersArg() {
        const all = mt.course.capitoli.length;
        const list = [...mt.chosen].sort((a, b) => a - b);
        return list.length === all ? 'tutti' : list.join(' ');
    }
    async function go(dry) {
        if (!mt || mt.busy || !mt.course || !mt.chosen.size) return;
        mt.busy = true; mt.error = null; mdraw();
        const args = ['--corso', mt.course.slug, '--capitoli', chaptersArg(), '--struttura', mt.struttura, '--json'];
        if (dry) args.push('--dry-run');
        try {
            const r = await run(args);
            mt.log = r.err || '';
            const j = JSON.parse((r.out || '').trim().split('\n').pop() || '{}');
            mt.result = j;
            mt.step = dry ? 'tried' : 'done';
            if (j.errore) mt.error = j.errore;
            if (!dry && window.CortexAnkiView) CortexAnkiView.refresh();
        } catch (e) { mt.error = String(e.message || e); }
        mt.busy = false;
        mdraw();
    }
    function mclose() {
        if (!mt) return;
        mt.host.hidden = true; mt.host.innerHTML = '';
        mt = null;
        if (typeof renderAnkiModule === 'function') renderAnkiModule();
    }
    function summaryHtml(j) {
        const t = j.totali || {};
        const keys = Object.keys(TIPI).filter(k => t[k]);
        if (!keys.length) return `<div class="akr-msg"><b>Nothing to change</b><span>Anki already has these chapters as they are in the .tex files.</span></div>`;
        return `<div class="akm-sum">${keys.map(k => `<div class="ak-big"><b>${t[k]}</b><span class="dim">${TIPI[k]}</span></div>`).join('')}</div>
            <div class="akm-list">${(j.carte || []).slice(0, 400).map(c => `<div><span class="dim">${esc(TIPI[c.tipo] || c.tipo)}</span> · ${esc(c.fronte)} <span class="dim">→ ${esc(c.mazzo)}${c.da ? ` (from ${esc(c.da)})` : ''}</span></div>`).join('')}</div>`;
    }
    function mdraw() {
        if (!mt) return;
        const c = mt.course;
        let body;
        if (mt.busy && !mt.courses.length) body = '<div class="akr-msg"><span>Reading math-tex…</span></div>';
        else if (!mt.courses.length) body = `<div class="akr-msg"><b>math-tex not found</b><span>${esc(mt.error || '')}</span></div>`;
        else {
            const res = mt.result;
            body = `<div class="akm">
                <div class="akm-row">
                    <select class="form-control form-control-sm" data-akm-course aria-label="Course">${mt.courses.map(x => `<option value="${esc(x.slug)}"${c && x.slug === c.slug ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}</select>
                    <label><input type="radio" name="akm-s" value="unico" ${mt.struttura === 'unico' ? 'checked' : ''}> one deck “${esc(c.mazzo)}”</label>
                    <label><input type="radio" name="akm-s" value="capitoli" ${mt.struttura === 'capitoli' ? 'checked' : ''}> a subdeck per chapter</label>
                </div>
                <div class="akm-row"><button type="button" class="ghost-btn" data-akm-all>${mt.chosen.size === c.capitoli.length ? 'None' : 'All'}</button><span class="dim">${mt.chosen.size} of ${c.capitoli.length} chapters</span></div>
                <div class="akm-chaps">${c.capitoli.map((f, i) => `<label><input type="checkbox" data-akm-ch="${i + 1}" ${mt.chosen.has(i + 1) ? 'checked' : ''}> ${esc(f.replace(/\.tex$/, ''))}</label>`).join('')}</div>
                <div class="akm-row">
                    <button type="button" class="btn btn-sm" data-akm-try ${mt.busy || !mt.chosen.size ? 'disabled' : ''}>${mt.busy && mt.step === 'pick' ? 'Trying…' : 'Try (writes nothing)'}</button>
                    ${mt.step === 'tried' && res && res.ok ? `<button type="button" class="btn btn-sm btn-primary" data-akm-apply ${mt.busy || !Object.keys(res.totali || {}).length ? 'disabled' : ''}>${mt.busy ? 'Applying…' : 'Apply to Anki'}</button>` : ''}
                    ${mt.error ? `<span class="dim">${esc(mt.error)}</span>` : ''}
                </div>
                ${res ? `<div class="ak-side-head">${mt.step === 'done' ? 'Done in Anki' : 'Would change'}</div>${summaryHtml(res)}` : ''}
                ${mt.log ? `<details><summary class="dim">What anki_sync.py said</summary><div class="akm-out">${esc(mt.log)}</div></details>` : ''}
            </div>`;
        }
        mt.host.innerHTML = `<div class="akr-head"><span class="akr-deck">math-tex → Anki</span><span class="akr-sp"></span><button type="button" class="ghost-btn" data-akm-close aria-label="Close" title="Close (Esc)">${icon('close', 16)}</button></div>${body}`;
        const h = mt.host;
        const on = (sel, ev, fn) => h.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn));
        on('[data-akm-close]', 'click', mclose);
        on('[data-akm-course]', 'change', (e) => { pickCourse(mt.courses.find(x => x.slug === e.target.value)); mdraw(); });
        on('input[name="akm-s"]', 'change', (e) => { mt.struttura = e.target.value; mt.step = 'pick'; mt.result = null; mdraw(); });
        on('[data-akm-ch]', 'change', (e) => { const n = Number(e.target.dataset.akmCh); if (e.target.checked) mt.chosen.add(n); else mt.chosen.delete(n); mt.step = 'pick'; mt.result = null; mdraw(); });
        on('[data-akm-all]', 'click', () => { mt.chosen = mt.chosen.size === mt.course.capitoli.length ? new Set() : new Set(mt.course.capitoli.map((_, i) => i + 1)); mt.step = 'pick'; mt.result = null; mdraw(); });
        on('[data-akm-try]', 'click', () => go(true));
        on('[data-akm-apply]', 'click', () => go(false));
    }
    window.addEventListener('keydown', (e) => { if (mt && e.key === 'Escape' && !st) { e.preventDefault(); mclose(); } }, true);
    window.CortexAnkiMathTex = { open: mathtex, active: () => Boolean(mt) };
})();
