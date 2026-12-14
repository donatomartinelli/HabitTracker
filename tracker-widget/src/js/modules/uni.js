// --- js/modules/uni.js ---
// UNIVERSITY: what it keeps and what changes it: courses left and passed, exam dates, lectures, fees,
// and the plan to prepare an exam. How it looks on screen: js/modules/uni-view.js.

function ensureTasseUniCategory() {
    if (typeof mCategories !== 'undefined' && !mCategories.includes('Tasse Uni')) {
        mCategories.push('Tasse Uni');
        if (typeof saveMoneyData === 'function') saveMoneyData();
    }
}

function getYesterdayDateStr() {
    const d = new Date(todayObj);
    d.setDate(d.getDate() - 1);
    return formatDate(d);
}

// ============================================================================
// 1. CALCOLO STATISTICHE CARRIERA (180 CFU, 18-30L CON 30L = 30, BASE /110)
// ============================================================================

function calculateUniStats() {
    const passed = uniData.passedExams || [];
    const targetCfu = uniData.targetCfu || 180;

    let totalCfu = 0;
    let sumGrades = 0;
    let sumWeightedGrades = 0;
    let laudeCount = 0;

    passed.forEach(ex => {
        const cfu = parseFloat(ex.cfu) || 0;
        const g = Math.min(30, Math.max(18, parseInt(ex.grade, 10) || 18));
        if (ex.laude) laudeCount++;
        totalCfu += cfu;
        sumGrades += g;
        sumWeightedGrades += (g * cfu);
    });

    const count = passed.length;
    const arithmeticMean = count > 0 ? (sumGrades / count) : 0;
    const weightedMean = totalCfu > 0 ? (sumWeightedGrades / totalCfu) : 0;
    const base110 = weightedMean > 0 ? ((weightedMean * 110) / 30) : 0;
    const cfuPct = Math.min(100, Math.round((totalCfu / targetCfu) * 100));

    return {
        count,
        totalCfu,
        targetCfu,
        cfuPct,
        laudeCount,
        arithmeticMean,
        weightedMean,
        base110
    };
}

// The same count Today shows (js/modules/links.js): timer or ticked boxes, whichever is more, day by day
function getExamStudiedHours(examId, examName) {
    return window.CortexLinks ? CortexLinks.studiedMinutesFor(examName, null, null, examId) / 60 : 0;
}

// ============================================================================
// 2. PONTE AUTOMATICO CON DAILY TASKS & WEEKLY PLANNER (FASI STUDIO & LEZIONI)
// ============================================================================

function archiveTemplateSafely(t) {
    const yesterdayStr = getYesterdayDateStr();
    let hasLogs = false;
    for (let d in logs) {
        if (logs[d] && logs[d][t.id] && logs[d][t.id].some(Boolean)) {
            hasLogs = true;
            break;
        }
    }
    if (hasLogs) {
        t.endDate = yesterdayStr;
    } else {
        templates = templates.filter(x => x.id !== t.id);
    }
}

function upsertExamStudyTask(exam, role, title, instances, timerMinutes) {
    const catName = exam.name.trim();
    if (!categoryOrder.includes(catName)) {
        categoryOrder.push(catName);
    }

    let existing = templates.find(t =>
        t.uniExamId === exam.id &&
        t.uniRole === role &&
        (!t.endDate || t.endDate >= todayStr)
    );

    if (existing) {
        existing.category = catName;
        existing.title = title;
        existing.instances = instances;
        existing.timerMinutes = timerMinutes;
        existing.color = exam.color || '#ffffff';
        existing.endDate = null;
    } else {
        templates.push({
            id: `t_uni_${exam.id}_${role}_${Date.now()}`,
            uniExamId: exam.id,
            uniRole: role,
            category: catName,
            title: title,
            instances: instances,
            timerMinutes: timerMinutes,
            noTimer: false,
            frequency: 'all',
            daysOfWeek: [],
            startDate: todayStr,
            endDate: null,
            color: exam.color || '#ffffff',
            type: 'untimed',
            timeWindows: [],
            exceptions: []
        });
    }
}

function setExamPrepPhase(examId, newPhase) {
    const exam = (uniData.remainingExams || []).find(x => x.id === examId);
    if (!exam) return;

    exam.prepPhase = newPhase;

    const existingStudyTasks = templates.filter(t => t.uniExamId === exam.id && ['studio', 'anki', 'dimostrazioni'].includes(t.uniRole));

    if (newPhase === 'none') {
        existingStudyTasks.forEach(t => archiveTemplateSafely(t));
    } else if (newPhase === 'study') {
        existingStudyTasks.filter(t => t.uniRole === 'dimostrazioni').forEach(t => archiveTemplateSafely(t));
        upsertExamStudyTask(exam, 'studio', 'Studio', 4, 30);
        upsertExamStudyTask(exam, 'anki', 'Anki', 2, 30);
    } else if (newPhase === 'proofs') {
        existingStudyTasks.filter(t => t.uniRole === 'studio').forEach(t => archiveTemplateSafely(t));
        upsertExamStudyTask(exam, 'anki', 'Anki', 2, 30);
        upsertExamStudyTask(exam, 'dimostrazioni', 'Dimostrazioni', 4, 30);
    }

    syncCategoryOrder();
    saveData();
    saveUniData();
    refreshAllConnectedViews();

    if (typeof showToast === 'function') {
        const msgMap = {
            'study': `[UNI] "${exam.name}": 4x30m Studio + 2x30m Anki`,
            'proofs': `[UNI] "${exam.name}": 4x30m Dimostrazioni + 2x30m Anki`,
            'none': `[UNI] Paused "${exam.name}"`
        };
        showToast(msgMap[newPhase] || '[UNI] Updated');
    }
}

function syncCourseLecturesToEvents(exam) {
    // Rimuovi in modo sicuro tutti i vecchi eventi lezione associati a questo corso
    specificEvents = specificEvents.filter(e => !(e.uniExamId === exam.id && e.uniRole === 'lecture'));
    
    if (!exam.lectures || exam.lectures.length === 0 || !exam.lectureStart || !exam.lectureEnd) {
        saveData();
        return;
    }
    
    const startD = parseLocalDate(exam.lectureStart);
    const endD = parseLocalDate(exam.lectureEnd);
    let curr = new Date(startD);
    
    while (curr <= endD) {
        const dayIdx = curr.getDay(); // 0 (Sun) to 6 (Sat)
        const dateStr = formatDate(curr);
        
        exam.lectures.forEach(slot => {
            if (slot.days && slot.days.includes(dayIdx)) {
                specificEvents.push({
                    id: `e_lec_${exam.id}_${dateStr}_${slot.start.replace(':','')}`,
                    uniExamId: exam.id,
                    uniRole: 'lecture',
                    title: `[LEZ] ${exam.name}`,
                    date: dateStr,
                    start: slot.start,
                    end: slot.end,
                    color: exam.color || '#4c5b73'
                });
            }
        });
        curr.setDate(curr.getDate() + 1);
    }
    saveData();
}

function refreshAllConnectedViews() {
    renderUniDashboard();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderTracker === 'function') renderTracker();
    if (typeof renderMoneyDashboard === 'function') renderMoneyDashboard();
}

// ============================================================================
// 3. AZIONI CRUD: CORSI RIMASTI, PASSAGGIO ESAME, APPELLI & TASSE UNI
// ============================================================================

function addRemainingCourse(name, cfu, year = 1, color = '#ffffff') {
    const cleanName = (name || '').trim();
    if (!cleanName) return false;

    const newCourse = {
        id: 'uex_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        name: cleanName,
        cfu: Math.max(1, parseInt(cfu, 10) || 6),
        year: Math.max(1, Math.min(6, parseInt(year, 10) || 1)),
        color: color || '#ffffff',
        prepPhase: 'none',
        lectureStart: todayStr,
        lectureEnd: '',
        lectures: []
    };

    uniData.remainingExams.push(newCourse);
    saveUniData();
    renderUniDashboard();
    return true;
}

function recordPassedExam(examNameOrId, rawGrade, rawCfu = null, dateStr = todayStr) {
    const q = (examNameOrId || '').trim();
    if (!q) return false;

    const gradeStr = String(rawGrade || '30').trim().toUpperCase();
    const isLaude = gradeStr.includes('L');
    const numericGrade = Math.min(30, Math.max(18, parseInt(gradeStr.replace(/\D/g, ''), 10) || 30));

    const remIdx = (uniData.remainingExams || []).findIndex(
        x => x.id === q || x.name.toLowerCase() === q.toLowerCase() || x.name.toLowerCase().includes(q.toLowerCase())
    );

    let finalName = q;
    let finalCfu = parseInt(rawCfu, 10) || 6;

    if (remIdx !== -1) {
        const matchedCourse = uniData.remainingExams[remIdx];
        finalName = matchedCourse.name;
        if (!rawCfu) finalCfu = matchedCourse.cfu || 6;

        // COLD STORAGE: Task e Routine
        templates
            .filter(t => t.uniExamId === matchedCourse.id || t.category.toLowerCase() === finalName.toLowerCase())
            .forEach(t => archiveTemplateSafely(t));

        // Pulisci Appelli e Lezioni
        const appealsToRemove = (uniData.appeals || []).filter(a => a.examName.toLowerCase() === finalName.toLowerCase());
        appealsToRemove.forEach(a => { specificEvents = specificEvents.filter(e => e.id !== a.eventId); });
        uniData.appeals = (uniData.appeals || []).filter(a => a.examName.toLowerCase() !== finalName.toLowerCase());
        specificEvents = specificEvents.filter(e => e.uniExamId !== matchedCourse.id);

        // COLD STORAGE: Note -> "Archive / Nome Corso"
        const archiveRoot = `Archive / ${finalName}`;
        if (!noteCategories.includes(archiveRoot)) noteCategories.push(archiveRoot);

        Object.keys(notesContent).forEach(cat => {
            if (cat === finalName || cat.startsWith(`${finalName} /`)) {
                const subName = cat === finalName ? 'Generale' : cat.replace(`${finalName} /`, '').trim();
                const destCat = `${archiveRoot} / ${subName}`;
                if (!noteCategories.includes(destCat)) noteCategories.push(destCat);
                notesContent[destCat] = notesContent[cat];
                delete notesContent[cat];
                noteCategories = noteCategories.filter(c => c !== cat);
            }
        });

        uniData.remainingExams.splice(remIdx, 1);
    }

    uniData.passedExams.push({
        id: 'upass_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        name: finalName,
        cfu: finalCfu,
        grade: numericGrade,
        laude: isLaude && numericGrade === 30,
        date: dateStr || todayStr
    });

    syncCategoryOrder();
    saveData();
    saveUniData();
    refreshAllConnectedViews();

    if (typeof showToast === 'function') {
        showToast(`${finalName}: ${numericGrade}${isLaude && numericGrade === 30 ? 'L' : ''} recorded`);
    }
    return true;
}

function addUniAppeal(examName, dateStr, timeStr = '09:00', sessionName = '') {
    const cleanName = (examName || '').trim();
    if (!cleanName || !dateStr) return false;

    const appealId = 'uapp_' + Date.now();
    const eventId = 'e_uapp_' + appealId;

    let endTime = null;
    if (timeStr && timeStr.includes(':')) {
        const [h, m] = timeStr.split(':').map(Number);
        const endH = Math.min(23, h + 2);
        endTime = `${String(endH).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
    }

    specificEvents.push({
        id: eventId,
        uniAppealId: appealId,
        title: `[APPELLO] ${cleanName}`,
        date: dateStr,
        start: timeStr || null,
        end: endTime,
        color: '#b08d43'
    });

    uniData.appeals.push({
        id: appealId,
        examName: cleanName,
        date: dateStr,
        time: timeStr || '09:00',
        session: sessionName || 'Sessione Esami',
        eventId: eventId
    });

    saveData();
    saveUniData();
    refreshAllConnectedViews();
    return true;
}

function deleteUniAppeal(appealId) {
    const app = (uniData.appeals || []).find(a => a.id === appealId);
    if (app) {
        specificEvents = specificEvents.filter(e => e.id !== app.eventId);
    }
    uniData.appeals = (uniData.appeals || []).filter(a => a.id !== appealId);
    saveData();
    saveUniData();
    refreshAllConnectedViews();
}

function addUniTax(title, amount, dueDateStr) {
    const cleanTitle = (title || 'Rata Universitaria').trim();
    const amt = roundCurrency(amount);
    if (amt <= 0 || !dueDateStr) return false;

    ensureTasseUniCategory();

    const taxId = 'utax_' + Date.now();
    const eventId = 'e_utax_' + taxId;

    specificEvents.push({
        id: eventId,
        uniTaxId: taxId,
        title: `[TASSA UNI] ${cleanTitle} (€${amt.toFixed(2)})`,
        date: dueDateStr,
        color: '#ff5555'
    });

    uniData.taxes.push({
        id: taxId,
        title: cleanTitle,
        amount: amt,
        dueDate: dueDateStr,
        paid: false,
        eventId: eventId
    });

    saveData();
    saveUniData();
    refreshAllConnectedViews();
    if (typeof showToast === 'function') {
        showToast(`[TASSA UNI] "${cleanTitle}" (€${amt.toFixed(2)}) -> ${dueDateStr}`);
    }
    return true;
}

function payUniTax(taxId) {
    const tax = (uniData.taxes || []).find(t => t.id === taxId);
    if (!tax || tax.paid) return;

    ensureTasseUniCategory();

    if (typeof recordExpenseWithVaultCheck === 'function') {
        recordExpenseWithVaultCheck({
            amount: tax.amount,
            category: 'Tasse Uni',
            desc: tax.title,
            dateStr: todayStr
        });
    }

    tax.paid = true;
    specificEvents = specificEvents.filter(e => e.id !== tax.eventId);

    saveData();
    saveUniData();
    refreshAllConnectedViews();
    if (typeof showToast === 'function') {
        showToast(`${tax.title}: €${tax.amount.toFixed(2)} paid`);
    }
}

function deleteUniTax(taxId) {
    const tax = (uniData.taxes || []).find(t => t.id === taxId);
    if (tax) {
        specificEvents = specificEvents.filter(e => e.id !== tax.eventId);
    }
    uniData.taxes = (uniData.taxes || []).filter(t => t.id !== taxId);
    saveData();
    saveUniData();
    refreshAllConnectedViews();
}

window.addEventListener('DOMContentLoaded', () => {
    // The fees category is created when a fee is added, not on every start (keeps new installs clean)
    if (typeof CORTEX_STARTER_USER === 'undefined' || !CORTEX_STARTER_USER) ensureTasseUniCategory();
    renderUniDashboard();
});
// ============================================================================
// 5. PREPARING AN EXAM
// ----------------------------------------------------------------------------
// "Prepare" on a course opens one sheet:
//   - exam format (written + oral, written only, oral only, midterms, project + oral)
//   - the dates of each test (they become appeals + calendar events)
//   - the daily study plan: on which days, which blocks (Theory 2h High, Exercises 2h Medium,
//     Anki 1h Light...), from when until when (default: the day before the first test)
// Saving creates one daily task per block (category = the course), with its mental load,
// so it shows in Today, in study windows and in the focus playlist.
// ============================================================================

const EXAM_FORMATS = {
    written_oral: { label: 'Written + oral', tests: ['written', 'oral'] },
    written: { label: 'Written only', tests: ['written'] },
    oral: { label: 'Oral only', tests: ['oral'] },
    partials: { label: 'Midterms', tests: ['partial', 'partial'] },
    project_oral: { label: 'Project + oral', tests: ['project', 'oral'] }
};
const EXAM_TEST_KINDS = { written: 'Written', oral: 'Oral', partial: 'Midterm', project: 'Project due', exam: 'Exam' };
const PREP_DAY_SETS = {
    all: { label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
    monsat: { label: 'Mon–Sat', days: [1, 2, 3, 4, 5, 6] },
    weekdays: { label: 'Mon–Fri', days: [1, 2, 3, 4, 5] }
};
const PREP_DEFAULT_BLOCKS = [
    { label: 'Theory', minutes: 120, load: 'deep' },
    { label: 'Exercises', minutes: 120, load: 'practice' },
    { label: 'Anki', minutes: 60, load: 'light' }
];

function courseTests(course) {
    return (uniData.appeals || []).filter(a => a.examId === course.id || (!a.examId && String(a.examName || '').toLowerCase() === String(course.name || '').toLowerCase()))
        .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}
function nextCourseTest(course) {
    return courseTests(course).find(a => a.date >= todayStr) || null;
}
function prepDaysLabel(days) {
    const hit = Object.values(PREP_DAY_SETS).find(s => s.days.length === days.length && s.days.every(d => days.includes(d)));
    if (hit) return hit.label;
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d)).map(d => names[d]).join(' ');
}
function fmtPrepDur(m) {
    const h = Math.floor(m / 60), r = m % 60;
    return h ? (r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`) : `${r}m`;
}
function splitPrepMinutes(m) {
    for (const u of [30, 25, 20, 15]) if (m >= u && m % u === 0) return { instances: m / u, timer: u };
    return { instances: 1, timer: Math.max(5, m) };
}
function prepPlanTemplates(course) {
    return templates.filter(t => t.uniExamId === course.id && (String(t.uniRole || '').startsWith('plan_') || ['studio', 'anki', 'dimostrazioni'].includes(t.uniRole)) && (!t.endDate || t.endDate >= todayStr));
}

// The plan shown when the sheet opens: saved plan, or the old [1]/[2] tasks, or the defaults
function currentPrepPlan(course) {
    if (course.plan && Array.isArray(course.plan.blocks) && course.plan.blocks.length) return JSON.parse(JSON.stringify(course.plan));
    const legacy = prepPlanTemplates(course);
    const roleInfo = { studio: ['Theory', 'deep'], dimostrazioni: ['Proofs', 'practice'], anki: ['Anki', 'light'] };
    const blocks = legacy.length
        ? legacy.map(t => ({ id: 'b' + Math.random().toString(36).slice(2, 7), label: (roleInfo[t.uniRole] || [t.title])[0], minutes: (t.instances || 1) * (parseInt(t.timerMinutes, 10) || 30), load: t.load || (roleInfo[t.uniRole] || [null, 'deep'])[1] }))
        : PREP_DEFAULT_BLOCKS.map(b => Object.assign({ id: 'b' + Math.random().toString(36).slice(2, 7) }, b));
    const first = nextCourseTest(course);
    const until = first ? (() => { const d = parseLocalDate(first.date); d.setDate(d.getDate() - 1); return formatDate(d); })() : '';
    return { days: [1, 2, 3, 4, 5, 6], blocks, from: todayStr, until };
}

function saveCourseTests(course, tests) {
    const keep = new Set();
    tests.filter(x => x.date).forEach(x => {
        const label = EXAM_TEST_KINDS[x.kind] || 'Exam';
        let app = x.id ? (uniData.appeals || []).find(a => a.id === x.id) : null;
        if (!app) {
            const id = 'uapp_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
            app = { id, eventId: 'e_uapp_' + id };
            uniData.appeals.push(app);
        }
        Object.assign(app, { examId: course.id, examName: course.name, kind: x.kind, date: x.date, time: x.time || '09:00', session: label });
        keep.add(app.id);
        specificEvents = specificEvents.filter(e => e.id !== app.eventId);
        const [h, m] = (app.time || '09:00').split(':').map(Number);
        specificEvents.push({
            id: app.eventId, uniAppealId: app.id, title: `${label} · ${course.name}`,
            date: app.date, start: app.time, end: `${String(Math.min(23, (h || 9) + 2)).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`,
            color: course.color && course.color !== '#ffffff' ? course.color : '#b08d43'
        });
    });
    // Dates removed in the sheet
    courseTests(course).filter(a => !keep.has(a.id)).forEach(a => {
        specificEvents = specificEvents.filter(e => e.id !== a.eventId);
        uniData.appeals = uniData.appeals.filter(x => x.id !== a.id);
    });
}

function applyPrepPlan(course, plan) {
    const days = Array.isArray(plan.days) && plan.days.length ? plan.days : [0, 1, 2, 3, 4, 5, 6];
    const blocks = plan.blocks.filter(b => b.label && b.minutes > 0);
    const catName = course.name.trim();
    if (!categoryOrder.includes(catName)) categoryOrder.push(catName);
    // Old [1]/[2] tasks and blocks no longer in the plan
    prepPlanTemplates(course).forEach(t => {
        if (!blocks.some(b => t.uniRole === 'plan_' + b.id)) archiveTemplateSafely(t);
    });
    blocks.forEach(b => {
        const { instances, timer } = splitPrepMinutes(b.minutes);
        let t = templates.find(x => x.uniExamId === course.id && x.uniRole === 'plan_' + b.id);
        if (!t) {
            t = { id: `t_uni_${course.id}_${b.id}_${Date.now()}`, uniExamId: course.id, uniRole: 'plan_' + b.id, exceptions: [], type: 'untimed', timeWindows: [], noTimer: false };
            templates.push(t);
        }
        Object.assign(t, {
            category: catName, title: b.label, instances, timerMinutes: timer, load: b.load,
            frequency: days.length === 7 ? 'all' : 'specific', daysOfWeek: days.length === 7 ? [] : [...days],
            startDate: plan.from || todayStr, endDate: plan.until || null,
            color: (window.CortexStudy && b.load) ? CortexStudy.kindColor(b.load) : (course.color || '#ffffff'), kindColor: true,
            priority: b.load === 'light' ? 'low' : 'high'
        });
    });
    course.plan = { days, blocks, from: plan.from || todayStr, until: plan.until || '' };
    course.preparing = true;
    course.prepPhase = 'plan';
}

function stopPreparing(course) {
    prepPlanTemplates(course).forEach(t => archiveTemplateSafely(t));
    course.preparing = false;
    course.prepPhase = 'none';
    syncCategoryOrder();
    saveData();
    saveUniData();
    refreshAllConnectedViews();
    if (typeof showToast === 'function') showToast(`Stopped preparing ${course.name}: its daily tasks end today`);
}

function openExamPrepSheet(courseId) {
    document.getElementById('exam-prep')?.remove();
    const course = (uniData.remainingExams || []).find(c => c.id === courseId);
    if (!course) return;
    const esc = (v) => escapeHtml(String(v ?? ''));
    const st = {
        format: course.examFormat || 'written_oral',
        tests: courseTests(course).map(a => ({ id: a.id, kind: a.kind || 'exam', date: a.date, time: a.time || '09:00' })),
        plan: currentPrepPlan(course)
    };
    if (!st.tests.length) st.tests = EXAM_FORMATS[st.format].tests.map(k => ({ id: null, kind: k, date: '', time: '09:00' }));
    const loads = window.CortexStudy ? CortexStudy.LOADS : { deep: { short: 'High' }, practice: { short: 'Medium' }, light: { short: 'Light' } };

    const wrap = document.createElement('div');
    wrap.id = 'exam-prep';
    wrap.className = 'study-overlay';
    wrap.innerHTML = `
        <div class="study-sheet" role="dialog" aria-modal="true" aria-labelledby="exam-prep-title">
            <div class="study-sheet-head">
                <div>
                    <div id="exam-prep-title" class="study-sheet-title">Prepare ${esc(course.name)}</div>
                    <div class="dim study-sheet-date">${esc(course.cfu)} CFU · year ${esc(course.year || 1)}</div>
                </div>
                <button type="button" class="hdr-icon" data-close aria-label="Close">${cxIcon('close', 18)}</button>
            </div>
            <div class="study-sheet-body">
                <section class="study-field">
                    <div class="study-label">How the exam works</div>
                    <div class="study-seg" data-formats></div>
                </section>
                <section class="study-field">
                    <div class="study-label">Dates <span class="dim">· every date becomes an event in your calendar</span></div>
                    <div class="prep-tests" data-tests></div>
                    <button type="button" class="ghost-btn" data-add-test>+ Another date</button>
                </section>
                <section class="study-field">
                    <div class="study-label">Daily study <span class="dim" data-per-day></span></div>
                    <div class="prep-days">
                        <div class="study-seg" data-daysets></div>
                        <div class="prep-daypick" data-daypick></div>
                    </div>
                    <div class="prep-blocks" data-blocks></div>
                    <button type="button" class="ghost-btn" data-add-block>+ Another block</button>
                </section>
                <section class="study-field">
                    <div class="study-label">When</div>
                    <div class="study-time-row">
                        <label>From <input type="date" class="form-control form-control-sm" data-from></label>
                        <label>Until <input type="date" class="form-control form-control-sm" data-until></label>
                        <button type="button" class="ghost-btn" data-until-first>Day before the first date</button>
                    </div>
                    <div class="study-summary" data-summary></div>
                </section>
            </div>
            <div class="study-sheet-foot">
                ${course.preparing || course.prepPhase === 'study' || course.prepPhase === 'proofs' ? '<button type="button" class="ghost-btn danger" data-stop>Stop preparing</button>' : '<span></span>'}
                <div class="study-foot-right">
                    <button type="button" class="btn btn-sm" data-close>Cancel</button>
                    <button type="button" class="btn btn-primary btn-sm" data-save>${course.preparing ? 'Save plan' : 'Start preparing'}</button>
                </div>
            </div>
        </div>`;
    (document.getElementById('modals-root') || document.body).appendChild(wrap);
    const $ = (s) => wrap.querySelector(s);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const renderFormats = () => {
        $('[data-formats]').innerHTML = Object.entries(EXAM_FORMATS).map(([k, f]) => `<button type="button" class="${st.format === k ? 'active' : ''}" data-format="${k}" aria-pressed="${st.format === k}">${esc(f.label)}</button>`).join('');
    };
    const renderTests = () => {
        $('[data-tests]').innerHTML = st.tests.map((x, i) => `
            <div class="prep-test" data-i="${i}">
                <select class="form-control form-control-sm" data-kind>${Object.entries(EXAM_TEST_KINDS).map(([k, l]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
                <input type="date" class="form-control form-control-sm" data-date value="${esc(x.date)}">
                <input type="time" class="form-control form-control-sm" data-time value="${esc(x.time)}">
                <button type="button" class="icon-btn delete" data-del-test aria-label="Remove date">${cxIcon('close', 14)}</button>
            </div>`).join('') || '<div class="dim study-hint">No dates yet.</div>';
    };
    const renderDays = () => {
        const cur = st.plan.days;
        $('[data-daysets]').innerHTML = Object.entries(PREP_DAY_SETS).map(([k, s]) => {
            const on = s.days.length === cur.length && s.days.every(d => cur.includes(d));
            return `<button type="button" class="${on ? 'active' : ''}" data-dayset="${k}">${esc(s.label)}</button>`;
        }).join('');
        $('[data-daypick]').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" class="prep-day ${cur.includes(d) ? 'active' : ''}" data-day="${d}" aria-pressed="${cur.includes(d)}">${dayNames[d].slice(0, 2)}</button>`).join('');
    };
    const renderBlocks = () => {
        $('[data-blocks]').innerHTML = st.plan.blocks.map((b, i) => `
            <div class="prep-block" data-i="${i}">
                <input type="text" class="form-control form-control-sm" data-label value="${esc(b.label)}" placeholder="What (Theory, Exercises, Anki…)">
                <div class="study-seg study-seg-sm">${Object.entries(loads).map(([k, l]) => `<button type="button" class="${b.load === k ? 'active' : ''}" data-load="${k}" title="${esc(l.hint || '')}">${esc(l.short)}</button>`).join('')}</div>
                <div class="study-stepper"><button type="button" data-step="-15" aria-label="Less">${cxIcon('minus', 16)}</button><span>${fmtPrepDur(b.minutes)}</span><button type="button" data-step="15" aria-label="More">${cxIcon('add', 16)}</button></div>
                <button type="button" class="icon-btn delete" data-del-block aria-label="Remove block">${cxIcon('close', 14)}</button>
            </div>`).join('');
        update();
    };
    const update = () => {
        const per = st.plan.blocks.reduce((a, b) => a + (b.minutes || 0), 0);
        $('[data-per-day]').textContent = `· ${fmtPrepDur(per)} a day`;
        const from = $('[data-from]').value || todayStr;
        const until = $('[data-until]').value;
        let daysCount = 0;
        if (until && until >= from) {
            const d = parseLocalDate(from), end = parseLocalDate(until);
            while (d <= end) { if (st.plan.days.includes(d.getDay())) daysCount++; d.setDate(d.getDate() + 1); }
        }
        const bits = [`${fmtPrepDur(per)} on ${esc(prepDaysLabel(st.plan.days))}`];
        if (until) bits.push(`${daysCount} study days · <b>${fmtPrepDur(per * daysCount)}</b> in total`);
        else bits.push('<span class="study-warn">no end date: the tasks keep going until you stop preparing</span>');
        const target = (parseFloat(course.cfu) || 6) * 25 * 60;   // ~25 h of work per CFU
        if (until && per * daysCount < target * 0.5) bits.push(`<span class="dim">a ${esc(course.cfu)} CFU course is usually ~${Math.round(target / 60)}h of work</span>`);
        $('[data-summary]').innerHTML = bits.join(' · ');
    };

    $('[data-formats]').addEventListener('click', (e) => {
        const b = e.target.closest('[data-format]');
        if (!b) return;
        st.format = b.dataset.format;
        // Rebuild the empty date rows for the new format; keep dates already filled in
        const filled = st.tests.filter(x => x.date);
        if (!filled.length) st.tests = EXAM_FORMATS[st.format].tests.map(k => ({ id: null, kind: k, date: '', time: '09:00' }));
        renderFormats(); renderTests();
    });
    $('[data-tests]').addEventListener('change', (e) => {
        const row = e.target.closest('[data-i]');
        if (!row) return;
        const x = st.tests[parseInt(row.dataset.i, 10)];
        if (e.target.matches('[data-kind]')) x.kind = e.target.value;
        if (e.target.matches('[data-date]')) x.date = e.target.value;
        if (e.target.matches('[data-time]')) x.time = e.target.value;
    });
    $('[data-tests]').addEventListener('click', (e) => {
        const del = e.target.closest('[data-del-test]');
        if (!del) return;
        st.tests.splice(parseInt(del.closest('[data-i]').dataset.i, 10), 1);
        renderTests();
    });
    $('[data-add-test]').addEventListener('click', () => {
        const last = st.tests[st.tests.length - 1];
        st.tests.push({ id: null, kind: last ? last.kind : 'exam', date: '', time: '09:00' });
        renderTests();
    });
    $('[data-daysets]').addEventListener('click', (e) => {
        const b = e.target.closest('[data-dayset]');
        if (!b) return;
        st.plan.days = [...PREP_DAY_SETS[b.dataset.dayset].days];
        renderDays(); update();
    });
    $('[data-daypick]').addEventListener('click', (e) => {
        const b = e.target.closest('[data-day]');
        if (!b) return;
        const d = parseInt(b.dataset.day, 10);
        st.plan.days = st.plan.days.includes(d) ? st.plan.days.filter(x => x !== d) : [...st.plan.days, d];
        if (!st.plan.days.length) st.plan.days = [d];
        renderDays(); update();
    });
    $('[data-blocks]').addEventListener('click', (e) => {
        const row = e.target.closest('[data-i]');
        if (!row) return;
        const b = st.plan.blocks[parseInt(row.dataset.i, 10)];
        const ld = e.target.closest('[data-load]');
        const stp = e.target.closest('[data-step]');
        if (ld) { b.load = ld.dataset.load; renderBlocks(); }
        else if (stp) { b.minutes = Math.max(15, Math.min(600, b.minutes + parseInt(stp.dataset.step, 10))); renderBlocks(); }
        else if (e.target.closest('[data-del-block]')) { st.plan.blocks.splice(parseInt(row.dataset.i, 10), 1); renderBlocks(); }
    });
    $('[data-blocks]').addEventListener('input', (e) => {
        const row = e.target.closest('[data-i]');
        if (row && e.target.matches('[data-label]')) st.plan.blocks[parseInt(row.dataset.i, 10)].label = e.target.value;
    });
    $('[data-add-block]').addEventListener('click', () => {
        st.plan.blocks.push({ id: 'b' + Math.random().toString(36).slice(2, 7), label: '', minutes: 60, load: 'deep' });
        renderBlocks();
        wrap.querySelector('.prep-block:last-child [data-label]')?.focus();
    });
    $('[data-from]').value = st.plan.from || todayStr;
    $('[data-until]').value = st.plan.until || '';
    $('[data-from]').addEventListener('change', update);
    $('[data-until]').addEventListener('change', update);
    $('[data-until-first]').addEventListener('click', () => {
        const first = st.tests.filter(x => x.date && x.date >= todayStr).sort((a, b) => a.date.localeCompare(b.date))[0];
        if (!first) { if (typeof showToast === 'function') showToast('Add the date of the exam first'); return; }
        const d = parseLocalDate(first.date); d.setDate(d.getDate() - 1);
        $('[data-until]').value = formatDate(d);
        update();
    });

    const close = () => wrap.remove();
    $('[data-save]').addEventListener('click', () => {
        const blocks = st.plan.blocks.filter(b => String(b.label || '').trim() && b.minutes > 0).map(b => Object.assign(b, { label: b.label.trim() }));
        if (!blocks.length) { if (typeof showToast === 'function') showToast('Add at least one study block (e.g. Theory 2h)'); return; }
        let until = $('[data-until]').value;
        if (!until) {
            const first = st.tests.filter(x => x.date && x.date >= todayStr).sort((a, b) => a.date.localeCompare(b.date))[0];
            if (first) { const d = parseLocalDate(first.date); d.setDate(d.getDate() - 1); until = formatDate(d); }
        }
        course.examFormat = st.format;
        saveCourseTests(course, st.tests);
        applyPrepPlan(course, { days: st.plan.days, blocks, from: $('[data-from]').value || todayStr, until });
        syncCategoryOrder();
        saveData();
        saveUniData();
        refreshAllConnectedViews();
        if (typeof renderTodayModule === 'function') renderTodayModule();
        close();
        if (typeof showToast === 'function') showToast(`${course.name}: ${blocks.map(b => `${b.label} ${fmtPrepDur(b.minutes)}`).join(' · ')} on ${prepDaysLabel(course.plan.days)}`);
    });
    $('[data-stop]')?.addEventListener('click', () => { close(); stopPreparing(course); });
    wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

    renderFormats();
    renderTests();
    renderDays();
    renderBlocks();
}
window.openExamPrepSheet = openExamPrepSheet;
