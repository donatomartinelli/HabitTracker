// --- js/modules/uni-view.js ---
// UNIVERSITY ON SCREEN. Four panes, together in the Overview or one at a time:
//   uni_roadmap  (#module-uni-roadmap)  the courses: first the ones you are preparing (how far you are,
//                how long is left), then the others, one line each
//   uni_lectures (#module-uni-lectures) the week of lectures, as a timetable
//   uni_appeals  (#module-uni-appeals)  exam dates and fees on one line of time
//   uni_libretto (#module-uni-libretto) averages, CFU and grades
// What the data is and what changes it: js/modules/uni.js.

const uniUi = { add: false, edit: '', grade: '', hours: '', date: '', passed: false };   // what is open right now
const uvEsc = (v) => escapeHtml(String(v ?? ''));
const uvDays = (dateStr) => Math.round((parseLocalDate(dateStr) - parseLocalDate(todayStr)) / 864e5);
const uvDate = (dateStr, o = { weekday: 'short', day: 'numeric', month: 'short' }) => parseLocalDate(dateStr).toLocaleDateString('en-GB', o);
const uvIn = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`);
const uvCourseOf = (a) => (uniData.remainingExams || []).find(c => c.id === a.examId || c.name.toLowerCase() === String(a.examName || '').toLowerCase());
const isPreparing = (c) => Boolean(c.preparing) || ['study', 'proofs', 'plan'].includes(c.prepPhase);

function renderUniDashboard() {
    renderUniAtomRoadmap();
    renderUniAtomLectures();
    renderUniAtomAppeals();
    renderUniAtomLibretto();
}

// The frame of a pane: a title, what it adds up to, and its buttons. What was scrolled stays where it was
function uvPane(id, title, sum, buttons, body) {
    const root = document.getElementById(id);
    if (!root) return null;
    const top = root.querySelector('.uv') ? root.querySelector('.uv').scrollTop : 0;
    root.innerHTML = `<div class="module-body-padded uv"><div class="uv-in">
        <div class="uv-head"><span class="section-label">${title}</span><span class="dim uv-sum">${sum}</span><span class="u-grow"></span>${buttons}</div>${body}</div></div>`;
    root.querySelector('.uv').scrollTop = top;
    return root;
}
const uvAct = (root, map) => root.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); map[b.dataset.act](b.closest('[data-id]') ? b.closest('[data-id]').dataset.id : '', b); }));
const uvEnter = (form, fn) => form && form.addEventListener('submit', (e) => { e.preventDefault(); fn(new FormData(form)); });

// ---------------------------------------------------------------- the courses

function uvCourseForm(c) {
    return `<form class="uv-form" data-course-form>
        <input name="name" class="form-control form-control-sm uv-wide" placeholder="Course" value="${uvEsc(c ? c.name : '')}" aria-label="Course" required>
        <label>CFU <input name="cfu" type="number" min="1" max="30" class="form-control form-control-sm no-spinners" value="${c ? c.cfu : 9}"></label>
        <label>Year <input name="year" type="number" min="1" max="6" class="form-control form-control-sm no-spinners" value="${c ? c.year || 1 : 1}"></label>
        <input name="color" type="color" value="${c && /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#7da7d9'}" aria-label="Colour">
        <span class="u-grow"></span>
        ${c ? `<button type="button" class="ghost-btn danger" data-act="del">Delete</button>` : ''}
        <button type="button" class="btn btn-sm" data-act="cancel">Cancel</button><button type="submit" class="btn btn-primary btn-sm">${c ? 'Save' : 'Add'}</button>
    </form>`;
}
// Passed: the grade, written where the course is
const uvGradeForm = (c) => `<form class="uv-form" data-grade-form>
        <span>Grade</span><input name="grade" class="form-control form-control-sm uv-grade" placeholder="28, 30L" aria-label="Grade" autocomplete="off" required>
        <span class="dim">${uvEsc(c.cfu)} CFU · its tasks end and its notes go to the archive</span><span class="u-grow"></span>
        <button type="button" class="btn btn-sm" data-act="cancel">Cancel</button><button type="submit" class="btn btn-primary btn-sm">Record</button>
    </form>`;
const uvTools = (c) => `
        <button type="button" class="hdr-icon" data-act="notes" aria-label="Notes of ${uvEsc(c.name)}" title="Notes">${cxIcon('notes', 16)}</button>
        <button type="button" class="hdr-icon" data-act="pass" aria-label="Passed ${uvEsc(c.name)}: record the grade" title="Passed">${cxIcon('check', 16)}</button>
        <button type="button" class="hdr-icon" data-act="edit" aria-label="Edit ${uvEsc(c.name)}" title="Edit">${cxIcon('edit', 16)}</button>`;

function renderUniAtomRoadmap() {
    const courses = uniData.remainingExams || [];
    const first = (c) => (nextCourseTest(c) || {}).date || '9999';
    const now = courses.filter(isPreparing).sort((a, b) => first(a).localeCompare(first(b))), later = courses.filter(c => !isPreparing(c));
    const perCfu = window.CortexLinks ? CortexLinks.STUDY_HOURS_PER_CFU : 12;

    const big = (c) => {
        const next = nextCourseTest(c), n = next ? uvDays(next.date) : null;
        const done = getExamStudiedHours(c.id, c.name), goal = (parseFloat(c.cfu) || 6) * perCfu, share = Math.min(100, Math.round(done / goal * 100));
        const plan = c.plan && Array.isArray(c.plan.blocks) ? c.plan.blocks : [];
        const open = uniUi.edit === c.id ? uvCourseForm(c) : uniUi.grade === c.id ? uvGradeForm(c) : '';
        return `<article class="uv-course" data-id="${uvEsc(c.id)}" style="--c:${uvEsc(c.color || '#fff')}">
            <div class="uv-course-top"><h3><i class="uv-dot"></i>${uvEsc(c.name)}</h3><div class="uv-tools">${uvTools(c)}</div></div>
            <div class="uv-course-mid">
                ${n === null ? '' : `<div class="uv-count ${n <= 7 ? 'is-close' : ''}"><b>${n}</b><span>${n === 1 ? 'day left' : 'days left'}</span></div>`}
                <div class="uv-facts">
                    <div>${next ? `${EXAM_TEST_KINDS[next.kind] || 'Exam'} · ${uvDate(next.date)}${next.time ? ` · ${uvEsc(next.time)}` : ''}` : 'No exam date yet: set it in the plan'}</div>
                    <div class="dim">${uvEsc(c.cfu)} CFU${c.examFormat && EXAM_FORMATS[c.examFormat] ? ` · ${EXAM_FORMATS[c.examFormat].label.toLowerCase()}` : ''}</div>
                </div>
            </div>
            <div class="uv-progress" title="About ${perCfu} hours of study per CFU">
                <div class="uv-bar"><i style="width:${share}%"></i></div>
                <span>${done.toFixed(done < 10 ? 1 : 0)}h <span class="dim">${done < goal ? `of about ${goal}h` : 'studied'}</span></span>
            </div>
            ${open || `<div class="uv-plan">${plan.map(b => `<span class="uv-chip">${uvEsc(b.label)} <b>${fmtPrepDur(b.minutes)}</b></span>`).join('') || '<span class="dim">No daily plan yet</span>'}
                ${plan.length ? `<span class="dim">${prepDaysLabel(c.plan.days || [])}</span>` : ''}<span class="u-grow"></span>
                <button type="button" class="btn btn-sm" data-act="plan">Plan</button></div>`}
        </article>`;
    };
    const line = (c) => {
        const next = nextCourseTest(c), h = getExamStudiedHours(c.id, c.name);
        const open = uniUi.edit === c.id ? uvCourseForm(c) : uniUi.grade === c.id ? uvGradeForm(c) : '';
        return `<li class="uv-line" data-id="${uvEsc(c.id)}" style="--c:${uvEsc(c.color || '#fff')}">
            <div class="uv-line-row"><i class="uv-dot"></i><span class="uv-line-name">${uvEsc(c.name)}</span>
                <span class="dim uv-line-cfu">${uvEsc(c.cfu)} CFU</span>
                <span class="dim uv-line-next">${next ? uvDate(next.date, { day: 'numeric', month: 'short' }) : h >= 0.5 ? `${h.toFixed(0)}h studied` : ''}</span>
                <div class="uv-tools">${uvTools(c)}</div><button type="button" class="btn btn-sm" data-act="plan">Prepare</button></div>${open}
        </li>`;
    };
    const years = [...new Set(later.map(c => c.year || 1))].sort((a, b) => a - b);
    const root = uvPane('module-uni-roadmap', 'Courses', courses.length ? `${courses.length} left · ${courses.reduce((a, c) => a + (parseFloat(c.cfu) || 0), 0)} CFU` : '',
        `<button type="button" class="hdr-icon" data-act="add" aria-label="Add a course" title="Add a course" aria-expanded="${uniUi.add}">${cxIcon('add', 18)}</button>`,
        `${uniUi.add ? uvCourseForm(null) : ''}
        ${now.length ? `<div class="uv-courses">${now.map(big).join('')}</div>` : ''}
        ${years.map(y => `<h4 class="uv-sub">Year ${y}</h4><ul class="uv-lines">${later.filter(c => (c.year || 1) === y).map(line).join('')}</ul>`).join('')}
        ${courses.length || uniUi.add ? '' : '<p class="uv-none">The courses you still have to pass go here. Add one, then press Prepare: Cortex puts its study in your days.</p>'}`);
    if (!root) return;
    const close = () => { uniUi.add = false; uniUi.edit = uniUi.grade = ''; };
    const draw = (sel) => { renderUniAtomRoadmap(); if (sel) document.querySelector(`#module-uni-roadmap ${sel}`)?.focus({ preventScroll: true }); };
    uvAct(root, {
        add() { const on = !uniUi.add; close(); uniUi.add = on; draw(on ? '[name="name"]' : ''); },
        plan: (id) => openExamPrepSheet(id),
        notes: (id) => { const c = courses.find(x => x.id === id); if (c && typeof openNotesOf === 'function') openNotesOf(c.name); },
        pass(id) { const on = uniUi.grade !== id; close(); if (on) uniUi.grade = id; draw(on ? '[name="grade"]' : ''); },
        edit(id) { const on = uniUi.edit !== id; close(); if (on) uniUi.edit = id; draw(on ? '[name="name"]' : ''); },
        cancel() { close(); draw(); },
        del(id) {
            const c = courses.find(x => x.id === id);
            if (!c || !confirm(`Remove "${c.name}" from your courses? Its study tasks end today.`)) return;
            close();
            templates.filter(t => t.uniExamId === c.id).forEach(t => archiveTemplateSafely(t));
            specificEvents = specificEvents.filter(e => !(e.uniExamId === c.id && e.uniRole === 'lecture'));
            uniData.remainingExams = uniData.remainingExams.filter(x => x.id !== c.id);
            syncCategoryOrder(); saveData(); saveUniData(); refreshAllConnectedViews();
        }
    });
    uvEnter(root.querySelector('[data-course-form]'), (f) => {
        const c = courses.find(x => x.id === uniUi.edit), name = String(f.get('name')).trim();
        if (!name) return;
        close();
        if (!c) { addRemainingCourse(name, f.get('cfu'), f.get('year'), f.get('color')); return; }
        Object.assign(c, { name, cfu: parseInt(f.get('cfu'), 10) || c.cfu, year: parseInt(f.get('year'), 10) || 1, color: f.get('color') });
        saveUniData();
        refreshAllConnectedViews();
    });
    uvEnter(root.querySelector('[data-grade-form]'), (f) => {
        const c = courses.find(x => x.id === uniUi.grade), grade = String(f.get('grade')).trim();
        if (!c || !/\d/.test(grade)) return;
        close();
        recordPassedExam(c.id, grade, c.cfu, todayStr);
    });
}

// ---------------------------------------------------------------- the lectures

const uvMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };

function renderUniAtomLectures() {
    const courses = uniData.remainingExams || [], names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    courses.forEach(c => { if (!Array.isArray(c.lectures)) c.lectures = []; });
    const editing = courses.find(c => c.id === uniUi.hours);
    const running = courses.filter(c => c.lectures.length && c.lectureEnd && c.lectureEnd >= todayStr);
    const slots = running.flatMap(c => c.lectures.flatMap(l => (l.days || []).map(d => ({ c, d, a: uvMin(l.start), b: Math.max(uvMin(l.end), uvMin(l.start) + 30), start: l.start, end: l.end }))));
    const week = [1, 2, 3, 4, 5, ...(slots.some(s => s.d === 6) ? [6] : []), ...(slots.some(s => s.d === 0) ? [0] : [])];
    const from = slots.length ? Math.floor(Math.min(...slots.map(s => s.a)) / 60) : 9, to = slots.length ? Math.ceil(Math.max(...slots.map(s => s.b)) / 60) : 18;
    const span = (to - from) * 60, pc = (m) => `${(m / span * 100).toFixed(2)}%`;

    const table = () => `<div class="uv-week" style="--days:${week.length};--hours:${to - from}">
            <div class="uv-week-names"><span></span>${week.map(d => `<span class="${d === todayObj.getDay() ? 'is-today' : ''}">${names[d]}</span>`).join('')}</div>
            <div class="uv-week-body"><div class="uv-hours">${Array.from({ length: to - from }, (_, i) => `<span style="top:${pc(i * 60)}">${from + i}</span>`).join('')}</div>
            ${week.map(d => `<div class="uv-col ${d === todayObj.getDay() ? 'is-today' : ''}">${slots.filter(s => s.d === d).map(s => `<button type="button" class="uv-slot" data-act="hours" data-id="${uvEsc(s.c.id)}" style="--c:${uvEsc(s.c.color || '#fff')};top:${pc(s.a - from * 60)};height:${pc(s.b - s.a)}" title="${uvEsc(`${s.c.name} · ${s.start}–${s.end}`)}"><b>${uvEsc(s.c.name)}</b><span>${s.start}–${s.end}</span></button>`).join('')}</div>`).join('')}
            </div></div>`;
    const form = (c) => `<div class="uv-hours-form" data-id="${uvEsc(c.id)}" style="--c:${uvEsc(c.color || '#fff')}">
            <div class="uv-form"><span>Lectures from</span><input type="date" class="form-control form-control-sm" data-from value="${uvEsc(c.lectureStart || todayStr)}"><span>to</span><input type="date" class="form-control form-control-sm" data-to value="${uvEsc(c.lectureEnd || '')}"></div>
            ${c.lectures.length ? `<ul class="uv-lines">${c.lectures.map((l, i) => `<li class="uv-line"><div class="uv-line-row"><i class="uv-dot"></i><span class="uv-line-name">${(l.days || []).map(d => names[d]).join(', ')}</span><span>${uvEsc(l.start)}–${uvEsc(l.end)}</span><button type="button" class="hdr-icon" data-act="drop" data-i="${i}" aria-label="Remove">${cxIcon('close', 14)}</button></div></li>`).join('')}</ul>` : ''}
            <form class="uv-form" data-slot-form>
                <div class="prep-daypick">${[1, 2, 3, 4, 5, 6].map(d => `<button type="button" class="prep-day" data-day="${d}" aria-pressed="false">${names[d].slice(0, 2)}</button>`).join('')}</div>
                <input name="start" type="time" class="form-control form-control-sm" value="09:00" aria-label="From"><span class="dim">–</span><input name="end" type="time" class="form-control form-control-sm" value="11:00" aria-label="To">
                <button type="submit" class="btn btn-primary btn-sm">Add</button>
            </form></div>`;
    const choose = courses.length ? `<label class="uv-pick"><select class="form-control form-control-sm" data-course aria-label="Course"><option value="">${slots.length ? 'The week' : 'Set the hours of…'}</option>${courses.map(c => `<option value="${uvEsc(c.id)}" ${uniUi.hours === c.id ? 'selected' : ''}>${uvEsc(c.name)}</option>`).join('')}</select></label>` : '';
    const ended = courses.filter(c => c.lectures.length && c.lectureEnd && c.lectureEnd < todayStr).length;
    const root = uvPane('module-uni-lectures', 'Lectures', slots.length && !editing ? `${Math.round(slots.reduce((a, s) => a + s.b - s.a, 0) / 60)}h a week` : '', choose,
        editing ? form(editing) : slots.length ? table()
            : `<p class="uv-none">${ended ? 'The lectures you set are over. Choose a course to set the new hours.' : courses.length ? 'Choose a course and set its hours: they fill your week and your calendar.' : 'Add your courses first.'}</p>`);
    if (!root) return;
    root.classList.toggle('has-week', Boolean(slots.length && !editing));
    const save = (c) => { syncCourseLecturesToEvents(c); saveUniData(); refreshAllConnectedViews(); };
    root.querySelector('[data-course]')?.addEventListener('change', (e) => { uniUi.hours = e.target.value; renderUniAtomLectures(); });
    uvAct(root, {
        hours(id) { uniUi.hours = id; renderUniAtomLectures(); },
        drop(id, b) { editing.lectures.splice(Number(b.dataset.i), 1); save(editing); }
    });
    if (!editing) return;
    root.querySelector('[data-from]').addEventListener('change', (e) => { editing.lectureStart = e.target.value || todayStr; save(editing); });
    root.querySelector('[data-to]').addEventListener('change', (e) => { editing.lectureEnd = e.target.value || ''; save(editing); });
    root.querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.classList.toggle('active')))));
    uvEnter(root.querySelector('[data-slot-form]'), (f) => {
        const days = [...root.querySelectorAll('[data-day].active')].map(b => Number(b.dataset.day)), start = f.get('start'), end = f.get('end');
        if (!days.length || !start || !end || end <= start) { if (typeof showToast === 'function') showToast(days.length ? 'The end is before the start' : 'Choose the days'); return; }
        editing.lectures.push({ start, end, days });
        // with no last day there would be nothing in the calendar: three months, to be changed
        if (!editing.lectureEnd || editing.lectureEnd < todayStr) { const d = parseLocalDate(todayStr); d.setMonth(d.getMonth() + 3); editing.lectureEnd = formatDate(d); }
        save(editing);
    });
}

// ---------------------------------------------------------------- exam dates and fees

function renderUniAtomAppeals() {
    const exams = (uniData.appeals || []).map(a => ({ kind: 'exam', id: a.id, date: a.date, title: a.examName, sub: `${EXAM_TEST_KINDS[a.kind] || a.session || 'Exam'}${a.time ? ` · ${a.time}` : ''}`, color: (uvCourseOf(a) || {}).color || '#b08d43' }));
    const fees = (uniData.taxes || []).map(t => ({ kind: 'fee', id: t.id, date: t.dueDate, title: t.title, sub: `€${Number(t.amount).toFixed(2)}${t.paid ? ' · paid' : ''}`, color: '#b84b4b', paid: t.paid }));
    const all = [...exams, ...fees].filter(x => x.date).sort((a, b) => a.date.localeCompare(b.date));
    const past = all.filter(x => x.paid || (x.kind === 'exam' && x.date < todayStr)).reverse(), next = all.filter(x => !past.includes(x));
    const row = (x) => {
        const n = uvDays(x.date), late = x.kind === 'fee' && !x.paid && n < 0;
        const near = late || (n >= 0 && n <= 7 && !past.includes(x)) ? 'is-close' : '', when = late ? 'late' : uvIn(n);
        return `<li class="uv-date ${past.includes(x) ? 'is-past' : ''}" data-id="${uvEsc(x.id)}" style="--c:${uvEsc(x.color)}">
            <button type="button" class="uv-day" data-act="go" data-date="${x.date}" title="Open this day"><b>${parseLocalDate(x.date).getDate()}</b><span>${uvDate(x.date, { month: 'short' })}</span></button>
            <div class="uv-date-what"><div><i class="uv-dot"></i>${uvEsc(x.title)}</div><div class="dim">${uvEsc(x.sub)}<span class="uv-in-small ${near}"> · ${when}</span></div></div>
            <span class="uv-in-days ${near || 'dim'}">${when}</span>
            ${x.kind === 'fee' && !x.paid ? '<button type="button" class="btn btn-sm" data-act="pay">Pay</button>' : ''}
            <button type="button" class="hdr-icon" data-act="${x.kind === 'fee' ? 'delFee' : 'delExam'}" aria-label="Delete ${uvEsc(x.title)}">${cxIcon('close', 14)}</button>
        </li>`;
    };
    const form = uniUi.date === 'exam' ? `<form class="uv-form" data-exam-form>
            <input name="name" class="form-control form-control-sm uv-wide" list="uv-course-names" placeholder="Course" aria-label="Course" required><datalist id="uv-course-names">${(uniData.remainingExams || []).map(c => `<option value="${uvEsc(c.name)}">`).join('')}</datalist>
            <select name="kind" class="form-control form-control-sm" aria-label="Kind">${Object.entries(EXAM_TEST_KINDS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
            <input name="date" type="date" class="form-control form-control-sm" value="${todayStr}" aria-label="Day" required><input name="time" type="time" class="form-control form-control-sm" value="09:00" aria-label="Time">
            <button type="submit" class="btn btn-primary btn-sm">Add</button></form>`
        : uniUi.date === 'fee' ? `<form class="uv-form" data-fee-form>
            <input name="title" class="form-control form-control-sm uv-wide" placeholder="Second instalment" aria-label="Fee" required><label>€ <input name="amount" type="number" step="0.01" min="0" class="form-control form-control-sm no-spinners" aria-label="Amount" required></label>
            <input name="date" type="date" class="form-control form-control-sm" value="${todayStr}" aria-label="Due" required>
            <button type="submit" class="btn btn-primary btn-sm">Add</button></form>` : '';
    const tab = (k, label) => `<button type="button" class="ghost-btn" data-act="open" data-k="${k}" aria-expanded="${uniUi.date === k}">${cxIcon(uniUi.date === k ? 'close' : 'add', 14)} ${label}</button>`;
    const root = uvPane('module-uni-appeals', 'Dates', '', tab('exam', 'Exam') + tab('fee', 'Fee'),
        `${form}${next.length ? `<ul class="uv-dates">${next.map(row).join('')}</ul>` : form ? '' : '<p class="uv-none">No exam or fee coming up.</p>'}
        ${past.length ? `<details class="uv-past"><summary>Past and paid · ${past.length}</summary><ul class="uv-dates">${past.map(row).join('')}</ul></details>` : ''}`);
    if (!root) return;
    uvAct(root, {
        open(id, b) { uniUi.date = uniUi.date === b.dataset.k ? '' : b.dataset.k; renderUniAtomAppeals(); root.querySelector('.uv-form input')?.focus({ preventScroll: true }); },
        go: (id, b) => jumpToDate(b.dataset.date),
        pay: (id) => payUniTax(id), delFee: (id) => deleteUniTax(id), delExam: (id) => deleteUniAppeal(id)
    });
    uvEnter(root.querySelector('[data-exam-form]'), (f) => {
        const name = String(f.get('name')).trim(), course = (uniData.remainingExams || []).find(c => c.name.toLowerCase() === name.toLowerCase());
        uniUi.date = '';
        if (!course) { addUniAppeal(name, f.get('date'), f.get('time'), EXAM_TEST_KINDS[f.get('kind')] || ''); renderUniAtomAppeals(); return; }
        // A date of a course you have: same path as the Prepare sheet
        saveCourseTests(course, [...courseTests(course).map(a => ({ id: a.id, kind: a.kind || 'exam', date: a.date, time: a.time })), { id: null, kind: f.get('kind'), date: f.get('date'), time: f.get('time') }]);
        saveData(); saveUniData(); refreshAllConnectedViews();
    });
    uvEnter(root.querySelector('[data-fee-form]'), (f) => { uniUi.date = ''; addUniTax(f.get('title'), f.get('amount'), f.get('date')); renderUniAtomAppeals(); });
}

// ---------------------------------------------------------------- averages and grades

function renderUniAtomLibretto() {
    const s = calculateUniStats(), passed = [...(uniData.passedExams || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const left = Math.max(0, s.targetCfu - s.totalCfu), top = s.targetCfu ? (s.weightedMean * s.totalCfu + 30 * left) / s.targetCfu * 110 / 30 : 0;
    const num = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    const root = uvPane('module-uni-libretto', 'Grades', '', `<button type="button" class="hdr-icon" data-act="add" aria-label="Add an exam you passed" title="Add an exam you passed" aria-expanded="${uniUi.passed}">${cxIcon('add', 18)}</button>`,
        `<div class="uv-nums">${num(s.count ? s.weightedMean.toFixed(2) : '–', 'weighted average')}${num(s.count ? s.base110.toFixed(1) : '–', 'out of 110')}${num(s.count, `${s.count === 1 ? 'exam' : 'exams'}${s.laudeCount ? ` (${s.laudeCount} L)` : ''}`)}</div>
        <div class="uv-cfu"><div class="uv-cfu-bar">${[...passed].reverse().map(e => `<i style="flex:${parseFloat(e.cfu) || 0} 0 0%" title="${uvEsc(`${e.name} · ${e.grade}${e.laude ? 'L' : ''} · ${e.cfu} CFU`)}"></i>`).join('')}<i class="is-left" style="flex:${left} 0 0%"></i></div>
            <div class="dim"><span>${s.totalCfu} of ${s.targetCfu} CFU</span>${s.count && left ? `<span>${top.toFixed(1)} with a 30 in all the rest</span>` : ''}</div></div>
        ${uniUi.passed ? `<form class="uv-form" data-passed-form>
            <input name="name" class="form-control form-control-sm uv-wide" placeholder="Exam" aria-label="Exam" required><input name="grade" class="form-control form-control-sm uv-grade" placeholder="30L" aria-label="Grade" required>
            <label>CFU <input name="cfu" type="number" min="1" class="form-control form-control-sm no-spinners" value="9"></label><input name="date" type="date" class="form-control form-control-sm" value="${todayStr}" aria-label="Day">
            <button type="submit" class="btn btn-primary btn-sm">Add</button></form>` : ''}
        ${passed.length ? `<ul class="uv-lines uv-grades">${passed.map(e => `<li class="uv-line" data-id="${uvEsc(e.id)}"><div class="uv-line-row"><b class="uv-mark">${uvEsc(e.grade)}${e.laude ? 'L' : ''}</b><span class="uv-line-name">${uvEsc(e.name)}</span><span class="dim uv-line-cfu">${uvEsc(e.cfu)} CFU</span><span class="dim uv-line-next">${e.date ? uvDate(e.date, { month: 'short', year: 'numeric' }) : ''}</span>
            <div class="uv-tools"><button type="button" class="hdr-icon" data-act="del" aria-label="Remove ${uvEsc(e.name)}">${cxIcon('close', 14)}</button></div></div></li>`).join('')}</ul>` : uniUi.passed ? '' : '<p class="uv-none">The exams you pass go here, with your average.</p>'}`);
    if (!root) return;
    uvAct(root, {
        add() { uniUi.passed = !uniUi.passed; renderUniAtomLibretto(); root.querySelector('.uv-form input')?.focus({ preventScroll: true }); },
        del(id) {
            const e = passed.find(x => x.id === id);
            if (!e || !confirm(`Remove "${e.name}" from your grades?`)) return;
            uniData.passedExams = uniData.passedExams.filter(x => x.id !== id);
            saveUniData();
            renderUniDashboard();
        }
    });
    uvEnter(root.querySelector('[data-passed-form]'), (f) => { uniUi.passed = false; recordPassedExam(f.get('name'), f.get('grade'), f.get('cfu'), f.get('date')); });
}
