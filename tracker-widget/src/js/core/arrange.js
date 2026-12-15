// --- js/core/arrange.js ---
// ARRANGE: one way of moving things, on every page.
//
// Press Arrange (or E, or just pull a card by its title): the pieces of the page come loose. Take one anywhere and move it: the others make room while you
// hold it, a dashed outline shows where it lands. The dock becomes a tray: Add (every view of Cortex,
// also from other sections), Undo, Reset, Done. Pull a piece onto the tray to take it off the page.
//   Overview    → a board of cards (js/modules/today.js): drag the side edges for the width, the
//                 bottom one for the height (as tall as what it holds = automatic)
//   other pages → the panes that fill the window: drag the gaps between them to size them
// Every change is saved as you make it. The arithmetic is js/core/cards.js.
// Only on the computer: the phone and the tablet are arranged from there too (js/core/device-view.js).

(function () {
    'use strict';

    const C = window.CortexCards;
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const isPhone = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const reduced = () => Boolean(window.CortexMotion && CortexMotion.reduced());
    const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

    // Every view that can be a card or a pane, in words
    const VIEWS = {
        tasks: ['All tasks', 'Today and the other days, with to-dos and routines'],
        review: ['Weekly review', 'The week in numbers, habits and consistency'],
        plan: ['Day plan', 'The day hour by hour, to plan and change'],
        planner: ['Week', 'Seven days side by side'],
        cal_grid: ['Month', 'The whole month and its events'],
        cal_agenda: ['Agenda', 'What is on the day you pick in the month'],
        notes_write: ['Write a note', 'A blank sheet, always ready'],
        notes_browse: ['Notes', 'Your notes, and what each one links to'],
        notes_ask: ['Ask your notes', 'A question, answered from what you wrote'],
        notes_graph: ['Graph of the notes', 'How your notes link to each other'],
        uni_roadmap: ['Courses', 'What is left, with the days to each exam'],
        uni_lectures: ['Lectures', 'The week of lectures'],
        uni_appeals: ['Exam dates and fees', 'The dates you can choose from, and what you pay'],
        uni_libretto: ['Grades', 'Exams passed and your average'],
        reading: ['Reading', 'The book you are on and your pages per night'],
        m_summary: ['Money summary', 'What you have and what is free to spend'],
        m_tx: ['Transactions', 'Money in and out, to add and search'],
        m_analytics: ['Spending', 'Where the money goes'],
        m_vaults: ['Piggy banks', 'What you are saving for'],
        m_chart: ['Balance', 'Your balance over time'],
        m_bills: ['Subscriptions', 'What comes out every month'],
        m_incubator: ['Wishlist', 'What you would like to buy, and when you can'],
        gym_today: ['Workout', 'Today’s exercises and weights'],
        gym_split: ['Training split', 'Which day trains what'],
        diet_today: ['Meals today', 'What to eat, with calories and macros'],
        diet_week: ['Meal plan', 'The meals of the week'],
        diet_foods: ['Foods', 'Your foods and their macros'],
        diet_weight: ['Body weight', 'Your weight over time']
    };
    const viewName = (k) => (VIEWS[k] ? VIEWS[k][0] : (dashboardModules[k] && dashboardModules[k].name) || k);
    function nameOf(key) {
        if (key.startsWith('mod:')) return viewName(key.slice(4));
        const d = TODAY_CARD_DEFS.find(c => c.key === key);
        return d ? d.label : key;
    }

    let mode = null;            // null | 'today' (the board) | 'panes'
    let tray = null, gallery = null;
    let past = [];              // what Undo goes back to
    let held = null;            // the piece in your hand

    // ------------------------------------------------------------------
    // Overview: the board
    // ------------------------------------------------------------------
    const B = () => CortexToday.board;
    const board = {
        host: () => B().root().querySelector(':scope > .td > .td-board'),
        scroller: () => B().root(),
        elOf: (key) => (B().at() ? B().at().els[key] : null),
        keyOf: (el) => el.closest('.today-card') && el.closest('.today-card').dataset.card,
        name: nameOf,
        snapshot: () => B().list(),
        restore: (list) => B().save(list),
        // the cards on the page in their new order, then the ones that are off it
        whole(shown) {
            const all = B().list(), keys = new Set(shown.map(c => c.key));
            return [...all.filter(c => c.key === 'now'), ...shown, ...all.filter(c => c.key !== 'now' && !keys.has(c.key))];
        },
        lift(key) {
            const at = B().at();
            this.base = at.list.map(c => Object.assign({}, c));
            this.heights = Object.assign({}, at.heights);
            this.list = this.base;
            this.opts = { gap: at.gap, single: at.single };
            this.sig = '';
        },
        over(key, box) {
            const at = B().at();
            this.list = C.place(this.base, key, { x: box.left / at.col, y: box.top }, c => this.heights[c.key], this.opts);
            const sig = this.list.map(c => `${c.key}${c.x}`).join();
            if (sig !== this.sig) { this.sig = sig; this.now = B().show(this.whole(this.list), key); }
            const r = this.now.rects[key];
            return { x: r.px, y: r.y, w: r.pw, h: r.h };
        },
        drop() { B().save(this.whole(this.list)); },
        cancel() { B().show(null); renderTodayModule(); },
        hide(key) { B().save(B().list().map(c => (c.key === key ? Object.assign(c, { on: false }) : c)).filter(c => c.on || !c.key.startsWith('mod:'))); },
        add(key) {
            const all = B().list().filter(c => c.key !== key);
            if (key === 'now') { B().save([{ key, on: true }, ...all]); return this.scroller(); }
            const old = B().list().find(c => c.key === key), card = Object.assign(old || newCard(key), { on: true });
            // it lands in what you are looking at, not at the bottom of the page
            const at = B().at(), seen = Math.max(0, this.scroller().getBoundingClientRect().top + 24 - this.host().getBoundingClientRect().top);
            const shown = at ? at.list.filter(c => c.key !== key).map(c => Object.assign({}, c)) : [];
            const list = at ? C.place([...shown, card], key, { x: card.x, y: seen }, c => at.heights[c.key] || card.h || 200, { gap: at.gap, single: at.single }) : [card];
            B().save(this.whole(list));
            return this.elOf(key);
        },
        reset() { setPref('todayCards', [], { rerender: false }); renderTodayModule(); },
        canReset: () => true,
        here: () => B().list().filter(c => c.on).map(c => c.key),
        edges: () => (B().at() && !B().at().single ? ['l', 'r', 'b'] : []),
        // an edge of a card, pulled to the pointer
        pull(key, edge, x, y) {
            const at = this.from;
            if (edge === 'b') {
                const h = Math.max(120, Math.round((y - at.rects[key].y) / 20) * 20);
                this.list = this.base.map(c => (c.key === key ? Object.assign({}, c, { h: Math.abs(h - this.natural) < 16 && !key.startsWith('mod:') ? 0 : h }) : c));
            } else {
                this.list = C.resize(this.base, key, edge, (x + at.gap / 2) / at.col, at.rects);
            }
            B().show(this.whole(this.list));
        },
        hold(key) {
            this.lift(key);
            this.from = B().at();
            const el = this.elOf(key), h = el.style.height;
            el.style.height = '';
            this.natural = el.offsetHeight;
            el.style.height = h;
        },
        nudge(key, dx, dy, size) {
            const at = B().at();
            let list = at.list.map(c => Object.assign({}, c));
            const me = list.find(c => c.key === key), i = list.indexOf(me);
            if (size) {
                if (dx) list = C.resize(list, key, 'r', me.x + me.w + dx, at.rects);
                if (dy && !at.single) me.h = Math.max(120, (me.h || at.rects[key].h) + dy * 40);
            } else if (dx && !at.single) me.x = Math.max(0, Math.min(C.COLS - me.w, me.x + dx));
            else if (dy) {
                let j = i + dy;
                while (list[j] && !at.single && !(list[j].x < me.x + me.w && me.x < list[j].x + list[j].w)) j += dy;
                if (!list[j]) return;
                list.splice(i, 1);
                list.splice(j, 0, me);
            }
            B().save(this.whole(list));
        }
    };

    // ------------------------------------------------------------------
    // Every other page: the panes
    // ------------------------------------------------------------------
    let stage = null, cells = {}, eye = null;
    const GAP = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 12;
    const minOf = (mod) => { const m = dashboardModules[mod]; return { w: Math.min(280, (m && m.minW && m.minW()) || 220), h: Math.min(200, (m && m.minH && m.minH()) || 140) }; };
    const panes = {
        host: () => stage,
        scroller: () => null,
        elOf: (id) => cells[id],
        keyOf: (el) => el.closest('.quadrant-cell') && el.closest('.quadrant-cell').dataset.paneId,
        name: (id) => { const l = C.find(layoutTree, id); return l ? viewName(l.module) : ''; },
        snapshot: () => C.copy(layoutTree),
        restore(tree) { layoutTree = tree; renderQuadrantLayout(); },
        save() {
            if (navState.mode === 'tiles') rememberTilesLayout(); else persistSectionLayout();
            if (typeof saveWorkspaceState === 'function') saveWorkspaceState();
        },
        draw(rects, skip = null) {
            Object.values(rects).forEach(r => {
                const el = cells[r.id];
                if (!el || r.id === skip) return;
                el.style.width = `${Math.round(r.w)}px`;
                el.style.height = `${Math.round(r.h)}px`;
                el.style.transform = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px)`;
            });
        },
        layout(still = false) {
            if (!stage) return;
            stage.classList.toggle('is-still', still);
            const { panes: rects, dividers } = C.rects(layoutTree, stage.clientWidth, stage.clientHeight, GAP());
            this.rects = rects;
            this.draw(rects);
            stage.querySelectorAll('.arr-divider').forEach(d => d.remove());
            dividers.forEach(d => {
                const el = document.createElement('div');
                el.className = `arr-divider is-${d.dir}`;
                el.style.cssText = `left:${d.x}px;top:${d.y}px;width:${d.w}px;height:${d.h}px`;
                el._of = d;
                stage.appendChild(el);
            });
            if (still) requestAnimationFrame(() => stage && stage.classList.remove('is-still'));
        },
        lift(id) {
            this.W = stage.clientWidth; this.H = stage.clientHeight;
            this.list = C.slots(layoutTree, id, this.W, this.H, { gap: GAP(), minOf });
            this.now = this.list[0];
            stage.classList.add('is-moving');
        },
        over(id, box) {
            const s = C.nearest(this.list, box.px, box.py, this.W, this.H, this.now);
            if (s && s !== this.now) { this.now = s; this.draw(s.panes, id); }
            return this.now.slot;
        },
        drop() { stage.classList.remove('is-moving'); layoutTree = this.now.tree; this.layout(); this.save(); },
        cancel() { stage.classList.remove('is-moving'); this.layout(); },
        hide(id) {
            const rest = C.without(layoutTree, id);
            if (!rest) { if (typeof showToast === 'function') showToast('This page needs at least one view. Add another first'); return false; }
            const el = cells[id], mod = el && el.querySelector('.module-container');
            if (mod) document.getElementById('module-registry').appendChild(mod);
            if (el) el.remove();
            delete cells[id];
            layoutTree = rest;
            this.layout();
            this.save();
        },
        add(view) {
            const { panes: rects } = C.rects(layoutTree, stage.clientWidth, stage.clientHeight, GAP());
            const big = Object.values(rects).sort((a, b) => b.w * b.h - a.w * a.h)[0];
            const pane = makePaneNode(view);
            layoutTree = C.nextTo(layoutTree, big.id, big.w >= big.h ? 'right' : 'bottom', pane);
            renderQuadrantLayout();         // … and the new panes come loose again (restage)
            this.save();
            return Object.values(cells).find(el => el.dataset.module === view);
        },
        reset() { resetSectionLayout(); },
        canReset: () => navState.mode === 'section',
        here: () => C.leaves(layoutTree).map(l => l.module),
        edges: () => [],
        nudge(id, dx, dy) {
            const me = this.rects[id], mid = (r) => [r.x + r.w / 2, r.y + r.h / 2], [mx, my] = mid(me);
            const to = Object.values(this.rects).filter(r => r.id !== id && (dx ? Math.sign(mid(r)[0] - mx) === dx : Math.sign(mid(r)[1] - my) === dy))
                .sort((a, b) => Math.hypot(mid(a)[0] - mx, mid(a)[1] - my) - Math.hypot(mid(b)[0] - mx, mid(b)[1] - my))[0];
            if (!to) return;
            layoutTree = C.swapped(layoutTree, id, to.id);
            this.layout();
            this.save();
        }
    };
    // The panes leave the tiling and float in one sheet, at the size they had
    function restage() {
        if (mode !== 'panes') return;
        const wrap = document.getElementById('app-content-wrapper');
        const list = [...wrap.querySelectorAll('.quadrant-cell')];
        stage = document.createElement('div');
        stage.className = 'arr-stage';
        cells = {};
        list.forEach(el => { cells[el.dataset.paneId] = el; stage.appendChild(el); });
        wrap.replaceChildren(stage);
        if (eye) eye.disconnect();
        eye = new ResizeObserver(() => { if (stage && !held) panes.layout(true); });
        eye.observe(stage);
        panes.layout(true);
        dress();
    }

    const surface = () => (mode === 'today' ? board : panes);

    // ------------------------------------------------------------------
    // In and out
    // ------------------------------------------------------------------
    const onOverview = () => navState.mode === 'section' && navState.section === 'today' && (navState.lastTab.today || 'today') === 'today';

    const allowed = () => Boolean(window.CortexGuest) || !window.CortexDevices || CortexDevices.kind() === 'computer';

    function start() {
        if (mode || !allowed()) return;
        if (window.CortexStudyDraft && CortexStudyDraft.isActive('today')) return;
        if (isPhone() && !onOverview()) navigateToSection('today', 'today');        // the phone shows one view at a time: only Overview has pieces
        if (typeof closeMoreSheet === 'function') closeMoreSheet();
        past = [];
        if (onOverview()) {
            mode = 'today';
            document.body.classList.add('arranging');
            renderTodayModule();
        } else {
            prepareSectionEdit();
            mode = 'panes';
            isLayoutEditMode = true;
            document.body.classList.add('arranging', 'arranging-panes');
            restage();
        }
        openTray();
        renderSectionTabs();
        if (window.CortexGuest) CortexGuest.arranging(true);
    }

    function stop() {
        if (!mode) return;
        if (held) letGo(false);
        const was = mode;
        closeGallery();
        mode = null;
        document.body.classList.remove('arranging', 'arranging-panes');
        document.querySelectorAll('.arr-cover').forEach(c => c.remove());
        closeTray();
        if (was === 'panes') {
            mode = null;
            persistSectionLayout();
            isLayoutEditMode = false;
            if (eye) { eye.disconnect(); eye = null; }
            stage = null;
            cells = {};
            renderQuadrantLayout();
        } else renderTodayModule();
        renderSectionTabs();
        if (window.CortexGuest) CortexGuest.arranging(false);
    }
    const toggle = () => (mode ? stop() : start());

    const remember = () => { past.push(surface().snapshot()); if (past.length > 40) past.shift(); paintTray(); };
    function undo() {
        if (!past.length || held) return;
        surface().restore(past.pop());
        paintTray();
    }

    // ------------------------------------------------------------------
    // What covers a piece while the page is loose: you hold the piece, not what is in it
    // ------------------------------------------------------------------
    // The widget a piece can be on the desktop (js/core/widgets.js): only in the Windows app, from its window
    function deskKey(key) {
        const W = window.CortexWidgets;
        if (!W || !W.available || window.CortexWidget || isPhone() || !key) return null;
        if (mode === 'panes') { const l = C.find(layoutTree, key); return l ? W.keyFor(null, l.module) : null; }
        return key.startsWith('mod:') ? W.keyFor(null, key.slice(4)) : W.keyFor(key, null);
    }
    function cover(el, key, name, edges, fixed = false) {
        if (!el || el.querySelector(':scope > .arr-cover')) return;
        const c = document.createElement('div');
        c.className = `arr-cover ${fixed ? 'is-fixed' : ''}`;
        c.dataset.arr = key;
        c.tabIndex = 0;
        c.setAttribute('role', 'group');
        c.setAttribute('aria-label', fixed ? `${name}. Delete takes it off the page` : `${name}. Arrow keys move it, Shift and arrows size it, Delete takes it off the page`);
        const desk = deskKey(key);
        c.innerHTML = `<span class="arr-name">${esc(name)}</span>${desk ? `<button type="button" class="arr-desk" tabindex="-1" data-desk="${desk}" title="Put on the desktop" aria-label="Put ${esc(name)} on the desktop">${window.cxIcon ? cxIcon('computer', 14) : ''}</button>` : ''}<button type="button" class="arr-x" tabindex="-1" aria-label="Take ${esc(name)} off the page"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m2 2 8 8M10 2l-8 8"/></svg></button>${edges.map(e => `<i class="arr-edge is-${e}" data-edge="${e}"></i>`).join('')}`;
        el.appendChild(c);
    }
    function dress() {
        if (mode === 'today') {
            const at = B().at();
            const top = B().root().querySelector(':scope > .td > .td-top');
            if (top && top.querySelector('.td-hero')) cover(top, 'now', nameOf('now'), [], true);
            if (at) at.list.forEach(c => cover(at.els[c.key], c.key, nameOf(c.key), board.edges()));
        } else if (mode === 'panes') Object.keys(cells).forEach(id => cover(cells[id], id, panes.name(id), []));
    }

    function takeOff(key) {
        const before = surface().snapshot();
        if (surface().hide(key) === false) return;
        past.push(before);
        paintTray();
    }

    // ------------------------------------------------------------------
    // Holding a piece
    // ------------------------------------------------------------------
    // It shrinks a little if it is big, and follows the pointer; the others make room
    function pick(el, key, x, y) {
        const s = surface(), host = s.host(), r = el.getBoundingClientRect(), hr = host.getBoundingClientRect();
        const scale = Math.max(0.4, Math.min(1, 320 / r.height, mode === 'panes' ? 420 / r.width : 1));
        const gx = Math.max(0, Math.min(r.width, x - r.left)), gy = Math.max(0, Math.min(r.height, y - r.top));
        s.lift(key);
        held = { s, el, key, x, y, w: r.width, h: r.height, gx, gy, scale, before: s.snapshot(), bin: false };
        el.classList.add('is-held');
        el.style.transformOrigin = '0 0';
        el.style.transform = 'none';
        el.style.translate = `${r.left - hr.left}px ${r.top - hr.top}px`;
        held.slot = document.createElement('div');
        held.slot.className = 'arr-slot';
        host.appendChild(held.slot);
        document.body.classList.add('arr-holding');
        if (tray) tray.classList.add('is-bin');
        closeGallery();
        requestAnimationFrame(() => { if (held && held.el === el) { el.style.scale = String(scale); follow(); } });
        follow();
        drift();
        // pulled out of the window it becomes a widget there (src-tauri/src/widgets.rs: tear)
        const desk = deskKey(key);
        if (desk) window.CortexWidgets.watch(desk);
    }
    function follow() {
        const h = held;
        if (!h) return;
        const hr = h.s.host().getBoundingClientRect();
        const left = h.x - hr.left - h.gx * h.scale, top = h.y - hr.top - h.gy * h.scale;
        h.el.style.translate = `${left}px ${top}px`;
        // where its full-size self would be: centred on the small one, with the same top
        const at = h.s.over(h.key, { left: left + h.w * h.scale / 2 - h.w / 2, top, px: h.x - hr.left, py: h.y - hr.top });
        h.slot.style.cssText = `width:${at.w}px;height:${at.h}px;transform:translate(${at.x}px, ${at.y}px)`;
        const t = tray ? tray.getBoundingClientRect() : null;
        h.bin = Boolean(t && h.x > t.left - 8 && h.x < t.right + 8 && h.y > t.top - 12);
        if (tray) tray.classList.toggle('is-over', h.bin);
        h.el.classList.toggle('is-leaving', h.bin);
        h.slot.hidden = h.bin;
    }
    // Near the top or the bottom the page scrolls by itself; and when the page changes length under the
    // piece in your hand, it stays in your hand
    function drift() {
        const h = held, sc = h && h.s.scroller();
        if (!sc) return;
        // a piece picked up near an edge does not scroll the page: only moving towards that edge does
        const y0 = h.y;
        let top = null, canUp = false, canDown = false;
        const step = () => {
            if (held !== h) return;
            const now = h.s.host().getBoundingClientRect().top;
            if (top !== null && now !== top) follow();
            top = h.s.host().getBoundingClientRect().top;
            const r = sc.getBoundingClientRect(), up = h.y - (r.top + 72), down = h.y - (r.bottom - 120);
            if (up >= 0 || h.y < y0 - 24) canUp = true;
            if (down <= 0 || h.y > y0 + 24) canDown = true;
            const by = up < 0 && canUp ? Math.max(-16, up / 5) : down > 0 && canDown && !h.bin ? Math.min(16, down / 5) : 0;
            if (by) sc.scrollTop += by;
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }
    function letGo(keep = true) {
        const h = held;
        if (!h) return;
        held = null;
        const from = h.el.getBoundingClientRect();
        h.slot.remove();
        h.el.classList.remove('is-held', 'is-leaving');
        h.el.style.translate = h.el.style.scale = h.el.style.transformOrigin = '';
        document.body.classList.remove('arr-holding');
        if (tray) tray.classList.remove('is-bin', 'is-over');
        h.el.style.transition = 'none';
        if (keep && h.bin) { h.s.cancel(); h.el.style.transition = ''; takeOff(h.key); return; }
        if (keep) { past.push(h.before); h.s.drop(); paintTray(); } else h.s.cancel();
        // it settles from your hand into its place
        const to = h.el.getBoundingClientRect();
        requestAnimationFrame(() => { h.el.style.transition = ''; });
        if (!reduced() && to.width && h.el.animate) {
            h.el.animate([
                { transformOrigin: '0 0', translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: String(from.width / to.width), zIndex: 30 },
                { transformOrigin: '0 0', translate: '0 0', scale: '1', zIndex: 30 }
            ], { duration: 260, easing: EASE });
        }
    }

    // ------------------------------------------------------------------
    // Pointers
    // ------------------------------------------------------------------
    // One gesture at a time: from the press to the release, whatever it turns out to be
    function track(e, { move, up }) {
        const id = e.pointerId;
        const onMove = (ev) => { if (ev.pointerId === id) move(ev); };
        const done = (ok) => (ev) => {
            if (ev.pointerId !== id) return;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
            up(ok);
        };
        const onUp = done(true), onCancel = done(false);
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
    }
    // A press becomes a hold: with the mouse as soon as it moves, with a finger if it stays still a moment
    function press(e, { wait, slack, begin }) {
        const x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === 'touch';
        let on = false, off = false, timer = 0;
        const go = (x, y) => { on = begin(x, y) !== false; if (!on) off = true; };
        if (touch) timer = setTimeout(() => { if (!off) { if (navigator.vibrate) try { navigator.vibrate(10); } catch (err) { /* not allowed */ } go(x0, y0); } }, wait);
        track(e, {
            move(ev) {
                if (off) return;
                if (!on) {
                    if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < slack) return;
                    if (touch) { off = true; clearTimeout(timer); return; }         // it was a scroll
                    go(x0, y0);
                    if (!on) return;
                }
                if (held) { held.x = ev.clientX; held.y = ev.clientY; follow(); }
            },
            up(ok) {
                clearTimeout(timer);
                if (on && held) {
                    letGo(ok);
                    // the click that ends a hold is not a click on what is under it
                    const eat = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
                    window.addEventListener('click', eat, { capture: true, once: true });
                    setTimeout(() => window.removeEventListener('click', eat, true), 80);
                }
                off = true;
            }
        });
    }
    const NOT_A_GRIP = 'button, a, input, textarea, select, summary, label, [contenteditable], [data-nav]';

    document.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || held || !(e.target instanceof Element)) return;
        if (!mode) {
            // Overview, as it is every day: pull a card by its title
            const card = e.target.closest('#module-today .td-board > .today-card');
            if (!card || !allowed() || e.pointerType === 'touch' || !e.target.closest('.today-section-head') || e.target.closest(NOT_A_GRIP)) return;
            press(e, {
                wait: 0, slack: 6,
                begin(x, y) {
                    start();
                    if (mode !== 'today' || !card.isConnected) return false;
                    pick(card, card.dataset.card, x, y);
                    return true;
                }
            });
            return;
        }
        const divider = e.target.closest('.arr-divider');
        if (divider) { e.preventDefault(); slide(e, divider); return; }
        const c = e.target.closest('.arr-cover');
        if (!c || e.target.closest('.arr-x, .arr-desk')) return;
        const edge = e.target.closest('.arr-edge');
        if (edge) { e.preventDefault(); stretch(e, c, edge.dataset.edge); return; }
        if (c.classList.contains('is-fixed')) return;
        press(e, {
            wait: e.target.closest('.arr-name') ? 0 : 150, slack: e.pointerType === 'touch' ? 8 : 4,
            begin(x, y) { pick(c.parentElement, c.dataset.arr, x, y); return true; }
        });
    });
    // While a finger holds a card the page must not scroll under it
    document.addEventListener('DOMContentLoaded', () => {
        document.getElementById('module-today')?.addEventListener('touchmove', (e) => { if (held && e.cancelable) e.preventDefault(); }, { passive: false });
    });
    document.addEventListener('contextmenu', (e) => { if (held || (mode && e.target.closest && e.target.closest('.arr-cover'))) e.preventDefault(); });

    // The edge of a card
    function stretch(e, c, edge) {
        const key = c.dataset.arr, before = board.snapshot(), el = c.parentElement;
        board.hold(key);
        el.classList.add('is-sized');
        document.body.classList.add(edge === 'b' ? 'arr-sizing-y' : 'arr-sizing-x');
        let moved = false;
        track(e, {
            move(ev) {
                const hr = board.host().getBoundingClientRect();
                moved = true;
                board.pull(key, edge, ev.clientX - hr.left, ev.clientY - hr.top);
            },
            up(ok) {
                el.classList.remove('is-sized');
                document.body.classList.remove('arr-sizing-x', 'arr-sizing-y');
                if (!moved) return;
                if (ok) { past.push(before); board.drop(); paintTray(); } else board.cancel();
            }
        });
    }
    // The gap between two panes
    function slide(e, el) {
        const d = el._of, before = panes.snapshot(), row = d.dir === 'row';
        const nodeOf = (n) => (!n || n.type === 'pane' ? null : n.id === d.id ? n : nodeOf(n.children[0]) || nodeOf(n.children[1]));
        const node = nodeOf(layoutTree);
        if (!node) return;
        document.body.classList.add(row ? 'arr-sizing-x' : 'arr-sizing-y');
        stage.classList.add('is-still');
        track(e, {
            move(ev) {
                const r = stage.getBoundingClientRect(), at = (row ? ev.clientX - r.left : ev.clientY - r.top) - d.from - GAP() / 2;
                const least = Math.min(0.4, 160 / d.room);
                node.ratio = Math.max(least, Math.min(1 - least, at / d.room));
                const now = C.rects(layoutTree, stage.clientWidth, stage.clientHeight, GAP());
                panes.draw(now.panes);
                now.dividers.forEach(x => {
                    const line = [...stage.querySelectorAll('.arr-divider')].find(l => l._of.id === x.id);
                    if (line) { line.style.cssText = `left:${x.x}px;top:${x.y}px;width:${x.w}px;height:${x.h}px`; if (x.id !== d.id) line._of = x; }
                });
            },
            up() {
                document.body.classList.remove('arr-sizing-x', 'arr-sizing-y');
                past.push(before);
                panes.layout(true);
                panes.save();
                paintTray();
            }
        });
    }

    document.addEventListener('click', (e) => {
        if (!mode || !(e.target instanceof Element)) return;
        const x = e.target.closest('.arr-x');
        if (x) { takeOff(x.parentElement.dataset.arr); return; }
        // a copy on the desktop: the piece stays here too
        const d = e.target.closest('.arr-desk');
        if (d) { window.CortexWidgets.put(d.dataset.desk).catch(() => {}); return; }
        if (gallery && !gallery.contains(e.target) && !tray.contains(e.target)) closeGallery();
    });

    // Keys: while the page is loose they are all for it
    document.addEventListener('keydown', (e) => {
        if (!mode) return;
        if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation();
            if (held) letGo(false); else if (gallery) closeGallery(true); else stop();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); undo(); return; }
        const c = document.activeElement && document.activeElement.closest('.arr-cover');
        if (!c || e.ctrlKey || e.altKey || e.metaKey) return;
        const key = c.dataset.arr, dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); takeOff(key); return; }
        if (!dir || c.classList.contains('is-fixed')) return;
        e.preventDefault(); e.stopPropagation();
        remember();
        surface().nudge(key, dir[0], dir[1], e.shiftKey);
        document.querySelector(`.arr-cover[data-arr="${key}"]`)?.focus();
    }, true);

    // ------------------------------------------------------------------
    // The tray (in place of the dock) and what can be added
    // ------------------------------------------------------------------
    function openTray() {
        tray = document.createElement('div');
        tray.className = 'mobile-bottom-nav arr-tray';
        tray.setAttribute('role', 'toolbar');
        tray.setAttribute('aria-label', 'Arrange this page');
        tray.innerHTML = `
            <button type="button" class="dock-item" data-arr-do="add" aria-haspopup="dialog" aria-expanded="false">${cxIcon('add')}Add</button>
            <button type="button" class="dock-item is-icon" data-arr-do="undo" aria-label="Undo" title="Undo (Ctrl Z)">${cxIcon('undo')}</button>
            ${surface().canReset() ? '<button type="button" class="dock-item" data-arr-do="reset">Reset</button>' : ''}
            ${window.CortexDeviceView && !isPhone() ? `<span class="arr-sep" aria-hidden="true"></span>
            <button type="button" class="dock-item is-icon" data-arr-do="phone" aria-label="Arrange the phone" title="Arrange the phone">${cxIcon('phone')}</button>
            <button type="button" class="dock-item is-icon" data-arr-do="tablet" aria-label="Arrange the tablet" title="Arrange the tablet">${cxIcon('tablet')}</button>` : ''}
            <button type="button" class="dock-item is-done" data-arr-do="done">Done</button>
            <span class="arr-bin" aria-hidden="true">Drop here to remove</span>`;
        tray.addEventListener('click', (e) => {
            const b = e.target.closest('[data-arr-do]');
            if (!b) return;
            const a = b.dataset.arrDo;
            if (a === 'add') { if (gallery) closeGallery(); else openGallery(); }
            else if (a === 'undo') undo();
            else if (a === 'reset') { closeGallery(); remember(); surface().reset(); }
            else if (a === 'phone' || a === 'tablet') CortexDeviceView.open(a);
            else stop();
        });
        document.body.appendChild(tray);
        paintTray();
    }
    function closeTray() {
        const t = tray;
        tray = null;
        if (!t) return;
        if (reduced() || !t.animate) { t.remove(); return; }
        t.style.pointerEvents = 'none';
        t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease', fill: 'forwards' }).finished.finally(() => t.remove());
    }
    function paintTray() {
        const b = tray && tray.querySelector('[data-arr-do="undo"]');
        if (b) b.disabled = !past.length;
    }

    // What is not on the page yet: its own hidden pieces first, then the views of each section
    function offers() {
        const here = new Set(surface().here());
        const groups = [];
        const viewsOf = (secKey) => {
            const out = [];
            visibleTabs(secKey).forEach(t => {
                if (t.key === 'today') return;
                const subs = getSubmodulesOf(t.key);
                (subs.length ? subs : [t.key]).forEach(k => { if (dashboardModules[k] && !out.includes(k)) out.push(k); });
            });
            return out;
        };
        const sections = NAV_ORDER.filter(k => isSectionEnabled(k));
        if (mode === 'today') {
            const off = TODAY_CARD_DEFS.filter(d => !here.has(d.key)).map(d => ({ key: d.key, name: d.label, about: d.desc }));
            if (off.length) groups.push({ title: 'Cards', items: off });
            sections.forEach(k => {
                const items = viewsOf(k).filter(v => !here.has(`mod:${v}`)).map(v => ({ key: `mod:${v}`, name: viewName(v), about: (VIEWS[v] || [])[1] || '' }));
                if (items.length) groups.push({ title: NAV_SECTIONS[k].label, items });
            });
        } else {
            const first = navState.mode === 'section' ? navState.section : null;
            [...sections].sort((a, b) => (b === first) - (a === first)).forEach(k => {
                const items = viewsOf(k).filter(v => !here.has(v)).map(v => ({ key: v, name: viewName(v), about: (VIEWS[v] || [])[1] || '' }));
                if (items.length) groups.push({ title: NAV_SECTIONS[k].label, items });
            });
        }
        return groups;
    }
    function openGallery() {
        closeGallery();
        gallery = document.createElement('div');
        gallery.className = 'more-panel arr-gallery';
        gallery.setAttribute('role', 'dialog');
        gallery.setAttribute('aria-label', 'Add to this page');
        gallery.innerHTML = `
            <div class="arr-gallery-in">
                ${offers().map(g => `<h3>${esc(g.title)}</h3><div class="arr-items">${g.items.map(i => `<button type="button" class="arr-item" data-arr-add="${esc(i.key)}"><strong>${esc(i.name)}</strong><span>${esc(i.about)}</span></button>`).join('')}</div>`).join('') || '<p class="today-empty">Everything is already on this page.</p>'}
            </div>`;
        gallery.addEventListener('click', (e) => {
            const b = e.target.closest('[data-arr-add]');
            if (!b) return;
            remember();
            closeGallery();
            const el = surface().add(b.dataset.arrAdd);
            if (!el) return;
            if (mode === 'today' && el.classList.contains('today-card')) el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
            el.classList.add('is-new');
            setTimeout(() => el.classList.remove('is-new'), 900);
        });
        document.body.appendChild(gallery);
        tray.querySelector('[data-arr-do="add"]').setAttribute('aria-expanded', 'true');
        gallery.querySelector('.arr-item')?.focus({ preventScroll: true });
    }
    function closeGallery(back = false) {
        if (!gallery) return;
        gallery.remove();
        gallery = null;
        const b = tray && tray.querySelector('[data-arr-do="add"]');
        if (b) { b.setAttribute('aria-expanded', 'false'); if (back) b.focus(); }
    }

    // ------------------------------------------------------------------
    // Before the board, other views could be put next to Today as panes: now they are cards of Overview
    // ------------------------------------------------------------------
    function adoptOldPanes() {
        const old = typeof macroDefaultTrees !== 'undefined' && macroDefaultTrees.today;
        if (!old) return;
        delete macroDefaultTrees.today;
        const views = C.leaves(sanitizeLayoutTree(C.copy(old))).map(l => l.module).filter(k => k !== 'today' && dashboardModules[k]);
        const list = getPref('todayCards').slice();
        const fresh = views.filter(v => !list.some(c => c.key === `mod:${v}`));
        if (fresh.length) setPref('todayCards', [...list, ...fresh.map(v => newCard(`mod:${v}`))], { rerender: false });
        saveMacroDefaultTrees();
    }
    try { adoptOldPanes(); } catch (e) { console.error('[CORTEX] old Today panes:', e); }

    window.CortexArrange = { allowed, start, stop, toggle, undo, dress, restage, nameOf, on: (what) => (what ? mode === what : Boolean(mode)),
        // the piece in your hand went out on the desktop: it goes back to its place here
        cancel: () => { if (held) letGo(false); } };
})();
