// --- js/modules/links.js ---
// CONNECTIONS BETWEEN MODULES
//   Exams → study:  next appeals, hours studied per course (from focus sessions),
//                   suggested hours per day to be ready in time.
//   Bills → Today:  recurring bills due in the next 3 days (they are auto-deducted on the day).
//   Gym   → Today:  today's workout split, with open / mark done.
//   Week priorities: the 3 priorities chosen in the weekly review.
//
// Pure read helpers + a couple of actions. Rendered by today.js and review.js.

(function () {
    'use strict';

    // Rough guide: about 12 hours of personal study per CFU (1 CFU ≈ 25h total workload,
    // about half of it is lectures). Used only to suggest a daily pace.
    const STUDY_HOURS_PER_CFU = 12;
    const STUDY_HORIZON_DAYS = 90;
    const BILLS_AHEAD_DAYS = 3;

    const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const parse = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
    const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
    const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };

    // ------------------------------------------------------------------
    // Exams → study
    // ------------------------------------------------------------------
    // Minutes studied for a course: the one count everything uses (Today, University, the commands).
    // Day by day and task by task: the timer or the ticked boxes, whichever is more, as in the rest of
    // the app (CortexStudy.progress); plus the sessions started on the course itself, without a task.
    function isOfCourse(t, courseName, courseId = null) {
        if (!t) return false;
        const key = fold(courseName);
        const id = courseId || (findCourse(courseName) || {}).id;
        return Boolean((id && t.uniExamId === id) || (key && t.category && fold(t.category) === key));
    }
    function studiedMinutesFor(courseName, sinceDate = null, onlyDate = null, courseId = null) {
        const key = fold(courseName);
        if (!key) return 0;
        const inRange = (d) => (onlyDate ? d === onlyDate : !sinceDate || d >= sinceDate);
        const tasks = (typeof templates !== 'undefined' ? templates : []).filter(t => isOfCourse(t, courseName, courseId));
        const timer = {};                       // date → task id → minutes of focus
        let mins = 0;
        (typeof focusLogs !== 'undefined' ? focusLogs : []).forEach(l => {
            const date = l && (l.date || l.dateStr);
            if (!date || !inRange(date)) return;
            const t = l.templateId ? tasks.find(x => x.id === l.templateId)
                : tasks.find(x => x.title && x.title === l.title && (x.category || '') === (l.category || ''));
            if (t) { const day = timer[date] = timer[date] || {}; day[t.id] = (day[t.id] || 0) + Number(l.minutes || 0); return; }
            if (fold(l.title).includes(key) || fold(l.category).includes(key)) mins += Number(l.minutes || 0);
        });
        const ticked = typeof logs !== 'undefined' ? logs : {};
        new Set([...Object.keys(timer), ...Object.keys(ticked)]).forEach(date => {
            if (!inRange(date)) return;
            tasks.forEach(t => {
                const boxes = ((ticked[date] || {})[t.id] || []).filter(Boolean).length;
                // the Anki task of an exam: the minutes of Anki's review log (js/modules/anki.js)
                const anki = window.CortexAnkiView && CortexAnkiView.isAnkiTask(t) ? CortexAnkiView.minutesOn(date, t.uniExamId) : 0;
                mins += Math.max((timer[date] || {})[t.id] || 0, boxes * unitOf(t, date), anki);
            });
        });
        return Math.round(mins);
    }
    function unitOf(t, date) {
        if (t.noTimer && typeof getTaskDurationMinutes === 'function' && !(Array.isArray(t.timeWindows) && t.timeWindows.length)) return 0;
        if (window.CortexStudy && CortexStudy.isTimeTarget(t, date)) return CortexStudy.unitMinutes(t);
        return typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t, date) : Number(t.timerMinutes) || 0;
    }

    function findCourse(name) {
        const key = fold(name).replace(/^\[appello\]\s*/, '');
        const list = (typeof uniData !== 'undefined' && uniData.remainingExams) || [];
        return list.find(c => fold(c.name) === key) || list.find(c => key.includes(fold(c.name)) || fold(c.name).includes(key)) || null;
    }

    function getStudyPlan() {
        const appeals = ((typeof uniData !== 'undefined' && uniData.appeals) || [])
            .filter(a => a && a.date && a.date >= todayStr && daysBetween(todayStr, a.date) <= STUDY_HORIZON_DAYS)
            .sort((a, b) => a.date.localeCompare(b.date));
        const seen = new Set();
        const plan = [];
        appeals.forEach(a => {
            const name = String(a.examName || '').trim();
            if (!name || seen.has(fold(name))) return; // only the nearest appeal per exam
            seen.add(fold(name));
            const course = findCourse(name);
            const cfu = (course && course.cfu) || 6;
            const targetMin = cfu * STUDY_HOURS_PER_CFU * 60;
            const studiedMin = studiedMinutesFor(name);
            const todayMin = studiedMinutesFor(name, null, todayStr);
            const daysLeft = Math.max(0, daysBetween(todayStr, a.date));
            const remainingMin = Math.max(0, targetMin - studiedMin);
            const perDayMin = daysLeft > 0 ? Math.ceil(remainingMin / daysLeft / 15) * 15 : remainingMin;
            plan.push({
                name, date: a.date, time: a.time, daysLeft, cfu,
                color: (course && course.color) || '#b08d43',
                targetMin, studiedMin, todayMin, remainingMin, perDayMin,
                todayLeftMin: Math.max(0, perDayMin - todayMin)
            });
        });
        return plan;
    }

    // The tasks of a course you can study today (the Theory / Practice / Anki of its exam plan), theory first
    function courseTasks(courseName) {
        const course = findCourse(courseName);
        const key = fold(courseName);
        const S = window.CortexStudy;
        return (typeof templates !== 'undefined' ? templates : [])
            .filter(t => t && ((course && t.uniExamId === course.id) || (key && fold(t.category) === key))
                && (!S || S.isTimeTarget(t, todayStr))
                && (typeof getTaskDurationMinutes !== 'function' || getTaskDurationMinutes(t, todayStr) > 0))
            .sort((a, b) => (S ? S.LOADS[S.loadOf(a)].rank - S.LOADS[S.loadOf(b)].rank : 0));
    }

    // Study for an exam. When the course has tasks, the session runs on one of them, so Today,
    // Plan and the study windows count it; otherwise it is a session named after the course.
    function startStudyFocus(courseName, minutes = 50, color = '#b08d43', templateId = null) {
        if (typeof focusPlaylist === 'undefined' || typeof startCurrentPlaylistPhase !== 'function') return false;
        const tasks = courseTasks(courseName);
        const t = templateId ? tasks.find(x => x.id === templateId) : (tasks.length === 1 ? tasks[0] : null);
        if (t && typeof quickStartTaskFocus === 'function') {
            const left = window.CortexStudy ? CortexStudy.remainingToday(t, todayStr, null) : 0;
            const mins = left >= 15 && left < minutes ? left : minutes;
            const prev = selectedDateStr;
            selectedDateStr = todayStr;
            try { return quickStartTaskFocus(t.id, { minutes: mins }); } finally { selectedDateStr = prev; }
        }
        if (typeof closeRunningSession === 'function') closeRunningSession();
        focusPlaylist = [
            { type: 'task', id: null, category: 'Study', title: courseName, duration: minutes, color, isPartial: false },
            { type: 'break', duration: 10 }
        ];
        currentPlaylistIndex = 0;
        if (typeof isFullscreenFocusOpen !== 'undefined') isFullscreenFocusOpen = false;
        startCurrentPlaylistPhase();
        if (typeof showToast === 'function') showToast(`[STUDY] ${minutes}m on ${courseName}`);
        if (typeof renderTodayModule === 'function') renderTodayModule();
        return true;
    }

    // ------------------------------------------------------------------
    // Bills → Today
    // ------------------------------------------------------------------
    function nextDueDate(rec) {
        const day = parseInt(rec.dayOfMonth, 10);
        if (!day) return null;
        const t = parse(todayStr);
        for (let k = 0; k < 2; k++) {
            const y = t.getFullYear(), m = t.getMonth() + k;
            const last = new Date(y, m + 1, 0).getDate();
            const cand = fmt(new Date(y, m, Math.min(day, last)));
            const paid = rec.lastProcessed && rec.lastProcessed >= cand;
            if (cand >= todayStr && !paid) return cand;
        }
        return null;
    }

    function getUpcomingBills(daysAhead = BILLS_AHEAD_DAYS) {
        const limit = addDays(todayStr, daysAhead);
        return ((typeof mRecurring !== 'undefined' && mRecurring) || [])
            .filter(r => r && (!r.endDate || r.endDate >= todayStr) && (!r.startDate || r.startDate <= limit))
            .map(r => ({ title: r.title, amount: Number(r.amount || 0), due: nextDueDate(r) }))
            .filter(b => b.due && b.due <= limit)
            // plus the subscriptions Money spotted in your bank movements (js/modules/money.js)
            .concat(typeof moneySpottedSubscriptions === 'function' ? moneySpottedSubscriptions(limit) : [])
            .filter((b, i, all) => all.findIndex(x => x.title.toLowerCase() === b.title.toLowerCase()) === i)
            .sort((a, b) => a.due.localeCompare(b.due));
    }

    // ------------------------------------------------------------------
    // Gym → Today
    // ------------------------------------------------------------------
    function getTodayGym() {
        if (typeof gymInfoOn !== 'function') return null;
        const g = gymInfoOn(todayStr);
        if (!g) return null;
        const day = g.split;
        const info = getSplitDayMusclesInfo(day);
        const exercises = (typeof gymPlan !== 'undefined' && Array.isArray(gymPlan[day])) ? gymPlan[day].length : 0;
        const time = typeof gymTimeOn === 'function' ? gymTimeOn(todayStr) : null;
        return { day, label: `${info.letter} · ${info.name}`, acronym: info.acronym, exercises, done: g.status === 'done', time };
    }

    // ------------------------------------------------------------------
    // Weekly priorities (stored in dailyPriorities, which is already synced)
    // ------------------------------------------------------------------
    function mondayOf(dateStr) {
        const d = parse(dateStr);
        const offset = (d.getDay() + 6) % 7; // Monday = 0
        d.setDate(d.getDate() - offset);
        return fmt(d);
    }
    const weekKey = (monday) => `week:${monday}`;

    function getWeekPlan(monday = mondayOf(todayStr)) {
        const v = (typeof dailyPriorities !== 'undefined' && dailyPriorities[weekKey(monday)]) || null;
        return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    }
    function saveWeekPlan(monday, plan) {
        if (typeof dailyPriorities === 'undefined') return;
        dailyPriorities[weekKey(monday)] = plan;
        if (typeof saveData === 'function') saveData();
    }
    function toggleWeekPriority(monday, idx) {
        const plan = getWeekPlan(monday);
        if (!plan || !Array.isArray(plan.items) || !plan.items[idx]) return;
        plan.items[idx].done = !plan.items[idx].done;
        saveWeekPlan(monday, plan);
    }

    // Has the review for the week ending this Sunday been done?
    function isReviewDue() {
        const now = typeof getNow === 'function' ? getNow() : new Date();
        if (now.getDay() !== 0 || now.getHours() < 18) return false;
        const nextMonday = addDays(mondayOf(todayStr), 7);
        const plan = getWeekPlan(nextMonday);
        return !(plan && plan.reviewedAt);
    }

    window.CortexLinks = {
        getStudyPlan, startStudyFocus, courseTasks, studiedMinutesFor, isOfCourse,
        getUpcomingBills, getTodayGym,
        mondayOf, addDays, daysBetween, getWeekPlan, saveWeekPlan, toggleWeekPriority, isReviewDue,
        STUDY_HOURS_PER_CFU
    };
})();
