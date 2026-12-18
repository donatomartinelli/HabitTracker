// --- js/modules/today.js ---
// TODAY: the home screen of Cortex.
//   At the top → what to do now: the time you have before the next thing and what fits in it
//                (js/modules/next.js), or the running timer; beside it three facts (the closest exam,
//                the focus of today, what is done); under them the whole day as one strip.
//   Below      → a board of cards: tasks, the day hour by hour, study windows, coming up, meals… and
//                any view of another section you add.
// Which cards, where and how wide is yours: pull one by its title, or "Arrange" (js/core/arrange.js).
// On narrow screens they stack in the same order.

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
                const run = typeof window.getRunningFocusProgress === 'function' ? window.getRunningFocusProgress() : null;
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

    // A button that is only a drawing: its name is in the label and shows when you stay on it
    const iconBtn = (icon, label, onclick, cls = '') => `<button type="button" class="btn btn-sm is-icon ${cls}" onclick="${onclick}" aria-label="${label}" title="${label}">${cxIcon(icon)}</button>`;

    function renderNowCard() {
        const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
        if (running) {
            const phase = focusPlaylist[currentPlaylistIndex];
            // fills up as the session goes, like the study strip and the task bars
            const pct = totalPhaseTime > 0 ? Math.max(0, Math.min(100, (1 - timeRemaining / totalPhaseTime) * 100)) : 0;
            const title = phase.type === 'task' ? phase.title : 'Break';
            // past its planned end a session goes on, and what you do keeps counting (js/modules/focus.js)
            const over = isOverstudy(), goOn = focusNextLabel();
            const nextPhase = focusPlaylist[currentPlaylistIndex + 1];
            const info = typeof getFocusSessionInfo === 'function' ? getFocusSessionInfo() : null;
            const fromTxt = info && !info.here && info.from ? ` · from your ${esc(info.from)}` : '';
            const queue = focusPlaylist.length > 1
                ? `<div class="today-now-queue dim">${currentPlaylistIndex + 1} of ${focusPlaylist.length}${nextPhase ? ` · next: ${nextPhase.type === 'break' ? `break ${nextPhase.duration}m` : esc(nextPhase.title)}` : ''}</div>`
                : '';
            return `
                <div class="today-now is-live ${over ? 'is-over' : ''} ${phase.type === 'break' ? 'is-break' : ''} ${isPomodoroPaused ? 'is-paused' : ''}">
                    <div class="today-now-row">
                        <span class="today-now-label">${isPomodoroPaused ? 'Paused' : (over ? `Overstudy, ${phase.credited} min counted` : phase.type === 'break' ? 'Break' : 'Focus')}${fromTxt}</span>
                        <span class="today-now-time">${focusClock()}</span>
                    </div>
                    <div class="today-now-title">${esc(title)}${phase.phaseLabel ? ` <span class="dim">· ${esc(phase.phaseLabel)}</span>` : ''}</div>
                    ${phase.phaseHint ? `<div class="today-now-hint dim">${esc(phase.phaseHint)}</div>` : ''}
                    <div class="today-progress"><div style="width:${pct.toFixed(1)}%"></div></div>
                    ${queue}
                    <div class="today-now-actions">
                        ${iconBtn(isPomodoroPaused ? 'play' : 'pause', isPomodoroPaused ? 'Resume' : 'Pause', 'togglePomodoroPause(); renderTodayModule();', over ? '' : 'btn-primary')}
                        ${over ? `<button type="button" class="btn btn-sm btn-primary" onclick="skipPomodoroPhase(); renderTodayModule();">${cxIcon(goOn === 'Finish' ? 'check' : 'next', 16)}${goOn}</button>`
                            : iconBtn('next', goOn, 'skipPomodoroPhase(); renderTodayModule();')}
                        ${iconBtn('full', 'Full screen', 'openFullscreenFocusOverlay()')}
                        ${goOn === 'Finish' ? '' : iconBtn('stop', 'Stop focus', 'stopPomodoro(); renderTodayModule();', 'btn-danger')}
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
    const startBtn = (o, cls, label, name = '') => `<button type="button" class="${cls}" data-go="${esc(o.id)}" data-go-min="${o.minutes}" style="--c:${esc(o.color || '#888888')}" ${name ? `aria-label="${esc(name)}"` : ''}>${label}</button>`;

    // Three things worth a glance, each one opens its page: the closest exam, the focus of today, what is done
    function renderFacts() {
        const on = (k) => typeof isModuleEnabled !== 'function' || isModuleEnabled(k);
        const st = getStats(), items = getTodayTasks();
        const exam = window.CortexLinks && on('uni') ? CortexLinks.getStudyPlan().find(p => p.daysLeft >= 0) : null;
        const run = typeof window.getRunningFocusProgress === 'function' ? window.getRunningFocusProgress() : null;
        const focus = Math.floor(st.focusMin + (run && run.type === 'task' ? run.elapsedMin : 0));
        const fact = (value, label, nav, tab, name) => `<button type="button" class="td-fact" data-nav="${nav}" ${tab ? `data-tab="${tab}"` : ''} aria-label="${esc(name)}"><strong>${value}</strong><span>${esc(label)}</span></button>`;
        const out = [];
        if (exam) out.push(fact(exam.daysLeft === 0 ? 'Today' : `${exam.daysLeft}<small>d</small>`, exam.name, 'study', 'uni', `${exam.name}, exam ${exam.daysLeft === 0 ? 'today' : `in ${exam.daysLeft} days`}`));
        else out.push(fact(`${st.streak}<small>d</small>`, 'streak', 'today', 'review', `Streak, ${st.streak} days`));
        out.push(fact(focus < 60 ? `${focus}<small>m</small>` : `${Math.floor(focus / 60)}<small>h</small>${focus % 60 ? ` ${pad(focus % 60)}` : ''}`, 'focus today', 'today', 'review', `${fmtDur(focus)} of focus today`));
        if (items.length) out.push(fact(`${items.filter(i => i.done).length}<small>/${items.length}</small>`, 'done', 'today', 'tasks', `${items.filter(i => i.done).length} of ${items.length} tasks done`));
        return `<div class="td-facts">${out.join('')}</div>`;
    }

    function renderHero() {
        const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
        const now = nowMinutes();
        const strip = getPref('todayStrip') ? renderStrip(now) : '';
        if (running) {
            return `<section class="td-hero is-running" aria-label="Running now"><div class="td-lead"><div class="td-now">${renderNowCard()}</div>${renderFacts()}</div>${strip}</section>`;
        }
        const s = situation();
        const best = s.options[0], rest = s.options.slice(1);
        const window_ = s.current && s.current.kind === 'study' ? s.current : (s.next && s.next.kind === 'study' && s.left <= 15 ? s.next : null);
        const timer = '<button type="button" class="btn td-alt is-icon" onclick="openTimerModal()" aria-label="Another timer" title="Another timer">' + cxIcon('timer') + '</button>';
        let actions = '';
        if (window_ && window_.windowId) {
            actions = `<button type="button" class="btn btn-primary td-go" data-now-study="${esc(window_.windowId)}">${cxIcon('play', 16)}Start studying</button>${timer}`;
        } else if (best) {
            actions = `${startBtn(best, 'btn btn-primary td-go', `${cxIcon('play', 16)}<span>${esc(CortexNext.nameOf(best))}</span><em>${CortexNext.short(best.minutes)}</em>`, `Start ${CortexNext.nameOf(best)}, ${CortexNext.short(best.minutes)}`)}
                <button type="button" class="btn td-alt is-icon" data-else aria-expanded="${moreOpen}" aria-label="Something else" title="Something else">${cxIcon('shuffle')}</button>`;
        } else {
            actions = `<button type="button" class="btn td-alt" onclick="openTimerModal()">${cxIcon('timer', 16)}Timer</button>`;
        }
        const others = best && moreOpen ? `
            <div class="td-else">
                ${rest.map(o => startBtn(o, 'td-chip', `<i></i>${esc(CortexNext.nameOf(o))}<span>${CortexNext.short(o.minutes)}</span>`)).join('')}
                <button type="button" class="td-chip" onclick="openTimerModal()">${cxIcon('timer', 14)}Own timer</button>
                <button type="button" class="td-chip" data-nav="plan">${cxIcon('plan', 14)}Plan</button>
            </div>` : '';
        // when something fits the button already says it: the sentence under the title is for the rest
        return `
            <section class="td-hero" data-kind="${s.kind}" aria-label="What to do now">
                <div class="td-lead">
                    <div class="td-now">
                        <h2 class="td-title">${esc(s.title)}</h2>
                        ${s.line && !best ? `<p class="td-line">${esc(s.line)}</p>` : ''}
                        <div class="td-actions">${actions}</div>
                        ${others}
                    </div>
                    ${renderFacts()}
                </div>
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
                        ${here ? '' : `<button type="button" class="td-chip is-quiet is-icon" data-nav="plan" aria-label="Plan it" title="Plan it">${cxIcon('add', 16)}</button>`}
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
            if (g.start === cur && !nowDrawn) { rows.push(nowLine()); nowDrawn = true; } else maybeNow(g.start);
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

    // (the focus of today and what is done are already at the top of the page)
    function renderStats(st, withFocus) {
        const focusH = (st.focusMin / 60).toFixed(st.focusMin % 60 ? 1 : 0);
        const cells = [`<div class="today-stat"><span class="dim">Streak</span><strong>${st.streak}d</strong></div>`];
        if (withFocus) cells.push(`<div class="today-stat"><span class="dim">Focus</span><strong>${focusH}h</strong></div>`);
        if (st.kcal !== null) cells.push(`<div class="today-stat" data-nav="food" data-tab="diet"><span class="dim">Eaten</span><strong>${Math.round(st.kcal)}<small> kcal</small></strong></div>`);
        if (typeof isModuleEnabled !== 'function' || isModuleEnabled('money')) {
            const money = st.spendable === null ? '—' : `€${Number(st.spendable).toFixed(0)}`;
            cells.push(`<div class="today-stat" data-nav="money"><span class="dim">Free</span><strong class="${st.spendable !== null && st.spendable < 0 ? 'neg' : ''}">${money}</strong></div>`);
        }
        return `<div class="today-stats">${cells.join('')}</div>`;
    }

    // ------------------------------------------------------------------
    // The page: what to do now at the top, then a board of cards (js/core/cards.js says where each one
    // goes, js/core/arrange.js moves them). Every card keeps its element from one drawing to the next:
    // only the ones whose words changed are written again, so a view you added from another section
    // (a card 'mod:<view>') keeps what you are doing in it.
    // ------------------------------------------------------------------
    const phoneNow = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const cardList = () => (typeof getPref === 'function' ? getPref('todayCards') : []);
    const arranging = () => Boolean(window.CortexArrange && CortexArrange.on('today'));
    const isLive = (root) => Boolean(root && root.isConnected && !root.closest('#module-registry'));
    const viewOf = (key) => (key.startsWith('mod:') && dashboardModules[key.slice(4)] ? key.slice(4) : null);
    const nameOf = (key) => (window.CortexArrange ? CortexArrange.nameOf(key) : key);
    let trial = null;           // the cards as they would be, while you are moving one
    let inHand = null;          // … and that one, which follows the pointer by itself
    let placed = null;          // where everything is now: { rects, height, W, single, col, gap }
    let boardEye = null;

    // New words in a part of the page, and its buttons wired again. Unchanged words: nothing is touched
    function write(el, html) {
        if (el._html === html) return false;
        el.innerHTML = html;
        el._html = html;
        bindCards(el);
        return true;
    }

    function skeleton(root) {
        let td = root.querySelector(':scope > .td');
        if (td && td.querySelector(':scope > .td-board')) return td;
        root.innerHTML = `
            <div class="td">
                <div class="td-top"></div>
                <div class="td-board"></div>
                <div class="today-empty td-none" hidden>Every card is hidden. Press Arrange to choose what Overview shows.</div>
                <button type="button" class="ghost-btn td-hint" ${CortexArrange.allowed() ? '' : 'hidden'}>${cxIcon('arrange', 16)}Arrange</button>
            </div>`;
        td = root.querySelector('.td');
        placed = null;
        td.querySelector('.td-hint').addEventListener('click', () => CortexArrange.start());
        if (boardEye) boardEye.disconnect();
        if (typeof ResizeObserver !== 'undefined') {
            boardEye = new ResizeObserver(() => layoutBoard());
            boardEye.observe(td.querySelector('.td-board'));
        }
        return td;
    }

    // A view of another section goes home before its card does
    function sendHome(el) {
        const reg = document.getElementById('module-registry');
        const mod = el && el.querySelector('.td-view > .module-container');
        if (mod && reg) reg.appendChild(mod);
    }
    function mountView(el, view) {
        const body = el.querySelector('.td-card-body');
        const info = dashboardModules[view], mod = document.getElementById(info.id);
        if (!mod) return;
        // the view says its own name: the card says which section it comes from
        const from = typeof findSectionForModule === 'function' ? findSectionForModule(view) : null;
        write(body, `<div class="today-section-head td-from"><span>${esc(from && from.secKey !== 'today' ? NAV_SECTIONS[from.secKey].label : nameOf('mod:' + view))}</span><button type="button" class="ghost-btn" data-open-view="${esc(view)}" aria-label="Open ${esc(nameOf('mod:' + view))}" title="Open">${cxIcon('open', 16)}</button></div><div class="td-view"></div>`);
        const host = body.querySelector('.td-view');
        if (mod.parentElement !== host) host.appendChild(mod);
        if (typeof activeSlots !== 'undefined' && !activeSlots.includes(view)) activeSlots.push(view);
        try { info.render(); } catch (e) { console.error(`[CORTEX] Error rendering "${view}":`, e); }
    }

    function renderTodayModule() {
        renders++;
        // the HUD shows the same cards: keep it in step
        if (typeof isHudMode !== 'undefined' && isHudMode && typeof window.renderHudPod === 'function') window.renderHudPod({ force: true });
        const root = document.getElementById('module-today');
        if (!root) return;
        // Drawing a study window: day view + panel instead of the cards (js/modules/study-draft.js)
        if (window.CortexStudyDraft && CortexStudyDraft.isActive('today')) {
            root.querySelectorAll('.td-board > .today-card').forEach(sendHome);
            CortexStudyDraft.renderToday(root);
            return;
        }
        const motionSnap = M ? M.snapshot(root) : null;

        // Today always shows today, whatever date other modules are browsing
        const items = getTodayTasks();
        const st = getStats();
        const doneCount = items.filter(i => i.done).length;
        const isAllDone = items.length > 0 && doneCount === items.length;
        const celebrating = isAllDone && M && M.isJust('alldone', todayStr);

        const openRoutines = new Set([...root.querySelectorAll('.today-routine[open] summary span:first-child')].map(e => e.textContent));
        const earlier = root.querySelector('.td-earlier');
        if (earlier) earlierOpen = earlier.open;
        const keepInput = root.querySelector('#today-add-input');
        const draft = keepInput ? keepInput.value : '';
        const hadFocus = keepInput && document.activeElement === keepInput;

        const heroOn = cardList().some(c => c.key === 'now' && c.on);
        const cardHtml = {
            week: () => renderWeekPriorities(),
            study: () => (window.CortexStudy ? CortexStudy.renderTodayCard(todayStr) : ''),
            coming: () => renderComingUp(),
            tasks: () => `
                <div class="today-section-head">
                    <span>${isAllDone ? '<span class="today-alldone">All done</span>' : 'Left today'}</span>
                    ${heroOn ? '' : `<span class="dim">${doneCount} of ${items.length}</span>`}
                </div>
                <div class="today-tasks">${renderTaskRows(items)}</div>
                <input type="text" id="today-add-input" class="today-add" placeholder="Add a to-do" autocomplete="off">`,
            meals: () => (window.CortexMeals ? CortexMeals.renderTodayCard(todayStr) : ''),
            routines: () => renderRoutines(),
            stats: () => renderStats(st, !heroOn),
            timeline: () => `
                <div class="today-section-head">
                    <span>The day</span>
                    <button type="button" class="ghost-btn" data-nav="plan" aria-label="Plan the day" title="Plan the day">${cxIcon('plan', 16)}</button>
                </div>
                <div class="today-timeline">${renderTimeline()}</div>`
        };

        const td = skeleton(root), board = td.querySelector(':scope > .td-board');
        const edit = arranging(), live = isLive(root);
        write(td.querySelector(':scope > .td-top'), `${heroOn ? renderHero() : ''}${renderReviewInvite()}`);

        const keep = [];
        cardList().filter(c => c.on && c.key !== 'now').forEach(c => {
            const view = viewOf(c.key);
            if (c.key.startsWith('mod:') ? !view || !live || !isViewOn(view) : !cardHtml[c.key]) return;
            let html = view ? null : cardHtml[c.key]();
            if (!view && !html) {
                if (!edit) return;
                html = `<div class="today-section-head"><span>${esc(nameOf(c.key))}</span></div><div class="today-empty">Nothing to show today.</div>`;
            }
            let el = board.querySelector(`:scope > [data-card="${c.key}"]`);
            if (!el) {
                el = document.createElement('div');
                el.className = 'today-card';
                el.dataset.card = c.key;
                el.innerHTML = '<div class="td-card-body"></div>';
                board.appendChild(el);
                if (boardEye) boardEye.observe(el);
            }
            if (view) mountView(el, view); else write(el.firstElementChild, html);
            keep.push(el);
        });
        [...board.children].forEach(el => {
            if (!el.dataset.card || keep.includes(el)) return;
            sendHome(el);
            if (boardEye) boardEye.unobserve(el);
            el.remove();
        });
        // the order in the page is the one you see (it is what Tab follows)
        keep.forEach((el, i) => { if (board.children[i] !== el) board.insertBefore(el, board.children[i] || null); });
        board.querySelector('[data-card="tasks"]')?.classList.toggle('is-alldone', Boolean(celebrating));
        td.querySelector(':scope > .td-none').hidden = heroOn || keep.length > 0;
        td.classList.toggle('is-arranging', edit);

        root.querySelectorAll('.today-routine').forEach(d => {
            if (openRoutines.has(d.querySelector('summary span')?.textContent)) d.open = true;
        });
        const input = root.querySelector('#today-add-input');
        if (input && input !== keepInput) {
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

        layoutBoard();
        if (edit) CortexArrange.dress();
        if (M) M.replay(root, motionSnap);
    }
    const isViewOn = (view) => {
        const hit = typeof findSectionForModule === 'function' ? findSectionForModule(view) : null;
        return !hit || typeof isModuleEnabled !== 'function' || isModuleEnabled(hit.tabKey);
    };

    // Widths first, then how tall each card came out, then its place
    function layoutBoard(list = trial || cardList()) {
        const root = document.getElementById('module-today');
        const board = root && root.querySelector(':scope > .td > .td-board');
        if (!board || !board.clientWidth || !isLive(root)) return null;
        const W = board.clientWidth, gap = parseFloat(getComputedStyle(board).getPropertyValue('--gap')) || 12;
        const single = phoneNow() || W < 760, folded = single && arranging();
        const col = (W + gap) / CortexCards.COLS;
        const els = {};
        [...board.children].forEach(el => { if (el.dataset.card) els[el.dataset.card] = el; });
        const shown = list.filter(c => els[c.key]);
        shown.forEach(c => {
            const el = els[c.key];
            const w = single ? W : Math.round(c.w * col - gap);
            if (el._w !== w) { el.style.width = `${w}px`; el._w = w; }
            // on the phone, while you arrange, the cards fold: you see all of them at once
            const h = folded ? '' : c.h ? `${c.h}px` : '';
            if (el.style.height !== h) el.style.height = h;
            el.classList.toggle('is-fixed', Boolean(h));
        });
        const heights = {};
        shown.forEach(c => { heights[c.key] = els[c.key].offsetHeight; });
        const p = CortexCards.pack(shown, c => heights[c.key], { gap, single });
        // cards slide to a new place; not the first time, and not while the window is being resized
        board.classList.toggle('is-smooth', Boolean(placed && placed.W === W));
        shown.forEach(c => {
            const el = els[c.key], r = p.rects[c.key];
            r.px = single ? 0 : Math.round(c.x * col); r.pw = el._w;
            if (c.key === inHand) return;
            const at = `translate(${r.px}px, ${Math.round(r.y)}px)`;
            if (el.style.transform !== at) el.style.transform = at;
        });
        board.style.height = `${Math.ceil(p.height)}px`;
        placed = { rects: p.rects, heights, height: p.height, W, single, col, gap, els, list: shown };
        return placed;
    }

    // What the cards do (Today and the HUD draw the same cards, so they share this)
    function bindCards(root) {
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
        root.querySelectorAll('[data-open-view]').forEach(b => b.addEventListener('click', () => {
            const hit = findSectionForModule(b.dataset.openView);
            if (hit) navigateToSection(hit.secKey, hit.tabKey);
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
        if (window.CortexAnkiView) CortexAnkiView.bindToday(root);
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
        const kind = (icon, what, when = '') => `<span class="today-link-kind" title="${esc(what)}">${cxIcon(icon)}<span class="sr-only">${esc(what)} </span>${esc(when)}</span>`;
        const on = (k) => typeof isModuleEnabled !== 'function' || isModuleEnabled(k);
        // Gym
        const gym = on('gym') ? CortexLinks.getTodayGym() : null;
        if (gym) {
            rows.push(`
                <div class="today-link ${gym.done ? 'is-done' : ''}">
                    ${kind('gym', 'Gym', gym.time ? gym.time.start : '')}
                    <span class="today-link-main">${esc(gym.label)}<span class="dim"> · ${gym.exercises} exercises</span></span>
                    <span class="today-link-actions">
                        ${gym.done ? `<span class="dim" aria-label="done">${cxIcon('check')}</span>` : `
                            <button type="button" class="ghost-btn" data-nav="gym" data-tab="gym" aria-label="Open the workout" title="Open the workout">${cxIcon('open', 16)}</button>
                            <button type="button" class="btn btn-sm" data-gym-done aria-label="Workout done" title="Done">${cxIcon('check', 16)}</button>`}
                    </span>
                </div>`);
        }

        // Reading: where you stopped last night (js/modules/reading.js)
        if (window.CortexReading) {
            const rd = CortexReading.todayRowHtml();
            if (rd) rows.push(rd);
        }
        // Anki: what is due, the next exam's ground covered (js/modules/anki.js)
        if (window.CortexAnkiView && on('anki')) {
            const ak = CortexAnkiView.todayRowHtml();
            if (ak) rows.push(ak);
        }

        // Study (nearest appeals)
        (on('uni') ? CortexLinks.getStudyPlan() : []).slice(0, 3).forEach(p => {
            const pct = p.targetMin ? Math.min(100, Math.round((p.studiedMin / p.targetMin) * 100)) : 0;
            const when = p.daysLeft === 0 ? 'today' : `${p.daysLeft}d`;
            const todayLine = p.daysLeft === 0 ? 'Exam today — good luck'
                : p.todayLeftMin > 0 ? `${fmtH(p.todayLeftMin)} to go today` : 'on track ✓';
            rows.push(`
                <div class="today-link" style="--link-color:${esc(p.color)}">
                    ${kind('exam', 'Exam', when)}
                    <span class="today-link-main">${esc(p.name)}
                        <span class="dim"> · ${fmtH(p.studiedMin)} of ${fmtH(p.targetMin)} · ${esc(todayLine)}</span>
                        <span class="today-link-bar"><span style="width:${pct}%"></span></span>
                    </span>
                    <span class="today-link-actions">
                        ${p.daysLeft > 0 ? `<button type="button" class="btn btn-sm" data-study="${esc(p.name)}" data-color="${esc(p.color)}" aria-label="Study ${esc(p.name)}" title="Study">${cxIcon('play', 16)}</button>` : ''}
                    </span>
                </div>`);
        });

        // Bills
        (on('money') ? CortexLinks.getUpcomingBills() : []).forEach(b => {
            const days = CortexLinks.daysBetween(todayStr, b.due);
            const when = days === 0 ? 'today' : `${days}d`;
            rows.push(`
                <div class="today-link">
                    ${kind('bank', 'Bill', when)}
                    <span class="today-link-main">${esc(b.title)} · €${b.amount.toFixed(2)}</span>
                    <span class="today-link-actions"><button type="button" class="ghost-btn" data-nav="money" aria-label="Open Money" title="Open Money">${cxIcon('open', 16)}</button></span>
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

    // What comes with a time: today from now (what is on, events, timed tasks, study windows), then the
    // events of the next two weeks, a line for each day. The "Coming up" widget (js/core/widgets.js).
    const dayName = (date, days) => (days === 1 ? 'Tomorrow' : parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
    function upcomingHtml(limit = 14) {
        const cur = nowMinutes(), base = parseLocalDate(todayStr);
        const rows = getTimelineBlocks().filter(b => b.end > cur).map(b => ({ days: 0, start: b.start, end: b.end, title: b.title, color: b.color, live: b.start <= cur }));
        (typeof specificEvents !== 'undefined' ? specificEvents : []).forEach(e => {
            if (!e || typeof e.date !== 'string' || e.date <= todayStr) return;
            const days = Math.round((parseLocalDate(e.date) - base) / 86400000);
            if (days >= 1 && days <= 14) rows.push({ days, date: e.date, start: toMins(e.start), end: toMins(e.end), title: e.title, color: e.color });
        });
        rows.sort((a, b) => a.days - b.days || (a.start ?? -1) - (b.start ?? -1));
        if (!rows.length) return '<div class="today-empty">Nothing with a time in the next days.</div>';
        let day = 0;
        const html = rows.slice(0, limit).map(r => {
            const head = r.days !== day ? `<div class="wg-ev-day">${esc(dayName(r.date, r.days))}</div>` : '';
            day = r.days;
            const when = r.live ? 'now' : r.start === null ? 'all day' : fmtMins(r.start);
            const until = r.live && r.end !== null ? ` <span class="dim">until ${fmtMins(r.end)}</span>` : '';
            return `${head}<button type="button" class="wg-ev ${r.live ? 'is-live' : ''}" data-nav="plan" style="--c:${esc(r.color || '#888888')}"><span class="wg-ev-time">${when}</span><span class="wg-ev-title">${esc(r.title)}${until}</span></button>`;
        }).join('');
        return `<div class="wg-evs">${html}</div>`;
    }

    function hudCardHtml(key) {
        if (key === 'now') return renderNowCard();
        // the closest exam, the focus of today, what is done: the three numbers at the top of Today
        if (key === 'facts') return renderFacts();
        if (key === 'events') return upcomingHtml();
        if (key === 'timeline') return hudTimelineHtml();
        if (key === 'study') return window.CortexStudy ? CortexStudy.renderTodayCard(todayStr) : '';
        if (key === 'meals') return window.CortexMeals ? CortexMeals.renderTodayCard(todayStr) : '';
        if (key === 'routines') return renderRoutines();
        if (key === 'exam') return hudExamHtml();
        if (key === 'anki') return window.CortexAnkiView ? CortexAnkiView.cardHtml() : '';
        if (key === 'tasks') {
            const items = getTodayTasks();
            return `<div class="today-section-head"><span>Today</span><span class="dim">${items.filter(i => i.done).length} / ${items.length}</span></div>
                <div class="today-tasks">${renderTaskRows(items)}</div>`;
        }
        return '';
    }

    window.CortexToday = { cardHtml: hudCardHtml, bindCards, liveTick: (el) => liveTick(el), watchAllDone,
        // how much of today is done (the capsule of a widget, js/core/widgets.js)
        counts: () => { const items = getTodayTasks(); return { done: items.filter(i => i.done).length, total: items.length }; },
        // for js/core/arrange.js: the board as it is, as it would be, and the new one to keep
        board: {
            root: () => document.getElementById('module-today'),
            at: () => placed,
            list: () => cardList().map(c => Object.assign({}, c)),
            show: (list, key = null) => { trial = list; inHand = list ? key : null; return layoutBoard(); },
            save: (list) => { trial = inHand = null; setPref('todayCards', list, { rerender: false }); renderTodayModule(); }
        } };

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
        t.textContent = focusClock();
        // the planned time just ended: the card changes its words and its buttons
        if (isOverstudy() !== Boolean(el.querySelector('.today-now.is-over'))) return false;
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
        if (arranging() || document.getElementById('study-editor') || document.getElementById('meal-sheet')) return;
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
