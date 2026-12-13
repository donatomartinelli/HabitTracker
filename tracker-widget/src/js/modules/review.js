// --- js/modules/review.js ---
// WEEKLY REVIEW, as wide as the window: the week in numbers (against the week before), where the
// focus went day by day, the habits, consistency (one square per day, the old tracker), the exams
// ahead, and what matters next week. Any past week can be opened with the arrows or from a square.
// The priorities are saved in dailyPriorities['week:<Monday>'] (synced) and shown on Today.

(function () {
    'use strict';

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const L = () => window.CortexLinks;
    const on = (k) => typeof isModuleEnabled !== 'function' || isModuleEnabled(k);
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    let shown = null;           // the Monday of a past week; null = this week
    let heat = 'tasks';         // what the squares show: 'tasks' | 'focus'

    const daysOf = (monday) => Array.from({ length: 7 }, (_, i) => L().addDays(monday, i));
    // 90 → "1h 30m", 20 → "20m"
    const dur = (m) => { const r = Math.round(m), hh = Math.floor(r / 60), mm = r % 60; return !r ? '0' : [hh ? `${hh}h` : '', mm ? `${mm}m` : ''].filter(Boolean).join(' '); };
    const fmtRange = (monday) => {
        const a = parseLocalDate(monday), b = parseLocalDate(L().addDays(monday, 6));
        const mon = (d) => d.toLocaleDateString('en-GB', { month: 'long' });
        return a.getMonth() === b.getMonth() ? `${a.getDate()} to ${b.getDate()} ${mon(b)}` : `${a.getDate()} ${mon(a)} to ${b.getDate()} ${mon(b)}`;
    };

    function focusByDay() {
        const map = {};
        (typeof focusLogs !== 'undefined' ? focusLogs : []).forEach(l => {
            const m = l && l.date ? Number(l.minutes || 0) : 0;
            if (m > 0) map[l.date] = (map[l.date] || 0) + m;
        });
        return map;
    }

    // The first `count` days of a week: a week that is not over is compared with the same days of the one before
    function weekStats(monday, count, focus) {
        const days = daysOf(monday);
        const seen = days.slice(0, count);
        const inWeek = (d) => seen.includes(d);

        let done = 0, total = 0;
        seen.forEach(d => { const s = getStatsForDate(d); done += s.completed; total += s.total; });

        const bySubject = {};
        (typeof focusLogs !== 'undefined' ? focusLogs : []).forEach(l => {
            if (!l || !inWeek(l.date)) return;
            const k = l.category === 'Study' ? l.title : (l.category || 'General');
            bySubject[k] = (bySubject[k] || 0) + Number(l.minutes || 0);
        });

        let spent = 0, earned = 0;
        (typeof mTransactions !== 'undefined' ? mTransactions : []).forEach(t => {
            if (!t || !inWeek(t.date)) return;
            if (t.type === 'in') earned += Number(t.amount || 0); else spent += Number(t.amount || 0);
        });

        const gymTask = templates.find(t => typeof isGymRoutineTask === 'function' && isGymRoutineTask(t));
        const gym = gymTask ? seen.filter(d => logs[d] && logs[d][gymTask.id] && logs[d][gymTask.id].some(Boolean)).length : 0;

        const weights = (typeof bodyLogs !== 'undefined' ? bodyLogs : []).filter(b => b && inWeek(b.date)).sort((a, b) => a.date.localeCompare(b.date));
        const weight = weights.length ? { first: weights[0].weight, last: weights[weights.length - 1].weight } : null;

        const perDay = days.map(d => focus[d] || 0);
        return { done, total, pct: total ? Math.round(done / total * 100) : 0, focusMin: seen.reduce((a, d) => a + (focus[d] || 0), 0), perDay, bySubject, spent, earned, gym, weight };
    }

    // Recurring tasks of the week: what happened on each of the seven days
    function habitsOf(monday) {
        const days = daysOf(monday);
        return templates.filter(t => t && !t.isTodo && t.type !== 'medicine').map(t => {
            let act = 0, ok = 0;
            const marks = days.map(d => {
                if (!isTaskActiveOnDate(t, d)) return 'off';
                if (d > todayStr) return 'next';
                const log = logs[d] && logs[d][t.id];
                const done = Boolean(log && log.length && log.every(Boolean));
                if (d === todayStr && !done) return 'next';      // today is not over yet
                act++;
                if (done) ok++;
                return done ? 'done' : log && log.some(Boolean) ? 'part' : 'miss';
            });
            return { title: t.title, marks, ok, act, due: marks.filter(m => m !== 'off').length };
        }).filter(h => h.due >= 2).sort((a, b) => (b.act ? b.ok / b.act : 0) - (a.act ? a.ok / a.act : 0) || b.ok - a.ok);
    }

    // Current run, best run and the share of days with something done (the last year)
    function consistency() {
        const run = typeof computeConsistencyMetrics === 'function' ? computeConsistencyMetrics().streak : 0;
        let best = run, cur = 0, any = 0, all = 0;
        let d = L().addDays(todayStr, -364);
        for (let i = 0; i < 365; i++, d = L().addDays(d, 1)) {
            const s = getStatsForDate(d);
            if (s.total > 0) all++;
            if (s.total > 0 && s.completed > 0) { any++; cur++; best = Math.max(best, cur); } else cur = 0;
        }
        return { run, best, any, all };
    }

    // One square per day, weeks from left to right: as many weeks as the page is wide
    function heatHtml(width, monday, focus) {
        const weeks = Math.max(12, Math.min(53, Math.floor(width / (width < 600 ? 17 : 24))));
        const first = L().addDays(L().mondayOf(todayStr), -7 * (weeks - 1));
        const cells = [], months = [];
        let month = -1;
        for (let w = 0; w < weeks; w++) {
            const start = L().addDays(first, w * 7);
            const m = parseLocalDate(start);
            if (m.getMonth() !== month) {
                month = m.getMonth();
                if (w < weeks - 1) months.push(`<span style="grid-column:${w + 1}">${m.toLocaleDateString('en-GB', { month: 'short' })}</span>`);
            }
            for (let i = 0; i < 7; i++) {
                const d = L().addDays(start, i);
                if (d > todayStr) { cells.push('<span></span>'); continue; }
                const s = getStatsForDate(d), min = focus[d] || 0;
                let lvl = 0;
                if (heat === 'focus') lvl = min <= 0 ? 0 : min < 45 ? 1 : min < 120 ? 2 : min < 240 ? 3 : 4;
                else if (s.total > 0 && s.completed > 0) { const p = s.completed / s.total; lvl = p < 0.4 ? 1 : p < 0.75 ? 2 : p < 1 ? 3 : 4; }
                const day = parseLocalDate(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
                cells.push(`<span class="${lvl ? `lvl-${lvl}` : 'lvl-none'}${start === monday ? ' is-week' : ''}" data-week="${start}" title="${day}: ${s.completed} of ${s.total} tasks, ${min ? dur(min) : 'no'} focus"></span>`);
            }
        }
        // months whose names would touch: the first of the two goes
        const at = (h) => parseInt(h.match(/\d+/)[0], 10);
        const kept = months.filter((h, i) => i === months.length - 1 || at(months[i + 1]) - at(h) >= 3);
        return `
            <div class="rv-months" style="--weeks:${weeks}" aria-hidden="true">${kept.join('')}</div>
            <div class="rv-heat" style="--weeks:${weeks}" role="img" aria-label="One square per day for the last ${weeks} weeks">${cells.join('')}</div>`;
    }

    function stat(label, value, cur, prev, fmt, { invert = false, note = '' } = {}) {
        let d = '';
        if (prev !== null && (cur || prev)) {
            const diff = cur - prev;
            d = Math.abs(diff) < 0.5 ? '<span class="dim">same as the week before</span>'
                : `<span class="${(invert ? diff < 0 : diff > 0) ? 'up' : 'down'}">${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff))}</span>`;
        }
        return `<div class="rv-stat"><span>${label}</span><strong>${value}</strong><small>${d || note || '&nbsp;'}</small></div>`;
    }

    function renderReviewModule() {
        const root = document.getElementById('module-review');
        if (!root || !L()) return;

        const thisMonday = L().mondayOf(todayStr);
        if (shown && shown >= thisMonday) shown = null;
        const monday = shown || thisMonday, past = Boolean(shown);
        const nextMonday = L().addDays(monday, 7);
        // what you were writing survives a redraw
        const drafts = root.dataset.week === monday ? [...root.querySelectorAll('[data-prio]')].map(i => i.value) : null;
        const focusAt = document.activeElement && root.contains(document.activeElement) ? document.activeElement.dataset.prio : undefined;
        const scroll = root.dataset.week === monday ? root.scrollTop : 0;
        root.dataset.week = monday;

        const count = past ? 7 : L().daysBetween(monday, todayStr) + 1;
        const focus = focusByDay();
        const cur = weekStats(monday, count, focus);
        const prev = weekStats(L().addDays(monday, -7), count, focus);
        const steady = consistency();
        const habits = habitsOf(monday);
        const exams = on('uni') ? L().getStudyPlan() : [];
        const subjects = Object.entries(cur.bySubject).sort((a, b) => b[1] - a[1]).slice(0, 6);
        const topSubject = subjects.length ? subjects[0][1] : 1;
        const topDay = Math.max(60, ...cur.perDay, ...prev.perDay);
        const allTime = Object.values(focus).reduce((a, b) => a + b, 0);
        const own = ((L().getWeekPlan(monday) || {}).items || []).map((it, i) => ({ it, i })).filter(x => x.it && x.it.text);
        const next = L().getWeekPlan(nextMonday);
        const prio = (next && next.items) || [];
        const versus = past || count === 7 ? 'the week before' : 'the same days of the week before';

        const stats = [
            stat('Tasks done', `${cur.pct}%`, cur.pct, prev.total ? prev.pct : null, v => `${Math.round(v)}%`, { note: `${cur.done} of ${cur.total}` }),
            stat('Focus', dur(cur.focusMin), cur.focusMin, prev.focusMin, dur),
            stat('Days in a row', steady.run, 0, null, String, { note: steady.best > steady.run ? `best ${steady.best}` : 'your best' }),
            on('gym') ? stat('Gym', cur.gym, cur.gym, prev.gym, String) : '',
            on('money') ? stat('Spent', `€${cur.spent.toFixed(0)}`, cur.spent, prev.spent, v => `€${v.toFixed(0)}`, { invert: true }) : '',
            on('money') ? stat('Earned', `€${cur.earned.toFixed(0)}`, cur.earned, prev.earned, v => `€${v.toFixed(0)}`) : '',
            on('diet') && cur.weight ? stat('Weight', `${cur.weight.last}<small> kg</small>`, 0, null, String, { note: cur.weight.first !== cur.weight.last ? `from ${cur.weight.first}` : '' }) : ''
        ].filter(Boolean);

        const ownHtml = own.length ? `
            <div class="today-section-head"><span>${past ? 'Priorities of that week' : 'Priorities of this week'}</span><span class="dim">${own.filter(x => x.it.done).length} of ${own.length}</span></div>
            ${own.map(x => `<button type="button" class="today-week-item ${x.it.done ? 'is-done' : ''}" data-own="${x.i}" aria-pressed="${Boolean(x.it.done)}"><span class="today-week-num">${x.i + 1}</span><span>${esc(x.it.text)}</span></button>`).join('')}` : '';
        const nextHtml = past ? (own.length ? '' : '<div class="today-section-head"><span>Priorities of that week</span></div><div class="today-empty">None were written.</div>') : `
            <div class="today-section-head"><span>What matters next week</span><span class="dim">${esc(fmtRange(nextMonday))}</span></div>
            <div class="rv-prio">
                ${[0, 1, 2].map(i => `<label><span>${i + 1}</span><input type="text" class="today-add" data-prio="${i}" placeholder="${['The one thing that matters most', 'Second', 'Third'][i]}" value="${esc(drafts ? drafts[i] : (prio[i] && prio[i].text) || '')}" autocomplete="off"></label>`).join('')}
            </div>
            <button type="button" class="btn btn-primary rv-save" data-save-review>${next && next.reviewedAt ? 'Save the changes' : 'Close the week'}</button>`;

        root.innerHTML = `
            <div class="td rv">
                <header class="rv-head">
                    <div><p>Weekly review, against ${versus}</p><h2>${esc(fmtRange(monday))}</h2></div>
                    <div class="rv-nav">
                        ${past ? '<button type="button" class="ghost-btn" data-week="">This week</button>' : next && next.reviewedAt ? '<span class="dim">Reviewed</span>' : ''}
                        <button type="button" class="icon-btn" data-week="${L().addDays(monday, -7)}" aria-label="The week before">${cxIcon('left', 16)}</button>
                        <button type="button" class="icon-btn" data-week="${nextMonday}" aria-label="The week after" ${past ? '' : 'disabled'}>${cxIcon('right', 16)}</button>
                    </div>
                </header>

                <section class="today-card rv-stats" aria-label="The week in numbers, against ${versus}">${stats.join('')}</section>

                <div class="rv-grid">
                    <section class="today-card rv-focus">
                        <div class="today-section-head"><span>Where your focus went</span><span class="dim">${dur(allTime)} since you started</span></div>
                        <div class="rv-focus-in">
                            <div class="rv-days" role="img" aria-label="Focus per day: ${DAYS.map((d, i) => `${d} ${dur(cur.perDay[i])}`).join(', ')}">
                                ${DAYS.map((d, i) => `
                                    <div class="rv-day ${!past && i === count - 1 ? 'is-today' : ''}" title="${d}: ${dur(cur.perDay[i])}, the week before ${dur(prev.perDay[i])}">
                                        <span class="rv-day-v">${cur.perDay[i] ? dur(cur.perDay[i]) : ''}</span>
                                        <span class="rv-col"><i style="height:${(cur.perDay[i] / topDay * 100).toFixed(1)}%"></i>${prev.perDay[i] ? `<b style="bottom:${(prev.perDay[i] / topDay * 100).toFixed(1)}%"></b>` : ''}</span>
                                        <span class="rv-day-n">${d}</span>
                                    </div>`).join('')}
                            </div>
                            <div class="rv-subjects">
                                ${subjects.length ? subjects.map(([k, m]) => `
                                    <div class="rv-subject"><span>${esc(k)}</span><b>${dur(m)}</b><i><i style="width:${(m / topSubject * 100).toFixed(1)}%"></i></i></div>`).join('')
                                    : '<div class="today-empty">No focus sessions this week.</div>'}
                            </div>
                        </div>
                        <p class="rv-key"><b></b>The line on each day is the week before</p>
                    </section>

                    <section class="today-card rv-next">${ownHtml}${nextHtml}</section>

                    <section class="today-card rv-steady">
                        <div class="today-section-head">
                            <span>Consistency</span>
                            <span class="dim">${steady.any} of ${steady.all} days with something done</span>
                            <span class="rv-seg" role="group" aria-label="What the squares show">
                                <button type="button" data-heat="tasks" aria-pressed="${heat === 'tasks'}">Tasks</button>
                                <button type="button" data-heat="focus" aria-pressed="${heat === 'focus'}">Focus</button>
                            </span>
                        </div>
                        <div class="rv-heat-box"></div>
                    </section>

                    <section class="today-card rv-habits">
                        <div class="today-section-head"><span>Habits</span><span class="rv-dow" aria-hidden="true">${DAYS.map(d => `<i>${d[0]}</i>`).join('')}</span></div>
                        ${habits.length ? habits.slice(0, 12).map(h => `
                            <div class="rv-habit"><span>${esc(h.title)}</span><span class="dim">${h.act ? `${h.ok} of ${h.act}` : ''}</span><span class="rv-marks" aria-hidden="true">${h.marks.map(m => `<i class="is-${m}"></i>`).join('')}</span></div>`).join('')
                            : '<div class="today-empty">Tasks that repeat during the week show up here.</div>'}
                    </section>

                    ${exams.length ? `
                    <section class="today-card rv-exams">
                        <div class="today-section-head"><span>Exams ahead</span></div>
                        ${exams.slice(0, 5).map(p => {
                            const pct = p.targetMin ? Math.min(100, p.studiedMin / p.targetMin * 100) : 0;
                            return `<div class="rv-exam"><span>${esc(p.name)}</span><b>${p.daysLeft === 0 ? 'today' : p.daysLeft === 1 ? 'tomorrow' : `${p.daysLeft} days`}</b><i><i style="width:${pct.toFixed(1)}%"></i></i><small>${dur(p.studiedMin) || '0'} of ${dur(p.targetMin)}${p.daysLeft > 0 && p.perDayMin > 0 ? `, about ${dur(p.perDayMin)} a day from here` : ''}</small></div>`;
                        }).join('')}
                    </section>` : ''}
                </div>
            </div>`;

        const box = root.querySelector('.rv-heat-box');
        const drawHeat = () => { drawnAt = box.clientWidth; box.innerHTML = heatHtml(box.clientWidth || 800, monday, focus); };
        drawHeat();
        if (sizer) sizer.disconnect();
        if (typeof ResizeObserver !== 'undefined') {
            sizer = new ResizeObserver(() => { if (box.clientWidth && Math.abs(box.clientWidth - drawnAt) > 20) drawHeat(); });
            sizer.observe(box);
        }
        root.scrollTop = scroll;
        if (focusAt !== undefined) root.querySelector(`[data-prio="${focusAt}"]`)?.focus();

        const go = (week) => { shown = week && week < thisMonday ? week : null; renderReviewModule(); };
        root.querySelectorAll('.rv-nav [data-week]').forEach(b => b.addEventListener('click', () => go(b.dataset.week)));
        box.addEventListener('click', (e) => { const c = e.target.closest('[data-week]'); if (c) { go(c.dataset.week); root.scrollTo({ top: 0, behavior: 'smooth' }); } });
        root.querySelectorAll('[data-heat]').forEach(b => b.addEventListener('click', () => {
            heat = b.dataset.heat;
            root.querySelectorAll('[data-heat]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
            drawHeat();
        }));
        root.querySelectorAll('[data-own]').forEach(b => b.addEventListener('click', () => { L().toggleWeekPriority(monday, parseInt(b.dataset.own, 10)); renderReviewModule(); }));

        const save = root.querySelector('[data-save-review]');
        if (!save) return;
        save.addEventListener('click', () => {
            const items = [...root.querySelectorAll('[data-prio]')].map(inp => inp.value.trim()).filter(Boolean)
                .map((text, i) => ({ text, done: !!(prio[i] && prio[i].text === text && prio[i].done) }));
            L().saveWeekPlan(nextMonday, { items, reviewedAt: new Date().toISOString() });
            if (typeof showToast === 'function') showToast(`Week closed, ${items.length} ${items.length === 1 ? 'priority' : 'priorities'} for the next one`);
            if (typeof navigateToSection === 'function') navigateToSection('today', 'today');
        });
        root.querySelectorAll('[data-prio]').forEach((inp, i, all) => {
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); (all[i + 1] || save).focus(); }
            });
        });
    }
    let sizer = null, drawnAt = 0;

    window.renderReviewModule = renderReviewModule;

    if (typeof dashboardModules !== 'undefined') {
        dashboardModules.review = { name: 'Weekly review', id: 'module-review', minW: () => 320, minH: () => 300, render: renderReviewModule };
        if (typeof ALL_MODULE_KEYS !== 'undefined' && !ALL_MODULE_KEYS.includes('review')) ALL_MODULE_KEYS.push('review');
        if (typeof MACRO_SUBMODULES_MAP !== 'undefined') MACRO_SUBMODULES_MAP.review = ['review'];
    }
})();
