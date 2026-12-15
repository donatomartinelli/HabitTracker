// --- js/modules/day-side.js ---
// PLAN → DAY, what stands beside the timeline:
//
//   Trains   a narrow column right of the day with every run of your trains and buses at its time
//            ("→ 07:30" outbound, "← 18:30" return). Tap a run: you take it, it becomes part of the
//            day (busy time, never covered by study). With study windows away from home, the run
//            that gets you there in time and the first one back are marked "suggested".
//   Layers   the train button: which trains show, and which other timetables (gym, office hours…)
//            are drawn behind the day. Study places are not here: they only say where and when you
//            can study, in the study window (js/modules/study-draft.js).
//   Meals    on a computer a narrow column at the right of the timeline, at its hours; on the
//            phone a strip under it. Never over the blocks, never counted in the study plan.
//            The "Meals" button shows or hides them (per device).
//
// Drawn by renderDayPlannerModule (js/modules/tasks.js).

(function () {
    'use strict';

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (m) => `${pad(Math.floor(m / 60))}:${pad(Math.round(m % 60))}`;
    const toMin = (s) => { const [h, m] = String(s || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
    const isPhone = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const layers = () => (typeof referenceLayers !== 'undefined' && Array.isArray(referenceLayers) ? referenceLayers : []);
    const kindOf = (r) => (typeof ghostKindOf === 'function' ? ghostKindOf(r) : 'other');
    const y = (m) => ((m / 60) - CORTEX_DAY.start) * tmwTimelineZoom;

    let date = null;

    const runsOn = (ref) => {
        const day = parseLocalDate(date).getDay();
        return (Array.isArray(ref && ref.timeWindows) ? ref.timeWindows : [])
            .filter(tw => tw && tw.start && tw.end && tw.days && tw.days.includes(day))
            .sort((a, b) => toMin(a.start) - toMin(b.start));
    };
    const taken = () => (Array.isArray(ephemeralData[date]) ? ephemeralData[date] : []).filter(b => b && b.isTransport);
    const isTaken = (ref, tw) => taken().some(b => b.refId === ref.id && b.start === tw.start && b.end === tw.end);

    // ------------------------------------------------------------------ trains
    // The runs to suggest: with study away from home, the last one that gets you there before the
    // first window and the first one back after the last (unless you already took one that way)
    function suggestions(runs) {
        const S = window.CortexStudy;
        if (!S) return new Set();
        const away = S.getWindows(date).filter(w => w && w.start && w.end && (w.refId || (w.place && !/^(home|casa)\b/i.test(w.place))));
        if (!away.length) return new Set();
        const first = Math.min(...away.map(w => toMin(w.start)));
        const last = Math.max(...away.map(w => toMin(w.end)));
        const out = new Set();
        const tookOut = runs.some(r => r.taken && r.tw.dir !== 'back' && toMin(r.tw.end) <= first);
        const tookBack = runs.some(r => r.taken && r.tw.dir !== 'out' && toMin(r.tw.start) >= last);
        if (!tookOut) {
            const go = runs.filter(r => r.tw.dir !== 'back' && toMin(r.tw.end) <= first).pop();
            if (go) out.add(go);
        }
        if (!tookBack) {
            const back = runs.find(r => r.tw.dir !== 'out' && toMin(r.tw.start) >= last);
            if (back) out.add(back);
            // no way back after you finish: the last one back is marked, so you see it in time
            const lastBack = runs.filter(r => r.tw.dir === 'back' && toMin(r.tw.start) > first).pop();
            if (!back && lastBack) { lastBack.lastBefore = fmt(last); out.add(lastBack); }
        }
        return out;
    }

    function renderTrips() {
        const col = document.getElementById('plan-mod-trips-col');
        if (!col) return;
        const shown = getPref('planTrips') !== false
            ? layers().filter(r => r && kindOf(r) === 'transport' && typeof isPlanLayerShown === 'function' && isPlanLayerShown(r))
            : [];
        const runs = [];
        shown.forEach(ref => runsOn(ref).forEach(tw => runs.push({ ref, tw, taken: isTaken(ref, tw) })));
        runs.sort((a, b) => toMin(a.tw.start) - toMin(b.tw.start));
        col.hidden = !runs.length;
        col.innerHTML = '';
        if (!runs.length) return;

        const sug = suggestions(runs);
        const now = typeof getNow === 'function' ? getNow() : new Date();
        const nowMin = now.getHours() * 60 + now.getMinutes();
        const H = isPhone() ? 22 : 20;
        // runs close together go side by side, never one over the other
        const lanes = [];
        runs.forEach(r => {
            r.top = y(toMin(r.tw.start));
            r.h = Math.max(H, y(toMin(r.tw.end)) - r.top);
            let lane = lanes.findIndex(bottom => bottom <= r.top);
            if (lane < 0) { lanes.push(0); lane = lanes.length - 1; }
            lanes[lane] = r.top + r.h + 2;
            r.lane = lane;
        });
        const W = isPhone() ? 44 : 50;
        col.style.width = `${lanes.length * W + 4}px`;
        col.style.height = `${(CORTEX_DAY.end - CORTEX_DAY.start) * tmwTimelineZoom}px`;
        col.innerHTML = runs.map((r, i) => {
            const arrow = typeof ghostDirArrow === 'function' ? ghostDirArrow(r.tw) : '';
            const past = date === todayStr && toMin(r.tw.end) <= nowMin;
            const suggested = sug.has(r);
            const cls = ['plan-trip', r.taken ? 'is-taken' : '', suggested ? (r.lastBefore ? 'is-last' : 'is-suggested') : '', past ? 'is-past' : ''].join(' ');
            const what = `${r.ref.title}${arrow ? ` ${arrow}` : ''} ${r.tw.start}–${r.tw.end}`;
            return `<button type="button" class="${cls}" data-trip="${i}" aria-pressed="${r.taken}" style="top:${r.top}px;height:${r.h}px;left:${r.lane * W + 2}px;width:${W - 4}px;--c:${esc(r.ref.color || '#6b7a99')}" title="${esc(what)}${r.taken ? ' · you take it (tap: not any more)' : r.lastBefore ? ` · the last one back, before your study ends at ${r.lastBefore}` : suggested ? ' · suggested for your study away from home · tap to take it' : ' · tap to take it'}" aria-label="${esc(what)}${r.taken ? ', taken' : r.lastBefore ? ', last one back' : suggested ? ', suggested' : ''}">
                <span>${arrow ? `<i>${arrow}</i>` : ''}${esc(r.tw.start)}</span>
            </button>`;
        }).join('');
        col.querySelectorAll('[data-trip]').forEach(b => b.addEventListener('click', (e) => {
            e.stopPropagation();
            const r = runs[parseInt(b.dataset.trip, 10)];
            if (r) toggleConfirmTransportSlot(date, r.ref.id, r.ref.title, r.ref.color, r.tw.start, r.tw.end);
        }));
    }

    // ------------------------------------------------------------------ layers menu
    function renderLayersButton() {
        const btn = document.getElementById('plan-layers-btn');
        if (!btn) return;
        const any = layers().some(r => r && kindOf(r) !== 'study');
        btn.hidden = !any;
        const trains = layers().filter(r => r && kindOf(r) === 'transport');
        const on = getPref('planTrips') !== false && trains.some(r => isPlanLayerShown(r));
        btn.classList.toggle('is-on', on);
        if (!btn.dataset.bound) {
            btn.dataset.bound = '1';
            btn.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(); });
        }
        const menu = document.getElementById('plan-layers-menu');
        if (menu) fillMenu(menu);
    }

    function toggleMenu(force) {
        const btn = document.getElementById('plan-layers-btn');
        let menu = document.getElementById('plan-layers-menu');
        const open = force !== undefined ? force : !menu;
        if (!open) { menu?.remove(); btn?.setAttribute('aria-expanded', 'false'); return; }
        if (!menu) {
            menu = document.createElement('div');
            menu.id = 'plan-layers-menu';
            menu.className = 'plan-layers-menu';
            menu.setAttribute('role', 'menu');
            btn.parentElement.appendChild(menu);
            menu.addEventListener('click', onMenuClick);
        }
        btn.setAttribute('aria-expanded', 'true');
        fillMenu(menu);
    }

    function fillMenu(menu) {
        const trains = layers().filter(r => r && kindOf(r) === 'transport');
        const others = layers().filter(r => r && kindOf(r) === 'other');
        const master = getPref('planTrips') !== false;
        const row = (ref, on, dis = false) => {
            const runs = runsOn(ref).length;
            return `<button type="button" class="pl-row ${on ? 'is-on' : ''}" data-pl-ref="${esc(ref.id)}" aria-pressed="${on}" role="menuitemcheckbox" aria-checked="${on}" ${dis ? 'disabled' : ''} style="--c:${esc(ref.color || '#777')}">
                <i class="pl-box">${on ? cxIcon('check', 12) : ''}</i><span class="pl-name">${esc(ref.title)}</span><span class="pl-n">${runs ? `${runs} today` : 'not today'}</span>
            </button>`;
        };
        menu.innerHTML = `
            ${trains.length ? `<div class="pl-head"><span>Trains and buses</span>
                <button type="button" class="pl-switch ${master ? 'is-on' : ''}" data-pl-trips aria-pressed="${master}" title="The column of the runs beside the day, on this device">${master ? 'Shown' : 'Hidden'}</button></div>
                ${trains.map(r => row(r, master && isPlanLayerShown(r), !master)).join('')}` : ''}
            ${others.length ? `<div class="pl-head"><span>Other timetables</span><span class="u-dim">behind the day</span></div>
                ${others.map(r => row(r, isPlanLayerShown(r))).join('')}` : ''}
            <div class="pl-note">Study places only appear when you plan a study window: a place closed at that time can't be picked.</div>
            <button type="button" class="pl-edit" data-pl-edit>${cxIcon('place', 14)} Places and timetables</button>`;
    }

    function onMenuClick(e) {
        e.stopPropagation();
        if (e.target.closest('[data-pl-trips]')) {
            setPref('planTrips', getPref('planTrips') === false, { rerender: false });
            renderDayPlannerModule();
            return;
        }
        const r = e.target.closest('[data-pl-ref]');
        if (r && !r.disabled) { togglePlanGhostLayer(r.dataset.plRef); return; }
        if (e.target.closest('[data-pl-edit]')) {
            toggleMenu(false);
            if (typeof openTasksSettingsModal === 'function') openTasksSettingsModal('tcfg-ghosts');
        }
    }

    document.addEventListener('pointerdown', (e) => {
        if (!document.getElementById('plan-layers-menu')) return;
        if (e.target.closest('#plan-layers-menu, #plan-layers-btn')) return;
        toggleMenu(false);
    }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMenu(false); });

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
        btn.classList.toggle('is-on', on);
        if (!btn.dataset.bound) {
            btn.dataset.bound = '1';
            btn.addEventListener('click', () => { setPref('planMeals', getPref('planMeals') === false, { rerender: false }); renderMeals(); });
        }
        const phone = isPhone();
        col.hidden = phone || !on || !meals.length;
        // while you pick a slot every line of the phone counts
        const picking = phone && typeof mobileSelectedPlanItemToPlace !== 'undefined' && mobileSelectedPlanItemToPlace;
        below.hidden = !phone || picking || !on || !meals.length;
        col.innerHTML = below.innerHTML = '';
        if (!on || !meals.length) return;

        if (phone) {
            if (!picking) below.innerHTML = `<div class="plan-meals-name">Meals</div><div class="plan-meals-strip">${meals.map(m => cardHtml(m)).join('')}</div>`;
        } else {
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
        renderTrips();
        renderLayersButton();
        renderMeals();
    }

    window.CortexDaySide = { render };
})();
