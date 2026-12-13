// --- js/modules/today.js ---
// TODAY: the home screen of Cortex.
//   At the top → what to do now: the clock, the time you have before the next thing, what fits in it
//                (js/modules/next.js), the running timer, and the whole day as one strip.
//   Below      → cards in two columns: tasks, the day hour by hour, study windows, coming up, meals…
// Which cards show, in which order and column is yours: "Arrange" on the page itself (or E), or
// Settings → Today (js/core/prefs.js). On narrow screens everything stacks in that order.

(function () {
    'use strict';

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const toMins = (hhmm) => {
        if (!hhmm || typeof hhmm !== 'string') return null;
        const [h, m] = hhmm.split(':').map(Number);
        return Number.isFinite(h) ? h * 60 + (m || 0) : null;
    };
    const pad = (n) => String(n).padStart(2, '0');
    const fmtMins = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    const nowMinutes = () => { const n = (typeof getNow === 'function' ? getNow() : new Date()); return n.getHours() * 60 + n.getMinutes(); };
    const fmtDur = (m) => (window.CortexStudy ? CortexStudy.fmtDur(m) : `${Math.round(m)}m`);
    const M = window.CortexMotion || null;

    // ------------------------------------------------------------------
    // Data
    // ------------------------------------------------------------------

    function getTodayTasks() {
        const list = (typeof templates !== 'undefined' ? templates : []).filter(t =>
            t && t.type !== 'medicine' && typeof isTaskActiveOnDate === 'function' && isTaskActiveOnDate(t, todayStr)
            // the gym routine has its own card in COMING UP
            && !(typeof isGymRoutineTask === 'function' && isGymRoutineTask(t))
        );
        const dayIdx = (typeof getNow === 'function' ? getNow() : new Date()).getDay();
        return list.map(t => {
            const inst = t.instances || 1;
            const log = (logs[todayStr] && logs[todayStr][t.id]) || Array(inst).fill(false);
            const win = Array.isArray(t.timeWindows)
                ? t.timeWindows.find(w => w && w.days && w.days.includes(dayIdx) && w.start)
                : null;
            const mins = typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t, todayStr) : 0;
            // Tasks measured in time (Algebra 2h): progress in minutes instead of boxes
            const timeTarget = window.CortexStudy && CortexStudy.isTimeTarget(t, todayStr) && mins > 0;
            const prog = timeTarget ? Object.assign({}, CortexStudy.progress(t, todayStr)) : null;
            // the session running on it counts as it goes, so the bar moves with the timer
            if (prog) {
                // (with the timer hidden on Today it moves when the session ends, not while you are in it)
                const calm = window.CortexFocusView && CortexFocusView.hiddenHome();
                const run = !calm && typeof window.getRunningFocusProgress === 'function' ? window.getRunningFocusProgress() : null;
                prog.live = Boolean(run && run.type === 'task' && run.taskId === t.id);
                prog.base = prog.done;
                if (prog.live) prog.done += run.elapsedMin;
            }
            const ticks = log.filter(Boolean).length;
            const done = prog ? prog.complete : ticks >= inst;
            return { t, inst, log, ticks, done, start: win ? win.start : null, mins, prog };
        }).sort((a, b) => {
            if (a.done !== b.done) return a.done ? 1 : -1;
            const sa = toMins(a.start), sb = toMins(b.start);
            if (sa !== null && sb !== null) return sa - sb;
            if (sa !== null) return -1;
            if (sb !== null) return 1;
            return 0;
        });
    }

    function renderRoutines() {
        const active = (typeof routinesData !== 'undefined' ? routinesData : []).filter(r =>
            typeof isRoutineActiveOnDate === 'function' && isRoutineActiveOnDate(r, todayStr)
        );
        if (!active.length) return '';
        const blocks = active.map(r => {
            const logKey = typeof getRoutineLogStorageKey === 'function' ? getRoutineLogStorageKey(r, todayStr) : todayStr;
            const rLog = (typeof routineLogs !== 'undefined' && routineLogs[logKey]) || {};
            const secs = (r.sections || []).filter(sec => sec && Array.isArray(sec.items) && sec.items.length);
            const total = secs.reduce((a, sec) => a + sec.items.length, 0);
            const done = secs.reduce((a, sec) => a + sec.items.filter(it => rLog[it.id]).length, 0);
            // The section name appears once, above its steps (not repeated on every line)
            const sameAsTitle = secs.length === 1 && String(secs[0].title || '').trim().toLowerCase() === String(r.title || '').trim().toLowerCase();
            const list = secs.map(sec => `
                ${sameAsTitle || !sec.title ? '' : `<li class="today-routine-sec">${esc(sec.title)}</li>`}
                ${sec.items.map(it => `
                    <li><button type="button" class="today-routine-step ${rLog[it.id] ? 'is-done' : ''} ${M && M.isJust('step', it.id) ? 'is-just' : ''}" data-rt="${esc(r.id)}" data-rt-step="${esc(it.id)}" aria-pressed="${Boolean(rLog[it.id])}">
                        <span class="check-box ${rLog[it.id] ? 'checked' : ''}" aria-hidden="true"></span><span>${esc(it.title)}</span>
                    </button></li>`).join('')}`).join('');
            return `
                <details class="today-routine ${total && done === total ? 'is-complete' : ''}" style="--task-color:${esc(r.color || '#ffffff')}">
                    <summary><span>${esc(r.title)}</span><span class="dim">${done}/${total}</span></summary>
                    <ul>${list || '<li class="dim">No steps</li>'}</ul>
                </details>`;
        }).join('');
        return `
            <div class="today-section-head"><span>Routines</span><span class="dim">${active.length}</span></div>
            <div class="today-routines">${blocks}</div>`;
    }

    // Every timed thing of today, flat (study sessions included), for the NOW card and the timeline.
    // Not the meals: they have their own card, what you do and when you eat stay apart.
    function getTimelineBlocks() {
        const dayIdx = (typeof getNow === 'function' ? getNow() : new Date()).getDay();
        const blocks = [];
        (typeof templates !== 'undefined' ? templates : []).forEach(t => {
            if (!t || !Array.isArray(t.timeWindows) || !isTaskActiveOnDate(t, todayStr)) return;
            t.timeWindows.forEach(w => {
                if (w && w.days && w.days.includes(dayIdx) && w.start && w.end) {
                    if (typeof plannerExceptions !== 'undefined' && plannerExceptions[`${t.id}_${todayStr}_${w.start}`]) return;
                    blocks.push({ start: toMins(w.start), end: toMins(w.end), title: taskTitleOn(t, todayStr), color: t.color, kind: 'task' });
                }
            });
        });
        const eph = (typeof ephemeralData !== 'undefined' && Array.isArray(ephemeralData[todayStr])) ? ephemeralData[todayStr] : [];
        eph.forEach(b => {
            if (b && b.start && b.end) blocks.push({ start: toMins(b.start), end: toMins(b.end), title: b.title, color: b.color, kind: b.studyWindowId ? 'study' : 'block', windowId: b.studyWindowId || null, templateId: b.templateId });
        });
        (typeof specificEvents !== 'undefined' ? specificEvents : []).forEach(e => {
            if (e && e.date === todayStr && e.start && e.end) blocks.push({ start: toMins(e.start), end: toMins(e.end), title: e.title, color: e.color, kind: 'event' });
        });
        return blocks.filter(b => b.start !== null && b.end !== null).sort((a, b) => a.start - b.start);
    }

    function getStats() {
        let streak = 0, done = 0, total = 0;
        try {
            if (typeof computeConsistencyMetrics === 'function') {
                const m = computeConsistencyMetrics();
                streak = m.streak || 0;
                done = (m.todayStats && m.todayStats.completed) || 0;
                total = (m.todayStats && m.todayStats.total) || 0;
            } else if (typeof getStatsForDate === 'function') {
                const s = getStatsForDate(todayStr);
                done = s.completed; total = s.total;
            }
        } catch (e) { /* stats are optional */ }

        let focusMin = 0;
        (typeof focusLogs !== 'undefined' ? focusLogs : []).forEach(l => {
            if (l && (l.date === todayStr || (l.dateStr === todayStr))) focusMin += Number(l.minutes || l.mins || 0);
        });

        let spendable = null;
        try {
            if (typeof getMoneyAllocationMetrics === 'function') spendable = getMoneyAllocationMetrics().spendable;
        } catch (e) { /* money optional */ }

        let kcal = null;
        try {
            if (window.CortexMeals && (typeof isModuleEnabled !== 'function' || isModuleEnabled('diet'))) {
                const tot = CortexMeals.dayTotals(todayStr);
                if (tot.planned.kcal > 0) kcal = tot.eaten.kcal;
            }
        } catch (e) { /* diet optional */ }

        return { streak, done, total, focusMin, spendable, kcal };
    }

    // ------------------------------------------------------------------
    // Render
    // ------------------------------------------------------------------

    function renderNowCard() {
        const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
        if (running) {
            const phase = focusPlaylist[currentPlaylistIndex];
            const secs = Math.abs(timeRemaining || 0);
            // fills up as the session goes, like the study strip and the task bars
            const pct = totalPhaseTime > 0 ? Math.max(0, Math.min(100, (1 - timeRemaining / totalPhaseTime) * 100)) : 0;
            const title = phase.type === 'task' ? phase.title : 'Break';
            const nextPhase = focusPlaylist[currentPlaylistIndex + 1];
            const info = typeof getFocusSessionInfo === 'function' ? getFocusSessionInfo() : null;
            const fromTxt = info && !info.here && info.from ? ` · from your ${esc(info.from)}` : '';
            const queue = focusPlaylist.length > 1
                ? `<div class="today-now-queue dim">${currentPlaylistIndex + 1} of ${focusPlaylist.length}${nextPhase ? ` · next: ${nextPhase.type === 'break' ? `break ${nextPhase.duration}m` : esc(nextPhase.title)}` : ''}</div>`
                : '';
            if (window.CortexFocusView && CortexFocusView.hiddenHome()) return CortexFocusView.homeCard(fromTxt);
            return `
                <div class="today-now is-live ${phase.type === 'break' ? 'is-break' : ''} ${isPomodoroPaused ? 'is-paused' : ''}">
                    <div class="today-now-row">
                        <span class="today-now-label">${isPomodoroPaused ? 'Paused' : (phase.type === 'break' ? 'Break' : 'Focus')}${fromTxt}</span>
                        <span class="today-now-time">${pad(Math.floor(secs / 60))}:${pad(secs % 60)}</span>
                    </div>
                    <div class="today-now-title">${esc(title)}${phase.phaseLabel ? ` <span class="dim">· ${esc(phase.phaseLabel)}</span>` : ''}</div>
                    ${phase.phaseHint ? `<div class="today-now-hint dim">${esc(phase.phaseHint)}</div>` : ''}
                    <div class="today-progress"><div style="width:${pct.toFixed(1)}%"></div></div>
                    ${queue}
                    <div class="today-now-actions">
                        <button type="button" class="btn btn-sm" onclick="togglePomodoroPause(); renderTodayModule();">${isPomodoroPaused ? 'Resume' : 'Pause'}</button>
                        <button type="button" class="btn btn-sm" onclick="skipPomodoroPhase(); renderTodayModule();">Skip</button>
                        <button type="button" class="ghost-btn" onclick="openFullscreenFocusOverlay()">Fullscreen</button>
                        <button type="button" class="ghost-btn danger" onclick="stopPomodoro(); renderTodayModule();" aria-label="Stop focus">Stop</button>
                    </div>
                </div>`;
        }

        const cur = nowMinutes();
        const blocks = getTimelineBlocks();
        const current = blocks.find(b => cur >= b.start && cur < b.end);
        const next = blocks.find(b => b.start > cur);
        const focusBlock = current || next;
        let line = '<span class="dim">Nothing scheduled right now.</span>';
        if (current) line = `<span class="dim">Until ${fmtMins(current.end)}</span> ${esc(current.title)}`;
        else if (next) line = `<span class="dim">Next at ${fmtMins(next.start)}</span> ${esc(next.title)}`;

        let primary = '<button type="button" class="btn btn-primary btn-sm" onclick="openTimerModal()">Start focus</button>';
        if (focusBlock && focusBlock.kind === 'study' && focusBlock.windowId) {
            primary = `<button type="button" class="btn btn-primary btn-sm" data-now-study="${esc(focusBlock.windowId)}">Start study</button>
                       <button type="button" class="ghost-btn" onclick="openTimerModal()">Other focus</button>`;
        }

        return `
            <div class="today-now">
                <div class="today-now-row">
                    <span class="today-now-label">${current ? 'Now' : 'Up next'}</span>
                </div>
                <div class="today-now-title">${line}</div>
                <div class="today-now-actions">${primary}</div>
            </div>`;
    }

    // ------------------------------------------------------------------
    // The top of the page: what to do now (the words come from js/modules/next.js)
    // ------------------------------------------------------------------
    // What is left without a time: the subject with the closest exam comes first
    function openTasks() {
        const plan = typeof CortexLinks !== 'undefined' && (typeof isModuleEnabled !== 'function' || isModuleEnabled('uni')) ? CortexLinks.getStudyPlan() : [];
        const examOf = (task) => plan.find(p => p.name && CortexLinks.isOfCourse(task, p.name)) || null;
        return getTodayTasks().filter(i => !i.done && !i.start).map(i => {
            const exam = examOf(i.t);
            return {
                id: i.t.id, title: i.t.title, color: i.t.color,
                left: i.prog ? Math.max(0, Math.round(i.prog.target - i.prog.done)) : i.mins,
                exam: exam ? exam.name : '', examDays: exam ? exam.daysLeft : undefined
            };
        });
    }
    const dayBounds = () => ({ from: Math.round(CORTEX_DAY.start * 60), to: Math.round(CORTEX_DAY.end * 60) });
    function situation() {
        return CortexNext.look({ blocks: getTimelineBlocks(), now: nowMinutes(), dayEnd: dayBounds().to, todo: openTasks() });
    }
    let moreOpen = false;       // "Something else" is open
    const startBtn = (o, cls, label) => `<button type="button" class="${cls}" data-go="${esc(o.id)}" data-go-min="${o.minutes}" style="--c:${esc(o.color || '#888888')}">${label}</button>`;

    function renderHero() {
        const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
        const now = nowMinutes();
        const d = typeof parseLocalDate === 'function' ? parseLocalDate(todayStr) : new Date();
        const date = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
        const clock = getPref('todayClock') ? `<div class="td-clock" aria-hidden="true">${fmtMins(now)}</div>` : '';
        const strip = getPref('todayStrip') ? renderStrip(now) : '';
        if (running) {
            return `<section class="td-hero is-running" aria-label="Running now">
                <div class="td-date">${esc(date)}${getPref('todayClock') ? `<span>${fmtMins(now)}</span>` : ''}</div>
                ${renderNowCard()}${strip}</section>`;
        }
        const s = situation();
        const best = s.options[0], rest = s.options.slice(1);
        const window_ = s.current && s.current.kind === 'study' ? s.current : (s.next && s.next.kind === 'study' && s.left <= 15 ? s.next : null);
        let actions = '';
        if (window_ && window_.windowId) {
            actions = `<button type="button" class="btn btn-primary td-go" data-now-study="${esc(window_.windowId)}">Start studying</button>
                <button type="button" class="btn td-alt" onclick="openTimerModal()">Another timer</button>`;
        } else if (best) {
            actions = `${startBtn(best, 'btn btn-primary td-go', `Start ${esc(CortexNext.nameOf(best))}, ${CortexNext.short(best.minutes)}`)}
                <button type="button" class="btn td-alt" data-else aria-expanded="${moreOpen}">Something else</button>`;
        } else {
            actions = '<button type="button" class="btn td-alt" onclick="openTimerModal()">Start a timer</button>';
        }
        const others = best && moreOpen ? `
            <div class="td-else">
                ${rest.map(o => startBtn(o, 'td-chip', `<i></i>${esc(CortexNext.nameOf(o))}<span>${CortexNext.short(o.minutes)}</span>`)).join('')}
                <button type="button" class="td-chip" onclick="openTimerModal()">Your own timer</button>
                <button type="button" class="td-chip" data-nav="plan">Plan the day</button>
            </div>` : '';
        return `
            <section class="td-hero" data-kind="${s.kind}" aria-label="What to do now">
                <div class="td-date">${esc(date)}</div>
                ${clock}
                <h2 class="td-title">${esc(s.title)}</h2>
                ${s.line ? `<p class="td-line">${esc(s.line)}</p>` : ''}
                <div class="td-actions">${actions}</div>
                ${others}
                ${strip}
            </section>`;
    }

    // The whole day on one line: what is over is faint, the white line is now, the open gap is outlined
    function renderStrip(now) {
        const { from, to } = dayBounds();
        const span = Math.max(60, to - from);
        const pos = (m) => Math.max(0, Math.min(100, (m - from) / span * 100));
        const blocks = getTimelineBlocks().filter(b => b.end > from && b.start < to);
        const segs = blocks.map(b => {
            const l = pos(b.start), w = Math.max(0.5, pos(b.end) - l);
            return `<button type="button" class="td-seg ${b.end <= now ? 'is-past' : b.start <= now ? 'is-current' : ''}" data-nav="plan" style="left:${l.toFixed(2)}%;width:${w.toFixed(2)}%;--c:${esc(b.color || '#888888')}" title="${fmtMins(b.start)}–${fmtMins(b.end)} ${esc(b.title)}" aria-label="${fmtMins(b.start)} to ${fmtMins(b.end)}, ${esc(b.title)}"></button>`;
        }).join('');
        const gap = CortexNext.gaps(blocks, Math.max(now, from), to, CortexNext.SHORTEST)[0];
        const open = gap && gap.start === Math.max(now, from) ? `<span class="td-gap" style="left:${pos(gap.start).toFixed(2)}%;width:${(pos(gap.end) - pos(gap.start)).toFixed(2)}%"></span>` : '';
        const step = span > 900 ? 240 : 180;
        const hours = [];
        for (let m = Math.ceil(from / 60) * 60; m <= to; m += step) hours.push(m);
        if (hours.length && to - hours[hours.length - 1] >= step / 2) hours.push(Math.floor(to / 60) * 60);
        return `
            <div class="td-day">
                <div class="td-strip">${open}${segs}${now >= from && now <= to ? `<span class="td-nowline" style="left:${pos(now).toFixed(2)}%"></span>` : ''}</div>
                <div class="td-hours" aria-hidden="true">${hours.map(m => `<span style="left:${pos(m).toFixed(2)}%">${pad(Math.floor(m / 60) % 24)}</span>`).join('')}</div>
            </div>`;
    }

    function renderTaskRows(items) {
        if (!items.length) {
            const isPhone = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
            return `<div class="today-empty">No tasks for today. Add one below or ${isPhone ? 'tap <kbd>⌘</kbd> and write it' : 'press <kbd>Ctrl K</kbd>'}.</div>`;
        }
        return items.map(({ t, inst, ticks, done, start, mins, prog }, i) => {
            // One box per row, so every title lines up. Multi-step tasks advance one step per tap.
            // Tasks counted in time show only their line; the others keep their box
            // (--i: its place in the list, so the ALL DONE boxes pop one after another)
            const box = prog
                ? '<span class="today-task-nobox" aria-hidden="true"></span>'
                : `<button type="button" class="check-box ${done ? 'checked' : ''} ${!done && ticks > 0 ? 'partial' : ''}" style="--i:${i}" aria-label="Mark ${esc(t.title)} done" data-today-check="${esc(t.id)}"></button>`;
            let meta = '';
            let bar = '';
            if (prog) {
                meta = `<b ${prog.live ? 'data-live-done' : `data-count="task-${esc(t.id)}" data-count-to="${Math.floor(prog.done)}" data-count-fmt="dur"`}>${fmtDur(Math.floor(prog.done))}</b> / ${fmtDur(prog.target)}`;
                const pct = prog.target > 0 ? Math.min(100, (prog.done / prog.target) * 100) : (done ? 100 : 0);
                bar = `<div class="today-task-bar ${prog.live ? 'is-live' : ''}" data-glide="task-${esc(t.id)}" ${prog.live ? `data-live-bar data-base="${prog.base}" data-target="${prog.target}"` : ''}><div style="width:${pct.toFixed(1)}%"></div></div>`;
            } else {
                const bits = [];
                if (start) bits.push(start);
                if (inst > 1) bits.push(`${ticks}/${inst}`);
                if (!start && mins > 0 && inst === 1) bits.push(fmtDur(mins));
                if (t.isTodo) bits.push('to-do');
                meta = esc(bits.join(' · '));
            }
            const canFocus = !done && mins > 0;
            return `
                <div class="today-task ${done ? 'is-done' : ''} ${prog ? 'has-bar' : ''} ${M && M.isJust('task', t.id) ? 'is-just' : ''}" style="--task-color:${esc(t.color || '#ffffff')};${M ? `view-transition-name:${M.vtName('task', t.id)}` : ''}">
                    ${box}
                    <div class="today-task-body">
                        <div class="today-task-title"><span>${esc(t.title)}</span></div>
                        ${bar}
                    </div>
                    <div class="today-task-meta">${meta}</div>
                    ${canFocus ? `<button type="button" class="ghost-btn today-task-play" data-today-focus="${esc(t.id)}" aria-label="Focus on ${esc(t.title)}">▶</button>` : '<span class="today-task-play"></span>'}
                </div>`;
        }).join('');
    }

    // ------------------------------------------------------------------
    // ALL DONE: ticking the last task of the day is rare, so it gets a real moment (once a day)
    // ------------------------------------------------------------------
    // watchAllDone() before a change, then call what it returns after it: if that change finished
    // the day, Today celebrates (gold ring, "ALL DONE" typing in, the boxes popping).
    const ALLDONE_KEY = 'cortex_alldone_day';
    let renders = 0;
    function allDone() {
        const items = getTodayTasks();
        return items.length > 0 && items.every(i => i.done);
    }
    function watchAllDone() {
        if (allDone()) return () => {};
        return () => { if (allDone()) celebrateAllDone(); };
    }
    function celebrateAllDone() {
        try {
            if (localStorage.getItem(ALLDONE_KEY) === todayStr) return;
            localStorage.setItem(ALLDONE_KEY, todayStr);
        } catch (e) { /* storage off: celebrate anyway */ }
        if (M) M.mark('alldone', todayStr);
        const n = getTodayTasks().length;
        try { if (navigator.vibrate) navigator.vibrate([18, 60, 18, 60, 40]); } catch (e) { /* not allowed */ }
        if (typeof showToast === 'function') showToast(`[ALL DONE] ${n}/${n} for today`);
        // ticked from another view: draw Today now (from Today itself it is redrawn right after)
        const seen = renders;
        requestAnimationFrame(() => { if (renders === seen) renderTodayModule(); });
    }

    function toggleFromToday(id) {
        const t = (templates || []).find(x => x.id === id);
        if (!t) return;
        const inst = t.instances || 1;
        const prev = selectedDateStr;
        selectedDateStr = todayStr;
        try {
            const log = (logs[todayStr] && logs[todayStr][id]) || Array(inst).fill(false);
            const timeTarget = window.CortexStudy && CortexStudy.isTimeTarget(t, todayStr) && getTaskDurationMinutes(t, todayStr) > 0;
            const complete = timeTarget ? CortexStudy.progress(t, todayStr).complete : log.filter(Boolean).length >= inst;
            if (inst === 1) {
                toggleTask(id, 0);
            } else if (complete) {
                // un-tick everything
                if (!logs[todayStr]) logs[todayStr] = {};
                logs[todayStr][id] = Array(inst).fill(false);
                saveData();
                if (typeof renderTasks === 'function') renderTasks();
                if (typeof renderTracker === 'function') renderTracker();
            } else if (timeTarget) {
                // a study subject: one tap = done for today
                if (!logs[todayStr]) logs[todayStr] = {};
                logs[todayStr][id] = Array(inst).fill(true);
                saveData();
                if (typeof renderTasks === 'function') renderTasks();
                if (typeof renderTracker === 'function') renderTracker();
            } else {
                const next = log.findIndex(x => !x);
                toggleTask(id, next === -1 ? 0 : next);
            }
        } finally {
            selectedDateStr = prev;
        }
    }

    // TIMELINE: flat rows, study windows grouped with their sessions and breaks
    function renderTimeline() {
        const cur = nowMinutes();
        const flat = getTimelineBlocks().filter(b => b.kind !== 'study');
        const groups = window.CortexStudy ? CortexStudy.timelineGroups(todayStr) : [];
        const items = [
            ...flat.map(b => ({ type: 'block', start: b.start, b })),
            ...groups.map(g => ({ type: 'group', start: g.start, g }))
        ].sort((a, b) => a.start - b.start);
        if (!items.length) {
            return `<div class="today-empty">Nothing at a set time today. <a href="#" data-nav="plan">Plan the day</a></div>`;
        }

        const rows = [];
        let nowDrawn = false;
        const nowLine = () => `<div class="today-tl-now"><span>${fmtMins(cur)}</span></div>`;
        const maybeNow = (start) => { if (!nowDrawn && start > cur) { rows.push(nowLine()); nowDrawn = true; } };
        const stateOf = (s, e) => (e <= cur ? 'is-past' : (s <= cur ? 'is-current' : ''));

        // What is over takes one line ("Earlier"); the open gaps say how long they are, and the one you
        // are in what fits in it (the same proposals as the top of the page)
        const gaps = CortexNext.gaps(getTimelineBlocks(), cur, dayBounds().to, 30);
        const todo = openTasks();
        const gapRow = (g) => {
            const mins = g.end - g.start, here = g.start === cur;
            const opts = here ? CortexNext.fits(mins, todo, 2) : [];
            return `
                <div class="today-tl-row is-gap">
                    <span class="today-tl-time">${here ? '' : fmtMins(g.start)}</span>
                    <span class="td-free">
                        <span class="td-free-t">${esc(CortexNext.words(mins))} free</span>
                        ${opts.map(o => startBtn(o, 'td-chip', `<i></i>${esc(CortexNext.nameOf(o))}<span>${CortexNext.short(o.minutes)}</span>`)).join('')}
                        ${here ? '' : '<button type="button" class="td-chip is-quiet" data-nav="plan">Plan it</button>'}
                    </span>
                </div>`;
        };
        const past = items.filter(it => (it.type === 'block' ? it.b.end : it.g.end) <= cur);
        if (past.length > 1) {
            rows.push(`
                <details class="td-earlier" ${earlierOpen ? 'open' : ''}><summary>Earlier<span>${esc(past.map(it => (it.type === 'block' ? it.b.title : it.g.label)).join(', '))}</span></summary>
                    <div>${past.map(it => { const b = it.type === 'block' ? it.b : { start: it.g.start, end: it.g.end, title: it.g.label, color: '' }; return `
                        <div class="today-tl-row is-past"><span class="today-tl-time">${fmtMins(b.start)}</span><span class="today-tl-block" style="--block-color:${esc(b.color || '#888888')}"><span class="today-tl-title">${esc(b.title)}</span><span class="today-tl-end">${fmtMins(b.end)}</span></span></div>`; }).join('')}</div>
                </details>`);
            items.splice(0, items.length, ...items.filter(it => !past.includes(it)));
        }

        const gapBefore = (start) => {
            const g = gaps.find(x => !x.shown && x.end <= start);
            if (!g) return;
            g.shown = true;
            if (g.start === cur && !nowDrawn) { rows.push(nowLine()); nowDrawn = true; }
            rows.push(gapRow(g));
        };

        items.forEach(it => {
            gapBefore(it.type === 'block' ? it.b.start : it.g.start);
            if (it.type === 'block') {
                const b = it.b;
                maybeNow(b.start);
                rows.push(`
                    <div class="today-tl-row ${stateOf(b.start, b.end)}">
                        <span class="today-tl-time">${fmtMins(b.start)}</span>
                        <span class="today-tl-block" style="--block-color:${esc(b.color || '#555555')}">
                            <span class="today-tl-title">${esc(b.title)}</span>
                            <span class="today-tl-end">${fmtMins(b.end)}</span>
                        </span>
                    </div>`);
                return;
            }
            const g = it.g;
            maybeNow(g.start);
            rows.push(`
                <div class="today-tl-group-head ${stateOf(g.start, g.end)}">
                    <span class="today-tl-time">${fmtMins(g.start)}</span>
                    <button type="button" class="today-tl-group-title" data-study-edit="${esc(g.win.id)}" title="Edit this study window">
                        <span>◉ ${esc(g.label)} <span class="dim">· ${esc(g.style)}</span></span>
                        <span class="today-tl-end">${fmtMins(g.end)}</span>
                    </button>
                </div>`);
            const ses = g.sessions;
            ses.forEach((b, i) => {
                const s = toMins(b.start), e = toMins(b.end);
                if (i > 0) {
                    const ps = toMins(ses[i - 1].end);
                    if (s - ps >= 3) {
                        maybeNow(ps);
                        rows.push(`<div class="today-tl-row is-break is-in-group ${stateOf(ps, s)}"><span class="today-tl-time">${fmtMins(ps)}</span><span class="today-tl-break">break · ${s - ps}m</span></div>`);
                    }
                }
                maybeNow(s);
                rows.push(`
                    <div class="today-tl-row is-in-group ${stateOf(s, e)}">
                        <span class="today-tl-time">${fmtMins(s)}</span>
                        <span class="today-tl-block" style="--block-color:${esc(b.color || '#555555')}">
                            <span class="today-tl-title">${esc(b.title)} <span class="dim">${e - s}m${b.phase && window.CortexStudy ? ' · ' + esc(CortexStudy.phaseLabel(b.phase)) : ''}</span></span>
                            <span class="today-tl-end">${fmtMins(e)}</span>
                        </span>
                    </div>`);
            });
        });
        if (!nowDrawn) rows.push(nowLine());
        gaps.filter(g => !g.shown).forEach(g => rows.push(gapRow(g)));
        return rows.join('');
    }
    let earlierOpen = false;

    function renderStats(st) {
        const focusH = (st.focusMin / 60).toFixed(st.focusMin % 60 ? 1 : 0);
        const cells = [
            `<div class="today-stat"><span class="dim">Streak</span><strong>${st.streak}d</strong></div>`,
            `<div class="today-stat"><span class="dim">Focus</span><strong>${focusH}h</strong></div>`
        ];
        if (st.kcal !== null) cells.push(`<div class="today-stat" data-nav="health" data-tab="diet"><span class="dim">Eaten</span><strong>${Math.round(st.kcal)}<small> kcal</small></strong></div>`);
        if (typeof isModuleEnabled !== 'function' || isModuleEnabled('money')) {
            const money = st.spendable === null ? '—' : `€${Number(st.spendable).toFixed(0)}`;
            cells.push(`<div class="today-stat" data-nav="money"><span class="dim">Free</span><strong class="${st.spendable !== null && st.spendable < 0 ? 'neg' : ''}">${money}</strong></div>`);
        }
        return `<div class="today-stats">${cells.join('')}</div>`;
    }

    function cardOrder() {
        const list = typeof getPref === 'function' ? getPref('todayCards') : null;
        return Array.isArray(list) && list.length ? list : [
            { key: 'now', on: true, col: 'top' }, { key: 'tasks', on: true, col: 'main' }, { key: 'timeline', on: true, col: 'side' }
        ];
    }

    // ------------------------------------------------------------------
    // Arranging the page: drag a card by its bar, or use the buttons (the only way on a touch screen
    // where dragging would scroll). Saved as you go in the same list Settings → Today shows.
    // ------------------------------------------------------------------
    let arranging = false;
    const cardLabel = (key) => ((typeof TODAY_CARD_DEFS !== 'undefined' ? TODAY_CARD_DEFS : []).find(d => d.key === key) || { label: key }).label;
    function arrange(on = !arranging) {
        arranging = Boolean(on);
        renderTodayModule();
        if (typeof renderSectionTabs === 'function') renderSectionTabs();
    }
    function saveCards(list) { if (typeof setPref === 'function') setPref('todayCards', list, { rerender: false }); renderTodayModule(); }
    function arrangeBar(c, i, list, isPhone) {
        const l = esc(cardLabel(c.key));
        return `
            <div class="td-bar" data-grip="${c.key}">
                <span class="td-bar-name">${l}</span>
                <button type="button" data-up="${c.key}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${l} up">↑</button>
                <button type="button" data-down="${c.key}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move ${l} down">↓</button>
                ${isPhone ? '' : `<button type="button" data-swap="${c.key}" aria-label="Move ${l} to the other column">${c.col === 'main' ? '→' : '←'}</button>`}
                <button type="button" data-hide="${c.key}" aria-label="Hide ${l}">Hide</button>
            </div>`;
    }
    function arrangeHead(order, heroOn) {
        const off = order.filter(c => !c.on).map(c => c.key);
        if (!heroOn) off.unshift('now');
        return `
            <div class="td-arrange">
                <span>Drag the cards where you want them.</span>
                ${off.map(k => `<button type="button" class="td-chip" data-show="${k}">+ ${esc(cardLabel(k))}</button>`).join('')}
                <span class="td-arrange-end">
                    ${heroOn ? '<button type="button" class="ghost-btn" data-hide="now">Hide the top</button>' : ''}
                    ${typeof isMobileViewMode !== 'undefined' && isMobileViewMode ? '' : '<button type="button" class="ghost-btn" data-other-modules title="Put Notes, the timer or any other module next to Today">Add other modules</button>'}
                    <button type="button" class="btn btn-primary btn-sm" data-arrange-done>Done</button>
                </span>
            </div>`;
    }
    function bindArrange(root) {
        root.querySelector('[data-arrange]')?.addEventListener('click', () => { arrange(true); root.scrollTop = 0; });
        if (!arranging) return;
        const list = () => cardOrder().map(c => Object.assign({}, c));
        const change = (key, patch) => saveCards(list().map(c => (c.key === key ? Object.assign(c, patch) : c)));
        // up / down: past the next card that is in the same column (or simply the next one on the phone)
        const move = (key, dir) => {
            const all = list(), phone = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
            const i = all.findIndex(c => c.key === key);
            for (let j = i + dir; j >= 0 && j < all.length; j += dir) {
                if (!all[j].on || all[j].col === 'top' || (!phone && all[j].col !== all[i].col)) continue;
                const [c] = all.splice(i, 1);
                all.splice(j, 0, c);
                saveCards(all);
                return;
            }
        };
        const on = (attr, fn) => root.querySelectorAll(`[${attr}]`).forEach(b => b.addEventListener('click', () => fn(b.getAttribute(attr))));
        on('data-up', (k) => move(k, -1));
        on('data-down', (k) => move(k, 1));
        on('data-swap', (k) => change(k, { col: list().find(c => c.key === k).col === 'main' ? 'side' : 'main' }));
        on('data-hide', (k) => change(k, { on: false }));
        on('data-show', (k) => change(k, { on: true }));
        root.querySelector('[data-arrange-done]')?.addEventListener('click', () => arrange(false));
        root.querySelector('[data-other-modules]')?.addEventListener('click', () => { arrange(false); if (typeof toggleLayoutEditMode === 'function') toggleLayoutEditMode(true); });
        root.querySelectorAll('[data-grip]').forEach(bar => bar.addEventListener('pointerdown', (e) => startDrag(e, bar, root)));
    }
    // The card itself follows the pointer from place to place; letting go reads the page back as the order
    function startDrag(e, bar, root) {
        if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest('button')) return;
        e.preventDefault();
        const card = bar.closest('.today-card');
        const cols = [...root.querySelectorAll('.td-col')];
        card.classList.add('is-dragging');
        const onMove = (ev) => {
            const col = cols.find(c => { const r = c.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right; }) || card.parentElement;
            const others = [...col.querySelectorAll(':scope > .today-card')].filter(c => c !== card);
            const before = others.find(c => { const r = c.getBoundingClientRect(); return ev.clientY < r.top + Math.min(r.height / 2, 80); }) || null;
            if (card.parentElement !== col || card.nextElementSibling !== before) col.insertBefore(card, before);
        };
        const onUp = () => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            card.classList.remove('is-dragging');
            // the order of the phone is the one your eye follows: from the top down, left before right
            const seen = cols.flatMap((c, ci) => [...c.querySelectorAll(':scope > .today-card')].map((el, i) => ({ key: el.dataset.card, col: c.dataset.col, ci, i })))
                .sort((a, b) => a.i - b.i || a.ci - b.ci);
            const all = list0();
            const moved = seen.map(s => Object.assign({}, all.find(c => c.key === s.key), { col: s.col }));
            saveCards([...all.filter(c => c.col === 'top'), ...moved, ...all.filter(c => c.col !== 'top' && !seen.some(s => s.key === c.key))]);
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
    }
    const list0 = () => cardOrder().map(c => Object.assign({}, c));

    function renderTodayModule() {
        renders++;
        // the HUD shows the same cards: keep it in step
        if (typeof isHudMode !== 'undefined' && isHudMode && typeof window.renderHudPod === 'function') window.renderHudPod({ force: true });
        const root = document.getElementById('module-today');
        if (!root) return;
        // Drawing a study window: day view + panel instead of the cards (js/modules/study-draft.js)
        if (window.CortexStudyDraft && CortexStudyDraft.isActive('today')) { CortexStudyDraft.renderToday(root); return; }
        const motionSnap = M ? M.snapshot(root) : null;

        // Today always shows today, whatever date other modules are browsing
        const items = getTodayTasks();
        const st = getStats();
        const doneCount = items.filter(i => i.done).length;
        const isAllDone = items.length > 0 && doneCount === items.length;
        const celebrating = isAllDone && M && M.isJust('alldone', todayStr);
        const isPhone = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;

        const openRoutines = new Set([...root.querySelectorAll('.today-routine[open] summary span:first-child')].map(e => e.textContent));
        const earlier = root.querySelector('.td-earlier');
        if (earlier) earlierOpen = earlier.open;
        const keepInput = root.querySelector('#today-add-input');
        const draft = keepInput ? keepInput.value : '';
        const hadFocus = keepInput && document.activeElement === keepInput;
        const prevScroll = root.scrollTop;

        const cardHtml = {
            week: () => renderWeekPriorities(),
            study: () => (window.CortexStudy ? CortexStudy.renderTodayCard(todayStr) : ''),
            coming: () => renderComingUp(),
            tasks: () => `
                <div class="today-section-head">
                    <span>${isAllDone ? '<span class="today-alldone">All done</span>' : 'Left today'}</span>
                    <span class="dim">${doneCount} of ${items.length}</span>
                </div>
                <div class="today-tasks">${renderTaskRows(items)}</div>
                <input type="text" id="today-add-input" class="today-add" placeholder="Add a to-do for today" autocomplete="off">`,
            meals: () => (window.CortexMeals ? CortexMeals.renderTodayCard(todayStr) : ''),
            routines: () => renderRoutines(),
            stats: () => renderStats(st),
            timeline: () => `
                <div class="today-section-head">
                    <span>The day</span>
                    <button type="button" class="ghost-btn" data-nav="plan">Plan</button>
                </div>
                <div class="today-timeline">${renderTimeline()}</div>`
        };

        const order = cardOrder().filter(c => cardHtml[c.key]);
        const cardOf = (c, i, list) => {
            const html = cardHtml[c.key]();
            if (!html && !arranging) return '';
            return `<div class="today-card${c.key === 'tasks' && celebrating ? ' is-alldone' : ''}" data-card="${c.key}">
                ${arranging ? arrangeBar(c, i, list, isPhone) : ''}
                <div class="td-card-body" ${arranging ? 'inert' : ''}>${html || '<div class="today-empty">Nothing to show today.</div>'}</div>
            </div>`;
        };
        const on = order.filter(c => c.on);
        const colHtml = (col) => { const list = isPhone ? on : on.filter(c => c.col === col); return list.map((c, i) => cardOf(c, i, list)).join(''); };
        const main = colHtml('main'), side = isPhone ? '' : colHtml('side');
        const heroOn = cardOrder().some(c => c.key === 'now' && c.on);
        const bare = !heroOn && !main && !side;

        root.innerHTML = `
            <div class="td ${arranging ? 'is-arranging' : ''}">
                ${heroOn ? renderHero() : ''}
                ${renderReviewInvite()}
                ${arranging ? arrangeHead(order, heroOn) : ''}
                ${bare && !arranging ? '<div class="today-empty">Every card is hidden. Press Arrange to choose what Today shows.</div>' : `
                <div class="td-grid ${main && side || arranging && !isPhone ? '' : 'is-single'}">
                    <div class="td-col" data-col="main">${main}</div>
                    ${isPhone ? '' : `<div class="td-col" data-col="side">${side}</div>`}
                </div>`}
                ${arranging ? '' : '<div class="td-foot"><button type="button" class="ghost-btn" data-arrange>Arrange this page</button></div>'}
            </div>`;
        if (prevScroll) root.scrollTop = prevScroll;

        root.querySelectorAll('.today-routine').forEach(d => {
            if (openRoutines.has(d.querySelector('summary span')?.textContent)) d.open = true;
        });
        const input = root.querySelector('#today-add-input');
        if (input) {
            input.value = draft;
            if (hadFocus) input.focus();
            input.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' || typeof addGeneralTask !== 'function') return;
                const prev = selectedDateStr;
                selectedDateStr = todayStr;
                addGeneralTask(e);
                selectedDateStr = prev;
                renderTodayModule();
                root.querySelector('#today-add-input')?.focus();
            });
        }

        bindCards(root);
        bindArrange(root);
        if (M) M.replay(root, motionSnap);
    }

    // What the cards do (Today and the HUD draw the same cards, so they share this)
    function bindCards(root) {
        if (window.CortexFocusView) CortexFocusView.mount(root);
        root.querySelectorAll('[data-rt-step]').forEach(b => b.addEventListener('click', () => {
            if (M) M.mark('step', b.dataset.rtStep);
            if (typeof toggleRoutineStepCheckbox === 'function') toggleRoutineStepCheckbox(b.dataset.rt, b.dataset.rtStep, todayStr);
            renderTodayModule();
        }));

        root.querySelectorAll('[data-today-check]').forEach(el => {
            el.addEventListener('click', () => {
                const id = el.dataset.todayCheck;
                if (M) M.mark('task', id);
                const run = () => { const finished = watchAllDone(); toggleFromToday(id); finished(); renderTodayModule(); };
                if (M) M.transition(run); else run();
            });
        });
        root.querySelectorAll('[data-today-focus]').forEach(el => {
            el.addEventListener('click', () => {
                if (typeof quickStartTaskFocus !== 'function') return;
                const prev = selectedDateStr;
                selectedDateStr = todayStr;
                quickStartTaskFocus(el.dataset.todayFocus);
                selectedDateStr = prev;
                renderTodayModule();
            });
        });
        // A proposal (top of the page, gaps of the day): start it for that long
        root.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => {
            if (typeof quickStartTaskFocus !== 'function') return;
            const prev = selectedDateStr;
            selectedDateStr = todayStr;
            try { quickStartTaskFocus(el.dataset.go, { minutes: Number(el.dataset.goMin) || undefined }); } finally { selectedDateStr = prev; }
            moreOpen = false;
            renderTodayModule();
        }));
        root.querySelector('[data-else]')?.addEventListener('click', () => { moreOpen = !moreOpen; renderTodayModule(); });
        root.querySelectorAll('[data-nav]').forEach(el => {
            el.addEventListener('click', (e) => {
                e.preventDefault();
                if (typeof navigateToSection === 'function') navigateToSection(el.dataset.nav, el.dataset.tab || null);
            });
        });
        // Exam "Study": with several tasks for the course (Theory, Practice, Anki) you pick which one,
        // so the session counts for it
        root.querySelectorAll('[data-study]').forEach(el => {
            el.addEventListener('click', () => {
                if (typeof CortexLinks === 'undefined') return;
                const name = el.dataset.study, color = el.dataset.color || '#b08d43';
                const tasks = CortexLinks.courseTasks ? CortexLinks.courseTasks(name) : [];
                const row = el.closest('.today-link');
                const open = row && row.nextElementSibling && row.nextElementSibling.classList.contains('today-link-pick');
                if (open) { row.nextElementSibling.remove(); return; }
                if (tasks.length < 2 || !row) { CortexLinks.startStudyFocus(name, 50, color); return; }
                const pick = document.createElement('div');
                pick.className = 'today-link-pick study-chips';
                pick.innerHTML = tasks.map(t => {
                    const left = window.CortexStudy ? CortexStudy.remainingToday(t, todayStr, null) : 0;
                    return `<button type="button" class="study-chip" data-study-task="${esc(t.id)}" style="--chip-color:${esc(t.color || color)}">${esc(t.title)}<span class="dim">${left > 0 ? `${fmtDur(left)} left today` : 'target reached'}</span></button>`;
                }).join('');
                pick.querySelectorAll('[data-study-task]').forEach(b => b.addEventListener('click', () => {
                    CortexLinks.startStudyFocus(name, 50, color, b.dataset.studyTask);
                    renderTodayModule();
                }));
                row.after(pick);
            });
        });
        root.querySelectorAll('[data-week-prio]').forEach(el => {
            el.addEventListener('click', () => {
                CortexLinks.toggleWeekPriority(CortexLinks.mondayOf(todayStr), parseInt(el.dataset.weekPrio, 10));
                renderTodayModule();
            });
        });
        root.querySelector('[data-gym-done]')?.addEventListener('click', () => {
            if (typeof openGymWorkoutReviewModal === 'function') openGymWorkoutReviewModal(todayStr);
        });
        root.querySelectorAll('[data-now-study]').forEach(el => el.addEventListener('click', () => {
            if (window.CortexStudy) { CortexStudy.startWindow(todayStr, el.dataset.nowStudy); renderTodayModule(); }
        }));
        // Study card + timeline window headers; meal card
        if (window.CortexStudy) CortexStudy.bindTodayCard(root, todayStr);
        if (window.CortexMeals) CortexMeals.bindTodayCard(root, todayStr);
        if (window.CortexReading) CortexReading.bindToday(root);
    }

    // ------------------------------------------------------------------
    // Connections (js/modules/links.js)
    // ------------------------------------------------------------------
    function fmtH(mins) {
        if (mins < 60) return `${mins}m`;
        const h = mins / 60;
        return `${h % 1 ? h.toFixed(1) : h}h`;
    }

    function renderReviewInvite() {
        if (typeof CortexLinks === 'undefined' || !CortexLinks.isReviewDue()) return '';
        return `
            <div class="today-invite">
                <span>The week is over. Your review is ready.</span>
                <button type="button" class="btn btn-primary btn-sm" data-nav="today" data-tab="review">Review week</button>
            </div>`;
    }

    function renderWeekPriorities() {
        if (typeof CortexLinks === 'undefined') return '';
        const plan = CortexLinks.getWeekPlan();
        const items = plan && Array.isArray(plan.items) ? plan.items.filter(i => i && i.text) : [];
        if (!items.length) return '';
        return `
            <div class="today-week">
                <div class="today-week-head">This week</div>
                ${items.map((it, i) => `
                    <button type="button" class="today-week-item ${it.done ? 'is-done' : ''}" data-week-prio="${i}">
                        <span class="today-week-num">${i + 1}</span><span>${esc(it.text)}</span>
                    </button>`).join('')}
            </div>`;
    }

    function renderComingUp() {
        if (typeof CortexLinks === 'undefined') return '';
        const rows = [];

        const on = (k) => typeof isModuleEnabled !== 'function' || isModuleEnabled(k);
        // Gym
        const gym = on('gym') ? CortexLinks.getTodayGym() : null;
        if (gym) {
            rows.push(`
                <div class="today-link ${gym.done ? 'is-done' : ''}">
                    <span class="today-link-kind">Gym</span>
                    <span class="today-link-main">${esc(gym.label)}<span class="dim">${gym.time ? ` · ${esc(gym.time.start)}–${esc(gym.time.end)}` : ''} · ${gym.exercises} exercises</span></span>
                    <span class="today-link-actions">
                        ${gym.done ? '<span class="dim">done ✓</span>' : `
                            <button type="button" class="ghost-btn" data-nav="health" data-tab="gym">Open</button>
                            <button type="button" class="btn btn-sm" data-gym-done>Done</button>`}
                    </span>
                </div>`);
        }

        // Reading: where you stopped last night (js/modules/reading.js)
        if (window.CortexReading) {
            const rd = CortexReading.todayRowHtml();
            if (rd) rows.push(rd);
        }

        // Study (nearest appeals)
        (on('uni') ? CortexLinks.getStudyPlan() : []).slice(0, 3).forEach(p => {
            const pct = p.targetMin ? Math.min(100, Math.round((p.studiedMin / p.targetMin) * 100)) : 0;
            const when = p.daysLeft === 0 ? 'today' : p.daysLeft === 1 ? 'tomorrow' : `in ${p.daysLeft}d`;
            const todayLine = p.daysLeft === 0 ? 'Exam today — good luck'
                : p.todayLeftMin > 0 ? `~${fmtH(p.todayLeftMin)} left today` : 'on track today ✓';
            rows.push(`
                <div class="today-link" style="--link-color:${esc(p.color)}">
                    <span class="today-link-kind">Exam ${esc(when)}</span>
                    <span class="today-link-main">${esc(p.name)}
                        <span class="dim"> · ${fmtH(p.studiedMin)} / ${fmtH(p.targetMin)} studied · ${esc(todayLine)}</span>
                        <span class="today-link-bar"><span style="width:${pct}%"></span></span>
                    </span>
                    <span class="today-link-actions">
                        ${p.daysLeft > 0 ? `<button type="button" class="btn btn-sm" data-study="${esc(p.name)}" data-color="${esc(p.color)}">Study</button>` : ''}
                    </span>
                </div>`);
        });

        // Bills
        (on('money') ? CortexLinks.getUpcomingBills() : []).forEach(b => {
            const days = CortexLinks.daysBetween(todayStr, b.due);
            const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days}d`;
            rows.push(`
                <div class="today-link">
                    <span class="today-link-kind">Bill ${esc(when)}</span>
                    <span class="today-link-main">${esc(b.title)} · €${b.amount.toFixed(2)}<span class="dim"> · auto-deducted</span></span>
                    <span class="today-link-actions"><button type="button" class="ghost-btn" data-nav="money">Money</button></span>
                </div>`);
        });

        if (!rows.length) return '';
        return `
            <div class="today-section-head"><span>Coming up</span></div>
            <div class="today-links">${rows.join('')}</div>`;
    }

    window.renderTodayModule = renderTodayModule;

    // ------------------------------------------------------------------
    // The same cards for the HUD (js/core/workspace.js)
    // ------------------------------------------------------------------
    // The next hours, flat: what is on now, then what comes (sessions, events), with the now line
    function hudTimelineHtml(limit = 7) {
        const cur = nowMinutes();
        const blocks = getTimelineBlocks().filter(b => b.end > cur).slice(0, limit);
        const head = `<div class="today-section-head"><span>Timeline</span><span class="dim">${blocks.length ? `until ${fmtMins(blocks[blocks.length - 1].end)}` : ''}</span></div>`;
        if (!blocks.length) return `${head}<div class="today-empty">Nothing else timed today.</div>`;
        let nowDrawn = false;
        const rows = blocks.map(b => {
            const live = b.start <= cur;
            let line = '';
            if (!nowDrawn && !live) { nowDrawn = true; line = `<div class="today-tl-now"><span>${fmtMins(cur)}</span></div>`; }
            const what = b.kind === 'study' ? `${b.end - b.start}m` : '';
            return `${line}
                <div class="today-tl-row ${live ? 'is-current' : ''}">
                    <span class="today-tl-time">${fmtMins(b.start)}</span>
                    <span class="today-tl-block" style="--block-color:${esc(b.color || '#555555')}">
                        <span class="today-tl-title">${esc(b.title)}${what ? ` <span class="dim">${esc(what)}</span>` : ''}</span>
                        <span class="today-tl-end">${fmtMins(b.end)}</span>
                    </span>
                </div>`;
        }).join('');
        return `${head}<div class="today-timeline hud-timeline">${rows}${nowDrawn ? '' : `<div class="today-tl-now"><span>${fmtMins(cur)}</span></div>`}</div>`;
    }

    // HUD: the next exam, big — days left, how much is studied, what is left for today
    function hudExamHtml() {
        if (typeof isModuleEnabled === 'function' && !isModuleEnabled('uni')) return '';
        const p = (window.CortexLinks ? CortexLinks.getStudyPlan() : []).find(x => x.daysLeft >= 0);
        if (!p) return '';
        const pct = p.targetMin ? Math.min(100, Math.round((p.studiedMin / p.targetMin) * 100)) : 0;
        const big = p.daysLeft === 0 ? 'Today' : p.daysLeft === 1 ? '1 day' : `${p.daysLeft} days`;
        const todayLine = p.daysLeft === 0 ? 'good luck' : p.todayLeftMin > 0 ? `~${fmtH(p.todayLeftMin)} left today` : 'on track today ✓';
        return `
            <div class="hud-exam" style="--link-color:${esc(p.color)}">
                <div class="hud-exam-row"><span class="today-now-label">Next exam</span><span class="hud-exam-days">${esc(big)}</span></div>
                <div class="hud-exam-name">${esc(p.name)}</div>
                <div class="today-link-bar"><span style="width:${pct}%"></span></div>
                <div class="hud-exam-sub dim">${fmtH(p.studiedMin)} / ${fmtH(p.targetMin)} studied · ${esc(todayLine)}</div>
            </div>`;
    }

    function hudCardHtml(key) {
        if (key === 'now') return renderNowCard();
        if (key === 'timeline') return hudTimelineHtml();
        if (key === 'study') return window.CortexStudy ? CortexStudy.renderTodayCard(todayStr) : '';
        if (key === 'meals') return window.CortexMeals ? CortexMeals.renderTodayCard(todayStr) : '';
        if (key === 'routines') return renderRoutines();
        if (key === 'exam') return hudExamHtml();
        if (key === 'tasks') {
            const items = getTodayTasks();
            return `<div class="today-section-head"><span>Today</span><span class="dim">${items.filter(i => i.done).length} / ${items.length}</span></div>
                <div class="today-tasks">${renderTaskRows(items)}</div>`;
        }
        return '';
    }

    window.CortexToday = { cardHtml: hudCardHtml, bindCards, liveTick: (el) => liveTick(el), watchAllDone, arrange, isArranging: () => arranging };

    // Register as a module of the tiling engine (usable as a tile too)
    if (typeof dashboardModules !== 'undefined') {
        dashboardModules.today = {
            name: 'Today',
            id: 'module-today',
            minW: () => 300,
            minH: () => 240,
            render: renderTodayModule
        };
        if (typeof PRIMARY_MODULE_KEYS !== 'undefined' && !PRIMARY_MODULE_KEYS.includes('today')) PRIMARY_MODULE_KEYS.unshift('today');
        // ALL_MODULE_KEYS is computed once at load: without this the tiling engine
        // wouldn't park the Today element before re-rendering and would destroy it.
        if (typeof ALL_MODULE_KEYS !== 'undefined' && !ALL_MODULE_KEYS.includes('today')) ALL_MODULE_KEYS.push('today');
        if (typeof MACRO_SUBMODULES_MAP !== 'undefined') MACRO_SUBMODULES_MAP.today = ['today'];
    }

    // Live refresh: while focus runs, the timer, its bar, the study strip and the task bar move every
    // second, and the whole page is redrawn once a minute; otherwise once a minute
    let lastMinute = -1;
    function liveTick(el) {
        const run = typeof window.getRunningFocusProgress === 'function' ? window.getRunningFocusProgress() : null;
        const t = el.querySelector('.today-now-time');
        if (!t) return false;
        const secs = Math.abs(timeRemaining || 0);
        t.textContent = `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`;
        if (window.CortexFocusView && CortexFocusView.hiddenHome()) return true;   // nothing else may tick
        const bar = el.querySelector('.today-progress > div');
        if (bar && totalPhaseTime > 0) bar.style.width = `${Math.max(0, Math.min(100, (1 - timeRemaining / totalPhaseTime) * 100)).toFixed(1)}%`;
        if (run) {
            el.querySelectorAll('[data-run-fill]').forEach(f => { f.style.width = `${(run.pct * 100).toFixed(1)}%`; });
            el.querySelectorAll('[data-live-bar]').forEach(b => {
                const target = parseFloat(b.dataset.target) || 0;
                const doneMin = (parseFloat(b.dataset.base) || 0) + run.elapsedMin;
                const fill = b.firstElementChild;
                if (fill && target > 0) fill.style.width = `${Math.min(100, (doneMin / target) * 100).toFixed(1)}%`;
                const label = b.closest('.today-task')?.querySelector('[data-live-done]');
                if (label) label.textContent = fmtDur(Math.floor(doneMin));
            });
        }
        return true;
    }
    setInterval(() => {
        const el = document.getElementById('module-today');
        if (!el || !el.isConnected || el.closest('#module-registry')) return;
        if (arranging || document.getElementById('study-editor') || document.getElementById('meal-sheet')) return;
        const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
        const m = new Date().getMinutes();
        // never redraw under what you are typing (the to-do box, the page you reached last night…)
        const ae = document.activeElement;
        const typing = Boolean(ae && (ae.id === 'today-add-input' || (el.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))));
        if (running) {
            const ok = liveTick(el);
            if ((!ok || m !== lastMinute) && !typing) { lastMinute = m; renderTodayModule(); }
        } else if (m !== lastMinute || el.querySelector('.today-now.is-live')) {
            if (typing) return;
            lastMinute = m;
            renderTodayModule();
        }
    }, 1000);
})();
