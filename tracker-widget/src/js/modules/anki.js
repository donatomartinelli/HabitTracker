// --- js/modules/anki.js ---
// ANKI: your decks seen from Cortex. Anki is the owner: the cards, the due dates, the history and the
// algorithm stay there; Cortex reads them (js/core/anki-link.js) and shows how much ground you have covered.
//
// Ground covered = cards seen (not new) / all the cards, for each subject, for each chapter (its subdecks,
// "Algebra-Dimostrazioni::05 Anelli") and day by day. A subject is a top deck without -Fondamentale or
// -Dimostrazioni ("Algebra", "Algebra-Fondamentale" and "Algebra-Dimostrazioni" are Algebra); it goes with
// the exam of University with the same name, or the one you pick in the panel.
//
// Only Cortex on the computer reaches Anki: it reads everything when it starts and every few minutes, and
// saves a snapshot in the synced state (ankiData, js/core/state.js) with one point a day. Phone, tablet and
// site show that snapshot and open AnkiWeb.
//
// Also: the widget and the row in Today (what is due, the next exam's coverage), the minutes of the "Anki"
// task of an exam's plan (they come from Anki's review log, not from the timer), the review in Cortex.

(function () {
    'use strict';

    const EVERY_MIN = 5;                    // the computer reads Anki again every 5 minutes
    const CHART_DAYS = 60;
    const ME = window.CortexWidget || 'main';
    const SUFFIX = /[-\s](fondamental[ei]|dimostrazion[ei])$/i;

    const L = () => window.CortexAnki;
    const desk = () => Boolean(L() && L().can);
    const D = () => ankiData;
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const say = (m) => { if (typeof showToast === 'function') showToast(m); };
    const icon = (n, s) => (typeof cxIcon === 'function' ? cxIcon(n, s) : '');
    const pad = (n) => String(n).padStart(2, '0');
    const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const today = () => (typeof todayStr !== 'undefined' ? todayStr : dayOf(Date.now()));
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const fmtMin = (m) => { m = Math.round(m); const h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? pad(m % 60) : ''}` : `${m}m`; };

    // ------------------------------------------------------------------ subjects, chapters, exams
    const subjectOf = (deck) => String(deck).split('::')[0].replace(SUFFIX, '').trim();
    const chapterOf = (deck) => { const p = String(deck).split('::'); return p.length > 1 ? p[1].trim() : null; };
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const exams = () => (typeof uniData !== 'undefined' && uniData && Array.isArray(uniData.remainingExams) ? uniData.remainingExams : []);
    // the exam with the subject's name: "Algebra" ↔ "Algebra", "Analisi" ↔ "Analisi 1"
    function examByName(subject) {
        const n = norm(subject);
        if (!n) return null;
        const list = exams();
        return list.find(e => norm(e.name) === n)
            || list.find(e => norm(e.name).startsWith(n + ' ') || n.startsWith(norm(e.name) + ' '))
            || list.find(e => { const a = norm(e.name).split(' ')[0]; return a.length >= 4 && a === n.split(' ')[0]; })
            || null;
    }
    // the hand-made link wins; '' = no exam
    function examOf(subject) {
        const links = D().links || {};
        if (Object.prototype.hasOwnProperty.call(links, subject)) return links[subject] ? exams().find(e => e.id === links[subject]) || null : null;
        return examByName(subject);
    }
    function examDate(exam) {
        if (!exam || typeof nextCourseTest !== 'function') return null;
        const t = nextCourseTest(exam);
        return t ? t.date : null;
    }
    const daysTo = (date) => (date && window.CortexLinks ? CortexLinks.daysBetween(today(), date) : null);
    function setLink(subject, examId) {
        D().links = Object.assign({}, D().links, { [subject]: examId === '__auto' ? undefined : examId });
        if (examId === '__auto') delete D().links[subject];
        save();
    }

    // ------------------------------------------------------------------ reading Anki (the computer)
    // Anki's review log, kept for this session: { top deck: { last, rows } }. rows: [id, cardId, ease, ms, kind]
    const revlog = {};
    let busy = null, lastRead = 0, lastError = null, online = null;

    async function readLog(top) {
        const c = revlog[top] || (revlog[top] = { last: 0, rows: [] });
        const fresh = await L().call('cardReviews', { deck: top, startID: c.last ? c.last + 1 : 0 }, { timeout: 60000 });
        for (const r of fresh || []) c.rows.push([r[0], r[1], r[3], r[7], r[8]]);
        if (c.rows.length) c.last = c.rows[c.rows.length - 1][0];
        return c.rows;
    }

    // Everything Cortex shows, from Anki: decks, cards seen, due today, the log. Saves the snapshot and
    // the points of the days. Returns the snapshot, or null when Anki does not answer.
    function refresh() {
        if (!desk()) return Promise.resolve(null);
        if (busy) return busy;
        busy = (async () => {
            try {
                const names = (await L().call('deckNames')).filter(Boolean);
                const [all, fresh] = await L().multi([{ action: 'findCards', params: { query: 'deck:*' } }, { action: 'findCards', params: { query: 'is:new' } }]);
                const allIds = Array.isArray(all) ? all : [];
                const isNew = new Set(Array.isArray(fresh) ? fresh : []);
                const byDeck = allIds.length ? await L().call('getDecks', { cards: allIds }) : {};
                const stats = Object.values(await L().call('getDeckStats', { decks: names }) || {});
                const tops = names.filter(n => !n.includes('::'));
                const rows = [];
                for (const t of tops) rows.push(...(await readLog(t)));
                online = true; lastError = null;
                const snap = build(names, byDeck, isNew, stats, rows);
                keep(snap, rows, byDeck, isNew);
                if (tickTasks()) {
                    if (typeof renderTasks === 'function') renderTasks();
                    if (typeof renderTodayModule === 'function') renderTodayModule();
                }
                lastRead = Date.now();
                return snap;
            } catch (e) {
                online = false; lastError = e;
                return null;
            } finally {
                busy = null;
                paint();
            }
        })();
        return busy;
    }

    function build(names, byDeck, isNew, stats, rows) {
        const now = Date.now(), t0 = new Date(); t0.setHours(0, 0, 0, 0);
        const dayStart = t0.getTime(), since30 = now - 30 * 86400000;
        const statOf = (n) => stats.find(s => s.name === n) || {};
        const decks = names.map(n => {
            const ids = byDeck[n] || [];
            const s = statOf(n);
            return { n, total: ids.length, seen: ids.filter(id => !isNew.has(id)).length, nw: s.new_count || 0, lrn: s.learn_count || 0, rev: s.review_count || 0 };
        }).sort((a, b) => (a.n < b.n ? -1 : 1));
        // which subject each card is in (its deck's), for the log
        const subjOfCard = {};
        for (const [n, ids] of Object.entries(byDeck)) for (const id of ids) subjOfCard[id] = subjectOf(n);
        const subjects = {};
        const S = (name) => subjects[name] || (subjects[name] = { name, total: 0, seen: 0, due: 0, ret: null, retN: 0, pass: 0, revToday: 0, minToday: 0, chapters: {} });
        for (const d of decks) {
            if (!d.total && d.n === 'Default') continue;
            const s = S(subjectOf(d.n));
            s.total += d.total; s.seen += d.seen;
            if (!d.n.includes('::')) s.due += d.nw + d.lrn + d.rev;
            // subdecks: chapters, or, under -Dimostrazioni, one theorem each (math-tex)
            const ch = chapterOf(d.n);
            if (ch && d.total) {
                const k = /dimostrazion[ei]$/i.test(String(d.n).split('::')[0]) ? 'proof' : 'chapter';
                const c = s.chapters[k + '|' + ch] || (s.chapters[k + '|' + ch] = { n: ch, k, total: 0, seen: 0 });
                c.total += d.total; c.seen += d.seen;
            }
        }
        let revToday = 0, minToday = 0, pass = 0, retN = 0;
        const newToday = new Set();
        const first = firstSeen(rows);
        for (const [id, cid, ease, ms, kind] of rows) {
            const s = subjects[subjOfCard[cid]];
            if (id >= dayStart) {
                revToday++; minToday += ms / 60000;
                if (s) { s.revToday++; s.minToday += ms / 60000; }
                if (first[cid] >= dayStart) newToday.add(cid);
            }
            // retention: answers to cards in review (kind 1) in the last 30 days that were not Again
            if (kind === 1 && id >= since30) {
                retN++; if (ease > 1) pass++;
                if (s) { s.retN++; if (ease > 1) s.pass++; }
            }
        }
        const list = Object.values(subjects).filter(s => s.total).map(s => ({
            name: s.name, total: s.total, seen: s.seen, due: s.due,
            ret: s.retN ? pct(s.pass, s.retN) : null, retN: s.retN,
            revToday: s.revToday, minToday: Math.round(s.minToday * 10) / 10,
            exam: (examOf(s.name) || {}).id || null,
            chapters: Object.values(s.chapters).sort((a, b) => (a.n < b.n ? -1 : 1))
        })).sort((a, b) => b.total - a.total);
        return {
            at: now, decks, subjects: list,
            due: list.reduce((a, s) => a + s.due, 0),
            total: list.reduce((a, s) => a + s.total, 0), seen: list.reduce((a, s) => a + s.seen, 0),
            ret: retN ? pct(pass, retN) : null, revToday, minToday: Math.round(minToday * 10) / 10, newToday: newToday.size
        };
    }
    // when each card was answered the first time (ms)
    function firstSeen(rows) {
        const first = {};
        for (const r of rows) if (!(r[1] in first) || r[0] < first[r[1]]) first[r[1]] = r[0];
        return first;
    }

    // The snapshot and one point a day: reviews, minutes, new cards (all from the log) and ground covered.
    // Past days are worked out from the log once; a day already saved keeps its coverage.
    function keep(snap, rows, byDeck, isNew) {
        const d = D();
        const cardSubj = {};
        for (const [n, ids] of Object.entries(byDeck)) for (const id of ids) cardSubj[id] = subjectOf(n);
        const totals = {};
        for (const s of snap.subjects) totals[s.name] = s.total;
        const first = firstSeen(rows);
        const days = {};
        const P = (day) => days[day] || (days[day] = { rev: 0, min: 0, new: 0, bySubj: {} });
        for (const [id, cid, , ms] of rows) {
            const p = P(dayOf(id));
            p.rev++; p.min += ms / 60000;
            const s = cardSubj[cid];
            if (s) p.bySubj[s] = (p.bySubj[s] || 0) + ms / 60000;
        }
        for (const [cid, ms] of Object.entries(first)) if (cardSubj[cid]) P(dayOf(ms)).new++;
        // ground covered at the end of each day: cards (still in Anki, no longer new) first seen by then
        const firstDays = Object.entries(first).filter(([cid]) => cardSubj[cid] && !isNew.has(Number(cid))).map(([cid, ms]) => [dayOf(ms), cardSubj[cid]]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
        const t = today();
        const out = Object.assign({}, d.days);
        const seenBy = {};
        let seenAll = 0, i = 0;
        const sortedDays = Object.keys(Object.assign({}, days, { [t]: 1 })).sort();
        for (const day of sortedDays) {
            while (i < firstDays.length && firstDays[i][0] <= day) { seenBy[firstDays[i][1]] = (seenBy[firstDays[i][1]] || 0) + 1; seenAll++; i++; }
            const p = days[day] || { rev: 0, min: 0, new: 0, bySubj: {} };
            const old = out[day];
            const ex = {};
            for (const s of snap.subjects) {
                if (!s.exam) continue;
                const e = ex[s.exam] || (ex[s.exam] = { seen: 0, total: 0, min: 0 });
                e.seen += seenBy[s.name] || 0; e.total += s.total; e.min += p.bySubj[s.name] || 0;
            }
            const exOut = {};
            for (const [id, e] of Object.entries(ex)) exOut[id] = { cov: old && old.ex && old.ex[id] && day !== t ? old.ex[id].cov : pct(e.seen, e.total), min: Math.round(e.min * 10) / 10 };
            out[day] = {
                cov: old && day !== t && typeof old.cov === 'number' ? old.cov : pct(seenAll, snap.total),
                rev: p.rev, new: p.new, min: Math.round(p.min * 10) / 10, ex: exOut
            };
        }
        // today's coverage is exactly what Anki says now
        out[t].cov = pct(snap.seen, snap.total);
        const changed = JSON.stringify(Object.assign({}, snap, { at: 0 })) !== JSON.stringify(Object.assign({}, d.snap || {}, { at: 0 }))
            || JSON.stringify(out) !== JSON.stringify(d.days);
        if (!changed && d.snap && Date.now() - (d.snap.at || 0) < 3600000) return;
        d.snap = snap;
        d.days = out;
        save();
    }

    function save() {
        if (typeof saveAnkiData === 'function') saveAnkiData();
        if (typeof scheduleCloudSync === 'function') scheduleCloudSync();
        document.dispatchEvent(new CustomEvent('cortex:anki'));
        paint();
        // Today's row, where Today is on screen
        const td = document.getElementById('module-today');
        if (td && td.offsetParent !== null && typeof renderTodayModule === 'function') renderTodayModule();
    }

    // ------------------------------------------------------------------ what the others ask
    // The subjects of the snapshot with their exam and its date (live: the links may have changed since)
    function subjects() {
        const snap = D().snap;
        if (!snap) return [];
        return snap.subjects.map(s => {
            const e = examOf(s.name);
            const date = examDate(e);
            return Object.assign({}, s, { exam: e ? e.id : null, examName: e ? e.name : '', examColor: e ? e.color : '', date, days: daysTo(date) });
        });
    }
    // The exam with the nearest date among those with cards: { exam, name, date, days, total, seen, cov, due }
    function nearest() {
        const by = {};
        for (const s of subjects()) {
            if (!s.exam) continue;
            const e = by[s.exam] || (by[s.exam] = { exam: s.exam, name: s.examName, color: s.examColor, date: s.date, days: s.days, total: 0, seen: 0, due: 0 });
            e.total += s.total; e.seen += s.seen; e.due += s.due;
        }
        const list = Object.values(by).map(e => Object.assign(e, { cov: pct(e.seen, e.total) }));
        list.sort((a, b) => ((a.days ?? 9999) - (b.days ?? 9999)) || (b.total - a.total));
        return list.find(e => e.days !== null && e.days >= 0) || list[0] || null;
    }
    // Minutes of Anki today for an exam's decks (the log; the snapshot when this is not the computer)
    function minutesToday(examId) {
        const snap = D().snap;
        if (!snap || !snap.at || dayOf(snap.at) !== today()) return 0;
        return subjects().filter(s => s.exam === examId).reduce((a, s) => a + (s.minToday || 0), 0);
    }
    // ------------------------------------------------------------------ the Anki task of an exam's plan
    // "Anki 30m" (uni.js: role 'anki', or a block of the plan called Anki): its minutes are those of Anki's
    // review log for the decks of that exam, not the timer's; its boxes tick themselves as they add up,
    // so it is done when today's minutes reach the planned ones.
    const isAnkiTask = (t) => Boolean(t && t.uniExamId && (t.uniRole === 'anki' || /^anki\b/i.test(String(t.title || '').trim())));
    function minutesOn(date, examId) {
        const p = (D().days || {})[date];
        return p && p.ex && p.ex[examId] ? p.ex[examId].min || 0 : 0;
    }
    function tickTasks() {
        if (typeof templates === 'undefined' || typeof logs === 'undefined') return false;
        const t0 = today();
        let changed = false;
        for (const t of templates) {
            if (!isAnkiTask(t)) continue;
            if (typeof isTaskActiveOnDate === 'function' && !isTaskActiveOnDate(t, t0)) continue;
            const n = Math.max(1, parseInt(t.instances, 10) || 1);
            const unit = Math.max(1, parseInt(t.timerMinutes, 10) || 30);
            const due = Math.min(n, Math.floor((minutesOn(t0, t.uniExamId) + 0.01) / unit));
            if (!due) continue;
            const day = logs[t0] || (logs[t0] = {});
            const boxes = Array.isArray(day[t.id]) ? day[t.id].slice(0, n) : [];
            while (boxes.length < n) boxes.push(false);
            // never takes a box away: one ticked by hand stays
            for (let i = 0; i < due; i++) if (!boxes[i]) { boxes[i] = true; changed = true; }
            day[t.id] = boxes;
        }
        if (changed && typeof saveData === 'function') saveData();
        return changed;
    }

    function ago(ms) {
        if (!ms) return 'never';
        const m = Math.round((Date.now() - ms) / 60000);
        if (m < 1) return 'just now';
        if (m < 60) return `${m} min ago`;
        const h = Math.round(m / 60);
        if (h < 24) return `${h} h ago`;
        return `${Math.round(h / 24)} days ago`;
    }

    // ------------------------------------------------------------------ the panel
    let pick = null;            // the subject shown on the right
    let showDecks = false;

    function statusHtml() {
        const snap = D().snap;
        if (!desk()) {
            return `<span class="ak-dot"></span><span>${snap ? `From the computer, ${esc(ago(snap.at))}` : 'Open Cortex on the computer once: it reads Anki there'}</span>`;
        }
        if (online === null || busy) return `<span class="ak-dot is-wait"></span><span>Reading Anki…</span>`;
        if (online) return `<span class="ak-dot is-on"></span><span>Anki · read ${esc(ago(lastRead))}</span>`;
        const why = lastError && lastError.kind === 'refused' ? 'AnkiConnect refused Cortex' : 'Anki does not answer';
        return `<span class="ak-dot is-off"></span><span>${esc(why)}${snap ? ` · snapshot of ${esc(ago(snap.at))}` : ''}</span>`;
    }

    function examSelect(s) {
        const links = D().links || {};
        const manual = Object.prototype.hasOwnProperty.call(links, s.name);
        const opts = [`<option value="__auto"${manual ? '' : ' selected'}>${esc(examByName(s.name) ? `auto: ${examByName(s.name).name}` : 'auto: none')}</option>`,
            `<option value=""${manual && !links[s.name] ? ' selected' : ''}>no exam</option>`]
            .concat(exams().map(e => `<option value="${esc(e.id)}"${manual && links[s.name] === e.id ? ' selected' : ''}>${esc(e.name)}</option>`));
        return `<select class="form-control form-control-sm ak-link" data-ak-link="${esc(s.name)}" aria-label="Exam of ${esc(s.name)}">${opts.join('')}</select>`;
    }

    function subjectHtml(s) {
        const p = pct(s.seen, s.total);
        const when = s.days === null ? '' : s.days === 0 ? 'exam today' : s.days > 0 ? `exam in ${s.days}d` : '';
        return `
            <div class="ak-subj ${pick === s.name ? 'is-on' : ''}" data-ak-pick="${esc(s.name)}" role="button" tabindex="0"${s.examColor ? ` style="--ak-color:${esc(s.examColor)}"` : ''}>
                <div class="ak-subj-head">
                    <span class="ak-subj-name">${s.examColor ? '<span class="ak-mark"></span>' : ''}${esc(s.name)}</span>
                    <span class="dim">${esc(when)}</span>
                </div>
                <div class="ak-cov"><span class="ak-bar"><span style="width:${p}%"></span></span><b>${p}%</b></div>
                <div class="ak-subj-nums dim">${s.seen}/${s.total} seen · <b>${s.due}</b> due${s.ret !== null ? ` · ${s.ret}% kept` : ''}${s.minToday ? ` · ${fmtMin(s.minToday)} today` : ''}</div>
                <div class="ak-subj-link" data-ak-stop>${examSelect(s)}</div>
            </div>`;
    }

    function tilesHtml(list) {
        return `
            <div class="ak-chapters">${list.map(c => {
                const p = pct(c.seen, c.total);
                return `<div class="ak-ch" style="--p:${p / 100}" title="${esc(c.n)}: ${c.seen}/${c.total} seen">
                    <span class="ak-ch-name">${esc(c.n)}</span><span class="ak-ch-p">${p}%</span>
                    <span class="ak-ch-bar"><span style="width:${p}%"></span></span></div>`;
            }).join('')}</div>`;
    }
    function chaptersHtml(s) {
        if (!s) return '';
        const ch = s.chapters.filter(c => c.k !== 'proof'), pr = s.chapters.filter(c => c.k === 'proof');
        return `<div class="ak-side-head">Chapters · ${esc(s.name)}</div>`
            + (ch.length ? tilesHtml(ch) : `<div class="ak-note dim">No chapter decks (${esc(s.name)}::Chapter).${desk() ? ' With math-tex, pick “a subdeck per chapter”.' : ''}</div>`)
            + (pr.length ? `<div class="ak-side-head">Proofs · ${esc(s.name)}</div>${tilesHtml(pr)}` : '');
    }

    // Ground covered day by day (line) and minutes of review (bars), the last 60 days
    function chartHtml(s) {
        const days = D().days || {};
        const keys = [];
        const t = new Date(); t.setHours(12, 0, 0, 0);
        for (let i = CHART_DAYS - 1; i >= 0; i--) { const d = new Date(t); d.setDate(d.getDate() - i); keys.push(dayOf(d.getTime())); }
        const examId = s && s.exam;
        const cov = keys.map(k => { const p = days[k]; if (!p) return null; return examId ? (p.ex && p.ex[examId] ? p.ex[examId].cov : null) : p.cov; });
        const min = keys.map(k => { const p = days[k]; if (!p) return 0; return examId ? (p.ex && p.ex[examId] ? p.ex[examId].min : 0) : p.min; });
        if (!cov.some(v => v !== null) && !min.some(Boolean)) return `<div class="ak-note dim">No reviews yet.</div>`;
        const W = 600, H = 120, top = 8, base = H - 18;
        const x = (i) => (i / (keys.length - 1)) * W;
        const maxMin = Math.max(30, ...min);
        const bw = W / keys.length * 0.6;
        const bars = min.map((m, i) => m ? `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${(base - (m / maxMin) * (base - top) * 0.55).toFixed(1)}" width="${bw.toFixed(1)}" height="${((m / maxMin) * (base - top) * 0.55).toFixed(1)}" class="ak-c-bar"><title>${keys[i]}: ${fmtMin(m)}</title></rect>` : '').join('');
        let path = '', last = null;
        cov.forEach((v, i) => {
            if (v === null) return;
            const y = base - (v / 100) * (base - top);
            path += `${path ? 'L' : 'M'}${x(i).toFixed(1)},${y.toFixed(1)}`;
            last = [x(i), y, v];
        });
        const label = (i) => { const d = keys[i].split('-'); return `${Number(d[2])}/${Number(d[1])}`; };
        const subj = s && !examId ? '' : '';
        return `
            <div class="ak-chart">
                <div class="ak-chart-head"><span>Ground covered${s ? (examId ? ` · ${esc(s.examName)}` : ` · all decks`) : ' · all decks'}</span><span class="dim">line = % seen · bars = minutes${subj}</span></div>
                <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="ak-svg" role="img" aria-label="Ground covered over the last ${CHART_DAYS} days">
                    <line x1="0" x2="${W}" y1="${base}" y2="${base}" class="ak-c-axis"/>
                    <line x1="0" x2="${W}" y1="${top}" y2="${top}" class="ak-c-grid"/>
                    ${bars}
                    ${path ? `<path d="${path}" class="ak-c-line" vector-effect="non-scaling-stroke"/>` : ''}
                    ${last ? `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3" class="ak-c-dot"/>` : ''}
                </svg>
                <div class="ak-chart-foot dim"><span>${label(0)}</span><span>100% at the top line${last ? ` · now ${last[2]}%` : ''}</span><span>${label(keys.length - 1)}</span></div>
            </div>`;
    }

    function decksHtml(snap) {
        if (!showDecks) return '';
        return `<div class="ak-decks">${snap.decks.map(d => {
            const depth = d.n.split('::').length - 1;
            const name = d.n.split('::').pop();
            return `<div class="ak-deck" style="--depth:${depth}"><span class="ak-deck-name" title="${esc(d.n)}">${esc(name)}</span>
                <span class="ak-n is-new" title="new">${d.nw}</span><span class="ak-n is-lrn" title="learning">${d.lrn}</span><span class="ak-n is-rev" title="to review">${d.rev}</span>
                <span class="ak-n dim" title="seen / cards">${d.seen}/${d.total}</span></div>`;
        }).join('')}</div>`;
    }

    function renderAnkiModule() {
        const root = document.getElementById('module-anki');
        if (!root) return;
        const snap = D().snap;
        const list = subjects();
        if (pick && !list.some(s => s.name === pick)) pick = null;
        if (!pick && list.length) { const n = nearest(); pick = (n && list.find(s => s.exam === n.exam) || list[0]).name; }
        const sel = list.find(s => s.name === pick) || null;
        const scroll = root.querySelector('.ak-scroll')?.scrollTop || 0;
        const actions = desk() ? `
                <button type="button" class="btn btn-sm" data-ak-review ${snap && snap.due ? '' : 'disabled'} title="Review in Cortex">${icon('play', 14)}<span>Review</span></button>
                <button type="button" class="ghost-btn ak-mt" data-ak-mathtex title="math-tex → Anki: choose a course and its chapters">math-tex</button>
                <button type="button" class="ghost-btn" data-ak-refresh title="Read Anki again" aria-label="Read Anki again">${icon('sync', 16)}</button>
                <button type="button" class="ghost-btn" data-ak-window title="Show Anki's own window" aria-label="Show Anki">${icon('open', 16)}</button>`
            : `<a class="btn btn-sm" href="${esc(L() ? L().WEB : 'https://ankiweb.net/decks')}" target="_blank" rel="noopener">${icon('open', 14)}<span>AnkiWeb</span></a>`;
        let body;
        if (!snap) {
            body = `<div class="ak-empty">${desk()
                ? (online === false ? `<div>Cortex could not reach Anki.</div><div class="dim">Anki must be installed with the AnkiConnect add-on (code 2055492159). Where is Anki.exe?</div>
                    <div class="ak-path"><input type="text" class="form-control form-control-sm" data-ak-path placeholder="%LOCALAPPDATA%\\Programs\\Anki\\Anki.exe"><button type="button" class="btn btn-sm" data-ak-path-save>Use it</button></div>`
                    : '<div class="dim">Reading Anki…</div>')
                : '<div class="dim">Nothing yet: Cortex on the computer reads Anki and sends the numbers here.</div>'}</div>`;
        } else {
            body = `
                <div class="ak-top">
                    <div class="ak-big"><b>${snap.due}</b><span class="dim">due today</span></div>
                    <div class="ak-big"><b>${pct(snap.seen, snap.total)}%</b><span class="dim">seen · ${snap.seen}/${snap.total}</span></div>
                    <div class="ak-big"><b>${snap.ret === null ? '–' : snap.ret + '%'}</b><span class="dim">kept, 30 days</span></div>
                    <div class="ak-big"><b>${D().days[today()] ? fmtMin(D().days[today()].min) : '0m'}</b><span class="dim">today · ${D().days[today()] ? D().days[today()].rev : 0} reviews</span></div>
                </div>
                <div class="ak-grid">
                    <div class="ak-subjects">${list.map(subjectHtml).join('')}</div>
                    <div class="ak-side">
                        ${chartHtml(sel)}
                        ${chaptersHtml(sel)}
                        <button type="button" class="ghost-btn ak-decks-toggle" data-ak-decks>${showDecks ? 'Hide' : 'All'} decks (${snap.decks.length})</button>
                        ${decksHtml(snap)}
                    </div>
                </div>`;
        }
        root.innerHTML = `
            <div class="ak">
                <div class="ak-bar-top"><span class="ak-status">${statusHtml()}</span><span class="ak-actions">${actions}</span></div>
                <div class="ak-scroll">${body}</div>
                <div class="ak-review-host" hidden></div>
            </div>`;
        const sc = root.querySelector('.ak-scroll');
        if (sc) sc.scrollTop = scroll;
        bind(root);
        if (window.CortexAnkiReview && CortexAnkiReview.restore) CortexAnkiReview.restore(root);
    }

    function bind(root) {
        root.querySelectorAll('[data-ak-pick]').forEach(el => {
            const go = (e) => { if (e.target.closest('[data-ak-stop]')) return; pick = el.dataset.akPick; renderAnkiModule(); };
            el.addEventListener('click', go);
            el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); });
        });
        root.querySelectorAll('[data-ak-link]').forEach(el => el.addEventListener('change', () => setLink(el.dataset.akLink, el.value)));
        const on = (sel, fn) => { const el = root.querySelector(sel); if (el) el.addEventListener('click', fn); };
        on('[data-ak-refresh]', () => { refresh(); paint(); });
        on('[data-ak-window]', () => L().showWindow(true).catch(() => {}));
        on('[data-ak-mathtex]', () => { if (window.CortexAnkiMathTex) CortexAnkiMathTex.open(root); });
        on('[data-ak-decks]', () => { showDecks = !showDecks; renderAnkiModule(); });
        on('[data-ak-review]', () => { if (window.CortexAnkiReview) CortexAnkiReview.open(root, pick ? deckFor(pick) : null); });
        on('[data-ak-path-save]', () => {
            const v = root.querySelector('[data-ak-path]').value.trim();
            L().setPath(v).then(() => { say('Opening Anki…'); setTimeout(() => L().whenReady(40000).then(refresh), 1500); }).catch(e => say(String(e && e.message || e)));
        });
    }
    // what "Review" opens: the subject's top deck with the most due, or all of Anki
    function deckFor(subject) {
        const snap = D().snap;
        if (!snap) return null;
        const tops = snap.decks.filter(d => !d.n.includes('::') && subjectOf(d.n) === subject);
        tops.sort((a, b) => (b.nw + b.lrn + b.rev) - (a.nw + a.lrn + a.rev));
        return tops.length ? tops[0].n : null;
    }

    let painting = false;
    function paint() {
        if (painting) return;
        painting = true;
        requestAnimationFrame(() => {
            painting = false;
            const root = document.getElementById('module-anki');
            if (root && root.offsetParent !== null && !(window.CortexAnkiReview && CortexAnkiReview.active())) renderAnkiModule();
            document.dispatchEvent(new CustomEvent('cortex:anki-paint'));
        });
    }

    // ------------------------------------------------------------------ the computer reads Anki
    // The main window reads Anki when it is up and every few minutes; a panel or a widget reads it when it
    // shows Anki (what they save goes to the main window, which saves and syncs).
    if (desk()) {
        const first = () => L().whenReady(60000).then(ok => { if (ok) refresh(); else { online = false; paint(); } });
        if (ME === 'main') {
            setTimeout(first, 2500);
            setInterval(() => { if (!document.hidden || ME === 'main') refresh(); }, EVERY_MIN * 60000);
        } else {
            setTimeout(() => L().status().then(s => { if (s.ready) refresh(); else { online = false; paint(); } }), 400);
        }
    }
    document.addEventListener('cortex:anki-changed', () => refresh());

    // ------------------------------------------------------------------ the widget, Today, the review from them
    // Review now: here when this is the window or a panel; from a widget, the panel (or the window) opens on it
    function reviewHere() {
        if (!desk()) { window.open(L() ? L().WEB : 'https://ankiweb.net/decks', '_blank', 'noopener'); return; }
        if (ME !== 'main' && ME !== 'panel') {
            if (window.CortexWidgets && CortexWidgets.open) CortexWidgets.open({ sec: 'anki', tab: 'anki', act: 'review' });
            return;
        }
        if (typeof navigateToSection === 'function' && (typeof navState === 'undefined' || navState.section !== 'anki')) navigateToSection('anki', 'anki');
        const n = nearest();
        setTimeout(() => {
            const root = document.getElementById('module-anki');
            if (root && window.CortexAnkiReview) CortexAnkiReview.open(root, n ? deckFor((subjects().find(s => s.exam === n.exam) || {}).name) : null);
        }, 150);
    }

    // The card of the widget: what is due, and how much of the next exam you have seen. A tap reviews.
    function cardHtml() {
        if (typeof isModuleEnabled === 'function' && !isModuleEnabled('anki')) return '';
        const snap = D().snap;
        if (!snap) return `<div class="today-empty">${desk() ? 'Reading Anki…' : 'Anki: open Cortex on the computer once.'}</div>`;
        const n = nearest();
        const when = n && n.days !== null ? (n.days === 0 ? 'exam today' : `in ${n.days}d`) : '';
        const old = !desk() || online === false ? `<span class="dim"> · ${esc(ago(snap.at))}</span>` : '';
        return `
            <button type="button" class="ak-card" data-ak-go aria-label="${desk() ? 'Review in Cortex' : 'Open AnkiWeb'}">
                <span class="ak-card-row"><span class="today-now-label">Anki</span>${old}</span>
                <span class="ak-card-due"><b>${snap.due}</b><span class="dim">${snap.due === 1 ? 'card' : 'cards'} to review</span></span>
                ${n ? `<span class="ak-card-exam"><span>${esc(n.name)}</span><span class="dim">${n.cov}% seen${when ? ` · ${esc(when)}` : ''}</span></span>
                <span class="today-link-bar"><span style="width:${n.cov}%"></span></span>` : ''}
            </button>`;
    }

    // Today → Coming up: "Anki · 42 to review · Algebra 62%"
    function todayRowHtml() {
        const snap = D().snap;
        if (!snap) return '';
        const n = nearest();
        const todayMin = D().days[today()] ? D().days[today()].min : 0;
        return `
            <div class="today-link ${snap.due === 0 ? 'is-done' : ''}" data-ak-row${n && n.color ? ` style="--link-color:${esc(n.color)}"` : ''}>
                <span class="today-link-kind" title="Anki">${icon('anki')}<span class="sr-only">Anki</span></span>
                <span class="today-link-main">${snap.due ? `${snap.due} to review` : 'nothing to review ✓'}${n ? `<span class="dim"> · ${esc(n.name)} ${n.cov}%${todayMin ? ` · ${fmtMin(todayMin)} today` : ''}</span>` : ''}
                    ${n ? `<span class="today-link-bar"><span style="width:${n.cov}%"></span></span>` : ''}
                </span>
                <span class="today-link-actions">
                    <button type="button" class="ghost-btn" data-nav="anki" data-tab="anki" aria-label="Open Anki" title="Open Anki">${icon('open', 16)}</button>
                    ${snap.due ? `<button type="button" class="btn btn-sm" data-ak-go aria-label="${desk() ? 'Review' : 'Open AnkiWeb'}" title="${desk() ? 'Review' : 'AnkiWeb'}">${icon('play', 16)}</button>` : ''}
                </span>
            </div>`;
    }
    function bindToday(root) {
        root.querySelectorAll('[data-ak-go]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); reviewHere(); }));
    }

    window.renderAnkiModule = renderAnkiModule;
    window.CortexAnkiView = {
        refresh, subjects, nearest, minutesToday, examOf, subjectOf, deckFor, ago,
        cardHtml, todayRowHtml, bindToday, reviewHere, isAnkiTask, minutesOn, tickTasks,
        online: () => online, snap: () => D().snap, fmtMin
    };
})();
