// --- js/modules/day-side.js ---
// PLAN → DAY, what stands beside the timeline:
//
//   Ghost layers   one short row per kind (study places, transport, others) with a chip per layer.
//                  A tap shows or hides the layer on the timeline; drag a chip to reorder it or to
//                  move it to another kind, drag a row by its name to reorder the kinds; ▾ folds all.
//                  A run or a place is fixed on the day from the timeline itself ([LOCK]).
//   Meals          on a computer a narrow column at the right of the timeline, at its hours; on the
//                  phone a strip under it. Never over the blocks, never counted in the study plan.
//                  The "Meals" button shows or hides them (per device).
//
// The order of the layers is the order of referenceLayers; the order of the kinds is the preference
// 'ghostKinds'. Drawn by renderDayPlannerModule (js/modules/tasks.js).

(function () {
    'use strict';

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (m) => `${pad(Math.floor(m / 60))}:${pad(Math.round(m % 60))}`;
    const isPhone = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const KINDS = { study: 'Study places', transport: 'Transport', other: 'Others' };
    const layers = () => (typeof referenceLayers !== 'undefined' && Array.isArray(referenceLayers) ? referenceLayers : []);
    const kindOrder = () => (typeof getPref === 'function' ? getPref('ghostKinds') : Object.keys(KINDS));

    let date = null;
    let justDragged = false;

    // ------------------------------------------------------------------ ghost layers
    const isOpen = () => { const p = getPref('planGhosts'); return p === null || p === undefined ? !isPhone() : p; };
    const runsOn = (ref) => {
        const day = parseLocalDate(date).getDay();
        return (Array.isArray(ref && ref.timeWindows) ? ref.timeWindows : []).filter(tw => tw && tw.days && tw.days.includes(day));
    };

    function renderGhosts() {
        const box = document.getElementById('plan-sec-ghosts');
        if (!box || box.classList.contains('is-dragging')) return;
        const today = layers().filter(r => r && runsOn(r).length);
        box.hidden = !today.length;
        if (!today.length) { box.innerHTML = ''; return; }
        const open = isOpen();
        const locked = (ref) => (Array.isArray(ephemeralData[date]) ? ephemeralData[date] : []).filter(b => b && b.isTransport && b.refId === ref.id).length;
        const shown = today.filter(r => dayPlanRefToggles[r.id]);
        const chip = (ref) => {
            const on = Boolean(dayPlanRefToggles[ref.id]);
            const n = locked(ref);
            const when = runsOn(ref).map(tw => `${typeof ghostDirArrow === 'function' && ghostDirArrow(tw) ? ghostDirArrow(tw) + ' ' : ''}${tw.start}–${tw.end}`).join(', ');
            return `<button type="button" class="ghost-chip ${on ? 'is-on' : ''}" data-ghost="${esc(ref.id)}" aria-pressed="${on}" style="--chip:${esc(ref.color || '#777')}" title="${esc(ref.title)} · ${esc(when)}${n ? ` · ${n} fixed on this day` : ''}"><i aria-hidden="true"></i><span>${esc(ref.title)}</span>${n ? `<b title="Fixed on this day">${n}</b>` : ''}</button>`;
        };
        box.innerHTML = `
            <button type="button" class="sub-column-header plan-sec-head plan-fold" data-ghost-fold aria-expanded="${open}">
                <span>Ghost Layers</span>
                ${open ? '' : `<span class="plan-fold-sum">${shown.length ? esc(shown.map(r => r.title).join(' · ')) : 'none shown'}</span>`}
                <span class="plan-fold-ico" aria-hidden="true">${open ? '▾' : '▸'}</span>
            </button>
            ${open ? `<div class="ghost-rows">${kindOrder().map(k => {
                const mine = today.filter(r => ghostKindOf(r) === k);
                return `<div class="ghost-row ${mine.length ? '' : 'is-empty'}" data-kind="${k}"><span class="ghost-row-name" data-kind-grip title="Drag to reorder">${KINDS[k]}</span><div class="ghost-chips">${mine.map(chip).join('')}</div></div>`;
            }).join('')}</div>` : ''}`;
        if (!box.dataset.bound) bindGhosts(box);
    }

    function bindGhosts(box) {
        box.dataset.bound = '1';
        box.addEventListener('click', (e) => {
            if (justDragged) { justDragged = false; return; }
            if (e.target.closest('[data-ghost-fold]')) { setPref('planGhosts', !isOpen(), { rerender: false }); renderGhosts(); return; }
            const c = e.target.closest('[data-ghost]');
            if (c) togglePlanGhostLayer(c.dataset.ghost);
        });
        box.addEventListener('pointerdown', (e) => {
            if (e.button) return;
            const grip = e.target.closest('[data-kind-grip]');
            const chip = e.target.closest('[data-ghost]');
            if (grip) drag(box, e, grip.closest('.ghost-row'), 'row');
            else if (chip) drag(box, e, chip, 'chip');
        });
    }

    // Follow the pointer once it has really moved: a tap stays a tap
    function drag(box, down, el, what) {
        let on = false;
        const move = (e) => {
            if (!on) {
                if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6) return;
                on = true;
                box.classList.add('is-dragging');
                el.classList.add('is-moving');
            }
            e.preventDefault();
            const rows = [...box.querySelectorAll('.ghost-row')];
            if (what === 'row') {
                const others = rows.filter(r => r !== el);
                const next = others.find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; }) || null;
                if (next !== el.nextElementSibling) el.parentElement.insertBefore(el, next);
                return;
            }
            // the row under the pointer (or the closest one), then the place among its chips
            const row = rows.reduce((best, r) => {
                const b = r.getBoundingClientRect();
                const d = e.clientY < b.top ? b.top - e.clientY : e.clientY > b.bottom ? e.clientY - b.bottom : 0;
                return !best || d < best.d ? { r, d } : best;
            }, null).r;
            const list = row.querySelector('.ghost-chips');
            const next = [...list.children].filter(c => c !== el).find(c => {
                const b = c.getBoundingClientRect();
                return e.clientY < b.bottom && (e.clientY < b.top || e.clientX < b.left + b.width / 2);
            }) || null;
            if (el.parentElement !== list || next !== el.nextElementSibling) list.insertBefore(el, next);
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            if (!on) return;
            el.classList.remove('is-moving');
            box.classList.remove('is-dragging');
            justDragged = true;
            setTimeout(() => { justDragged = false; }, 60);
            saveOrder(box);
        };
        window.addEventListener('pointermove', move, { passive: false });
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    }

    function saveOrder(box) {
        const rows = [...box.querySelectorAll('.ghost-row')];
        const ids = [];
        rows.forEach(r => r.querySelectorAll('[data-ghost]').forEach(c => {
            const ref = layers().find(x => x.id === c.dataset.ghost);
            if (!ref) return;
            if (ghostKindOf(ref) !== r.dataset.kind) ref.kind = r.dataset.kind;
            ids.push(ref.id);
        }));
        // the layers of other days keep their places; these take their own, in the new order
        const queue = ids.map(id => layers().find(x => x.id === id));
        referenceLayers = layers().map(r => (ids.includes(r.id) ? queue.shift() : r));
        setPref('ghostKinds', rows.map(r => r.dataset.kind), { rerender: false });
        saveData();
        renderDayPlannerModule();
        if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    }

    // ------------------------------------------------------------------ meals
    const mark = (m) => (m.status === 'eaten' ? '✓ ' : m.status === 'partial' ? '◐ ' : m.status === 'skipped' ? '✗ ' : '');
    function cardHtml(m, style = '') {
        return `<button type="button" class="plan-meal ${m.status ? 'is-' + m.status : ''}" data-plan-meal="${esc(m.id)}" ${style} title="${esc(m.summary)}">
            <span class="plan-meal-t"><b>${fmt(m.start)}</b> ${mark(m)}${esc(m.title)}</span>
            <span class="plan-meal-s">${m.kcal ? `${Math.round(m.kcal)} kcal · ` : ''}${esc(m.summary)}</span>
        </button>`;
    }

    function renderMeals() {
        const btn = document.getElementById('plan-meals-toggle');
        const col = document.getElementById('plan-mod-meals-col');
        const below = document.getElementById('plan-mod-meals-below');
        if (!btn || !col || !below) return;
        const meals = window.CortexMeals ? CortexMeals.getMealBlocks(date) : [];
        const on = getPref('planMeals') !== false;
        btn.hidden = !meals.length;
        btn.setAttribute('aria-pressed', String(on));
        if (!btn.dataset.bound) {
            btn.dataset.bound = '1';
            btn.addEventListener('click', () => { setPref('planMeals', getPref('planMeals') === false, { rerender: false }); renderMeals(); });
        }
        const phone = isPhone();
        col.hidden = phone || !on || !meals.length;
        // while you plan on the phone every line counts: the strip comes back in VIEW
        const planning = phone && currentDayPlanMode === 'edit';
        if (planning) btn.hidden = true;
        below.hidden = !phone || planning || !on || !meals.length;
        col.innerHTML = below.innerHTML = '';
        if (!on || !meals.length) return;

        if (phone) {
            below.innerHTML = `<div class="plan-meals-name">Meals</div><div class="plan-meals-strip">${meals.map(m => cardHtml(m)).join('')}</div>`;
        } else {
            const y = (m) => ((m / 60) - CORTEX_DAY.start) * tmwTimelineZoom;
            const H = 40;                            // a card: the meal and what is in it
            col.style.height = `${(CORTEX_DAY.end - CORTEX_DAY.start) * tmwTimelineZoom}px`;
            let free = 0;                            // two meals close together: the second one slides down
            col.innerHTML = meals.map(m => {
                const at = Math.max(0, y(m.start));
                const top = Math.max(at, free);
                free = top + H + 4;
                return `<i class="plan-meal-tick" style="top:${at}px"></i>${cardHtml(m, `style="top:${top}px;height:${H}px"`)}`;
            }).join('');
        }
        [col, below].forEach(root => root.querySelectorAll('[data-plan-meal]').forEach(b =>
            b.addEventListener('click', () => CortexMeals.openMealSheet(date, b.dataset.planMeal))));
    }

    function render(d) {
        date = d;
        renderGhosts();
        renderMeals();
    }

    window.CortexDaySide = { render };
})();
