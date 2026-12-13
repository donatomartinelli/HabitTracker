// --- js/modules/gym.js ---
// GYM: your splits, which one you train on which day, and what you lifted.
//
// How Cortex knows what you train on a given day:
//   - The weekly schedule (Settings ⚙ → Schedule) says WHEN: e.g. Mon/Tue/Thu 19:45 and Sat 16:00.
//     It becomes the "Palestra" task, so it shows in the planner, Today, the calendar and Apple Calendar.
//   - The rotation (A → B → C… in the order of your splits) says WHAT, worked out day by day from
//     what you actually did (gymSessions): the day after a done workout gets the next split.
//     A missed day does not use up a split: the one you skipped moves to the next training day.
//   - You can change the split of one day, skip a day (the rotation moves on to the next one),
//     or train on a day off: everything after that adjusts by itself.
//   - "Done" saves the weights of every set: the next time you see them as "last time".
//
// Sub-modules: gym_today (#module-gym-today) and gym_split (#module-gym-split).
// Synced state (js/core/state.js): gymPlan, gymRoutine, gymSessions, savedGymWeights.

const GYM_REP_SCHEMES = [
    { label: '4x5-8', sets: 4, isProg: true, minR: 5, maxR: 8 },
    { label: '3x5-8', sets: 3, isProg: true, minR: 5, maxR: 8 },
    { label: '10-8-8', sets: 3, isProg: false },
    { label: '8-8-6', sets: 3, isProg: false },
    { label: '12-12-10', sets: 3, isProg: false },
    { label: '2x12 + 1xmax - 20%', sets: 3, isProg: false },
    { label: '2x12 + 10 parziali', sets: 3, isProg: false },
    { label: '3xMax', sets: 0, isProg: false }
];

let activeGymSettingsTab = 'gcfg-split';
let editingSettingsSplitDay = 1;
const GYM_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const GYM_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function resolveGymSchemeMeta(repStr) {
    const clean = (repStr || '').trim();
    const exact = GYM_REP_SCHEMES.find(s => s.label.toLowerCase() === clean.toLowerCase());
    if (exact) return { ...exact };

    const progMatch = clean.match(/^(\d+)\s*x\s*(\d+)\s*-\s*(\d+)$/i);
    if (progMatch) {
        return {
            label: clean,
            sets: parseInt(progMatch[1], 10) || 3,
            isProg: true,
            minR: parseInt(progMatch[2], 10) || 5,
            maxR: parseInt(progMatch[3], 10) || 8
        };
    }

    if (clean.toLowerCase().includes('2x12')) return { label: clean, sets: 3, isProg: false };
    if (/^\d+\s*-\s*\d+\s*-\s*\d+/.test(clean)) return { label: clean, sets: 3, isProg: false };
    if (clean.toLowerCase().includes('max') && !clean.toLowerCase().includes('2x12')) return { label: clean, sets: 0, isProg: false };
    const simpleSets = clean.match(/^(\d+)\s*x/i);
    if (simpleSets) return { label: clean, sets: parseInt(simpleSets[1], 10) || 3, isProg: false };
    return { label: clean || '3x10', sets: 3, isProg: false };
}

function inferMuscleGroupFromName(name, dayNum) {
    const n = (name || '').toLowerCase();
    if (n.includes('panca') || n.includes('croci') || n.includes('chest') || n.includes('pectoral')) return 'Pettorali';
    if (n.includes('shoulder') || n.includes('alzate') || n.includes('lento') || n.includes('deltoid') || n.includes('spalle')) return 'Spalle';
    if (n.includes('curl') && !n.includes('leg')) return 'Bicipiti';
    if (n.includes('lat ') || n.includes('rematore') || n.includes('pull') || n.includes('trazioni') || n.includes('row') || n.includes('dorsali')) return 'Dorsali';
    if (n.includes('push down') || n.includes('kick back') || n.includes('french') || n.includes('tricip')) return 'Tricipiti';
    if (n.includes('leg ') || n.includes('squat') || n.includes('pressa') || n.includes('affondi') || n.includes('calf')) return 'Gambe';
    if (n.includes('crunch') || n.includes('plank') || n.includes('libro') || n.includes('addom')) return 'Addome';
    return dayNum === 1 ? 'Pettorali' : 'Dorsali';
}

// ============================================================================
// SPLITS AND ROTATION
// ============================================================================

// Split ids in rotation order (gymRoutine.rotation, then any split not listed yet)
function gymSplitIds() {
    const ids = Object.keys(gymPlan || {})
        .map(n => parseInt(n, 10))
        .filter(n => n > 0 && Array.isArray(gymPlan[n]))
        .sort((a, b) => a - b);
    if (!ids.length) return [1];
    const order = (Array.isArray(gymRoutine.rotation) ? gymRoutine.rotation : [])
        .map(Number).filter((id, i, arr) => ids.includes(id) && arr.indexOf(id) === i);
    ids.forEach(id => { if (!order.includes(id)) order.push(id); });
    return order;
}
function gymNextSplit(id) {
    const r = gymSplitIds();
    const i = r.indexOf(Number(id));
    return r[(i + 1) % r.length];
}
function gymPrevSplit(id) {
    const r = gymSplitIds();
    const i = r.indexOf(Number(id));
    return i < 0 ? r[r.length - 1] : r[(i - 1 + r.length) % r.length];
}
// A, B, C… by position in the rotation
function gymSplitLetter(id) {
    const i = gymSplitIds().indexOf(Number(id));
    return i < 0 ? `S${id}` : String.fromCharCode(65 + (i % 26));
}

function getSplitDayMusclesInfo(dayNum) {
    const list = gymPlan[dayNum] || [];
    const groups = [];
    list.forEach(ex => {
        const g = (ex.group || 'Generale').trim();
        if (g && !groups.includes(g)) groups.push(g);
    });
    const custom = ((gymRoutine.splitNames || {})[dayNum] || '').trim();
    const letter = gymSplitLetter(dayNum);

    if (groups.length === 0) {
        const name = custom || `Split ${letter}`;
        return { acronym: custom ? custom.slice(0, 4).toUpperCase() : `S${dayNum}`, fullLabel: name, groups: [], name, letter, short: name };
    }

    const mainGroups = groups.filter(g => !g.toLowerCase().startsWith('addom'));
    const src = mainGroups.length > 0 ? mainGroups : groups;
    const acronym = src.map(g => g.charAt(0).toUpperCase()).join('');
    const derived = src.join(' · ');
    const name = custom || derived;
    return { acronym, fullLabel: name, groups, name, letter, short: custom || src.join('/') };
}

// ============================================================================
// DATES
// ============================================================================

function gymAddDays(dateStr, n) {
    const d = parseLocalDate(dateStr);
    d.setDate(d.getDate() + n);
    return formatDate(d);
}
function gymDayLabel(dateStr, withWeekday = true) {
    if (dateStr === todayStr) return 'Today';
    if (dateStr === gymAddDays(todayStr, 1)) return 'Tomorrow';
    if (dateStr === gymAddDays(todayStr, -1)) return 'Yesterday';
    const d = parseLocalDate(dateStr);
    return `${withWeekday ? GYM_DAY_NAMES[d.getDay()] + ' ' : ''}${d.getDate()} ${GYM_MONTHS[d.getMonth()]}`;
}

// ============================================================================
// SCHEDULE: which days you train
// ============================================================================

function isGymRoutineTask(t) {
    if (!t) return false;
    return t.id === 't_gym_routine' || t.isGymTask === true || String(t.title || '').trim().toLowerCase() === 'palestra';
}
function gymTask() {
    return (typeof templates !== 'undefined' ? templates : []).find(t => isGymRoutineTask(t)) || null;
}

// Time windows of the weekly schedule that fall on this weekday
function gymWeekdayWindows(dateStr) {
    const dow = parseLocalDate(dateStr).getDay();
    const t = gymTask();
    const list = (t && Array.isArray(t.timeWindows) && t.timeWindows.length) ? t.timeWindows : (gymRoutine.timeWindows || []);
    return list.filter(tw => tw && Array.isArray(tw.days) && tw.days.includes(dow) && tw.start && tw.end);
}

// When you train that day: a block you moved in the planner, else the schedule; an extra day has its own time
function gymTimeOn(dateStr) {
    const t = gymTask();
    if (t && Array.isArray(ephemeralData[dateStr])) {
        const moved = ephemeralData[dateStr].find(b => b && b.templateId === t.id && b.start && b.end);
        if (moved) return { start: moved.start, end: moved.end, moved: true };
    }
    const wins = gymWeekdayWindows(dateStr).filter(tw => !(t && plannerExceptions[`${t.id}_${dateStr}_${tw.start}`]));
    if (wins.length) return { start: wins[0].start, end: wins[0].end };
    const s = gymSessions[dateStr];
    if (s && s.start && s.end) return { start: s.start, end: s.end };
    return null;
}

function gymScheduledOn(dateStr) {
    if (gymRoutine.enabled === false) return false;
    const t = gymTask();
    if (t) return isTaskActiveOnDate(t, dateStr);
    if (gymStartDate && dateStr < gymStartDate) return false;
    if (gymEndDate && dateStr > gymEndDate) return false;
    return gymWeekdayWindows(dateStr).length > 0;
}

// The schedule had a workout on this day, but you took it out (skip, or deleted in the planner)
function gymSkippedOn(dateStr) {
    if (gymRoutine.enabled === false || gymScheduledOn(dateStr)) return false;
    const t = gymTask();
    if (!t) return false;
    if (t.startDate && dateStr < t.startDate) return false;
    if (t.endDate && dateStr > t.endDate) return false;
    return gymWeekdayWindows(dateStr).length > 0;
}

function gymPlannedOn(dateStr) {
    const s = gymSessions[dateStr];
    if (s && s.extra) return true;
    return gymScheduledOn(dateStr);
}

function gymDoneOn(dateStr) {
    const s = gymSessions[dateStr];
    if (s && s.done) return true;
    const t = gymTask();
    return Boolean(t && logs[dateStr] && Array.isArray(logs[dateStr][t.id]) && logs[dateStr][t.id].some(Boolean));
}

// The latest day before `dateStr` whose split is certain: a done workout, or "from this day the next one is…"
function gymLastKnownBefore(dateStr) {
    let best = null;
    for (const d in gymSessions) {
        const s = gymSessions[d];
        if (d < dateStr && s && s.done && s.split && (!best || d > best)) best = d;
    }
    const a = gymRoutine.nextFrom;
    if (a && a.date && a.split && a.date < dateStr && (!best || a.date > best)) return a.date;
    return best;
}

// What each day from `fromStr` to `toStr` holds: { date: { split, status, override, extra } }
// status: 'done' | 'today' | 'planned' | 'missed'. Days without a workout are left out.
function gymSchedule(fromStr, toStr) {
    const out = {};
    if (!fromStr || !toStr || toStr < fromStr) return out;
    const rot = gymSplitIds();
    const known = gymLastKnownBefore(fromStr);
    let d = known || fromStr;
    let S = gymPrevSplit(rot[0]);                  // with no history the first workout is the first split
    const anchor = gymRoutine.nextFrom;
    let guard = 0;
    for (; d <= toStr && guard++ < 1500; d = gymAddDays(d, 1)) {
        const sess = gymSessions[d];
        const done = gymDoneOn(d);
        if (anchor && anchor.date === d && anchor.split && !done) S = gymPrevSplit(anchor.split);
        const chosen = sess && sess.split ? Number(sess.split) : null;
        let info = null;
        if (done) {
            const split = chosen || gymNextSplit(S);
            S = split;
            info = { split, status: 'done' };
        } else if (d < todayStr) {
            if (gymPlannedOn(d)) info = { split: chosen || gymNextSplit(S), status: 'missed' };
        } else if (gymPlannedOn(d) || chosen) {
            const split = chosen || gymNextSplit(S);
            S = split;
            info = { split, status: d === todayStr ? 'today' : 'planned', override: Boolean(chosen), extra: !gymScheduledOn(d) };
        }
        if (info && d >= fromStr) out[d] = info;
    }
    return out;
}

function gymInfoOn(dateStr) {
    return gymSchedule(dateStr, dateStr)[dateStr] || null;
}
function gymSplitFor(dateStr) {
    const info = gymInfoOn(dateStr);
    return info ? info.split : gymNextSplitFrom(dateStr);
}
// The next workout still to do, from `fromStr` on (today counts until it is done)
function gymNextWorkout(fromStr = todayStr, days = 45) {
    const start = fromStr < todayStr ? todayStr : fromStr;
    const sched = gymSchedule(start, gymAddDays(start, days));
    const d = Object.keys(sched).sort().find(k => sched[k].status === 'today' || sched[k].status === 'planned');
    return d ? Object.assign({ date: d }, sched[d]) : null;
}
function gymNextSplitFrom(dateStr) {
    const n = gymNextWorkout(dateStr);
    return n ? n.split : gymSplitIds()[0];
}
function gymUpcoming(count = 8, fromStr = todayStr) {
    const sched = gymSchedule(fromStr, gymAddDays(fromStr, 60));
    return Object.keys(sched).sort()
        .filter(k => sched[k].status === 'today' || sched[k].status === 'planned' || (k === fromStr && sched[k].status === 'done'))
        .slice(0, count)
        .map(k => Object.assign({ date: k }, sched[k]));
}

// "Palestra · Pettorali · Spalle · Bicipiti" for planner blocks, Today and Apple Calendar
function gymTitleForDate(dateStr) {
    const info = gymInfoOn(dateStr);
    const t = gymTask();
    const base = (t && t.title) || 'Gym';
    if (!info || !info.split) return base;
    return `${base} · ${getSplitDayMusclesInfo(info.split).name}`;
}
// One line per exercise, for Apple Calendar notes
function gymNotesForDate(dateStr) {
    const info = gymInfoOn(dateStr);
    if (!info || !info.split) return '';
    const lines = (gymPlan[info.split] || []).map(ex => {
        const last = gymLastSetsFor(ex.id, dateStr);
        const kg = last && last.kg && last.kg.some(Boolean) ? ` — last ${last.kg.filter(Boolean).join('/')} kg` : '';
        return `• ${ex.name} (${ex.repStr})${kg}`;
    });
    return `Split ${getSplitDayMusclesInfo(info.split).letter}\n${lines.join('\n')}`;
}

// Kept for older callers: the split of the next workout
function refreshNextWorkoutPointer() {
    try { nextWorkoutDay = gymNextSplitFrom(todayStr) || nextWorkoutDay; } catch (e) { /* keep */ }
}

// Kept for older callers (links.js before this version, dsl.js)
function isGymTrainingScheduledOnDate(dateStr) {
    return gymPlannedOn(dateStr) || gymDoneOn(dateStr);
}

// ============================================================================
// HISTORY
// ============================================================================

// The sets of an exercise in the latest done workout before `beforeStr` (or on it, if `inclusive`)
function gymLastSetsFor(exId, beforeStr, inclusive = false) {
    let best = null;
    for (const d in gymSessions) {
        if (inclusive ? d > beforeStr : d >= beforeStr) continue;
        const s = gymSessions[d];
        if (!s || !s.done || !s.ex || !s.ex[exId]) continue;
        if (!best || d > best.date) best = Object.assign({ date: d }, s.ex[exId]);
    }
    return best;
}
function gymHistoryFor(exId, limit = 8) {
    return Object.keys(gymSessions).sort().reverse()
        .filter(d => gymSessions[d] && gymSessions[d].done && gymSessions[d].ex && gymSessions[d].ex[exId])
        .slice(0, limit)
        .map(d => Object.assign({ date: d }, gymSessions[d].ex[exId]));
}
function gymSessionVolume(sess) {
    if (!sess || !sess.ex) return { sets: 0, kg: 0 };
    let sets = 0, kg = 0;
    Object.values(sess.ex).forEach(e => {
        (e.kg || []).forEach(w => {
            const v = parseFloat(w);
            if (v > 0) { sets++; kg += v * (parseInt(e.reps, 10) || 8); }
        });
    });
    return { sets, kg: Math.round(kg) };
}

// ============================================================================
// SETUP AND MIGRATION
// ============================================================================

function migrateExistingGymPlanStructure() {
    let changed = false;

    Object.keys(gymPlan || {}).forEach(key => {
        const dayNum = parseInt(key, 10);
        if (!Array.isArray(gymPlan[key])) return;
        gymPlan[key].forEach(ex => {
            if (!ex.group || !ex.group.trim()) {
                ex.group = inferMuscleGroupFromName(ex.name, dayNum);
                changed = true;
            }
            const meta = resolveGymSchemeMeta(ex.repStr);
            if (ex.repStr && ex.repStr.toLowerCase().includes('2x12') && ex.sets !== 3) {
                ex.sets = 3;
                changed = true;
            }
            if (meta.isProg) {
                if (ex.sets !== meta.sets) {
                    ex.sets = meta.sets;
                    changed = true;
                }
                if (!ex.currentReps || ex.currentReps < meta.minR || ex.currentReps > meta.maxR) {
                    ex.currentReps = meta.minR || 5;
                    changed = true;
                }
            }
        });
    });

    if (!Array.isArray(gymRoutine.timeWindows)) {
        gymRoutine.timeWindows = [];
        changed = true;
    }

    // From one "next split" pointer to a rotation worked out from your workouts: the last workout
    // you ticked off gets the split before the pointer, so nothing changes in what comes next.
    if (!gymRoutine.rotationV2) {
        const t = gymTask();
        let lastDone = null;
        if (t) {
            for (const d in logs) {
                if (d <= todayStr && logs[d] && Array.isArray(logs[d][t.id]) && logs[d][t.id].some(Boolean) && (!lastDone || d > lastDone)) lastDone = d;
            }
        }
        const pointer = gymSplitIds().includes(Number(nextWorkoutDay)) ? Number(nextWorkoutDay) : gymSplitIds()[0];
        if (lastDone) {
            if (!(gymSessions[lastDone] && gymSessions[lastDone].split)) {
                gymSessions[lastDone] = Object.assign({}, gymSessions[lastDone], { split: gymPrevSplit(pointer), done: true, legacy: true });
            }
        } else {
            gymRoutine.nextFrom = { date: todayStr, split: pointer };
        }
        gymRoutine.rotationV2 = true;
        changed = true;
    }

    if (changed) saveHealthData();
}

function syncGymRoutineTask(showNotification = false) {
    const validWindows = (gymRoutine.timeWindows || []).filter(w => w.start && w.end && Array.isArray(w.days) && w.days.length > 0);

    if (gymRoutine.enabled === false || validWindows.length === 0) {
        const before = templates.length;
        templates = templates.filter(t => !isGymRoutineTask(t));
        if (templates.length !== before) {
            syncCategoryOrder();
            saveData();
            if (typeof renderTasks === 'function') renderTasks();
            if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
        }
        return;
    }

    const catName = 'Palestra';
    if (!categoryOrder.includes(catName)) categoryOrder.push(catName);

    const allDays = [];
    validWindows.forEach(w => {
        w.days.forEach(d => { if (!allDays.includes(d)) allDays.push(d); });
    });

    const existing = templates.find(t => isGymRoutineTask(t));
    const wanted = {
        isGymTask: true,
        category: catName,
        title: 'Palestra',
        type: 'timed',
        noTimer: true,
        timerMinutes: 0,
        instances: 1,
        startDate: gymStartDate || (existing && existing.startDate) || todayStr,
        endDate: gymEndDate || null,
        color: '#5f7a61',
        frequency: 'specific',
        daysOfWeek: allDays,
        timeWindows: validWindows
    };

    if (existing) {
        const same = Object.keys(wanted).every(k => JSON.stringify(existing[k]) === JSON.stringify(wanted[k]));
        if (same) return;
        Object.assign(existing, wanted);
    } else {
        templates.push(Object.assign({ id: 't_gym_routine', exceptions: [] }, wanted));
    }

    syncCategoryOrder();
    saveData();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (showNotification && typeof showToast === 'function') {
        showToast('[GYM] Schedule updated');
    }
}

// ============================================================================
// CHANGING A DAY
// ============================================================================

function gymAfterChange(msg) {
    refreshNextWorkoutPointer();
    saveHealthData();
    saveData();
    renderGymDashboard();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderTodayModule === 'function') renderTodayModule();
    if (msg && typeof showToast === 'function') showToast(msg);
}

// Train a different split on this day; what follows adjusts
function gymSetSplitOn(dateStr, splitId) {
    const cur = gymSessions[dateStr] || {};
    gymSessions[dateStr] = Object.assign({}, cur, { split: Number(splitId) });
    const info = getSplitDayMusclesInfo(splitId);
    gymAfterChange(`[GYM] ${gymDayLabel(dateStr)}: ${info.name}`);
}

// No workout this day: the split moves to the next training day
function gymSkipOn(dateStr) {
    const t = gymTask();
    const cur = gymSessions[dateStr];
    if (cur && cur.extra) {
        delete gymSessions[dateStr];
    } else {
        if (t) {
            gymWeekdayWindows(dateStr).forEach(tw => { plannerExceptions[`${t.id}_${dateStr}_${tw.start}`] = true; });
            if (Array.isArray(ephemeralData[dateStr])) ephemeralData[dateStr] = ephemeralData[dateStr].filter(b => b.templateId !== t.id);
        }
        if (cur && !cur.done) {
            const rest = Object.assign({}, cur);
            delete rest.split;
            if (Object.keys(rest).length) gymSessions[dateStr] = rest; else delete gymSessions[dateStr];
        }
    }
    const next = gymNextWorkout(gymAddDays(dateStr, 1));
    gymAfterChange(next ? `[GYM] Skipped. Next: ${gymDayLabel(next.date)} — ${getSplitDayMusclesInfo(next.split).name}` : '[GYM] Skipped.');
}

function gymUnskipOn(dateStr) {
    const t = gymTask();
    if (t) {
        gymWeekdayWindows(dateStr).forEach(tw => { delete plannerExceptions[`${t.id}_${dateStr}_${tw.start}`]; });
        if (Array.isArray(t.exceptions)) t.exceptions = t.exceptions.filter(d => d !== dateStr);
    }
    gymAfterChange('[GYM] Back on the schedule.');
}

// A workout on a day off
function gymAddExtraOn(dateStr) {
    const first = (gymRoutine.timeWindows || [])[0];
    gymSessions[dateStr] = Object.assign({}, gymSessions[dateStr], {
        extra: true,
        start: (first && first.start) || '18:00',
        end: (first && first.end) || '19:30'
    });
    const info = gymInfoOn(dateStr);
    gymAfterChange(info ? `[GYM] ${gymDayLabel(dateStr)}: ${getSplitDayMusclesInfo(info.split).name}` : '[GYM] Added.');
}

// Un-tick a workout (also from the task list)
function gymMarkNotDone(dateStr) {
    const s = gymSessions[dateStr];
    if (s) {
        const rest = Object.assign({}, s);
        delete rest.done;
        delete rest.at;
        delete rest.legacy;
        if (rest.ex) { rest.draft = rest.ex; delete rest.ex; }
        gymSessions[dateStr] = rest;
    }
    const t = gymTask();
    if (t && logs[dateStr]) delete logs[dateStr][t.id];
    gymAfterChange('[GYM] Marked as not done.');
}

// "From this day the next workout is…" (Settings → Schedule)
function gymSetNextFrom(dateStr, splitId) {
    gymRoutine.nextFrom = { date: dateStr || todayStr, split: Number(splitId) };
    // a choice made by hand for days after this one would hide the new starting point
    Object.keys(gymSessions).forEach(d => {
        const s = gymSessions[d];
        if (d >= gymRoutine.nextFrom.date && s && !s.done && s.split) {
            const rest = Object.assign({}, s);
            delete rest.split;
            if (Object.keys(rest).length) gymSessions[d] = rest; else delete gymSessions[d];
        }
    });
    gymAfterChange(`[GYM] From ${gymDayLabel(gymRoutine.nextFrom.date)}: ${getSplitDayMusclesInfo(splitId).name} first`);
}

// ============================================================================
// RENDER
// ============================================================================

function renderGymDashboard() {
    const savedScrolls = Array.from(document.querySelectorAll('.gym-ex-list')).map(el => el.scrollTop);

    ensureGymModalsExist();
    refreshNextWorkoutPointer();

    renderGymAtomToday();
    renderGymAtomSplit();

    const legacyRoot = document.getElementById('gym-main-root');
    if (legacyRoot) renderGymAtomSplit(legacyRoot);

    document.querySelectorAll('.gym-ex-list').forEach((el, idx) => {
        if (savedScrolls[idx] > 0) el.scrollTop = savedScrolls[idx];
    });
}

function gymSplitChipsHtml(activeId, attr) {
    return gymSplitIds().map(id => {
        const info = getSplitDayMusclesInfo(id);
        return `<button type="button" class="btn btn-sm ${Number(activeId) === id ? 'btn-primary' : ''}" ${attr}="${id}" title="${escapeHtml(info.name)}">${escapeHtml(info.letter)} · ${escapeHtml(info.name)}</button>`;
    }).join('');
}

// The exercises of a split, grouped by muscle, with the weights of last time
function buildGymSplitCardDom(dayNum, dateStrForCompletion = todayStr, isSingleTodayView = false, opts = {}) {
    if (!gymPlan[dayNum]) gymPlan[dayNum] = [];
    const dayInfo = getSplitDayMusclesInfo(dayNum);
    const highlighted = isSingleTodayView || opts.highlight;

    const card = document.createElement('div');
    card.className = `gym-day-card ${highlighted ? 'gym-day-active' : 'gym-day-inactive'} gym-day-open`;

    if (!isSingleTodayView) {
        const header = document.createElement('div');
        header.className = 'gym-card-head';
        header.innerHTML = `
            <div class="u-flex u-ai-base u-gap-2">
                <span class="gym-letter">${escapeHtml(dayInfo.letter)}</span>
                <span class="u-fs-sm u-bold u-main">${escapeHtml(dayInfo.name)}</span>
            </div>
            ${opts.badge ? `<span class="u-fs-2xs u-dim">${escapeHtml(opts.badge)}</span>` : ''}`;
        card.appendChild(header);
    }

    const list = document.createElement('div');
    list.className = 'gym-ex-list';

    const groupedMap = new Map();
    gymPlan[dayNum].forEach((ex, exIdx) => {
        const gName = (ex.group || 'Generale').trim();
        if (!groupedMap.has(gName)) groupedMap.set(gName, []);
        groupedMap.get(gName).push({ ex, exIdx });
    });

    if (!gymPlan[dayNum].length) {
        list.innerHTML = '<div class="u-fs-xs u-dim">No exercises yet. ⚙ → Splits &amp; exercises.</div>';
    }

    groupedMap.forEach((items, groupName) => {
        const macroCell = document.createElement('div');
        macroCell.className = 'gym-group-cell';
        macroCell.innerHTML = `<div class="gym-group-head">${escapeHtml(groupName)}</div>`;

        items.forEach(({ ex, exIdx }) => {
            const meta = resolveGymSchemeMeta(ex.repStr);
            const row = document.createElement('div');
            row.className = 'gym-ex-row';

            const info = document.createElement('div');
            info.className = 'gym-ex-info';
            info.style.cursor = 'pointer';
            info.onclick = () => openExerciseConfigModal(dayNum, exIdx);

            let progBadgeHtml = '';
            if (meta.isProg) {
                const curR = ex.currentReps || meta.minR || 5;
                progBadgeHtml = `<span class="gym-prog-badge">${ex.sets}x${curR}</span>`;
            }
            const last = gymLastSetsFor(ex.id, dateStrForCompletion);
            const lastTxt = last && last.kg && last.kg.some(Boolean)
                ? `<span class="gym-ex-last">last ${escapeHtml(last.kg.filter(Boolean).join('/'))} kg · ${escapeHtml(gymDayLabel(last.date, false))}</span>`
                : '';

            info.innerHTML = `
                <span class="gym-ex-name">${escapeHtml(ex.name)}</span>
                <span class="gym-ex-reps">${escapeHtml(ex.repStr)}${progBadgeHtml}${lastTxt}</span>
            `;

            const badgeEl = info.querySelector('.gym-prog-badge');
            if (badgeEl) {
                badgeEl.onclick = (ev) => {
                    ev.stopPropagation();
                    const cur = ex.currentReps || meta.minR || 5;
                    ex.currentReps = cur >= (meta.maxR || 8) ? (meta.minR || 5) : cur + 1;
                    saveHealthData();
                    renderGymDashboard();
                };
            }

            const setsCont = document.createElement('div');
            setsCont.className = 'gym-sets-container';

            if (ex.sets > 0) {
                for (let i = 0; i < ex.sets; i++) {
                    const inputId = `gw_${ex.id}_${i}`;
                    const wInp = document.createElement('input');
                    wInp.type = 'number';
                    wInp.step = '0.5';
                    wInp.inputMode = 'decimal';
                    wInp.className = 'gym-input no-spinners';
                    wInp.placeholder = (last && last.kg && last.kg[i]) ? String(last.kg[i]) : 'kg';
                    wInp.value = savedGymWeights[inputId] || '';
                    wInp.oninput = () => {
                        savedGymWeights[inputId] = wInp.value;
                        saveHealthData();
                    };
                    setsCont.appendChild(wInp);
                }
            } else {
                setsCont.innerHTML = `<span class="u-fs-xs u-dim">BW</span>`;
            }

            row.appendChild(info);
            row.appendChild(setsCont);
            macroCell.appendChild(row);
        });

        list.appendChild(macroCell);
    });

    card.appendChild(list);
    return card;
}

// ============================================================================
// GYM: TODAY (#module-gym-today) — follows the selected day (← / → / T / calendar)
// ============================================================================

function renderGymAtomToday() {
    const root = document.getElementById('module-gym-today');
    if (!root) return;

    const d = selectedDateStr;
    const info = gymInfoOn(d);
    const time = gymTimeOn(d);
    const isPast = d < todayStr;

    root.innerHTML = `
        <div class="module-body-padded u-grow u-flex u-col u-gap-3 u-clip" style="min-height:0;">
            <div class="section-header-row u-mb-0 u-noshrink">
                <div>
                    <span class="section-label">Gym</span>
                    <span class="u-fs-xs u-dim u-ml-2">${escapeHtml(gymDayLabel(d))}</span>
                </div>
                <div class="u-flex u-gap-2 u-ai-center">
                    <button type="button" class="btn btn-sm" data-gym-settings title="Splits, exercises and weekly schedule">${cxIcon('settings', 16)}</button>
                </div>
            </div>
            <div class="gym-upcoming u-noshrink" data-gym-upcoming></div>
            <div class="u-grow u-col u-clip u-gap-3" id="gym-today-body" style="display:flex; min-height:0;"></div>
        </div>
    `;
    root.querySelector('[data-gym-settings]').onclick = () => openGymSettingsModal();

    // The next workouts at a glance: click one to open that day
    const up = root.querySelector('[data-gym-upcoming]');
    const upcoming = gymUpcoming(8, todayStr);
    if (upcoming.length) {
        up.innerHTML = upcoming.map(u => {
            const si = getSplitDayMusclesInfo(u.split);
            const t = gymTimeOn(u.date);
            return `<button type="button" class="gym-up-chip ${u.date === d ? 'is-on' : ''} ${u.status === 'done' ? 'is-done' : ''}" data-gym-day="${u.date}" title="${escapeHtml(si.name)}">
                <span class="gym-up-day">${escapeHtml(gymDayLabel(u.date))}${t ? ' ' + escapeHtml(t.start) : ''}</span>
                <span class="gym-up-split"><b>${escapeHtml(si.letter)}</b> ${escapeHtml(si.name)}${u.status === 'done' ? ' ✓' : ''}</span>
            </button>`;
        }).join('');
        up.querySelectorAll('[data-gym-day]').forEach(b => b.onclick = () => {
            if (typeof window.selectDate === 'function') window.selectDate(b.dataset.gymDay);
            else { selectedDateStr = b.dataset.gymDay; renderGymDashboard(); }
        });
    } else {
        up.innerHTML = gymRoutine.enabled === false || !(gymRoutine.timeWindows || []).length
            ? '<span class="u-fs-xs u-dim">No weekly schedule yet: ⚙ → Schedule.</span>'
            : '';
    }

    const body = root.querySelector('#gym-today-body');

    if (!info) {
        const skipped = gymSkippedOn(d);
        const next = gymNextWorkout(d === todayStr ? gymAddDays(d, 1) : (isPast ? todayStr : d));
        const nextTxt = next
            ? `Next: <b>${escapeHtml(gymDayLabel(next.date))}${gymTimeOn(next.date) ? ' · ' + escapeHtml(gymTimeOn(next.date).start) : ''}</b> — ${escapeHtml(getSplitDayMusclesInfo(next.split).name)}`
            : '';
        body.innerHTML = `
            <div class="gym-rest-day">
                <div class="gym-rest-title">${skipped ? 'Skipped' : 'Rest day'}</div>
                <div class="gym-rest-sub">${skipped ? 'You took this workout out: the rotation moved on to the next training day.' : 'No training on this day.'}</div>
                ${nextTxt ? `<div class="gym-rest-sub">${nextTxt}</div>` : ''}
                <div class="u-flex u-gap-2 u-wrap u-jc-center">
                    ${skipped && !isPast ? '<button type="button" class="btn btn-sm" data-gym-unskip>Put it back</button>' : ''}
                    ${!isPast ? '<button type="button" class="btn btn-sm" data-gym-extra>Train this day</button>' : '<button type="button" class="btn btn-sm" data-gym-log-past>I trained this day</button>'}
                </div>
            </div>
        `;
        body.querySelector('[data-gym-unskip]')?.addEventListener('click', () => gymUnskipOn(d));
        body.querySelector('[data-gym-extra]')?.addEventListener('click', () => gymAddExtraOn(d));
        body.querySelector('[data-gym-log-past]')?.addEventListener('click', () => openGymWorkoutReviewModal(d, gymSplitFor(d)));
        return;
    }

    const si = getSplitDayMusclesInfo(info.split);
    const sess = gymSessions[d] || {};
    const statusTxt = {
        done: 'Done ✓',
        today: time ? `Today · ${time.start}–${time.end}` : 'Today',
        planned: `${gymDayLabel(d)}${time ? ` · ${time.start}–${time.end}` : ''}`,
        missed: 'Missed'
    }[info.status];
    const vol = info.status === 'done' ? gymSessionVolume(sess) : null;
    const sub = info.status === 'done'
        ? (vol && vol.sets ? `${vol.sets} sets with weights logged` : 'Done')
        : info.status === 'missed'
            ? 'Not ticked off: the rotation kept this split for the next training day.'
            : (info.override ? 'Chosen by you for this day' : (info.extra ? 'Extra workout' : 'Next in the rotation'));

    const head = document.createElement('div');
    head.className = `gym-today-head is-${info.status}`;
    head.innerHTML = `
        <div class="gym-today-status">${escapeHtml(statusTxt)}</div>
        <div class="gym-today-title"><span class="gym-letter">${escapeHtml(si.letter)}</span> ${escapeHtml(si.name)}</div>
        <div class="gym-today-sub">${escapeHtml(sub)}</div>
        <div class="gym-today-actions">
            ${info.status === 'done'
                ? '<button type="button" class="btn btn-sm" data-gym-log>Edit log</button><button type="button" class="btn btn-sm" data-gym-undone>Not done</button>'
                : `<button type="button" class="btn btn-primary btn-sm" data-gym-log>${info.status === 'missed' ? 'I did it' : 'Done'} · log</button>
                   ${info.status === 'missed' ? '' : `<span class="gym-switch" title="Train another split on this day">${gymSplitChipsHtml(info.split, 'data-gym-pick')}</span>`}
                   ${info.status !== 'missed' ? `<button type="button" class="btn btn-sm" data-gym-skip>${info.extra ? 'Remove' : 'Skip'}</button>` : '<button type="button" class="btn btn-sm" data-gym-skip>Was a day off</button>'}`}
        </div>`;
    body.appendChild(head);
    head.querySelector('[data-gym-log]')?.addEventListener('click', () => openGymWorkoutReviewModal(d, info.split));
    head.querySelector('[data-gym-undone]')?.addEventListener('click', () => gymMarkNotDone(d));
    head.querySelector('[data-gym-skip]')?.addEventListener('click', () => gymSkipOn(d));
    head.querySelectorAll('[data-gym-pick]').forEach(b => b.addEventListener('click', () => {
        const id = Number(b.dataset.gymPick);
        if (id !== info.split) gymSetSplitOn(d, id);
    }));

    body.appendChild(buildGymSplitCardDom(info.split, d, true));
}

// ============================================================================
// GYM: ALL SPLITS (#module-gym-split)
// ============================================================================

function renderGymAtomSplit(customContainer = null) {
    const root = customContainer || document.getElementById('module-gym-split');
    if (!root) return;

    const next = gymNextWorkout(todayStr);
    const rot = gymSplitIds();

    const innerWrap = document.createElement('div');
    innerWrap.className = customContainer ? '' : 'module-body-padded';
    innerWrap.style.cssText = 'flex:1; display:flex; flex-direction:column; gap:var(--space-3); overflow:hidden; min-height:0; height:100%;';

    innerWrap.innerHTML = `
        <div class="section-header-row u-mb-0 u-noshrink">
            <div>
                <span class="section-label">Gym Split</span>
                <span class="u-fs-xs u-dim u-ml-2">${escapeHtml(rot.map(id => getSplitDayMusclesInfo(id).letter).join(' → '))}${next ? ` · next ${escapeHtml(gymDayLabel(next.date))}: ${escapeHtml(getSplitDayMusclesInfo(next.split).letter)}` : ''}</span>
            </div>
            <div class="u-flex u-gap-2 u-ai-center">
                <button type="button" class="btn btn-sm" data-gym-settings aria-label="Settings">${cxIcon('settings', 16)}</button>
            </div>
        </div>
        <div class="u-grow u-gap-4 u-clip" id="gym-split-cards-row" style="display:flex; flex-direction:row; min-height:0;"></div>
    `;
    innerWrap.querySelector('[data-gym-settings]').onclick = () => openGymSettingsModal();

    const row = innerWrap.querySelector('#gym-split-cards-row');
    rot.forEach(id => {
        const isNext = next && next.split === id;
        row.appendChild(buildGymSplitCardDom(id, todayStr, false, {
            highlight: true,
            badge: isNext ? `Next · ${gymDayLabel(next.date)}` : ''
        }));
    });

    root.innerHTML = '';
    root.appendChild(innerWrap);
}

// ============================================================================
// [⚙] GYM SETTINGS: SPLITS, EXERCISES, SCHEDULE
// ============================================================================

function ensureGymModalsExist() {
    const root = document.getElementById('modals-root');
    if (!root) return;

    if (!document.getElementById('gymSettingsModal')) {
        const gsModal = document.createElement('div');
        gsModal.id = 'gymSettingsModal';
        gsModal.className = 'modal-overlay';
        gsModal.onclick = (e) => { if (e.target === gsModal) { closeModals(); renderGymDashboard(); } };
        gsModal.innerHTML = `
            <div class="modal-content settings-modal-box">
                <div class="settings-top-bar">
                    <h2 class="u-m-0 u-border-0 u-p-0">Gym Settings</h2>
                    <button type="button" class="btn btn-sm" onclick="closeModals(); renderGymDashboard();">Cancel</button>
                </div>
                <div class="settings-body-split">
                    <div class="settings-sidebar">
                        <div>
                            <button type="button" class="settings-nav-btn gym-cfg-nav active" data-tab="gcfg-split" onclick="switchGymSettingsTab('gcfg-split')">1. Splits &amp; exercises</button>
                            <button type="button" class="settings-nav-btn gym-cfg-nav" data-tab="gcfg-routine" onclick="switchGymSettingsTab('gcfg-routine')">2. Schedule &amp; rotation</button>
                        </div>
                    </div>
                    <div id="gcfg-split" class="settings-tab-panel gym-cfg-panel active"></div>
                    <div id="gcfg-routine" class="settings-tab-panel gym-cfg-panel"></div>
                </div>
            </div>
        `;
        root.appendChild(gsModal);
    }

    if (!document.getElementById('gymExerciseConfigModal')) {
        const exModal = document.createElement('div');
        exModal.id = 'gymExerciseConfigModal';
        exModal.className = 'modal-overlay';
        exModal.onclick = (e) => { if (e.target === exModal) closeModals(); };
        exModal.innerHTML = `
            <div class="modal-content" style="width:540px; max-width:95%;">
                <h2 id="gym-ex-cfg-title">Exercise</h2>
                <div class="u-col u-gap-4" id="gym-ex-cfg-body" style="display:flex;"></div>
            </div>
        `;
        root.appendChild(exModal);
    }

    if (!document.getElementById('gymWorkoutReviewModal')) {
        const revModal = document.createElement('div');
        revModal.id = 'gymWorkoutReviewModal';
        revModal.className = 'modal-overlay';
        revModal.onclick = (e) => { if (e.target === revModal) closeModals(); };
        revModal.innerHTML = `
            <div class="modal-content u-flex u-col" style="width:700px; max-width:96%; max-height:88vh;">
                <div class="u-flex u-jc-between u-ai-center u-mb-3" style="border-bottom:1px solid var(--border-color); padding-bottom:var(--space-3);">
                    <h2 class="u-m-0 u-border-0 u-p-0" id="gym-rev-title">Log workout</h2>
                    <button type="button" class="btn btn-sm" onclick="closeModals()">Cancel</button>
                </div>
                <div class="u-grow u-scroll-y u-col u-gap-3" id="gym-rev-body" style="display:flex; padding-right:var(--space-1);"></div>
            </div>
        `;
        root.appendChild(revModal);
    }
}

function openGymSettingsModal(defaultTab = 'gcfg-split') {
    ensureGymModalsExist();
    closeModals();
    const ids = gymSplitIds();
    if (!ids.includes(editingSettingsSplitDay)) editingSettingsSplitDay = ids[0];
    switchGymSettingsTab(defaultTab);
    const modal = document.getElementById('gymSettingsModal');
    if (modal) modal.style.display = 'flex';
}

function switchGymSettingsTab(tabId) {
    activeGymSettingsTab = tabId;
    document.querySelectorAll('.gym-cfg-nav').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    document.querySelectorAll('.gym-cfg-panel').forEach(panel => {
        panel.classList.toggle('active', panel.id === tabId);
    });
    if (tabId === 'gcfg-split') renderGymSettingsSplitTab();
    else if (tabId === 'gcfg-routine') renderGymSettingsRoutineTab();
}

// TAB 1: splits, muscle groups, exercises
function renderGymSettingsSplitTab() {
    const container = document.getElementById('gcfg-split');
    if (!container) return;

    const ids = gymSplitIds();
    if (!ids.includes(editingSettingsSplitDay)) editingSettingsSplitDay = ids[0];
    const dayNum = editingSettingsSplitDay;
    if (!gymPlan[dayNum]) gymPlan[dayNum] = [];
    const curList = gymPlan[dayNum];
    const curInfo = getSplitDayMusclesInfo(dayNum);

    const allGroups = [];
    curList.forEach(ex => {
        const g = (ex.group || 'Generale').trim();
        if (!allGroups.includes(g)) allGroups.push(g);
    });

    container.innerHTML = `
        <div class="u-flex u-jc-between u-ai-center u-wrap u-gap-2" style="border-bottom:1px solid var(--border-color); padding-bottom:var(--space-3);">
            <div class="u-flex u-gap-2 u-wrap">
                ${ids.map(id => `<button type="button" class="btn btn-sm ${dayNum === id ? 'btn-primary' : ''}" data-pick-split="${id}">${escapeHtml(getSplitDayMusclesInfo(id).letter)} · ${escapeHtml(getSplitDayMusclesInfo(id).name)}</button>`).join('')}
                <button type="button" class="btn btn-sm" data-add-split title="A new split joins the rotation at the end">+ Split</button>
            </div>
            <div class="u-flex u-gap-2">
                <input type="text" id="gcfg-new-group-inp" class="form-control form-control-sm" style="width:165px;" placeholder="+ New muscle group…">
                <button type="button" class="btn btn-sm" id="gcfg-add-group-btn">+ Group</button>
            </div>
        </div>
        <div class="u-flex u-gap-2 u-ai-center u-wrap">
            <label class="u-fs-xs u-dim" for="gcfg-split-name">Name of split ${escapeHtml(curInfo.letter)}</label>
            <input type="text" id="gcfg-split-name" class="form-control form-control-sm" style="width:220px;" maxlength="40" placeholder="${escapeHtml(getSplitDayMusclesInfo(dayNum).groups.filter(g => !/^addom/i.test(g)).join(' · ') || 'e.g. Push, Upper')}" value="${escapeHtml(((gymRoutine.splitNames || {})[dayNum]) || '')}">
            <span class="u-fs-2xs u-dim">Empty = the muscle groups</span>
            ${ids.length > 1 ? `<button type="button" class="btn btn-sm u-ml-auto" data-move-split="-1" title="Earlier in the rotation">←</button><button type="button" class="btn btn-sm" data-move-split="1" title="Later in the rotation">→</button><button type="button" class="btn btn-sm" data-del-split style="color:var(--accent-red, #b84b4b);">Delete split</button>` : ''}
        </div>
        <div class="u-col u-gap-4" id="gcfg-groups-list" style="display:flex;"></div>
    `;

    container.querySelectorAll('[data-pick-split]').forEach(b => b.onclick = () => {
        editingSettingsSplitDay = Number(b.dataset.pickSplit);
        renderGymSettingsSplitTab();
    });
    container.querySelector('[data-add-split]').onclick = () => {
        const newId = Math.max(0, ...Object.keys(gymPlan).map(n => parseInt(n, 10) || 0)) + 1;
        gymPlan[newId] = [];
        gymRoutine.rotation = gymSplitIds();
        editingSettingsSplitDay = newId;
        saveHealthData();
        renderGymSettingsSplitTab();
        renderGymDashboard();
    };
    container.querySelector('#gcfg-split-name').onchange = (e) => {
        gymRoutine.splitNames = Object.assign({}, gymRoutine.splitNames || {});
        const v = e.target.value.trim();
        if (v) gymRoutine.splitNames[dayNum] = v; else delete gymRoutine.splitNames[dayNum];
        saveHealthData();
        renderGymSettingsSplitTab();
        renderGymDashboard();
    };
    container.querySelectorAll('[data-move-split]').forEach(b => b.onclick = () => {
        const r = gymSplitIds();
        const i = r.indexOf(dayNum);
        const j = i + Number(b.dataset.moveSplit);
        if (i < 0 || j < 0 || j >= r.length) return;
        [r[i], r[j]] = [r[j], r[i]];
        gymRoutine.rotation = r;
        saveHealthData();
        renderGymSettingsSplitTab();
        renderGymDashboard();
    });
    container.querySelector('[data-del-split]')?.addEventListener('click', () => {
        if (!confirm(`Delete split ${curInfo.letter} (${curInfo.name}) and its ${curList.length} exercises? Past workouts stay in the history.`)) return;
        delete gymPlan[dayNum];
        gymRoutine.rotation = gymSplitIds().filter(id => id !== dayNum);
        if (gymRoutine.nextFrom && Number(gymRoutine.nextFrom.split) === dayNum) gymRoutine.nextFrom.split = gymRoutine.rotation[0];
        Object.keys(gymSessions).forEach(d => {
            const s = gymSessions[d];
            if (s && !s.done && Number(s.split) === dayNum) delete s.split;
        });
        editingSettingsSplitDay = gymRoutine.rotation[0];
        saveHealthData();
        renderGymSettingsSplitTab();
        renderGymDashboard();
    });

    const newGrpInp = container.querySelector('#gcfg-new-group-inp');
    const addGrpAction = () => {
        const val = newGrpInp.value.trim();
        if (!val) return;
        gymPlan[dayNum].push({
            id: `g${dayNum}_${Date.now()}`,
            group: val,
            name: 'New Exercise',
            repStr: '3x5-8',
            sets: 3,
            currentReps: 5
        });
        saveHealthData();
        renderGymSettingsSplitTab();
        renderGymDashboard();
    };
    container.querySelector('#gcfg-add-group-btn').onclick = addGrpAction;
    newGrpInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addGrpAction(); } };

    const groupsListEl = container.querySelector('#gcfg-groups-list');
    if (!allGroups.length) {
        groupsListEl.innerHTML = '<div class="u-fs-xs u-dim">Add a muscle group to start this split.</div>';
    }
    allGroups.forEach(groupName => {
        const groupBox = document.createElement('div');
        groupBox.className = 'cfg-box';
        groupBox.style.marginBottom = '0';

        const hdr = document.createElement('div');
        hdr.style.cssText = 'display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding-bottom:var(--space-2); margin-bottom:var(--space-2); gap:var(--space-2);';
        hdr.innerHTML = `
            <input type="text" class="form-control form-control-sm grp-rename-inp u-bold u-upper" style="width:180px;" value="${escapeHtml(groupName)}">
            <button type="button" class="btn btn-sm btn-add-ex-in-grp">+ Exercise in ${escapeHtml(groupName)}</button>
        `;

        const renInp = hdr.querySelector('.grp-rename-inp');
        renInp.onchange = () => {
            const nextG = renInp.value.trim() || groupName;
            curList.forEach(ex => { if (ex.group === groupName) ex.group = nextG; });
            saveHealthData();
            renderGymSettingsSplitTab();
            renderGymDashboard();
        };

        hdr.querySelector('.btn-add-ex-in-grp').onclick = () => {
            gymPlan[dayNum].push({
                id: `g${dayNum}_${Date.now()}`,
                group: groupName,
                name: 'New Exercise',
                repStr: '3x5-8',
                sets: 3,
                currentReps: 5
            });
            saveHealthData();
            renderGymSettingsSplitTab();
            renderGymDashboard();
        };

        groupBox.appendChild(hdr);

        const exRowsCont = document.createElement('div');
        exRowsCont.style.cssText = 'display:flex; flex-direction:column; gap:var(--space-2);';

        curList.forEach((ex, exIdx) => {
            if ((ex.group || 'Generale').trim() !== groupName) return;

            const row = document.createElement('div');
            row.className = 'gym-cfg-ex-row';

            const groupOptionsHtml = allGroups.map(g => `<option value="${escapeHtml(g)}" ${g === groupName ? 'selected' : ''}>${escapeHtml(g)}</option>`).join('') + `<option value="__NEW__">+ New Group...</option>`;
            const known = GYM_REP_SCHEMES.some(sc => sc.label.toLowerCase() === (ex.repStr || '').toLowerCase());
            const schemeOptionsHtml = (known ? '' : `<option value="${escapeHtml(ex.repStr || '')}" selected>${escapeHtml(ex.repStr || '')}</option>`)
                + GYM_REP_SCHEMES.map(sc => `<option value="${escapeHtml(sc.label)}" ${sc.label.toLowerCase() === (ex.repStr || '').toLowerCase() ? 'selected' : ''}>${escapeHtml(sc.label)}</option>`).join('');

            row.innerHTML = `
                <input type="text" class="form-control form-control-sm ex-name-inp" value="${escapeHtml(ex.name)}">
                <select class="form-control form-control-sm ex-grp-sel">${groupOptionsHtml}</select>
                <select class="form-control form-control-sm ex-scheme-sel">${schemeOptionsHtml}</select>
                <input type="number" class="form-control form-control-sm no-spinners ex-sets-inp" min="0" max="10" value="${ex.sets ?? 3}" title="Weight boxes">
                <button type="button" class="icon-btn delete ex-del-btn" aria-label="Remove">${cxIcon('close', 14)}</button>
            `;

            row.querySelector('.ex-name-inp').onchange = (e) => {
                ex.name = e.target.value.trim() || ex.name;
                saveHealthData();
                renderGymDashboard();
            };

            row.querySelector('.ex-grp-sel').onchange = (e) => {
                if (e.target.value === '__NEW__') {
                    const entered = prompt('New muscle group name:');
                    if (entered && entered.trim()) ex.group = entered.trim();
                } else {
                    ex.group = e.target.value;
                }
                saveHealthData();
                renderGymSettingsSplitTab();
                renderGymDashboard();
            };

            row.querySelector('.ex-scheme-sel').onchange = (e) => {
                ex.repStr = e.target.value;
                const meta = resolveGymSchemeMeta(ex.repStr);
                ex.sets = meta.sets;
                if (meta.isProg && !ex.currentReps) ex.currentReps = meta.minR || 5;
                saveHealthData();
                renderGymSettingsSplitTab();
                renderGymDashboard();
            };

            row.querySelector('.ex-sets-inp').onchange = (e) => {
                ex.sets = Math.max(0, Math.min(10, parseInt(e.target.value, 10) || 0));
                saveHealthData();
                renderGymDashboard();
            };

            row.querySelector('.ex-del-btn').onclick = () => {
                gymPlan[dayNum].splice(exIdx, 1);
                saveHealthData();
                renderGymSettingsSplitTab();
                renderGymDashboard();
            };

            exRowsCont.appendChild(row);
        });

        groupBox.appendChild(exRowsCont);
        groupsListEl.appendChild(groupBox);
    });
}

// TAB 2: weekly schedule, dates, and where the rotation starts
function renderGymSettingsRoutineTab() {
    const container = document.getElementById('gcfg-routine');
    if (!container) return;

    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const dayValues = [1, 2, 3, 4, 5, 6, 0];
    const next = gymNextWorkout(todayStr);
    const upcoming = gymUpcoming(6, todayStr);

    container.innerHTML = `
        <div class="cfg-box u-mb-0" style="border-color:var(--border-bright);">
            <div class="sub-column-header u-flex u-jc-between u-ai-center">
                <span>1. What comes next</span>
                <span class="u-fs-2xs u-green">${next ? `Next: ${escapeHtml(gymDayLabel(next.date))} · ${escapeHtml(getSplitDayMusclesInfo(next.split).letter)}` : 'Nothing planned'}</span>
            </div>
            <div class="u-fs-xs u-dim u-mb-2">Each training day gets the split after the last one you did. Wrong? Say which split comes next from a given day: the rest follows.</div>
            <div class="u-flex u-gap-2 u-wrap u-ai-center">
                <span class="u-fs-xs">From</span>
                <input type="date" id="gym-nextfrom-date" class="form-control form-control-sm" style="width:150px;" value="${escapeHtml(next ? next.date : todayStr)}">
                <span class="u-fs-xs">the next workout is</span>
                <span class="u-flex u-gap-1 u-wrap">${gymSplitChipsHtml(next ? next.split : gymSplitIds()[0], 'data-nextfrom')}</span>
            </div>
            ${upcoming.length ? `<div class="gym-upcoming u-mt-2">${upcoming.map(u => `<span class="gym-up-chip is-static"><span class="gym-up-day">${escapeHtml(gymDayLabel(u.date))}</span><span class="gym-up-split"><b>${escapeHtml(getSplitDayMusclesInfo(u.split).letter)}</b> ${escapeHtml(getSplitDayMusclesInfo(u.split).acronym)}</span></span>`).join('')}</div>` : ''}
        </div>

        <div class="cfg-box u-mb-0">
            <div class="sub-column-header u-flex u-jc-between u-ai-center">
                <span>2. Weekly schedule</span>
                <label class="u-fs-xs u-pointer u-flex u-ai-center u-gap-2">
                    <input type="checkbox" id="gym-routine-enabled" ${gymRoutine.enabled !== false ? 'checked' : ''}>
                    <strong class="u-main">IN PLANNER, TASKS &amp; CALENDARS</strong>
                </label>
            </div>

            <div class="u-col u-gap-3 u-mb-3" id="gym-tw-list" style="display:flex;"></div>

            <button type="button" id="btn-add-gym-tw" class="btn btn-sm u-w-full u-mb-4" style="border-style:dashed;">
                + Add time window
            </button>

            <div class="u-flex u-gap-4 u-wrap" style="align-items:flex-end; border-top:1px solid var(--border-color); padding-top:var(--space-3);">
                <div class="form-group u-mb-0 u-grow" style="min-width:140px;">
                    <label>Start Date</label>
                    <input type="date" id="gym-start-date" class="form-control form-control-sm" value="${gymStartDate || todayStr}">
                </div>
                <div class="form-group u-mb-0 u-grow" style="min-width:140px;">
                    <label>End Date</label>
                    <input type="date" id="gym-end-date" class="form-control form-control-sm" value="${gymEndDate}">
                </div>
                <button type="button" id="btn-save-gym-routine" class="btn btn-primary btn-sm" style="height:31px;">
                    Save schedule
                </button>
            </div>
        </div>
    `;

    container.querySelectorAll('[data-nextfrom]').forEach(b => b.onclick = () => {
        const date = container.querySelector('#gym-nextfrom-date').value || todayStr;
        gymSetNextFrom(date, Number(b.dataset.nextfrom));
        renderGymSettingsRoutineTab();
    });

    const twListEl = container.querySelector('#gym-tw-list');

    const renderTimeWindowsRows = () => {
        twListEl.innerHTML = '';
        gymRoutine.timeWindows.forEach((tw, idx) => {
            const row = document.createElement('div');
            row.className = 'gym-tw-row';
            row.style.cssText = 'border:1px solid var(--border-color); background:rgba(255,255,255,0.015); padding:var(--space-3); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:var(--space-3);';

            const daysHtml = dayValues.map((dVal, dIdx) => {
                const checked = Array.isArray(tw.days) && tw.days.includes(dVal) ? 'checked' : '';
                return `
                    <label class="type-radio" style="padding:var(--space-1) var(--space-3); flex:0 0 auto;">
                        <input type="checkbox" class="tw-day-cb" value="${dVal}" ${checked}>
                        ${dayLabels[dIdx]}
                    </label>
                `;
            }).join('');

            row.innerHTML = `
                <div class="u-flex u-gap-2 u-wrap u-ai-center">
                    ${daysHtml}
                </div>
                <div class="u-flex u-ai-center u-gap-2">
                    <input type="time" class="form-control form-control-sm tw-start-inp" style="width:92px;" value="${tw.start || '19:45'}">
                    <span class="u-dim">-</span>
                    <input type="time" class="form-control form-control-sm tw-end-inp" style="width:92px;" value="${tw.end || '21:15'}">
                    <button type="button" class="icon-btn delete btn-del-tw" aria-label="Remove">${cxIcon('close', 14)}</button>
                </div>
            `;

            row.querySelector('.btn-del-tw').onclick = () => {
                gymRoutine.timeWindows = readDomWindowsIntoState();
                gymRoutine.timeWindows.splice(idx, 1);
                renderTimeWindowsRows();
            };

            twListEl.appendChild(row);
        });
    };

    const readDomWindowsIntoState = () => {
        const collected = [];
        twListEl.querySelectorAll('.gym-tw-row').forEach(r => {
            const days = [];
            r.querySelectorAll('.tw-day-cb:checked').forEach(cb => days.push(parseInt(cb.value, 10)));
            const st = r.querySelector('.tw-start-inp').value || '19:45';
            const en = r.querySelector('.tw-end-inp').value || '21:15';
            collected.push({ days, start: st, end: en });
        });
        return collected;
    };

    renderTimeWindowsRows();

    container.querySelector('#btn-add-gym-tw').onclick = () => {
        gymRoutine.timeWindows = readDomWindowsIntoState();
        gymRoutine.timeWindows.push({ days: [6], start: '16:00', end: '17:30' });
        renderTimeWindowsRows();
    };

    container.querySelector('#btn-save-gym-routine').onclick = () => {
        gymRoutine.enabled = container.querySelector('#gym-routine-enabled').checked;
        gymRoutine.timeWindows = readDomWindowsIntoState().filter(w => w.days.length > 0);
        gymStartDate = container.querySelector('#gym-start-date').value || todayStr;
        gymEndDate = container.querySelector('#gym-end-date').value || '';

        saveHealthData();
        updateGymDates();
        syncGymRoutineTask(true);
        refreshNextWorkoutPointer();
        renderGymDashboard();
        renderGymSettingsRoutineTab();
    };
}

// ============================================================================
// ONE EXERCISE (settings + history)
// ============================================================================

function openExerciseConfigModal(dayNum, exIdx) {
    ensureGymModalsExist();
    const ex = gymPlan[dayNum] && gymPlan[dayNum][exIdx];
    if (!ex) return;

    const modal = document.getElementById('gymExerciseConfigModal');
    const body = document.getElementById('gym-ex-cfg-body');
    const meta = resolveGymSchemeMeta(ex.repStr);

    let selectedGroup = ex.group || 'Generale';
    let selectedRepStr = ex.repStr;
    let selectedSets = ex.sets;
    let selectedCurReps = ex.currentReps || meta.minR || 5;
    const history = gymHistoryFor(ex.id, 8);

    const renderConfigContent = () => {
        const curMeta = resolveGymSchemeMeta(selectedRepStr);
        const repRange = [];
        for (let r = curMeta.minR || 5; r <= (curMeta.maxR || 8); r++) repRange.push(r);

        body.innerHTML = `
            <div class="u-flex u-gap-3">
                <div class="form-group u-grow u-mb-0">
                    <label>Muscle Group</label>
                    <input type="text" id="cfg-ex-group" class="form-control form-control-sm" value="${escapeHtml(selectedGroup)}">
                </div>
                <div class="form-group u-mb-0" style="flex:2;">
                    <label>Exercise Name</label>
                    <input type="text" id="cfg-ex-name" class="form-control form-control-sm" value="${escapeHtml(ex.name)}">
                </div>
            </div>

            <div class="u-gap-2" style="display:grid; grid-template-columns:1fr 1fr;" id="cfg-scheme-grid"></div>

            <div class="u-flex u-gap-3" style="align-items:flex-end;">
                <div class="form-group u-mb-0" style="flex:2;">
                    <label>Custom Rep Scheme</label>
                    <input type="text" id="cfg-ex-repstr" class="form-control form-control-sm" value="${escapeHtml(selectedRepStr)}">
                </div>
                <div class="form-group u-grow u-mb-0">
                    <label>Weight Boxes</label>
                    <input type="number" id="cfg-ex-sets" class="form-control form-control-sm no-spinners" min="0" max="10" value="${selectedSets}">
                </div>
            </div>

            <div id="cfg-prog-section" style="display:${curMeta.isProg ? 'block' : 'none'}; padding:var(--space-3); border:1px solid var(--border-bright); background:rgba(255,255,255,0.03);">
                <label class="u-fs-xs u-main u-bold u-upper u-block u-mb-2">
                    Current Target Reps:
                </label>
                <div class="u-gap-2" style="display:flex;" id="cfg-prog-btns">
                    ${repRange.map(r => `
                        <button type="button" class="btn btn-sm ${selectedCurReps === r ? 'btn-primary' : ''} u-grow" data-rep="${r}">
                            ${selectedSets}x${r}
                        </button>
                    `).join('')}
                </div>
            </div>

            ${history.length ? `
                <div class="gym-history">
                    <div class="u-fs-xs u-bold u-dim u-upper u-mb-1">History</div>
                    ${history.map(h => `<div class="gym-history-row"><span>${escapeHtml(gymDayLabel(h.date))}</span><span class="u-tnum">${escapeHtml((h.kg || []).map(k => k || '—').join(' / '))} kg</span><span class="u-dim">${h.reps ? escapeHtml(String(h.reps)) + ' reps' : ''}</span></div>`).join('')}
                </div>` : ''}

            <div class="modal-actions u-mt-2">
                <button type="button" class="btn" onclick="closeModals()">Cancel</button>
                <button type="button" class="btn btn-primary" id="btn-save-ex-cfg">Save</button>
            </div>
        `;

        const grid = body.querySelector('#cfg-scheme-grid');
        GYM_REP_SCHEMES.forEach(sc => {
            const isSel = sc.label.toLowerCase() === String(selectedRepStr || '').toLowerCase();
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `btn btn-sm ${isSel ? 'btn-primary' : ''}`;
            b.style.textAlign = 'left';
            b.innerHTML = `<div class="u-bold">${escapeHtml(sc.label)}</div>`;
            b.onclick = () => {
                selectedGroup = body.querySelector('#cfg-ex-group').value.trim() || selectedGroup;
                ex.name = body.querySelector('#cfg-ex-name').value.trim() || ex.name;
                selectedRepStr = sc.label;
                selectedSets = sc.sets;
                if (sc.isProg && (!selectedCurReps || selectedCurReps < sc.minR || selectedCurReps > sc.maxR)) {
                    selectedCurReps = sc.minR;
                }
                renderConfigContent();
            };
            grid.appendChild(b);
        });

        const repInp = body.querySelector('#cfg-ex-repstr');
        const setsInp = body.querySelector('#cfg-ex-sets');
        repInp.oninput = () => {
            selectedRepStr = repInp.value;
            const autoM = resolveGymSchemeMeta(selectedRepStr);
            selectedSets = autoM.sets;
            setsInp.value = selectedSets;
            body.querySelector('#cfg-prog-section').style.display = autoM.isProg ? 'block' : 'none';
        };
        setsInp.oninput = () => {
            selectedSets = Math.max(0, Math.min(10, parseInt(setsInp.value, 10) || 0));
        };

        body.querySelectorAll('#cfg-prog-btns button').forEach(btn => {
            btn.onclick = () => {
                selectedGroup = body.querySelector('#cfg-ex-group').value.trim() || selectedGroup;
                ex.name = body.querySelector('#cfg-ex-name').value.trim() || ex.name;
                selectedCurReps = parseInt(btn.dataset.rep, 10);
                renderConfigContent();
            };
        });

        body.querySelector('#btn-save-ex-cfg').onclick = () => {
            ex.group = body.querySelector('#cfg-ex-group').value.trim() || 'Generale';
            ex.name = body.querySelector('#cfg-ex-name').value.trim() || 'Exercise';
            ex.repStr = body.querySelector('#cfg-ex-repstr').value.trim() || '3x10';
            ex.sets = Math.max(0, Math.min(10, parseInt(body.querySelector('#cfg-ex-sets').value, 10) || 0));
            const finalMeta = resolveGymSchemeMeta(ex.repStr);
            if (finalMeta.isProg) ex.currentReps = selectedCurReps || finalMeta.minR || 5;
            saveHealthData();
            closeModals();
            renderGymDashboard();
        };
    };

    const titleEl = document.getElementById('gym-ex-cfg-title');
    if (titleEl) titleEl.textContent = ex.name;
    renderConfigContent();
    closeModals();
    modal.style.display = 'flex';
}

// ============================================================================
// LOG A WORKOUT
// ============================================================================

function openGymWorkoutReviewModal(targetDateStr = selectedDateStr, dayNum) {
    ensureGymModalsExist();

    const dateStr = targetDateStr || todayStr;
    const split = gymSplitIds().includes(Number(dayNum)) ? Number(dayNum) : gymSplitFor(dateStr);
    const modal = document.getElementById('gymWorkoutReviewModal');
    const titleEl = document.getElementById('gym-rev-title');
    const body = document.getElementById('gym-rev-body');
    if (!modal || !body) return;

    const curInfo = getSplitDayMusclesInfo(split);
    const sess = gymSessions[dateStr] || {};
    const editing = Boolean(sess.done && Number(sess.split) === split && sess.ex);
    const saved = editing ? sess.ex : (sess.draft || {});

    if (titleEl) titleEl.textContent = `${editing ? 'Edit' : 'Log'} workout // ${curInfo.letter} · ${gymDayLabel(dateStr)}`;

    body.innerHTML = '';

    const switchSplitBar = document.createElement('div');
    switchSplitBar.className = 'gym-rev-bar';
    switchSplitBar.innerHTML = `
        <span class="u-fs-xs u-muted u-bold">Split done:</span>
        <div class="u-flex u-gap-2 u-wrap">${gymSplitChipsHtml(split, 'data-rev-split')}</div>
    `;
    switchSplitBar.querySelectorAll('[data-rev-split]').forEach(b => b.onclick = () => {
        openGymWorkoutReviewModal(dateStr, Number(b.dataset.revSplit));
    });
    body.appendChild(switchSplitBar);

    // What each box starts with: this workout (editing), what you typed during it, last time
    const exercises = gymPlan[split] || [];
    const weights = {};
    const repsNow = {};
    exercises.forEach(ex => {
        const last = gymLastSetsFor(ex.id, dateStr);
        const mine = saved[ex.id];
        weights[ex.id] = [];
        for (let i = 0; i < (ex.sets || 0); i++) {
            const v = (mine && mine.kg && mine.kg[i]) || savedGymWeights[`gw_${ex.id}_${i}`] || (last && last.kg && last.kg[i]) || '';
            weights[ex.id].push(v === null || v === undefined ? '' : String(v));
        }
        repsNow[ex.id] = (mine && mine.reps) || ex.currentReps || null;
    });

    const unchangedBox = document.createElement('div');
    unchangedBox.className = 'gym-rev-quick';
    unchangedBox.innerHTML = `
        <strong class="u-fs-sm u-main">${editing ? 'Keep it as it is?' : 'Same weights as shown?'}</strong>
        <button type="button" class="btn btn-primary" id="btn-gym-rev-unchanged">${editing ? 'Save' : 'Done'} ${escapeHtml(curInfo.letter)}</button>
    `;
    unchangedBox.querySelector('#btn-gym-rev-unchanged').onclick = () => finalizeGymWorkoutCompletion(split, dateStr, collect());
    body.appendChild(unchangedBox);

    const exListWrap = document.createElement('div');
    exListWrap.style.cssText = 'display:flex; flex-direction:column; gap:var(--space-3);';

    const groupedMap = new Map();
    exercises.forEach(ex => {
        const gName = (ex.group || 'Generale').trim();
        if (!groupedMap.has(gName)) groupedMap.set(gName, []);
        groupedMap.get(gName).push(ex);
    });

    groupedMap.forEach((groupExercises, groupName) => {
        const groupBox = document.createElement('div');
        groupBox.className = 'gym-rev-group';
        groupBox.innerHTML = `<div class="gym-group-head">${escapeHtml(groupName)}</div>`;

        groupExercises.forEach(ex => {
            const meta = resolveGymSchemeMeta(ex.repStr);
            const last = gymLastSetsFor(ex.id, dateStr);
            const row = document.createElement('div');
            row.className = 'gym-rev-row';

            const leftCol = document.createElement('div');
            leftCol.style.cssText = 'flex:1; min-width:170px;';
            leftCol.innerHTML = `
                <div class="u-fs-sm u-bold u-main">${escapeHtml(ex.name)}</div>
                <div class="u-fs-xs u-dim">${escapeHtml(ex.repStr)}${last && last.kg && last.kg.some(Boolean) ? ` · last ${escapeHtml(last.kg.filter(Boolean).join('/'))} kg${last.reps ? ' × ' + escapeHtml(String(last.reps)) : ''}` : ''}</div>
            `;

            const rightCol = document.createElement('div');
            rightCol.style.cssText = 'display:flex; align-items:center; gap:var(--space-3); flex-wrap:wrap;';

            if (meta.isProg) {
                const minR = meta.minR || 5, maxR = meta.maxR || 8;
                if (!repsNow[ex.id]) repsNow[ex.id] = minR;
                const progCtrl = document.createElement('div');
                progCtrl.className = 'gym-rev-prog';

                const renderProgCtrl = (bumped = false) => {
                    const cur = repsNow[ex.id];
                    progCtrl.innerHTML = `
                        <button type="button" class="icon-btn btn-rep-minus" aria-label="One rep less">–</button>
                        <span class="${bumped ? 'u-green' : 'u-main'}" style="font-size:var(--font-xs); font-weight:bold; min-width:64px; text-align:center;">
                            ${ex.sets}x${cur} ${bumped ? '+ kg' : ''}
                        </span>
                        <button type="button" class="btn btn-sm btn-rep-plus" style="padding:2px var(--space-2);">+1 rep</button>
                    `;
                    progCtrl.querySelector('.btn-rep-minus').onclick = () => {
                        repsNow[ex.id] = Math.max(minR, repsNow[ex.id] - 1);
                        renderProgCtrl(false);
                    };
                    progCtrl.querySelector('.btn-rep-plus').onclick = () => {
                        // top of the range reached: back to the bottom, with more weight next time
                        if (repsNow[ex.id] >= maxR) { repsNow[ex.id] = minR; renderProgCtrl(true); }
                        else { repsNow[ex.id] = repsNow[ex.id] + 1; renderProgCtrl(false); }
                    };
                };
                renderProgCtrl(false);
                rightCol.appendChild(progCtrl);
            }

            const wBox = document.createElement('div');
            wBox.style.cssText = 'display:flex; gap:var(--space-1); align-items:center;';

            if (ex.sets > 0) {
                for (let i = 0; i < ex.sets; i++) {
                    const inp = document.createElement('input');
                    inp.type = 'number';
                    inp.step = '0.5';
                    inp.inputMode = 'decimal';
                    inp.className = 'gym-input no-spinners';
                    inp.placeholder = 'kg';
                    inp.value = weights[ex.id][i];
                    inp.oninput = () => { weights[ex.id][i] = inp.value; };
                    wBox.appendChild(inp);
                }
            } else {
                wBox.innerHTML = '<span class="u-fs-xs u-dim">BW</span>';
            }

            rightCol.appendChild(wBox);
            row.appendChild(leftCol);
            row.appendChild(rightCol);
            groupBox.appendChild(row);
        });

        exListWrap.appendChild(groupBox);
    });

    body.appendChild(exListWrap);

    function collect() {
        const out = {};
        exercises.forEach(ex => {
            const kg = (weights[ex.id] || []).map(v => {
                const n = parseFloat(String(v).replace(',', '.'));
                return n > 0 ? n : null;
            });
            const entry = { kg };
            if (repsNow[ex.id]) entry.reps = repsNow[ex.id];
            out[ex.id] = entry;
        });
        return { ex: out, reps: repsNow };
    }

    const footer = document.createElement('div');
    footer.className = 'modal-actions';
    footer.style.marginTop = '10px';
    footer.innerHTML = `
        <button type="button" class="btn" onclick="closeModals()">Cancel</button>
        <button type="button" class="btn btn-primary" id="btn-gym-rev-save">Save and ${editing ? 'update' : 'complete'} ${escapeHtml(curInfo.letter)}</button>
    `;
    footer.querySelector('#btn-gym-rev-save').onclick = () => finalizeGymWorkoutCompletion(split, dateStr, collect());
    body.appendChild(footer);

    closeModals();
    modal.style.display = 'flex';
}

function finalizeGymWorkoutCompletion(dayNum, dateStr = todayStr, data = null) {
    const targetDate = dateStr || todayStr;
    const split = Number(dayNum) || gymSplitFor(targetDate);
    const completedInfo = getSplitDayMusclesInfo(split);

    let t = gymTask();
    if (!t) {
        syncGymRoutineTask(false);
        t = gymTask();
    }

    const prev = gymSessions[targetDate] || {};
    const sess = Object.assign({}, prev, { split, done: true, at: Date.now() });
    delete sess.draft;
    delete sess.legacy;
    if (data && data.ex) {
        sess.ex = data.ex;
        // the reps reached become the target of next time; the weights the starting point
        (gymPlan[split] || []).forEach(ex => {
            const e = data.ex[ex.id];
            if (!e) return;
            if (data.reps && data.reps[ex.id] && resolveGymSchemeMeta(ex.repStr).isProg) ex.currentReps = data.reps[ex.id];
            (e.kg || []).forEach((v, i) => { if (v) savedGymWeights[`gw_${ex.id}_${i}`] = String(v); });
        });
    }
    gymSessions[targetDate] = sess;

    if (t) {
        if (!logs[targetDate]) logs[targetDate] = {};
        logs[targetDate][t.id] = [true];
    }

    refreshNextWorkoutPointer();
    saveHealthData();
    saveData();
    closeModals();

    renderGymDashboard();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderTracker === 'function') renderTracker();
    if (typeof renderCalendarDaySummary === 'function') renderCalendarDaySummary();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderTodayModule === 'function') renderTodayModule();

    if (typeof showToast === 'function') {
        const next = gymNextWorkout(gymAddDays(targetDate, 1));
        showToast(`[GYM] Done ${completedInfo.letter} · ${completedInfo.name}${next ? ` — next ${gymDayLabel(next.date)}: ${getSplitDayMusclesInfo(next.split).letter}` : ''}`);
    }
}

function completeWorkout(dayNum) {
    openGymWorkoutReviewModal(selectedDateStr || todayStr, dayNum);
}

function updateGymDates() {
    const sEl = document.getElementById('gym-start-date');
    const eEl = document.getElementById('gym-end-date');
    if (sEl) gymStartDate = sEl.value;
    if (eEl) gymEndDate = eEl.value;
    saveHealthData();

    specificEvents = specificEvents.filter(e => e.id !== 'gym_start_evt' && e.id !== 'gym_end_evt');
    if (gymEndDate) specificEvents.push({ id: 'gym_end_evt', date: gymEndDate, title: 'Workout plan ends', category: 'Health', color: '#ff5555' });
    saveData();

    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
}

// Gym Today follows the selected day (←, →, T, calendar)
window.addEventListener('DOMContentLoaded', () => {
    migrateExistingGymPlanStructure();
    syncGymRoutineTask(false);
    refreshNextWorkoutPointer();
    renderGymDashboard();

    if (typeof window.selectDate === 'function' && !window.selectDate._gymHooked) {
        const origSelectDate = window.selectDate;
        window.selectDate = function (dateStr) {
            origSelectDate(dateStr);
            renderGymDashboard();
        };
        window.selectDate._gymHooked = true;
    }
});

// for tests (tests/gym-rotation.test.js)
if (typeof window !== 'undefined') {
    window.__cortexGym = { gymSchedule, gymInfoOn, gymNextWorkout, gymSplitIds, gymTitleForDate, gymLastSetsFor };
}
