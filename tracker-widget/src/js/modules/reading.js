// --- js/modules/reading.js ---
// READING: the book you are reading, how many pages a night you want to read, and how many you did.
//
// You read in bed, so you log the next day: before 15:00 the log is for "last night" (yesterday),
// later it is for tonight. Say where you stopped ("to page 150") or how many pages ("20"): Cortex
// knows where you were, works out the pages, and tells you when you will finish at your pace and
// at your goal's. Command bar: "read 20", "letto fino a 150", "letto da 132 a 150 ieri".
//
// Synced state: readingData (js/core/state.js)
//   books: [{ id, title, author, pages, startPage, status: reading|queue|done|paused, addedAt, startedAt, finishedAt, targetDate }]
//   log:   { 'YYYY-MM-DD': [{ id, bookId, from, to, pages, none }] }
//   goal:  { pagesPerDay, booksPerYear, time, minutes }
// Also: Today → Coming up (the "last night?" row), Apple Calendar (js/core/apple-calendar.js).

(function () {
    'use strict';

    const NIGHT_SWITCH_HOUR = 15;          // before this hour, a log is for last night
    const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    let logDay = null;                     // the day the log form writes to (null = automatic)
    let editingBookId = null;              // book form open ('' = new book)
    let showGoal = false;

    const R = () => readingData;
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const say = (m) => { if (typeof showToast === 'function') showToast(m); };
    const now = () => (typeof getNow === 'function' ? getNow() : new Date());
    const today = () => (typeof todayStr !== 'undefined' ? todayStr : fmt(now()));

    function fmt(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
    function parse(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
    function addDays(s, n) { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); }
    function daysBetween(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
    function label(s) {
        const t = today();
        if (s === t) return 'Today';
        if (s === addDays(t, -1)) return 'Yesterday';
        if (s === addDays(t, 1)) return 'Tomorrow';
        const d = parse(s);
        return `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
    }
    // "last night" before 15:00, "tonight" after
    function defaultLogDay() { return now().getHours() < NIGHT_SWITCH_HOUR ? addDays(today(), -1) : today(); }
    function nightName(s) {
        const t = today();
        if (s === t) return now().getHours() < NIGHT_SWITCH_HOUR ? 'Today' : 'Tonight';
        if (s === addDays(t, -1)) return 'Last night';
        return label(s);
    }

    // ------------------------------------------------------------------ books
    const books = () => R().books;
    const book = (id) => books().find(b => b.id === id) || null;
    const current = () => books().find(b => b.status === 'reading') || null;
    const queue = () => books().filter(b => b.status === 'queue');
    const finished = () => books().filter(b => b.status === 'done').sort((a, b) => String(b.finishedAt || '').localeCompare(String(a.finishedAt || '')));
    const paused = () => books().filter(b => b.status === 'paused');

    function entries() {
        const out = [];
        Object.keys(R().log).forEach(d => (R().log[d] || []).forEach(e => { if (e) out.push(Object.assign({ date: d }, e)); }));
        return out.sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0));
    }
    // The last page you read in a book (0 = not started)
    function bookmark(b) {
        if (!b) return 0;
        let p = Math.max(0, (parseInt(b.startPage, 10) || 1) - 1);
        entries().forEach(e => { if (e.bookId === b.id && Number(e.to) > p) p = Number(e.to); });
        return b.pages ? Math.min(p, b.pages) : p;
    }
    function pagesOn(d, bookId) {
        return (R().log[d] || []).reduce((s, e) => s + (e && (!bookId || e.bookId === bookId) ? (Number(e.pages) || 0) : 0), 0);
    }
    const loggedOn = (d) => Array.isArray(R().log[d]) && R().log[d].length > 0;

    // ------------------------------------------------------------------ numbers
    function stats() {
        const t = today();
        const goal = Math.max(1, parseInt(R().goal.pagesPerDay, 10) || 20);
        // today counts only once you logged it: the night is not over
        const countToday = pagesOn(t) > 0;
        let streak = 0;
        for (let d = countToday ? t : addDays(t, -1), g = 0; g < 3650 && pagesOn(d) > 0; d = addDays(d, -1), g++) streak++;
        let best = 0, run = 0;
        const days = Object.keys(R().log).sort();
        if (days.length) {
            for (let d = days[0], g = 0; d <= t && g < 3650; d = addDays(d, 1), g++) {
                if (pagesOn(d) > 0) { run++; best = Math.max(best, run); } else run = 0;
            }
        }
        const last7From = countToday ? addDays(t, -6) : addDays(t, -7);
        const last7To = countToday ? t : addDays(t, -1);
        let sum7 = 0;
        for (let d = last7From; d <= last7To; d = addDays(d, 1)) sum7 += pagesOn(d);
        const avg7 = Math.round((sum7 / 7) * 10) / 10;
        const dow = (parse(t).getDay() + 6) % 7;            // Monday = 0
        const monday = addDays(t, -dow);
        let week = 0;
        for (let d = monday; d <= t; d = addDays(d, 1)) week += pagesOn(d);
        const year = String(parse(t).getFullYear());
        const doneThisYear = finished().filter(b => String(b.finishedAt || '').startsWith(year)).length;
        return { goal, streak, best, avg7, sum7, week, weekGoal: goal * 7, weekDays: dow + 1, doneThisYear, countToday };
    }

    // When the current book ends: at your goal, at your pace of the last 7 nights, and what a target date needs
    function forecast(b) {
        if (!b || !b.pages) return null;
        const st = stats();
        const left = Math.max(0, b.pages - bookmark(b));
        if (!left) return { left: 0 };
        const t = today();
        const from = st.countToday ? addDays(t, 1) : t;    // tonight still counts if you have not read yet
        const atGoal = addDays(from, Math.ceil(left / st.goal) - 1);
        const atPace = st.avg7 > 0 ? addDays(from, Math.ceil(left / st.avg7) - 1) : null;
        let need = null;
        if (b.targetDate && b.targetDate >= from) need = Math.ceil(left / (daysBetween(from, b.targetDate) + 1));
        return { left, atGoal, atPace, need, nights: Math.ceil(left / st.goal) };
    }

    // ------------------------------------------------------------------ changes
    function save() {
        if (typeof saveReadingData === 'function') saveReadingData();
        refresh();
    }
    function refresh() {
        renderReadingModule();
        if (typeof renderTodayModule === 'function') renderTodayModule();
    }

    // { from, to } or { pages } on a day for a book. Returns the entry, or a string with the problem.
    function addLog(dateStr, bookId, input) {
        const b = book(bookId);
        if (!b) return 'Add the book you are reading first.';
        const mark = bookmark(b);
        let from = input.from !== undefined && input.from !== '' && !isNaN(input.from) ? parseInt(input.from, 10) : mark;
        let to = input.to !== undefined && input.to !== '' && !isNaN(input.to) ? parseInt(input.to, 10) : null;
        let pages = input.pages !== undefined && input.pages !== '' && !isNaN(input.pages) ? parseInt(input.pages, 10) : null;
        if (to === null && pages === null) return 'Write the page you reached, or how many pages.';
        if (to === null) to = from + pages;
        pages = to - from;
        if (pages <= 0) return `Page ${to} is not after page ${from}.`;
        if (b.pages && to > b.pages) { to = b.pages; pages = to - from; }
        if (pages > 800) return 'That is a lot of pages for one night: check the numbers.';
        const e = { id: uid('rl_'), bookId: b.id, from, to, pages, at: Date.now() };
        const list = (R().log[dateStr] || []).filter(x => !(x && x.none));
        list.push(e);
        R().log[dateStr] = list;
        if (!b.startedAt || dateStr < b.startedAt) b.startedAt = dateStr;
        if (b.status === 'queue' || b.status === 'paused') b.status = 'reading';
        let finishedNow = false;
        if (b.pages && to >= b.pages && b.status !== 'done') {
            b.status = 'done';
            b.finishedAt = dateStr;
            finishedNow = true;
        }
        save();
        const st = stats();
        if (finishedNow) {
            const took = b.startedAt ? daysBetween(b.startedAt, dateStr) + 1 : null;
            const nxt = queue()[0];
            say(`[READING] Finished "${b.title}"${took ? ` in ${took} days` : ''} 🎉${nxt ? ` Next up: ${nxt.title}` : ''}`);
        } else {
            say(`[READING] ${nightName(dateStr)}: ${pages} pages (p. ${from}→${to})${pages >= st.goal ? ' · goal ✓' : ` · ${st.goal - pages} short of the goal`}${st.streak > 1 ? ` · ${st.streak} nights in a row` : ''}`);
        }
        return e;
    }
    function markNone(dateStr) {
        R().log[dateStr] = [{ id: uid('rl_'), none: true, pages: 0, at: Date.now() }];
        save();
        say(`[READING] ${nightName(dateStr)}: no reading. Tonight is a new one.`);
    }
    function removeLog(dateStr, id) {
        const list = (R().log[dateStr] || []).filter(e => e && e.id !== id);
        if (list.length) R().log[dateStr] = list; else delete R().log[dateStr];
        // a book finished by that entry is not finished anymore
        books().forEach(b => {
            if (b.status === 'done' && b.pages && bookmark(b) < b.pages) { b.status = 'reading'; delete b.finishedAt; }
        });
        save();
    }

    function saveBook(form) {
        const title = String(form.title || '').trim();
        if (!title) return 'The book needs a title.';
        const pages = parseInt(form.pages, 10) || 0;
        const startPage = Math.max(1, parseInt(form.startPage, 10) || 1);
        let b = form.id ? book(form.id) : null;
        if (!b) {
            b = { id: uid('bk_'), addedAt: today(), status: current() ? 'queue' : 'reading' };
            if (b.status === 'reading') b.startedAt = today();
            books().push(b);
        }
        Object.assign(b, { title, author: String(form.author || '').trim(), pages, startPage, targetDate: form.targetDate || '' });
        if (b.status === 'done' && pages && bookmark(b) < pages) { b.status = 'reading'; delete b.finishedAt; }
        save();
        return b;
    }
    function setStatus(id, status) {
        const b = book(id);
        if (!b) return;
        if (status === 'reading') {
            books().forEach(x => { if (x.status === 'reading' && x.id !== id) x.status = 'paused'; });
            if (!b.startedAt) b.startedAt = today();
            if (b.status === 'done') delete b.finishedAt;
        }
        if (status === 'done') b.finishedAt = b.finishedAt || today();
        b.status = status;
        save();
    }
    function deleteBook(id) {
        const b = book(id);
        if (!b) return;
        const n = entries().filter(e => e.bookId === id).length;
        if (!confirm(`Delete "${b.title}"${n ? ` and its ${n} logged night${n === 1 ? '' : 's'}` : ''}?`)) return;
        R().books = books().filter(x => x.id !== id);
        Object.keys(R().log).forEach(d => {
            const list = (R().log[d] || []).filter(e => e && e.bookId !== id);
            if (list.length) R().log[d] = list; else delete R().log[d];
        });
        save();
    }

    // ------------------------------------------------------------------ the command bar
    // "20", "20 pagine", "fino a 150", "to page 150", "da 132 a 150", "ieri", "stasera", "niente"
    function parseCommand(text) {
        let s = String(text || '').toLowerCase().trim();
        let date = null;
        if (/\b(ieri|yesterday|stanotte|last night|ieri sera)\b/.test(s)) date = addDays(today(), -1);
        else if (/\b(oggi|today|stasera|tonight)\b/.test(s)) date = today();
        else {
            const m = s.match(/\b(\d{4}-\d{2}-\d{2})\b/);
            if (m) date = m[1];
        }
        s = s.replace(/\b(ieri sera|ieri|yesterday|stanotte|last night|oggi|today|stasera|tonight|\d{4}-\d{2}-\d{2})\b/g, ' ');
        if (/\b(niente|nothing|none|no)\b/.test(s) || /^\s*0\s*$/.test(s)) return { date, none: true };
        const P = '(?:p\\.?|pag\\.?|pagina|page)?\\s*';
        let m = s.match(new RegExp(`(?:da|from|dalla)?\\s*${P}(\\d+)\\s*(?:a|to|alla|-|–|→)\\s*${P}(\\d+)`));
        if (m) return { date, from: parseInt(m[1], 10), to: parseInt(m[2], 10) };
        m = s.match(new RegExp(`(?:fino a|fino alla|up to|to|a|alla|→)\\s*${P}(\\d+)`));
        if (m) return { date, to: parseInt(m[1], 10) };
        m = s.match(/(\d+)\s*(?:pagine|pages|pag|p)?\b/);
        if (m) return { date, pages: parseInt(m[1], 10) };
        return null;
    }
    function describeCommand(text) {
        const c = parseCommand(text);
        const b = current();
        if (!b) return '[READING] Add the book you are reading first (Study → Reading)';
        if (!c) return '[READING] e.g. "read 20", "read to 150", "read 132 to 150 yesterday"';
        const d = c.date || defaultLogDay();
        if (c.none) return `[READING] ${nightName(d)}: no reading`;
        const from = c.from !== undefined ? c.from : bookmark(b);
        const to = c.to !== undefined ? c.to : from + (c.pages || 0);
        return `[READING] ${nightName(d)}: ${b.title} p. ${from}→${to} (${to - from} pages)`;
    }
    function fromCommand(text) {
        const c = parseCommand(text);
        if (!c) { navigateToReading(); return false; }
        const d = c.date || defaultLogDay();
        if (c.none) { markNone(d); return true; }
        const b = current();
        if (!b) { say('[READING] Add the book you are reading first.'); navigateToReading(); return false; }
        const r = addLog(d, b.id, c);
        if (typeof r === 'string') { say('[READING] ' + r); return false; }
        return true;
    }
    function navigateToReading() {
        if (typeof navigateToSection === 'function') navigateToSection('study', 'reading');
        else if (typeof summonModule === 'function') summonModule('reading');
    }

    // ------------------------------------------------------------------ the module
    function bar(pct) {
        return `<span class="rd-bar"><span style="width:${Math.max(0, Math.min(100, pct))}%"></span></span>`;
    }

    function logFormHtml(b) {
        const d = logDay || defaultLogDay();
        const t = today();
        const y = addDays(t, -1);
        const mark = bookmark(b);
        const onDay = (R().log[d] || []).filter(Boolean);
        const dayBtn = (val, txt) => `<button type="button" class="btn btn-sm ${d === val ? 'btn-primary' : ''}" data-rd-day="${val}">${txt}</button>`;
        return `
            <div class="rd-log">
                <div class="rd-log-days">
                    ${dayBtn(y, 'Last night')}
                    ${dayBtn(t, now().getHours() < NIGHT_SWITCH_HOUR ? 'Today' : 'Tonight')}
                    <input type="date" class="form-control form-control-sm rd-date" data-rd-date value="${esc(d)}" max="${esc(t)}" aria-label="Day">
                </div>
                <div class="rd-log-row">
                    <label class="rd-field">from p.<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-rd-from value="${mark}" min="0"></label>
                    <label class="rd-field">to p.<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-rd-to placeholder="${mark + (parseInt(R().goal.pagesPerDay, 10) || 20)}" min="0" ${b.pages ? `max="${b.pages}"` : ''}></label>
                    <span class="rd-or">or</span>
                    <label class="rd-field">pages<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-rd-pages placeholder="${parseInt(R().goal.pagesPerDay, 10) || 20}" min="1"></label>
                    <button type="button" class="btn btn-primary btn-sm" data-rd-save aria-label="Save ${esc(nightName(d).toLowerCase())}">Save</button>
                </div>
                <div class="rd-log-row rd-quick">
                    ${[10, 20, 30, 50].map(n => `<button type="button" class="btn btn-sm" data-rd-quick="${n}">+${n}</button>`).join('')}
                    <button type="button" class="ghost-btn" data-rd-none>Didn't read</button>
                    <span class="rd-preview dim" data-rd-preview></span>
                </div>
                ${onDay.length ? `<div class="rd-day-entries">${onDay.map(e => `
                    <span class="rd-entry">${e.none ? 'no reading' : `${esc((book(e.bookId) || {}).title || 'Book')} · p. ${e.from}→${e.to} · <b>${e.pages}</b>`}
                        <button type="button" class="icon-btn delete" data-rd-del="${esc(e.id)}" data-rd-del-day="${esc(d)}" aria-label="Remove">${cxIcon('close', 14)}</button></span>`).join('')}</div>` : ''}
            </div>`;
    }

    function chartHtml() {
        const st = stats();
        const t = today();
        const n = 14;
        const days = [];
        for (let i = n - 1; i >= 0; i--) days.push(addDays(t, -i));
        const vals = days.map(d => pagesOn(d));
        const max = Math.max(st.goal * 1.5, ...vals, 1);
        return `
            <div class="rd-chart" role="img" aria-label="Pages read in the last 14 days">
                <span class="rd-goal-line" style="bottom:calc(14px + (100% - 14px) * ${(st.goal / max).toFixed(3)})" title="Goal: ${st.goal} pages"></span>
                ${days.map((d, i) => {
                    const v = vals[i];
                    const none = (R().log[d] || []).some(e => e && e.none);
                    return `<span class="rd-col ${v >= st.goal ? 'is-goal' : ''} ${d === t ? 'is-today' : ''}" title="${esc(label(d))}: ${v ? v + ' pages' : (none ? 'no reading' : '—')}">
                        <span class="rd-col-bar" style="height:${(v / max) * 100}%"></span>
                        <span class="rd-col-day">${esc(DAY[parse(d).getDay()].charAt(0))}</span>
                    </span>`;
                }).join('')}
            </div>`;
    }

    function bookFormHtml(b) {
        b = b || {};
        return `
            <div class="rd-book-form" data-rd-form>
                <div class="rd-form-grid">
                    <label class="rd-field is-wide">Title<input type="text" class="form-control form-control-sm" data-f="title" value="${esc(b.title || '')}" maxlength="120" placeholder="Book title"></label>
                    <label class="rd-field is-wide">Author<input type="text" class="form-control form-control-sm" data-f="author" value="${esc(b.author || '')}" maxlength="80"></label>
                    <label class="rd-field">Pages<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-f="pages" value="${esc(b.pages || '')}" min="1" placeholder="320"></label>
                    <label class="rd-field">Starts at p.<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-f="startPage" value="${esc(b.startPage || 1)}" min="1"></label>
                    <label class="rd-field">Finish by<input type="date" class="form-control form-control-sm" data-f="targetDate" value="${esc(b.targetDate || '')}"></label>
                </div>
                <div class="u-flex u-gap-2 u-jc-end">
                    <button type="button" class="btn btn-sm" data-rd-form-cancel>Cancel</button>
                    <button type="button" class="btn btn-primary btn-sm" data-rd-form-save>${b.id ? 'Save' : 'Add book'}</button>
                </div>
            </div>`;
    }

    function goalFormHtml() {
        const g = R().goal;
        return `
            <div class="rd-book-form" data-rd-goal-form>
                <div class="rd-form-grid">
                    <label class="rd-field">Pages a night<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-g="pagesPerDay" value="${esc(g.pagesPerDay)}" min="1" max="500"></label>
                    <label class="rd-field">Books this year<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-g="booksPerYear" value="${esc(g.booksPerYear || '')}" min="0" max="365" placeholder="—"></label>
                    <label class="rd-field">Reading time<input type="time" class="form-control form-control-sm" data-g="time" value="${esc(g.time || '')}"></label>
                    <label class="rd-field">Minutes<input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners" data-g="minutes" value="${esc(g.minutes || 30)}" min="5" max="240"></label>
                </div>
                <p class="dim rd-note">The reading time goes to Apple Calendar with a reminder (if it is connected). Leave it empty for none.</p>
                <div class="u-flex u-gap-2 u-jc-end">
                    <button type="button" class="btn btn-sm" data-rd-goal-cancel>Cancel</button>
                    <button type="button" class="btn btn-primary btn-sm" data-rd-goal-save>Save goal</button>
                </div>
            </div>`;
    }

    function bookRowHtml(b, kind) {
        const mark = bookmark(b);
        const pct = b.pages ? Math.round((mark / b.pages) * 100) : 0;
        let meta = '';
        if (kind === 'done') {
            const took = b.startedAt && b.finishedAt ? daysBetween(b.startedAt, b.finishedAt) + 1 : null;
            meta = `finished ${esc(label(b.finishedAt || ''))}${took ? ` · ${took} days` : ''}${b.pages && took ? ` · ${Math.round(b.pages / took)} p/day` : ''}`;
        } else if (kind === 'paused') meta = `paused at p. ${mark}${b.pages ? ` / ${b.pages}` : ''}`;
        else meta = `${b.pages ? `${b.pages} pages` : ''}${b.targetDate ? ` · by ${esc(label(b.targetDate))}` : ''}`;
        return `
            <div class="rd-book-row">
                <div class="rd-book-main">
                    <span class="rd-book-title">${esc(b.title)}</span>${b.author ? `<span class="dim"> · ${esc(b.author)}</span>` : ''}
                    <div class="dim rd-book-meta">${meta}</div>
                    ${kind === 'paused' && b.pages ? bar(pct) : ''}
                </div>
                <div class="rd-book-actions">
                    ${kind !== 'done' ? `<button type="button" class="btn btn-sm" data-rd-start="${esc(b.id)}">${kind === 'paused' ? 'Resume' : 'Start'}</button>` : `<button type="button" class="ghost-btn" data-rd-start="${esc(b.id)}">Read again</button>`}
                    <button type="button" class="ghost-btn" data-rd-edit="${esc(b.id)}" aria-label="Edit ${esc(b.title)}" title="Edit">${cxIcon('edit', 14)}</button>
                    <button type="button" class="icon-btn delete" data-rd-delete="${esc(b.id)}" aria-label="Delete ${esc(b.title)}">${cxIcon('close', 14)}</button>
                </div>
            </div>`;
    }

    function renderReadingModule() {
        const root = document.getElementById('module-reading');
        if (!root) return;
        const b = current();
        const st = stats();
        const fc = forecast(b);
        const mark = bookmark(b);
        const pct = b && b.pages ? Math.round((mark / b.pages) * 100) : 0;
        const g = R().goal;
        const year = parse(today()).getFullYear();
        const prevScroll = root.querySelector('.rd-scroll')?.scrollTop || 0;

        let nowHtml;
        if (editingBookId !== null && (editingBookId === '' || !book(editingBookId) || book(editingBookId).status === 'reading')) {
            nowHtml = bookFormHtml(editingBookId ? book(editingBookId) : null);
        } else if (!b) {
            nowHtml = `
                <div class="rd-empty">
                    <div class="rd-empty-title">What are you reading?</div>
                    <div class="dim">Add the book: then every morning you say where you stopped last night.</div>
                    <button type="button" class="btn btn-primary btn-sm" data-rd-new>+ Add a book</button>
                    ${queue().length ? `<div class="dim">or start one from Next up below.</div>` : ''}
                </div>`;
        } else {
            const fcLine = !fc ? '' : fc.left === 0 ? 'Last page reached.' : [
                `${fc.left} pages left`,
                `at ${st.goal}/night: <b>${esc(label(fc.atGoal))}</b>`,
                fc.atPace ? `at your pace (${st.avg7}/night): <b>${esc(label(fc.atPace))}</b>` : '',
                fc.need ? `to finish by ${esc(label(b.targetDate))}: <b>${fc.need}/night</b>` : ''
            ].filter(Boolean).join(' · ');
            nowHtml = `
                <div class="rd-now">
                    <div class="rd-now-head">
                        <div>
                            <div class="rd-now-title">${esc(b.title)}</div>
                            ${b.author ? `<div class="dim">${esc(b.author)}</div>` : ''}
                        </div>
                        <div class="rd-now-actions">
                            <button type="button" class="ghost-btn" data-rd-edit="${esc(b.id)}" aria-label="Edit ${esc(b.title)}" title="Edit">${cxIcon('edit', 14)}</button>
                            <button type="button" class="ghost-btn" data-rd-pause="${esc(b.id)}" aria-label="Pause ${esc(b.title)}" title="Pause">${cxIcon('pause', 14)}</button>
                            <button type="button" class="ghost-btn" data-rd-finish="${esc(b.id)}" aria-label="Finished ${esc(b.title)}" title="Finished">${cxIcon('check', 16)}</button>
                        </div>
                    </div>
                    <div class="rd-progress">${bar(pct)}<span class="rd-progress-num">p. <b>${mark}</b>${b.pages ? ` / ${b.pages} · ${pct}%` : ''}</span></div>
                    ${fcLine ? `<div class="rd-forecast">${fcLine}</div>` : ''}
                    ${logFormHtml(b)}
                </div>`;
        }

        const goalTxt = [
            `<b>${st.goal}</b> pages a night`,
            `this week <b>${st.week}</b>/${st.weekGoal}`,
            st.streak ? `<b>${st.streak}</b> night${st.streak === 1 ? '' : 's'} in a row` : 'no streak yet',
            st.best > st.streak ? `best ${st.best}` : '',
            g.booksPerYear ? `${year}: <b>${st.doneThisYear}</b>/${g.booksPerYear} books` : (st.doneThisYear ? `${year}: ${st.doneThisYear} book${st.doneThisYear === 1 ? '' : 's'}` : ''),
            g.time ? `reading at ${esc(g.time)}` : ''
        ].filter(Boolean).join(' · ');

        const q = queue(), p = paused(), f = finished();
        const editingOther = editingBookId && book(editingBookId) && book(editingBookId).status !== 'reading' ? editingBookId : null;
        const listHtml = (title, list, kind) => list.length ? `
            <div class="rd-list">
                <div class="rd-list-title">${title} <span class="dim">${list.length}</span></div>
                ${list.map(x => editingOther === x.id ? bookFormHtml(x) : bookRowHtml(x, kind)).join('')}
            </div>` : '';

        root.innerHTML = `
            <div class="module-body-padded u-grow u-flex u-col u-gap-3 u-clip" style="min-height:0;">
                <div class="section-header-row u-mb-0 u-noshrink">
                    <div>
                        <span class="section-label">Reading</span>
                        <span class="u-fs-xs u-dim u-ml-2">${b ? `p. ${mark}${b.pages ? '/' + b.pages : ''}` : 'no book'}</span>
                    </div>
                    <div class="u-flex u-gap-2 u-ai-center">
                        <button type="button" class="btn btn-sm" data-rd-new>+ Book</button>
                        <button type="button" class="btn btn-sm" data-rd-goal title="Goal and reading time">${cxIcon('settings', 16)}</button>
                    </div>
                </div>
                <div class="rd-scroll u-grow u-scroll-y u-col u-gap-3" style="display:flex; min-height:0;">
                    ${showGoal ? goalFormHtml() : ''}
                    ${nowHtml}
                    <div class="rd-goal">${goalTxt}</div>
                    ${chartHtml()}
                    ${listHtml('Next up', q, 'queue')}
                    ${listHtml('Paused', p, 'paused')}
                    ${listHtml('Finished', f, 'done')}
                </div>
            </div>`;
        bind(root, b);
        const sc = root.querySelector('.rd-scroll');
        if (sc && prevScroll) sc.scrollTop = prevScroll;
    }

    function bind(root, b) {
        const q = (s) => root.querySelector(s);
        root.querySelectorAll('[data-rd-new]').forEach(el => el.onclick = () => { editingBookId = ''; showGoal = false; renderReadingModule(); q('[data-rd-form] [data-f="title"]')?.focus(); });
        q('[data-rd-goal]').onclick = () => { showGoal = !showGoal; renderReadingModule(); };
        root.querySelectorAll('[data-rd-edit]').forEach(el => el.onclick = () => { editingBookId = el.dataset.rdEdit; renderReadingModule(); });
        root.querySelectorAll('[data-rd-start]').forEach(el => el.onclick = () => setStatus(el.dataset.rdStart, 'reading'));
        root.querySelectorAll('[data-rd-pause]').forEach(el => el.onclick = () => setStatus(el.dataset.rdPause, 'paused'));
        root.querySelectorAll('[data-rd-delete]').forEach(el => el.onclick = () => deleteBook(el.dataset.rdDelete));
        root.querySelectorAll('[data-rd-finish]').forEach(el => el.onclick = () => {
            const x = book(el.dataset.rdFinish);
            if (!x) return;
            const left = x.pages ? x.pages - bookmark(x) : 0;
            if (left > 0) {
                const r = addLog(defaultLogDay(), x.id, { to: x.pages });
                if (typeof r === 'string') setStatus(x.id, 'done');
            } else setStatus(x.id, 'done');
        });

        const form = q('[data-rd-form]');
        if (form) {
            const read = () => {
                const o = { id: editingBookId || '' };
                form.querySelectorAll('[data-f]').forEach(i => { o[i.dataset.f] = i.value; });
                return o;
            };
            form.querySelector('[data-rd-form-cancel]').onclick = () => { editingBookId = null; renderReadingModule(); };
            const submit = () => {
                const r = saveBook(read());
                if (typeof r === 'string') { say('[READING] ' + r); return; }
                editingBookId = null;
                renderReadingModule();
            };
            form.querySelector('[data-rd-form-save]').onclick = submit;
            form.querySelectorAll('input').forEach(i => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
        }

        const gf = q('[data-rd-goal-form]');
        if (gf) {
            gf.querySelector('[data-rd-goal-cancel]').onclick = () => { showGoal = false; renderReadingModule(); };
            gf.querySelector('[data-rd-goal-save]').onclick = () => {
                const v = {};
                gf.querySelectorAll('[data-g]').forEach(i => { v[i.dataset.g] = i.value; });
                R().goal = Object.assign({}, R().goal, {
                    pagesPerDay: Math.max(1, parseInt(v.pagesPerDay, 10) || 20),
                    booksPerYear: Math.max(0, parseInt(v.booksPerYear, 10) || 0),
                    time: /^\d{2}:\d{2}$/.test(v.time || '') ? v.time : '',
                    minutes: Math.max(5, parseInt(v.minutes, 10) || 30)
                });
                showGoal = false;
                save();
            };
        }

        // the log form
        root.querySelectorAll('[data-rd-day]').forEach(el => el.onclick = () => { logDay = el.dataset.rdDay; renderReadingModule(); });
        q('[data-rd-date]')?.addEventListener('change', (e) => { if (e.target.value) { logDay = e.target.value; renderReadingModule(); } });
        if (!b) return;
        const fromI = q('[data-rd-from]'), toI = q('[data-rd-to]'), pagesI = q('[data-rd-pages]'), prev = q('[data-rd-preview]');
        const update = () => {
            if (!prev) return;
            const from = parseInt(fromI.value, 10);
            const to = parseInt(toI.value, 10);
            const pages = parseInt(pagesI.value, 10);
            if (!isNaN(to) && !isNaN(from)) prev.textContent = to > from ? `= ${to - from} pages` : '';
            else if (!isNaN(pages) && !isNaN(from)) prev.textContent = `→ p. ${from + pages}`;
            else prev.textContent = '';
        };
        [fromI, toI, pagesI].forEach(i => i && i.addEventListener('input', () => {
            if (i === toI && toI.value) pagesI.value = '';
            if (i === pagesI && pagesI.value) toI.value = '';
            update();
        }));
        const submit = () => {
            const d = logDay || defaultLogDay();
            const r = addLog(d, b.id, { from: fromI.value, to: toI.value, pages: pagesI.value });
            if (typeof r === 'string') { say('[READING] ' + r); return; }
            logDay = null;
        };
        [fromI, toI, pagesI].forEach(i => i && i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
        q('[data-rd-save]').onclick = submit;
        root.querySelectorAll('[data-rd-quick]').forEach(el => el.onclick = () => {
            const d = logDay || defaultLogDay();
            const r = addLog(d, b.id, { pages: el.dataset.rdQuick });
            if (typeof r === 'string') say('[READING] ' + r);
            logDay = null;
        });
        q('[data-rd-none]').onclick = () => { markNone(logDay || defaultLogDay()); logDay = null; };
        root.querySelectorAll('[data-rd-del]').forEach(el => el.onclick = () => removeLog(el.dataset.rdDelDay, el.dataset.rdDel));
    }

    // ------------------------------------------------------------------ Today → Coming up
    // Until you said something about last night (before 15:00), or tonight (after), Today asks.
    function todayRowHtml() {
        const b = current();
        if (!b || (typeof isModuleEnabled === 'function' && !isModuleEnabled('reading'))) return '';
        const d = defaultLogDay();
        const mark = bookmark(b);
        const st = stats();
        const done = loggedOn(d);
        const pagesD = pagesOn(d);
        const ask = `${nightName(d)}: up to page?`;
        return `
            <div class="today-link ${done ? 'is-done' : ''}" data-rd-today>
                <span class="today-link-kind" title="Reading">${cxIcon('book')}<span class="sr-only">Reading</span></span>
                <span class="today-link-main">${esc(b.title)}<span class="dim"> · p. ${mark}${b.pages ? '/' + b.pages : ''}${st.streak > 1 ? ` · ${st.streak} nights` : ''}${done ? ` · ${esc(nightName(d).toLowerCase())}: ${pagesD ? pagesD + ' pages ✓' : 'no reading'}` : ` · <b>${esc(ask)}</b>`}</span>
                    ${b.pages ? `<span class="today-link-bar"><span style="width:${Math.round((mark / b.pages) * 100)}%"></span></span>` : ''}
                </span>
                <span class="today-link-actions">
                    ${done ? `<button type="button" class="ghost-btn" data-nav="study" data-tab="reading" aria-label="Open Reading" title="Open Reading">${cxIcon('open', 16)}</button>` : `<span class="rd-today-ask">
                            <input type="number" inputmode="numeric" class="form-control form-control-sm no-spinners rd-today-input" data-rd-today-to placeholder="p. ${mark + st.goal}" min="${mark + 1}" aria-label="${esc(ask)}">
                            <button type="button" class="btn btn-sm" data-rd-today-save aria-label="Save" title="Save">${cxIcon('check', 16)}</button>
                            <button type="button" class="ghost-btn" data-rd-today-none title="I didn't read" aria-label="I didn't read">${cxIcon('close', 16)}</button></span>`}
                </span>
            </div>`;
    }
    function bindToday(root) {
        const row = root.querySelector('[data-rd-today]');
        if (!row) return;
        const b = current();
        const input = row.querySelector('[data-rd-today-to]');
        const go = () => {
            if (!b || !input || !input.value) { input && input.focus(); return; }
            const r = addLog(defaultLogDay(), b.id, { to: input.value });
            if (typeof r === 'string') say('[READING] ' + r);
        };
        row.querySelector('[data-rd-today-save]')?.addEventListener('click', go);
        input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        row.querySelector('[data-rd-today-none]')?.addEventListener('click', () => markNone(defaultLogDay()));
    }

    // ------------------------------------------------------------------ Apple Calendar (js/core/apple-calendar.js)
    // The reading slot of each night, with the pages to reach
    function agendaItems(fromStr, toStr) {
        const g = R().goal;
        const b = current();
        if (!b || !g.time || !/^\d{2}:\d{2}$/.test(g.time)) return [];
        const out = [];
        const t = today();
        const st = stats();
        let mark = bookmark(b);
        const [h, m] = g.time.split(':').map(Number);
        const endMin = Math.min(23 * 60 + 59, h * 60 + m + (parseInt(g.minutes, 10) || 30));
        const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
        for (let d = fromStr < t ? t : fromStr; d <= toStr; d = addDays(d, 1)) {
            if (loggedOn(d)) continue;
            if (b.pages && mark >= b.pages) break;
            const target = b.pages ? Math.min(b.pages, mark + st.goal) : mark + st.goal;
            out.push({
                key: `read-${d}`, date: d, start: g.time, end,
                title: `📖 ${b.title} → p. ${target}`,
                notes: `Read ${st.goal} pages (p. ${mark}→${target}).\nTomorrow morning tell Cortex where you stopped.`,
                kind: 'reading'
            });
            mark = target;
        }
        return out;
    }

    window.renderReadingModule = renderReadingModule;
    window.CortexReading = {
        current, bookmark, stats, forecast, addLog, markNone, removeLog, saveBook, setStatus,
        parseCommand, describeCommand, fromCommand, defaultLogDay,
        todayRowHtml, bindToday, agendaItems
    };
})();
