// --- js/modules/calendar.js ---
// THE CALENDAR: the month and the agenda.
//   cal_grid   (#module-cal-grid)   the month. It fills its pane: what is on is written in the days,
//              and an event can be dragged to another day. In a small pane, marks instead of words
//   cal_agenda (#module-cal-agenda) the day you pick, a field to add to it, and what comes after
// On the phone the two are one page, month above and agenda below.

const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let calShowWeekly = cortexStore.getItem('cortex_cal_weekly') !== '0';      // lectures, gym and what else comes back every week

// ---------------------------------------------------------------- what is on a day

// Events are stored with a tag of where they come from: "[LEZ] Analysis" reads "Analysis"
function eventTitle(e) {
    return String((e && e.title) || '')
        .replace(/^(\[LEZ\]|Lecture ·)\s*/i, '').replace(/^\[APPELLO\]\s*/i, 'Exam · ').replace(/^\[TASSA UNI\]\s*/i, 'Fee · ')
        .replace(/^\[([^\]]{2,30})\]\s*/, (m, w) => `${w.charAt(0)}${w.slice(1).toLowerCase()} · `);
}
function calendarDay(dateStr) {
    const out = [];
    specificEvents.forEach(e => {
        if (e && e.date === dateStr) out.push({ id: e.id, title: eventTitle(e), start: e.start || '', end: e.end || '', color: e.color || '#b84b4b', weekly: e.uniRole === 'lecture', event: e });
    });
    const day = parseLocalDate(dateStr).getDay();
    (typeof templates !== 'undefined' ? templates : []).forEach(t => {
        if (!t || !Array.isArray(t.timeWindows) || !t.timeWindows.length || !isTaskActiveOnDate(t, dateStr)) return;
        t.timeWindows.forEach(w => {
            if (!w || !w.start || !w.days || !w.days.includes(day)) return;
            if (typeof plannerExceptions !== 'undefined' && plannerExceptions[`${t.id}_${dateStr}_${w.start}`]) return;
            out.push({ id: t.id, title: taskTitleOn(t, dateStr), start: w.start, end: w.end || '', color: t.color || '#ffffff', weekly: true });
        });
    });
    return out.sort((a, b) => (a.start || '').localeCompare(b.start || '') || a.title.localeCompare(b.title));
}
const calendarTime = (x) => (x.start ? (x.end ? `${x.start}–${x.end}` : x.start) : 'all day');

// "dentist 15:00", "15-17 lab", "call Anna at 9" → a title and its hours
function parseQuickEvent(text) {
    const pad = (n) => String(n).padStart(2, '0');
    let t = ` ${String(text || '').trim()} `, start = '', end = '';
    const range = /\s(?:from |dalle |h)?(\d{1,2})(?:[:.](\d{2}))?\s?[-–]\s?(\d{1,2})(?:[:.](\d{2}))?\s/i.exec(t);
    const one = /\s(?:at |alle |ore |h)(\d{1,2})(?:[:.](\d{2}))?\s|\s(\d{1,2})[:.](\d{2})\s/i.exec(t);
    const ok = (h, m) => h < 24 && m < 60;
    if (range && ok(+range[1], +(range[2] || 0)) && ok(+range[3], +(range[4] || 0))) {
        start = `${pad(range[1])}:${range[2] || '00'}`; end = `${pad(range[3])}:${range[4] || '00'}`;
        t = t.replace(range[0], ' ');
    } else if (one) {
        const h = +(one[1] || one[3]), m = +(one[2] || one[4] || 0);
        if (ok(h, m)) { start = `${pad(h)}:${pad(m)}`; end = `${pad(Math.min(23, h + 1))}:${pad(h >= 23 ? 59 : m)}`; t = t.replace(one[0], ' '); }
    }
    if (end && end <= start) end = '';
    return { title: t.replace(/\s+/g, ' ').trim(), start: start || null, end: end || null };
}

function calendarChanged() {
    saveData();
    renderCalendar();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
}
// An exam or a fee lives in University too: its date moves there as well
function moveEvent(ev, dateStr) {
    ev.date = dateStr;
    if (typeof uniData === 'undefined') return;
    const exam = (uniData.appeals || []).find(a => a.eventId === ev.id), fee = (uniData.taxes || []).find(t => t.eventId === ev.id);
    if (exam) exam.date = dateStr;
    if (fee) fee.dueDate = dateStr;
    if (exam || fee) { saveUniData(); if (typeof renderUniDashboard === 'function') renderUniDashboard(); }
}

// ---------------------------------------------------------------- the small card of an event

let activeEventPopoverEl = null;

function closeEventQuickEditPopover() {
    if (!activeEventPopoverEl) return;
    activeEventPopoverEl.remove();
    activeEventPopoverEl = null;
}

document.addEventListener('mousedown', (e) => {
    if (activeEventPopoverEl && !activeEventPopoverEl.contains(e.target) && !e.target.closest('.ev-edit-trigger')) closeEventQuickEditPopover();
});

function openEventQuickEditPopover(eventId, anchorEl) {
    const ev = specificEvents.find(x => x.id === eventId);
    if (!ev || !anchorEl) return;
    if (ev.extFeed && typeof explainImportedEvent === 'function') { explainImportedEvent(ev); return; }
    const same = activeEventPopoverEl && activeEventPopoverEl.dataset.eventId === eventId;
    closeEventQuickEditPopover();
    if (same) return;

    const pop = document.createElement('form');
    pop.dataset.eventId = eventId;
    pop.className = 'ev-pop ev-card';
    const colours = ['#b84b4b', '#5f7a61', '#4c5b73', '#b08d43', '#725b7a', '#ffffff', '#6e7073'];
    pop.innerHTML = `
        <input type="text" class="form-control form-control-sm" data-title value="${escapeHtml(ev.title)}" placeholder="What" aria-label="Title">
        <input type="date" class="form-control form-control-sm" data-date value="${escapeHtml(ev.date)}" aria-label="Day">
        <div class="ev-card-row">
            <input type="time" class="form-control form-control-sm" data-start value="${ev.start || ''}" aria-label="From">
            <span class="dim">–</span>
            <input type="time" class="form-control form-control-sm" data-end value="${ev.end || ''}" aria-label="To">
        </div>
        <div class="ev-card-row ev-card-colours" role="radiogroup" aria-label="Colour">
            ${colours.map(c => `<button type="button" role="radio" aria-checked="${ev.color === c}" data-col="${c}" style="--c:${c}" aria-label="${c}"></button>`).join('')}
            <input type="color" data-own value="${/^#[0-9a-f]{6}$/i.test(ev.color || '') ? ev.color : '#b84b4b'}" aria-label="Another colour">
        </div>
        <div class="ev-card-row ev-card-foot">
            <button type="button" class="ghost-btn danger" data-del>Delete</button>
            <button type="submit" class="btn btn-primary btn-sm">Save</button>
        </div>`;
    const $ = (s) => pop.querySelector(s);
    let colour = ev.color || '#b84b4b';
    pop.querySelectorAll('[data-col]').forEach(b => b.addEventListener('click', () => {
        colour = b.dataset.col;
        pop.querySelectorAll('[data-col]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
    }));
    $('[data-own]').addEventListener('input', (e) => { colour = e.target.value; pop.querySelectorAll('[data-col]').forEach(x => x.setAttribute('aria-checked', 'false')); });
    pop.addEventListener('submit', (e) => {
        e.preventDefault();
        const st = $('[data-start]').value, en = $('[data-end]').value, date = $('[data-date]').value;
        ev.title = $('[data-title]').value.trim() || ev.title;
        ev.start = st || null;
        ev.end = st && !en ? parseQuickEvent(`x ${st}`).end : en || null;
        ev.color = colour;
        if (date && date !== ev.date) moveEvent(ev, date);
        closeEventQuickEditPopover();
        calendarChanged();
    });
    $('[data-del]').addEventListener('click', () => { closeEventQuickEditPopover(); deleteEvent(ev.id); });
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEventQuickEditPopover(); } });

    document.body.appendChild(pop);
    const r = anchorEl.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left)))}px`;
    pop.style.top = `${Math.round(r.bottom + 6 + h < innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - h - 6))}px`;
    activeEventPopoverEl = pop;
}

// ---------------------------------------------------------------- moving around

function selectDate(dateStr) {
    selectedDateStr = dateStr;
    const d = parseLocalDate(dateStr);
    if (d.getMonth() !== currentCalendarDate.getMonth() || d.getFullYear() !== currentCalendarDate.getFullYear()) currentCalendarDate = new Date(d.getFullYear(), d.getMonth(), 1);
    if (typeof planBuilderDateStr !== 'undefined') planBuilderDateStr = dateStr < todayStr ? todayStr : dateStr;
    renderCalendar();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
    if (typeof renderDiet === 'function') renderDiet();
    if (typeof renderGymDashboard === 'function') renderGymDashboard();
}

function changeMonth(dir) {
    currentCalendarDate.setMonth(currentCalendarDate.getMonth() + dir);
    renderCalendar();
}

// ---------------------------------------------------------------- the month

// The weeks of the month, Monday to Sunday, whole
function monthDays(anchor) {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1), last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const before = (first.getDay() + 6) % 7, weeks = Math.ceil((before + last.getDate()) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => {
        const d = new Date(first.getFullYear(), first.getMonth(), 1 - before + i);
        return { date: formatDate(d), n: d.getDate(), out: d.getMonth() !== first.getMonth(), weekend: (d.getDay() + 6) % 7 > 4 };
    });
}

// How many lines fit in a day depends on the pane: the days are drawn again when it changes size
const CAL_LINE = 23, CAL_NUMBER = 32;
let calShape = '';
const calEye = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    const grid = document.querySelector('#module-cal-grid .cal-grid');
    if (grid && grid.offsetWidth && shapeOf(grid).key !== calShape) fillMonth(grid);
}) : null;
function shapeOf(grid) {
    const weeks = monthDays(currentCalendarDate).length / 7;
    const words = grid.clientWidth / 7 >= 88 && grid.clientHeight / weeks >= 56;
    const lines = words ? Math.max(1, Math.floor((grid.clientHeight / weeks - CAL_NUMBER - 4) / CAL_LINE)) : 0;
    return { weeks, words, lines, key: `${weeks}:${lines}` };
}

function renderCalendarAtomGrid() {
    const root = document.getElementById('module-cal-grid');
    if (!root) return;
    const phone = document.body.classList.contains('mobile-view-mode');
    const now = parseLocalDate(todayStr), here = now.getMonth() === currentCalendarDate.getMonth() && now.getFullYear() === currentCalendarDate.getFullYear();
    const typing = phone && document.activeElement && root.contains(document.activeElement) && document.activeElement.matches('[data-add]') ? document.activeElement.value : null;
    root.innerHTML = `
        <div class="cal ${phone ? 'is-phone' : ''}">
            <div class="cal-head">
                <div class="cal-title"><b>${CAL_MONTHS[currentCalendarDate.getMonth()]}</b> <span class="dim">${currentCalendarDate.getFullYear()}</span></div>
                <div class="cal-nav">
                    <button type="button" class="hdr-icon" data-go="-1" aria-label="Previous month">${cxIcon('left', 18)}</button>
                    <button type="button" class="btn btn-sm" data-today ${here && selectedDateStr === todayStr ? 'disabled' : ''}>Today</button>
                    <button type="button" class="hdr-icon" data-go="1" aria-label="Next month">${cxIcon('right', 18)}</button>
                </div>
                <span class="u-grow"></span>
                ${phone ? '' : `<button type="button" class="ghost-btn cal-weekly" data-weekly aria-pressed="${calShowWeekly}" title="Lectures, gym and what else comes back every week">${cxIcon(calShowWeekly ? 'eye' : 'eyeOff', 16)} Every week</button>`}
                <button type="button" class="ghost-btn lab-bridge" onclick="syncExternalCalendarsNow(true)" title="Personal bridge (Labs)">Bridge</button>
                <button type="button" class="hdr-icon" onclick="openCalendarConnect()" aria-label="Connect a calendar" title="Connect Google, Apple or Outlook calendars">${cxIcon('link', 16)}</button>
            </div>
            <div class="cal-days" aria-hidden="true">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<span>${d}</span>`).join('')}</div>
            <div class="cal-grid" role="grid" aria-label="${CAL_MONTHS[currentCalendarDate.getMonth()]}"></div>
            ${phone ? '<div class="cal-agenda"></div>' : ''}
        </div>`;
    root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => changeMonth(Number(b.dataset.go))));
    root.querySelector('[data-today]').addEventListener('click', () => selectDate(todayStr));
    root.querySelector('[data-weekly]')?.addEventListener('click', () => {
        calShowWeekly = !calShowWeekly;
        cortexStore.setItem('cortex_cal_weekly', calShowWeekly ? '1' : '0');
        renderCalendar();
    });
    fillMonth(root.querySelector('.cal-grid'));
    if (phone) {
        fillAgenda(root.querySelector('.cal-agenda'));
        if (typing !== null) { const add = root.querySelector('[data-add]'); add.value = typing; add.focus({ preventScroll: true }); }
    }
    if (calEye) { calEye.disconnect(); calEye.observe(root); }
}

function fillMonth(grid) {
    if (!grid) return;
    const days = monthDays(currentCalendarDate);
    grid.style.setProperty('--weeks', days.length / 7);
    const { words, lines, key } = shapeOf(grid);
    calShape = key;
    const esc = (s) => escapeHtml(String(s));
    grid.classList.toggle('is-small', !words);
    grid.innerHTML = days.map(d => {
        const all = calendarDay(d.date);
        // when not everything fits, what happens once comes before what comes back every week
        const on = [...all.filter(x => !x.weekly), ...(words && calShowWeekly ? all.filter(x => x.weekly) : [])];
        const fit = on.length > lines ? Math.max(0, lines - 1) : on.length;
        const shown = words ? on.slice(0, fit).sort((a, b) => (a.start || '').localeCompare(b.start || '')) : [];
        const chip = (x) => `<span class="cal-ev ${x.weekly ? 'is-weekly' : ''} ${x.event ? 'ev-edit-trigger' : ''}" style="--c:${esc(x.color)}" ${x.event ? `data-ev="${esc(x.id)}" ${x.event.extFeed ? '' : 'draggable="true"'}` : ''} title="${esc(`${x.title} · ${calendarTime(x)}`)}"><span class="cal-ev-name">${esc(x.title)}</span>${x.start ? `<span class="cal-ev-at">${x.start}</span>` : ''}</span>`;
        const inner = words
            ? shown.map(chip).join('') + (on.length > fit ? `<span class="cal-more">+${on.length - fit} more</span>` : '')
            : on.length ? `<span class="cal-marks">${on.slice(0, 4).map(x => `<i style="--c:${esc(x.color)}"></i>`).join('')}</span>` : '';
        const cls = ['cal-day', d.out && 'is-out', d.weekend && 'is-weekend', d.date === todayStr && 'is-today', d.date === selectedDateStr && 'is-picked', d.date < todayStr && 'is-past'].filter(Boolean).join(' ');
        return `<div class="${cls}" role="gridcell" data-date="${d.date}" tabindex="${d.date === selectedDateStr ? 0 : -1}" aria-selected="${d.date === selectedDateStr}" aria-label="${esc(prettyAgendaDate(d.date))}${on.length ? `, ${on.length} on` : ''}"><span class="cal-n">${d.n}</span>${inner}</div>`;
    }).join('');
}

// One set of listeners on the pane: the days inside are drawn again and again
function wireMonth() {
    const root = document.getElementById('module-cal-grid');
    if (!root) return;
    const dayOf = (e) => e.target.closest && e.target.closest('.cal-day');
    root.addEventListener('click', (e) => {
        const day = dayOf(e), chip = day && e.target.closest('[data-ev]');
        if (chip) openEventQuickEditPopover(chip.dataset.ev, chip);
        else if (day) selectDate(day.dataset.date);
    });
    // twice on a day: write there
    root.addEventListener('dblclick', (e) => {
        if (dayOf(e) && !e.target.closest('[data-ev]')) document.querySelector('#app-content-wrapper [data-add]')?.focus();
    });
    root.addEventListener('keydown', (e) => {
        const day = dayOf(e), by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (!day || e.target !== day || !by) return;
        e.preventDefault();
        const d = parseLocalDate(day.dataset.date);
        d.setDate(d.getDate() + by);
        selectDate(formatDate(d));
        root.querySelector('.cal-day.is-picked')?.focus();
    });
    // an event dragged to another day
    let dragged = null;
    const clear = (but) => root.querySelectorAll('.is-over').forEach(x => { if (x !== but) x.classList.remove('is-over'); });
    root.addEventListener('dragstart', (e) => {
        const chip = e.target.closest && e.target.closest('[data-ev]');
        dragged = chip ? chip.dataset.ev : null;
        if (!dragged) return;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', chip.textContent);
        closeEventQuickEditPopover();
    });
    root.addEventListener('dragover', (e) => {
        const day = dragged && dayOf(e);
        clear(day);
        if (day) { e.preventDefault(); day.classList.add('is-over'); }
    });
    root.addEventListener('dragend', () => { dragged = null; clear(); });
    root.addEventListener('drop', (e) => {
        const day = dayOf(e), ev = dragged && specificEvents.find(x => x.id === dragged);
        dragged = null;
        if (!day || !ev || ev.date === day.dataset.date) return;
        e.preventDefault();
        const was = ev.date;
        moveEvent(ev, day.dataset.date);
        calendarChanged();
        if (typeof cortexActionToast === 'function') cortexActionToast(`${eventTitle(ev)} · ${prettyAgendaDate(ev.date)}`, () => { moveEvent(ev, was); calendarChanged(); });
    });
}

// ---------------------------------------------------------------- the agenda

function prettyAgendaDate(dateStr) {
    const d = new Date(dateStr + 'T12:00:00');
    if (isNaN(d)) return dateStr;
    return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
function daysFromToday(dateStr) {
    const n = Math.round((parseLocalDate(dateStr) - parseLocalDate(todayStr)) / 864e5);
    return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`;
}

function fillAgenda(host) {
    if (!host) return;
    const esc = (s) => escapeHtml(String(s)), day = calendarDay(selectedDateStr);
    const row = (x) => `
        <li class="cal-item ${x.weekly ? 'is-weekly' : ''} ${x.event ? 'ev-edit-trigger' : ''}" style="--c:${esc(x.color)}" ${x.event ? `data-ev="${esc(x.id)}" tabindex="0" role="button"` : ''}>
            <span class="cal-item-at">${calendarTime(x)}</span><span class="cal-item-name">${esc(x.title)}</span>
            ${x.event && x.event.extFeed ? '<span class="dim" title="From a connected calendar">linked</span>' : ''}
        </li>`;
    // what comes after the day you are on: events only, the next ones
    const next = specificEvents.filter(e => e && e.date > selectedDateStr && e.uniRole !== 'lecture')
        .sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || ''))).slice(0, 14);
    const old = host.querySelector('[data-add]'), typing = old && document.activeElement === old ? old.value : null;
    host.innerHTML = `
        <div class="cal-head">
            <div class="cal-title"><b>${esc(prettyAgendaDate(selectedDateStr))}</b> <span class="dim">${daysFromToday(selectedDateStr)}</span></div>
        </div>
        <form class="cal-add">
            <input type="text" class="form-control" data-add placeholder="Dentist 15:00" aria-label="Add to this day" autocomplete="off" enterkeyhint="done">
            <button type="submit" class="btn btn-sm">Add</button>
            <button type="button" class="hdr-icon" data-full aria-label="Add with all the details" title="All the details">${cxIcon('more', 16)}</button>
        </form>
        ${day.length ? `<ul class="cal-list">${day.map(row).join('')}</ul>` : '<p class="cal-none">Nothing on.</p>'}
        ${next.length ? `<h3 class="cal-sub">After that</h3><ul class="cal-list">${next.map(e => `
            <li class="cal-item is-next" style="--c:${esc(e.color || '#b84b4b')}" data-go-day="${e.date}" tabindex="0" role="button">
                <span class="cal-item-at">${parseLocalDate(e.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                <span class="cal-item-name">${esc(eventTitle(e))}</span><span class="dim">${e.start || ''}</span>
            </li>`).join('')}</ul>` : ''}`;
    const add = host.querySelector('[data-add]');
    if (typing !== null) { add.value = typing; add.focus({ preventScroll: true }); }
    host.querySelector('.cal-add').addEventListener('submit', (e) => {
        e.preventDefault();
        const q = parseQuickEvent(add.value);
        if (!q.title) { add.focus(); return; }
        add.value = '';
        specificEvents.push({ id: 'e_' + Date.now(), title: q.title, date: selectedDateStr, start: q.start, end: q.end, color: '#b84b4b' });
        calendarChanged();
    });
    host.querySelector('[data-full]').addEventListener('click', () => {
        const q = parseQuickEvent(add.value);
        openCreationModal('event');
        if (!q.title) return;
        document.getElementById('e-title').value = q.title;
        if (q.start) document.getElementById('e-start').value = q.start;
        if (q.end) document.getElementById('e-end').value = q.end;
    });
    host.querySelectorAll('[data-ev], [data-go-day]').forEach(li => {
        const act = () => { if (li.dataset.ev) openEventQuickEditPopover(li.dataset.ev, li); else selectDate(li.dataset.goDay); };
        li.addEventListener('click', act);
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter') act(); });
    });
}

function renderCalendarAtomAgenda() {
    const root = document.getElementById('module-cal-agenda');
    if (!root) return;
    if (!root.firstElementChild || !root.firstElementChild.classList.contains('cal-agenda')) root.innerHTML = '<div class="cal-agenda"></div>';
    fillAgenda(root.firstElementChild);
}

function renderCalendar() {
    renderCalendarAtomGrid();
    renderCalendarAtomAgenda();
}
function renderCalendarDaySummary() { renderCalendarAtomAgenda(); }

window.addEventListener('DOMContentLoaded', () => { wireMonth(); renderCalendar(); });
