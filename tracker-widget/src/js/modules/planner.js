// --- js/modules/planner.js ---
// Atomic Module 4: Weekly Planner (day hours from Settings → Appearance, see js/core/prefs.js), Left Phase Column, All-Day + Timed Events & 3-Way Sync

// Start/end of the visible day come from CORTEX_DAY (js/core/prefs.js)
let plannerZoom = 42;
window.shouldScrollPlanner = true;

// ----------------------------------------------------------------------------
// PLACES AND TIMETABLES (ghost layers) come in three kinds:
//   study     → libraries, study rooms: offered in "Where and when do you study"
//   transport → trains, buses: every run is → outbound or ← return
//   other     → any timetable you only want to see (gym, office hours...)
// Layers saved before kinds existed are guessed from their name until you pick one.
// ----------------------------------------------------------------------------
const GHOST_KINDS = {
    study: { label: 'Study place', hint: 'Libraries and study rooms. They are offered when you plan where to study.' },
    transport: { label: 'Transport', hint: 'Trains and buses. Mark each run as → outbound or ← return.' },
    other: { label: 'Other', hint: 'Any timetable you just want to see, like the gym or office hours.' }
};
function ghostKindOf(ref) {
    if (ref && GHOST_KINDS[ref.kind]) return ref.kind;
    const t = String((ref && ref.title) || '').toLowerCase();
    if (/tren|train|\bbus|metro|tram|transport|volo|flight|navetta|corriera|autobus|ferrov|stazion|→|->|andata|ritorno/.test(t)) return 'transport';
    if (/bibliotec|library|aula|stud|sala lettura|campus|universit/.test(t)) return 'study';
    return 'other';
}
function ghostDirArrow(tw) {
    return tw && tw.dir === 'out' ? '→' : tw && tw.dir === 'back' ? '←' : '';
}
window.ghostKindOf = ghostKindOf;
window.ghostDirArrow = ghostDirArrow;

function hexToRgba(hex, alpha) {
    if (!hex || typeof hex !== 'string' || hex.length < 7) return `rgba(255, 255, 255, ${alpha})`;
    let r = parseInt(hex.slice(1, 3), 16),
        g = parseInt(hex.slice(3, 5), 16),
        b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function showTooltip(e, title, timeStr, category) {
    const tooltip = document.getElementById('planner-tooltip');
    if (!tooltip) return;
    tooltip.innerHTML = `<strong class="u-block u-mb-1 u-main">${escapeHtml(title)}</strong><span class="u-muted">${escapeHtml(timeStr)}</span><br><span class="u-dim u-upper" style="margin-top:2px; display:inline-block;">${escapeHtml(category)}</span>`;
    tooltip.style.display = 'block';
    tooltip.style.left = (e.clientX + 15) + 'px';
    tooltip.style.top = (e.clientY + 15) + 'px';
}

function moveTooltip(e) {
    const tooltip = document.getElementById('planner-tooltip');
    if (tooltip) {
        tooltip.style.left = (e.clientX + 15) + 'px';
        tooltip.style.top = (e.clientY + 15) + 'px';
    }
}

function hideTooltip() {
    const tooltip = document.getElementById('planner-tooltip');
    if (tooltip) tooltip.style.display = 'none';
}

function getWeekStart(dateStr) {
    const d = parseLocalDate(dateStr);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    d.setDate(diff);
    d.setHours(0, 0, 0, 0);
    return d;
}

function timeToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return 390;
    const [h, m] = timeStr.split(':').map(Number);
    return (h * 60) + (m || 0);
}

function minutesToTimeStr(totalMins) {
    const clamped = Math.max(Math.round(CORTEX_DAY.start * 60), Math.min(24 * 60, Math.round(totalMins)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    if (h === 24) return '23:59';
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function timeToPx(timeStr, zoomVal = plannerZoom) {
    if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return 0;
    const [h, m] = timeStr.split(':').map(Number);
    return ((h + (m / 60)) - CORTEX_DAY.start) * zoomVal;
}

function getDayPhaseForTime(timeStr) {
    const mins = timeToMinutes(timeStr);
    const phases = typeof DAY_PHASES !== 'undefined' ? DAY_PHASES : [];
    for (const ph of phases) {
        const pStart = timeToMinutes(ph.start);
        const pEnd = timeToMinutes(ph.end);
        if (mins >= pStart && mins < pEnd) return ph;
    }
    return phases[phases.length - 1] || { id: 'evening', short: 'Evening', start: '20:00', end: '24:00' };
}

function renderPhaseLabelsColumn(phaseColEl, zoomVal) {
    if (!phaseColEl) return;
    const totalHeight = (CORTEX_DAY.end - CORTEX_DAY.start) * zoomVal;
    phaseColEl.innerHTML = '';
    phaseColEl.style.height = `${totalHeight}px`;

    const phases = typeof DAY_PHASES !== 'undefined' ? DAY_PHASES : [];
    phases.forEach((ph, idx) => {
        const topPx = (ph.startDec - CORTEX_DAY.start) * zoomVal;
        const heightPx = (ph.endDec - ph.startDec) * zoomVal;

        const box = document.createElement('div');
        box.className = `planner-phase-block-label ${idx % 2 === 1 ? 'alt' : ''}`;
        box.style.cssText = `top: ${topPx}px; height: ${heightPx}px;`;
        box.title = `${ph.label} (${ph.start} – ${ph.end})`;
        box.innerHTML = `<span>${escapeHtml(ph.short)}</span>`;
        phaseColEl.appendChild(box);
    });
}

function appendDayPhaseBandsToColumn(colEl, zoomVal) {
    const phases = typeof DAY_PHASES !== 'undefined' ? DAY_PHASES : [];
    phases.forEach((ph, idx) => {
        const topPx = (ph.startDec - CORTEX_DAY.start) * zoomVal;
        const heightPx = (ph.endDec - ph.startDec) * zoomVal;

        const band = document.createElement('div');
        band.className = `planner-phase-band ${idx % 2 === 1 ? 'alt' : ''}`;
        band.style.cssText = `top:${topPx}px; height:${heightPx}px;`;
        colEl.appendChild(band);
    });
}

function computeOverlapColumns(blocks) {
    blocks.sort((a, b) => a.top - b.top || (b.bottom - a.bottom));
    let clusters = [];
    let currentCluster = [];
    let clusterEnd = -1;

    blocks.forEach(b => {
        if (currentCluster.length === 0 || b.top < clusterEnd) {
            currentCluster.push(b);
            clusterEnd = Math.max(clusterEnd, b.bottom);
        } else {
            clusters.push(currentCluster);
            currentCluster = [b];
            clusterEnd = b.bottom;
        }
    });
    if (currentCluster.length > 0) clusters.push(currentCluster);

    clusters.forEach(cluster => {
        const cols = [];
        cluster.forEach(b => {
            let placed = false;
            for (let c = 0; c < cols.length; c++) {
                if (cols[c] <= b.top) {
                    cols[c] = b.bottom;
                    b.colIndex = c;
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                b.colIndex = cols.length;
                cols.push(b.bottom);
            }
        });
        const totalCols = cols.length;
        cluster.forEach(b => { b.totalCols = totalCols; });
    });
}

// Narrow columns (phone, small widget): blocks show a symbol instead of broken words
const PLANNER_SYMBOLS = [
    { sym: '▲', label: 'Training', re: /gym|palestra|workout|allenament|leg day|upper|lower body|corsa|\brun\b|running|sport|swim|nuoto|yoga|pilates/ },
    { sym: '§', label: 'Study', re: /stud|exam|esame|lezion|lecture|analys|analisi|physic|fisica|math|matemat|\buni\b|universit|chapter|capitolo|\blab\b|homework|compiti/ },
    { sym: '■', label: 'Work', re: /work|lavor|meeting|riunion|\bcall\b|client|office|ufficio|report/ },
    { sym: '◎', label: 'Meal', re: /dinner|cena|lunch|pranzo|breakfast|colazione|\bmeal|pasto/ },
    { sym: '◆', label: 'Social', re: /friend|amic|party|festa|social|birthday|compleanno|\bdate\b/ },
    { sym: '+', label: 'Health', re: /doctor|medic|dentist|health|salute|farmac|therapy|terapia/ },
    { sym: '¶', label: 'Reading', re: /\bread|legg|lettura|book|libro/ },
    { sym: '→', label: 'Travel', re: /travel|viagg|train|treno|flight|volo|\bbus\b|transport|commute/ },
    { sym: '€', label: 'Money', re: /\bpay|bill|bollett|bank|banca|money|soldi|\brent\b|affitto|\btax|tasse/ },
    { sym: '●', label: 'Focus', re: /focus|deep work|pomodoro/ },
    { sym: '☾', label: 'Rest', re: /sleep|dorm|\bnap\b|riposo|\brest\b/ }
];

function plannerSymbolFor(title, category) {
    const text = `${category && category !== 'Single Event' ? category : ''} ${title || ''}`.toLowerCase();
    const hit = PLANNER_SYMBOLS.find(s => s.re.test(text));
    if (hit) return { sym: hit.sym, label: hit.label };
    const words = String(title || category || '?').trim().split(/\s+/).filter(Boolean);
    const initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2);
    return { sym: initials.toUpperCase(), label: null };
}

function updatePlannerCompactMode() {
    const grid = document.getElementById('planner-grid');
    const scrollArea = document.getElementById('planner-scroll');
    if (!grid) return;
    const firstCol = grid.querySelector('.planner-col-absolute') || grid.firstElementChild;
    const colW = firstCol ? firstCol.getBoundingClientRect().width : grid.getBoundingClientRect().width / 7;
    const compact = colW > 0 && colW < 72;
    (scrollArea || grid).classList.toggle('planner-compact', compact);
    const legend = document.getElementById('planner-symbol-legend');
    if (legend) legend.hidden = !compact || !legend.textContent.trim();
}

function renderWeeklyPlanner() {
    try {
        const sidebar = document.getElementById('reference-toggles-list');
        const headerRow = document.getElementById('planner-header');
        const scrollArea = document.getElementById('planner-scroll');
        const timeLabels = document.getElementById('planner-time-labels');
        const grid = document.getElementById('planner-grid');

        if (!sidebar || !headerRow || !timeLabels || !grid) return;

        let phaseLabels = document.getElementById('planner-phase-labels');
        if (!phaseLabels && scrollArea) {
            phaseLabels = document.createElement('div');
            phaseLabels.id = 'planner-phase-labels';
            phaseLabels.className = 'planner-phase-labels';
            scrollArea.insertBefore(phaseLabels, timeLabels);
        }

        const oldFooter = document.getElementById('planner-fixed-footer');
        if (oldFooter) oldFooter.remove();

        sidebar.innerHTML = '';
        // Study places are not layers of the week: they only say where and when you can study (the study window)
        const weekLayers = referenceLayers.filter(ref => ref && ref.id && ghostKindOf(ref) !== 'study');
        if (!weekLayers.length) sidebar.innerHTML = '<div class="u-dim u-fs-2xs">No trains or timetables yet.</div>';
        weekLayers.forEach(ref => {
            const wrap = document.createElement('div');
            wrap.className = 'ref-toggle-wrap';
            wrap.style.cssText = `border-left: 2px solid ${ref.color}; margin-bottom:var(--space-1); justify-content:space-between;`;

            const lbl = document.createElement('label');
            lbl.style.cssText = 'display:flex; align-items:center; color:#ccc; cursor:pointer; gap:var(--space-1); flex:1; min-width:0;';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !!refToggles[ref.id];
            cb.onchange = () => toggleReference(ref.id, cb.checked);

            const spanTxt = document.createElement('span');
            spanTxt.style.cssText = 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
            spanTxt.textContent = ref.title;

            lbl.appendChild(cb);
            lbl.appendChild(spanTxt);

            const actBox = document.createElement('div');
            actBox.style.cssText = 'display:flex; gap:var(--space-1); align-items:center;';

            const editBtn = document.createElement('button');
            editBtn.className = 'icon-btn';
            editBtn.style.fontSize = '0.65rem';
            editBtn.textContent = 'Edit';
            editBtn.onclick = (e) => {
                e.stopPropagation();
                openReferenceModal(ref.id);
            };

            const delBtn = document.createElement('button');
            delBtn.className = 'ref-del-btn';
            delBtn.textContent = '×';
            delBtn.onclick = (e) => {
                e.stopPropagation();
                deleteReference(ref.id);
            };

            actBox.appendChild(editBtn);
            actBox.appendChild(delBtn);

            wrap.appendChild(lbl);
            wrap.appendChild(actBox);
            sidebar.appendChild(wrap);
        });

        const totalGridHeight = (CORTEX_DAY.end - CORTEX_DAY.start) * plannerZoom;

        renderPhaseLabelsColumn(phaseLabels, plannerZoom);

        timeLabels.innerHTML = '';
        timeLabels.style.height = `${totalGridHeight}px`;

        const tl630 = document.createElement('div');
        tl630.className = 'time-label';
        tl630.style.top = `0px`;
        tl630.textContent = minutesToTimeStr(CORTEX_DAY.start * 60);
        timeLabels.appendChild(tl630);

        for (let h = Math.floor(CORTEX_DAY.start) + 1; h < CORTEX_DAY.end; h++) {
            const tl = document.createElement('div');
            tl.className = 'time-label';
            tl.style.top = `${(h - CORTEX_DAY.start) * plannerZoom}px`;
            tl.textContent = `${h.toString().padStart(2, '0')}:00`;
            timeLabels.appendChild(tl);
        }

        headerRow.innerHTML = '';
        grid.innerHTML = '';

        const weekStart = getWeekStart(selectedDateStr);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);
        const rangeBadge = document.getElementById('planner-week-range-badge');
        if (rangeBadge) {
            {
            const day = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
            rangeBadge.textContent = `${day(weekStart)} – ${day(weekEnd)}`;
        }
        }

        const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const weekSymbolsUsed = new Map();
        const weekRows = [];            // the same days, one line each, for the phone (renderWeekRibbons)

        for (let i = 0; i < 7; i++) {
            const currentD = new Date(weekStart);
            currentD.setDate(weekStart.getDate() + i);
            const loopDateStr = formatDate(currentD);
            const jsDay = currentD.getDay();
            const isToday = loopDateStr === selectedDateStr;

            const headerCell = document.createElement('div');
            headerCell.className = `planner-header-day ${isToday ? 'today-col' : ''}`;
            headerCell.style.cursor = 'pointer';
            headerCell.onclick = () => selectDate(loopDateStr);
            headerCell.innerHTML = `<div class="day-title">${days[i]} ${currentD.getDate()}</div>`;

            // Mostra nell'header del giorno anche gli Eventi Tutto-il-Giorno (senza orario specifico)
            const allDayEvents = specificEvents.filter(e => e && e.date === loopDateStr && (!e.start || !e.end));
            allDayEvents.forEach(ev => {
                const badge = document.createElement('div');
                badge.className = 'flexible-task-badge';
                badge.style.cssText = `border-left: 2px solid ${ev.color || '#b84b4b'}; color: ${ev.color || '#fff'}; font-size: var(--font-2xs); padding: 1px 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`;
                badge.textContent = ev.title;
                badge.oncontextmenu = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (typeof deleteEvent === 'function') deleteEvent(ev.id);
                };
                headerCell.appendChild(badge);
            });

            headerRow.appendChild(headerCell);

            const dayCol = document.createElement('div');
            dayCol.className = 'planner-col-absolute';
            dayCol.style.height = `${totalGridHeight}px`;
            dayCol.oncontextmenu = (e) => restorePlannerInstances(e, loopDateStr);

            appendDayPhaseBandsToColumn(dayCol, plannerZoom);

            const line630 = document.createElement('div');
            line630.className = 'grid-line-abs';
            line630.style.top = `0px`;
            dayCol.appendChild(line630);

            for (let h = Math.floor(CORTEX_DAY.start) + 1; h <= CORTEX_DAY.end; h++) {
                const line = document.createElement('div');
                line.className = 'grid-line-abs';
                line.style.top = `${(h - CORTEX_DAY.start) * plannerZoom}px`;
                dayCol.appendChild(line);
            }

            const customDayBlocks = Array.isArray(ephemeralData[loopDateStr]) ? ephemeralData[loopDateStr] : [];

            // 1. Ghost Layers
            referenceLayers.forEach((ref, refIdx) => {
                if (ref && refToggles[ref.id] && ghostKindOf(ref) !== 'study') {
                    (ref.timeWindows || []).forEach(tw => {
                        if (tw.days && tw.days.includes(jsDay)) {
                            const isLocked = customDayBlocks.some(b =>
                                b.isTransport && b.refId === ref.id && b.start === tw.start && b.end === tw.end
                            );
                            if (isLocked) return;

                            const top = timeToPx(tw.start);
                            const height = Math.max(timeToPx(tw.end) - top, 6);
                            if (top + height > 0) {
                                const block = document.createElement('div');
                                block.className = `block-absolute block-ref ${refIdx % 2 ? 'is-alt' : ''}`;
                                // Places and timetables are context, not plans: a light hatch with the name, never a solid wall
                                block.style.cssText = `top:${top}px; height:${height}px; --ref-color:${ref.color || '#777777'};`;
                                const arrow = ghostKindOf(ref) === 'transport' ? ghostDirArrow(tw) : '';
                                if (height >= 22) block.innerHTML = `<span class="ref-label">${arrow ? arrow + ' ' : ''}${escapeHtml(ref.title)}</span>`;
                                block.classList.add('kind-' + ghostKindOf(ref));
                                block.onmouseenter = (ev) => showTooltip(ev, `${arrow ? arrow + ' ' : ''}${ref.title}`, `${tw.start} - ${tw.end}`, GHOST_KINDS[ghostKindOf(ref)].label);
                                block.onmousemove = moveTooltip;
                                block.onmouseleave = hideTooltip;
                                dayCol.appendChild(block);
                            }
                        }
                    });
                }
            });

            // 2. Blocchi Orari (Fixed Tasks, Routines, Ephemeral & Timed Events)
            const dayBlocks = [];

            templates.forEach(t => {
                if (t && isTaskActiveOnDate(t, loopDateStr) && t.timeWindows && t.timeWindows.length > 0) {
                    t.timeWindows.forEach(tw => {
                        if (tw.days && tw.days.includes(jsDay)) {
                            if (plannerExceptions[`${t.id}_${loopDateStr}_${tw.start}`]) return;
                            const top = timeToPx(tw.start);
                            const height = Math.max(timeToPx(tw.end) - top, 7);
                            if (top + height > 0) {
                                dayBlocks.push({
                                    kind: 'task', id: t.id, title: taskTitleOn(t, loopDateStr), category: t.category,
                                    color: t.color || '#ffffff', start: tw.start, end: tw.end,
                                    top, height, bottom: top + height
                                });
                            }
                        }
                    });
                }
            });

            (routinesData || []).forEach(r => {
                if (r && r.type === 'timed' && typeof isRoutineActiveOnDate === 'function' && isRoutineActiveOnDate(r, loopDateStr) && Array.isArray(r.timeWindows)) {
                    r.timeWindows.forEach(tw => {
                        if (tw.days && tw.days.includes(jsDay)) {
                            const top = timeToPx(tw.start);
                            const height = Math.max(timeToPx(tw.end) - top, 7);
                            if (top + height > 0) {
                                dayBlocks.push({
                                    kind: 'routine', id: r.id, title: r.title, category: 'Routine',
                                    color: r.color || '#b08d43', start: tw.start, end: tw.end,
                                    top, height, bottom: top + height
                                });
                            }
                        }
                    });
                }
            });

            customDayBlocks.forEach(cb => {
                const top = timeToPx(cb.start);
                const height = Math.max(timeToPx(cb.end) - top, 7);
                if (top + height > 0) {
                    dayBlocks.push({
                        kind: 'ephemeral',
                        id: cb.id,
                        templateId: cb.templateId,
                        isTransport: cb.isTransport,
                        title: cb.title,
                        category: cb.category || 'Planned',
                        color: cb.color || '#ffffff',
                        start: cb.start,
                        end: cb.end,
                        top, height, bottom: top + height
                    });
                }
            });

            specificEvents.forEach(e => {
                if (e && e.date === loopDateStr && e.start) {
                    const endStr = e.end || minutesToTimeStr(timeToMinutes(e.start) + 60);
                    const top = timeToPx(e.start);
                    const height = Math.max(timeToPx(endStr) - top, 10);
                    if (top + height > 0) {
                        dayBlocks.push({
                            kind: 'event', id: e.id, title: e.title, category: 'Single Event',
                            color: e.color || '#b84b4b', start: e.start, end: endStr,
                            top, height, bottom: top + height
                        });
                    }
                }
            });

            computeOverlapColumns(dayBlocks);
            weekRows.push({ date: loopDateStr, name: days[i], num: currentD.getDate(), blocks: dayBlocks.slice() });

            dayBlocks.forEach(b => {
                const block = document.createElement('div');
                block.className = `block-absolute ${b.kind === 'event' ? 'block-event' : 'block-task'}`;
                const widthPct = 100 / (b.totalCols || 1);
                const leftPct = (b.colIndex || 0) * widthPct;
                const isCompact = b.height < 16;

                block.style.cssText = `
                    top: ${b.top}px;
                    height: ${b.height}px;
                    left: calc(${leftPct}% + 1px);
                    width: calc(${widthPct}% - 2px);
                    --c: ${b.color};
                    padding: ${isCompact ? '0 4px 0 11px' : '3px 5px 3px 12px'};
                    font-size: ${isCompact ? '0.62rem' : 'var(--font-xs)'};
                    line-height: ${isCompact ? '1' : '1.2'};
                `;

                const bTag = document.createElement('b');
                bTag.className = 'blk-full';
                bTag.textContent = b.title;
                block.appendChild(bTag);
                const symInfo = b.isTransport ? { sym: '→', label: 'Travel' } : plannerSymbolFor(b.title, b.category);
                const symTag = document.createElement('b');
                symTag.className = 'blk-sym';
                symTag.textContent = symInfo.sym;
                symTag.setAttribute('aria-hidden', 'true');
                block.appendChild(symTag);
                block.setAttribute('aria-label', `${b.title}, ${b.start}–${b.end}`);
                if (symInfo.label) weekSymbolsUsed.set(symInfo.sym, symInfo.label);

                const phaseMeta = getDayPhaseForTime(b.start);
                block.onmouseenter = (ev) => showTooltip(ev, b.title, `${b.start} - ${b.end} (${phaseMeta.short})`, b.category);
                block.onmousemove = moveTooltip;
                block.onmouseleave = hideTooltip;

                if (b.kind === 'task') {
                    block.oncontextmenu = (ev) => hidePlannerInstance(ev, b.id, loopDateStr, b.start);
                } else if (b.kind === 'ephemeral') {
                    block.oncontextmenu = (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        if (typeof removeTomorrowTimelineBlock === 'function') {
                            removeTomorrowTimelineBlock(loopDateStr, b.id);
                        }
                    };
                } else if (b.kind === 'event') {
                    block.oncontextmenu = (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        if (typeof deleteEvent === 'function') {
                            deleteEvent(b.id);
                        }
                    };
                }

                dayCol.appendChild(block);
            });

            grid.appendChild(dayCol);
        }

        // Legend for the symbols shown when columns are narrow
        if (scrollArea && scrollArea.parentNode) {
            let legend = document.getElementById('planner-symbol-legend');
            if (!legend) {
                legend = document.createElement('div');
                legend.id = 'planner-symbol-legend';
                legend.className = 'planner-symbol-legend';
                scrollArea.parentNode.insertBefore(legend, scrollArea);
            }
            legend.innerHTML = [...weekSymbolsUsed].map(([sym, label]) => `<span><b>${escapeHtml(sym)}</b> ${escapeHtml(label)}</span>`).join('');
            if (!scrollArea.__compactObserver && typeof ResizeObserver === 'function') {
                scrollArea.__compactObserver = new ResizeObserver(() => updatePlannerCompactMode());
                scrollArea.__compactObserver.observe(scrollArea);
            }
        }
        updatePlannerCompactMode();

        if (scrollArea) {
            if (!document.getElementById('planner-hover-line')) {
                const hl = document.createElement('div');
                hl.id = 'planner-hover-line';
                hl.style.cssText = 'display:none; position:absolute; left:0; right:0; height:0; border-top:1px solid rgba(255,255,255,0.3); pointer-events:none; z-index:50;';
                hl.innerHTML = '<div class="u-tc u-main u-fs-xs" id="planner-hover-time" style="position:absolute; left:60px; top:-9px; width:40px; background:var(--bg-sec); padding:1px 0; border:1px solid var(--border-bright); z-index:100;"></div>';
                scrollArea.appendChild(hl);

                scrollArea.addEventListener('mousemove', function(e) {
                    const rect = scrollArea.getBoundingClientRect();
                    const y = e.clientY - rect.top + scrollArea.scrollTop;
                    const relativeY = y - 8;
                    const hoursDec = (relativeY / plannerZoom) + CORTEX_DAY.start;

                    if (hoursDec >= CORTEX_DAY.start && hoursDec <= CORTEX_DAY.end && relativeY >= 0) {
                        const h = Math.floor(hoursDec);
                        const m = Math.floor((hoursDec - h) * 60);
                        document.getElementById('planner-hover-time').innerText = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
                        hl.style.display = 'block';
                        hl.style.top = `${y}px`;
                    } else {
                        hl.style.display = 'none';
                    }
                });

                scrollArea.addEventListener('mouseleave', () => hl.style.display = 'none');
                scrollArea.addEventListener('wheel', function(e) {
                    if (e.ctrlKey) {
                        e.preventDefault();
                        plannerZoom += e.deltaY > 0 ? -4 : 4;
                        plannerZoom = Math.max(22, Math.min(120, plannerZoom));
                        renderWeeklyPlanner();
                    }
                }, { passive: false });
            } else {
                scrollArea.appendChild(document.getElementById('planner-hover-line'));
            }
        }

        renderWeekRibbons(weekRows);
        drawCurrentTimeLine();
        alignPlannerHeader();
    } catch (error) {
        console.error("Error in renderWeeklyPlanner:", error);
    }
}

// On the phone seven columns are too narrow to read: the week is seven lines instead, each the day
// from morning to night with its blocks in their colours, the study planned on it and what is there.
// Tap a day: Plan → Day on it.
function renderWeekRibbons(rows) {
    const view = document.getElementById('view-planner');
    const wrapper = view && view.querySelector('.planner-main-wrapper');
    if (!view || !wrapper) return;
    let box = document.getElementById('planner-ribbons');
    const phone = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    wrapper.hidden = phone;
    if (!phone) { box?.remove(); return; }
    if (!box) {
        box = document.createElement('div');
        box.id = 'planner-ribbons';
        box.className = 'week-ribbons';
        wrapper.parentNode.insertBefore(box, wrapper);
        box.addEventListener('click', (e) => {
            const d = e.target.closest('[data-wr-date]');
            if (!d || d.disabled) return;
            if (typeof setPlanBuilderDate === 'function') setPlanBuilderDate(d.dataset.wrDate);
            if (typeof navigateToSection === 'function') navigateToSection('plan', 'plan');
        });
    }
    const s0 = CORTEX_DAY.start * 60, e0 = CORTEX_DAY.end * 60;
    const pct = (m) => Math.max(0, Math.min(100, ((m - s0) / (e0 - s0)) * 100));
    const now = getNow();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const scale = [8, 12, 16, 20].filter(h => h * 60 > s0 && h * 60 < e0)
        .map(h => `<span style="left:${pct(h * 60).toFixed(2)}%">${h}</span>`).join('');
    box.innerHTML = `<div class="wr-scale" aria-hidden="true"><span class="wr-name"></span><span class="wr-hours">${scale}</span></div>` + rows.map(r => {
        const past = r.date < todayStr;
        const list = r.blocks.slice().sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
        const study = window.CortexStudy ? CortexStudy.dayStudy(r.date).total : 0;
        const bars = list.map(b => {
            const a = timeToMinutes(b.start), z = timeToMinutes(b.end);
            return `<i class="${b.kind === 'event' ? 'is-event' : ''}" style="left:${pct(a).toFixed(2)}%;width:${Math.max(0.8, pct(z) - pct(a)).toFixed(2)}%;--c:${escapeHtml(b.color || '#fff')}"></i>`;
        }).join('');
        const nowMark = r.date === todayStr && nowMin > s0 && nowMin < e0 ? `<b class="wr-now" style="left:${pct(nowMin).toFixed(2)}%"></b>` : '';
        // what is on the day, in a few words: the same title once, with its first time
        const seen = new Set();
        const words = list.filter(b => !seen.has(b.title) && seen.add(b.title)).map(b => `${b.start} ${b.title}`);
        return `<button type="button" class="wr-day ${r.date === todayStr ? 'is-today' : ''} ${past ? 'is-past' : ''}" data-wr-date="${r.date}" ${past ? 'disabled' : ''}>
            <span class="wr-name"><b>${r.name}</b> ${r.num}${study ? `<small>${window.CortexStudy ? CortexStudy.fmtDur(study) : ''}</small>` : ''}</span>
            <span class="wr-main">
                <span class="wr-bar">${bars}${nowMark}</span>
                <span class="wr-list">${words.length ? escapeHtml(words.join(' · ')) : '<span class="u-dim">free</span>'}</span>
            </span>
        </button>`;
    }).join('');
}

// Day names sit exactly above their columns, whatever the width of the time/phase labels and scrollbar
function alignPlannerHeader() {
    const headerRow = document.getElementById('planner-header');
    const grid = document.getElementById('planner-grid');
    if (!headerRow || !grid) return;
    requestAnimationFrame(() => {
        const h = headerRow.getBoundingClientRect();
        const g = grid.getBoundingClientRect();
        if (!g.width || !h.width) return;
        headerRow.style.paddingLeft = `${Math.max(0, g.left - h.left)}px`;
        headerRow.style.paddingRight = `${Math.max(0, h.right - g.right)}px`;
    });
}
window.addEventListener('resize', () => alignPlannerHeader());

function hidePlannerInstance(e, taskId, dateStr, startTime) {
    e.preventDefault();
    e.stopPropagation();
    plannerExceptions[`${taskId}_${dateStr}_${startTime}`] = true;
    saveData();
    renderWeeklyPlanner();
    if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
    if (typeof renderTasks === 'function') renderTasks();
    if (typeof renderTracker === 'function') renderTracker();
}

function restorePlannerInstances(e, dateStr) {
    e.preventDefault();
    let changed = false;
    for (let key in plannerExceptions) {
        if (key.includes(`_${dateStr}_`)) {
            delete plannerExceptions[key];
            changed = true;
        }
    }
    templates.forEach(t => {
        if (Array.isArray(t.exceptions) && t.exceptions.includes(dateStr)) {
            t.exceptions = t.exceptions.filter(d => d !== dateStr);
            changed = true;
        }
    });
    if (changed) {
        saveData();
        renderWeeklyPlanner();
        if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
        if (typeof renderTasks === 'function') renderTasks();
        if (typeof renderTracker === 'function') renderTracker();
    }
}

function drawCurrentTimeLine() {
    document.querySelectorAll('.current-time-line').forEach(e => e.remove());
    const now = getNow();
    const h = now.getHours();
    const m = now.getMinutes();
    const curHourDec = h + (m / 60);

    if (curHourDec < CORTEX_DAY.start || curHourDec > CORTEX_DAY.end) return;

    const weekStart = getWeekStart(selectedDateStr);
    const daysDiff = Math.floor((now - weekStart) / (1000 * 60 * 60 * 24));

    if (daysDiff >= 0 && daysDiff < 7) {
        const cols = document.querySelectorAll('#planner-grid .planner-col-absolute');
        if (cols[daysDiff]) {
            const top = (curHourDec - CORTEX_DAY.start) * plannerZoom;
            const line = document.createElement('div');
            line.className = 'current-time-line';
            line.style.top = `${top}px`;
            cols[daysDiff].appendChild(line);

            if (window.shouldScrollPlanner) {
                const scrollArea = document.getElementById('planner-scroll');
                if (scrollArea) scrollArea.scrollTop = top - (scrollArea.clientHeight / 2);
                window.shouldScrollPlanner = false;
            }
        }
    }

    const dayPlanCanvas = document.getElementById('plan-mod-day-canvas');
    if (dayPlanCanvas && typeof planBuilderDateStr !== 'undefined' && planBuilderDateStr === todayStr) {
        const topDay = (curHourDec - CORTEX_DAY.start) * (typeof tmwTimelineZoom !== 'undefined' ? tmwTimelineZoom : 46);
        const lineDay = document.createElement('div');
        lineDay.className = 'current-time-line';
        lineDay.style.top = `${topDay}px`;
        dayPlanCanvas.appendChild(lineDay);
    }
}

setInterval(drawCurrentTimeLine, 60000);

function addRefTimeWindow(start = '', end = '', days = [], dir = '') {
    const container = document.getElementById('ref-time-windows-container');
    if (!container) return;
    const div = document.createElement('div');
    div.className = 'ref-time-window-row';
    div.style.cssText = 'border:1px solid var(--border-color); padding:var(--space-3); margin-bottom:var(--space-3); background:rgba(255,255,255,0.02);';

    const dayLabels = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    const dayVals = [1, 2, 3, 4, 5, 6, 0];
    let checksHtml = '';
    for (let i = 0; i < 7; i++) {
        checksHtml += `<label class="day-check"><input type="checkbox" value="${dayVals[i]}" class="tw-day-check" ${days.includes(dayVals[i]) ? 'checked' : ''}> ${dayLabels[i]}</label>`;
    }

    div.innerHTML = `
        <div class="u-flex u-gap-4 u-mb-3">
            <div class="form-group u-grow u-mb-0">
                <label>Start</label>
                <input type="time" class="form-control ref-start" required value="${start}">
            </div>
            <div class="form-group u-grow u-mb-0">
                <label>End</label>
                <input type="time" class="form-control ref-end" required value="${end}">
            </div>
            <div class="form-group u-mb-0 ref-dir-wrap">
                <label>Direction</label>
                <select class="form-control ref-dir">
                    <option value="" ${!dir ? 'selected' : ''}>—</option>
                    <option value="out" ${dir === 'out' ? 'selected' : ''}>→ Outbound</option>
                    <option value="back" ${dir === 'back' ? 'selected' : ''}>← Return</option>
                </select>
            </div>
            <button type="button" class="icon-btn delete" onclick="this.parentElement.parentElement.remove()" style="margin-top:var(--space-5);" aria-label="Remove">${cxIcon('close', 14)}</button>
        </div>
        <div class="days-checkboxes u-flex u-gap-3">${checksHtml}</div>
    `;
    container.appendChild(div);
}

function openReferenceModal(refId = null) {
    const form = document.getElementById('referenceForm');
    if (!form) return;
    form.reset();

    const cont = document.getElementById('ref-time-windows-container');
    if (cont) cont.innerHTML = '';

    if (refId) {
        const ref = referenceLayers.find(x => x.id === refId);
        if (!ref) return;
        document.getElementById('ref-id').value = ref.id;
        document.getElementById('ref-title').value = ref.title;
        setRefFormKind(ghostKindOf(ref));
        const cInp = document.getElementById('r-color');
        cInp.value = ref.color || '#444444';
        updateCustomColor(cInp, 'r-color');

        if (Array.isArray(ref.timeWindows) && ref.timeWindows.length > 0) {
            ref.timeWindows.forEach(tw => addRefTimeWindow(tw.start, tw.end, tw.days || [], tw.dir || ''));
        } else {
            addRefTimeWindow();
        }
    } else {
        document.getElementById('ref-id').value = "";
        setRefFormKind(typeof window.__nextGhostKind === 'string' ? window.__nextGhostKind : 'study');
        window.__nextGhostKind = null;
        addRefTimeWindow();
        const cInp = document.getElementById('r-color');
        cInp.value = '#444444';
        updateCustomColor(cInp, 'r-color');
    }

    closeModals();
    document.getElementById('referenceModal').style.display = 'flex';
}

// Kind picker in the ghost layer form
function setRefFormKind(kind) {
    const form = document.getElementById('referenceForm');
    if (!form) return;
    const k = GHOST_KINDS[kind] ? kind : 'study';
    form.dataset.kind = k;
    form.querySelectorAll('[data-ref-kind]').forEach(b => {
        b.classList.toggle('active', b.dataset.refKind === k);
        b.setAttribute('aria-checked', b.dataset.refKind === k ? 'true' : 'false');
    });
    const hint = document.getElementById('ref-kind-hint');
    if (hint) hint.textContent = GHOST_KINDS[k].hint;
}
window.setRefFormKind = setRefFormKind;

document.getElementById('referenceForm')?.addEventListener('submit', function(e) {
    e.preventDefault();
    const existingId = document.getElementById('ref-id').value;
    const kind = GHOST_KINDS[this.dataset.kind] ? this.dataset.kind : 'study';
    const title = document.getElementById('ref-title').value.trim();
    const color = document.getElementById('r-color').value || '#444444';
    let timeWindows = [];

    document.querySelectorAll('.ref-time-window-row').forEach(row => {
        const start = row.querySelector('.ref-start').value;
        const end = row.querySelector('.ref-end').value;
        let days = [];
        row.querySelectorAll('.tw-day-check:checked').forEach(cb => days.push(parseInt(cb.value, 10)));
        const dir = kind === 'transport' ? (row.querySelector('.ref-dir')?.value || '') : '';
        if (start && end && days.length > 0) timeWindows.push(dir ? { start, end, days, dir } : { start, end, days });
    });

    if (timeWindows.length === 0) {
        alert("Please complete at least one time window!");
        return;
    }

    if (existingId) {
        const ref = referenceLayers.find(x => x.id === existingId);
        if (ref) {
            ref.title = title;
            ref.kind = kind;
            ref.timeWindows = timeWindows;
            ref.color = color;
        }
    } else {
        const newId = 'r_' + Date.now();
        referenceLayers.push({ id: newId, title, timeWindows, color, kind });
        refToggles[newId] = true;
    }

    saveData();
    closeModals();
    renderWeeklyPlanner();
    if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
    if (typeof renderGhostLayersManagerList === 'function') renderGhostLayersManagerList();
});

function deleteReference(id) {
    const ref = referenceLayers.find(r => r.id === id);
    if (!ref) return;
    deleteTargetType = 'reference';
    deleteTargetId = id;
    document.getElementById('delete-target-name').innerText = `"${ref.title}"`;
    document.getElementById('btn-del-single').style.display = 'none';
    document.getElementById('btn-del-future').style.display = 'none';
    closeModals();
    document.getElementById('deleteModal').style.display = 'flex';
}

function toggleReference(id, checked) {
    refToggles[id] = checked;
    saveData();
    renderWeeklyPlanner();
    if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
}