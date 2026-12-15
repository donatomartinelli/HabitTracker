// --- js/modules/tasks.js ---
// Atomic Module 2 (Tasks: Fixed, Flexible, Routines, To-Do) & Atomic Module 10 (Day Planner: Any Day >= Today, Transports Lock, Custom Mouse Drag & Resize + Mobile Tap-to-Place)

let deleteTargetType = '';
let deleteTargetId = '';
let tmwTimelineZoom = 46; // 46px per ora nella Timeline del Day Planner
let planBuilderDateStr = ''; // Data attiva nel modulo Day Planner (sempre >= todayStr)

// Stato per la modalità [EDIT] a monte in [TASKS ⚙]
let isTasksManagerEditMode = false;
let selectedManagerCats = new Set();
let selectedManagerTasks = new Set();

// Stato per il motore Custom Mouse Drag & Resize sulla Timeline del Day Planner
let planTimelineDragState = null;
let planTimelineGhostEl = null;

// Stato Mobile Ergonomics per Day Planner: Tap-to-Place & Tab Switcher
let mobileSelectedPlanItemToPlace = null;

let tasksViewMode = cortexStore.getItem('cortex_tasks_view') || 'all';

function switchTasksViewMode(mode) {
    tasksViewMode = mode;
    cortexStore.setItem('cortex_tasks_view', mode);
    renderTasks();
}

function ensurePlanBuilderDateValid() {
    if (!planBuilderDateStr || planBuilderDateStr < todayStr) {
        planBuilderDateStr = (selectedDateStr && selectedDateStr >= todayStr) ? selectedDateStr : todayStr;
    }
    return planBuilderDateStr;
}

function isSingleDayTodoTemplate(t) {
    if (!t) return false;
    return t.category === 'General To-Do' || t.isTodo === true;
}

function shouldShowTaskInSettingsManager(t) {
    if (!t || t.type === 'medicine') return false;
    if (isSingleDayTodoTemplate(t)) {
        if (t.endDate && t.endDate < todayStr) return false;
        const targetDay = t.startDate || todayStr;
        const dayLog = (logs[targetDay] && logs[targetDay][t.id]) || [];
        const isCompleted = dayLog.length >= (t.instances || 1) && dayLog.every(Boolean);
        if (isCompleted) return false;
    }
    return true;
}

function toggleTask(templateId, instanceIndex) {
    // the last task of today, ticked from anywhere: Today celebrates (js/modules/today.js)
    const finishedDay = typeof todayStr !== 'undefined' && selectedDateStr === todayStr && window.CortexToday && CortexToday.watchAllDone
        ? CortexToday.watchAllDone() : null;
    if (!logs[selectedDateStr]) logs[selectedDateStr] = {};

    const targetTemplate = templates.find(x => x.id === templateId);
    if (!targetTemplate) return;

    if (!logs[selectedDateStr][templateId]) {
        logs[selectedDateStr][templateId] = Array(targetTemplate.instances || 1).fill(false);
    }

    const wasChecked = Boolean(logs[selectedDateStr][templateId][instanceIndex]);

    if (typeof isGymRoutineTask === 'function' && isGymRoutineTask(targetTemplate)) {
        // Ticking the gym opens the workout log (which split, which weights); un-ticking undoes it
        if (!wasChecked && typeof openGymWorkoutReviewModal === 'function') {
            openGymWorkoutReviewModal(selectedDateStr);
            return;
        }
        if (wasChecked && typeof gymMarkNotDone === 'function') {
            gymMarkNotDone(selectedDateStr);
            return;
        }
    }

    logs[selectedDateStr][templateId][instanceIndex] = !wasChecked;
    const isChecked = logs[selectedDateStr][templateId][instanceIndex];

    if (targetTemplate.type === 'medicine') {
        if (isChecked) {
            targetTemplate.stock = Math.max(0, (targetTemplate.stock || 0) - 1);
        } else {
            targetTemplate.stock = (targetTemplate.stock || 0) + 1;
        }
        recalculateMedicineAlerts(targetTemplate);
        if (typeof showToast === 'function') {
            showToast(`[MEDICINE] ${targetTemplate.title}: ${targetTemplate.stock} doses left`);
        }
    }

    saveData();
    renderTasks();
    renderTracker();
    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderCalendarDaySummary === 'function') renderCalendarDaySummary();
    if (finishedDay) finishedDay();
}

function recalculateMedicineAlerts(t) {
    specificEvents = specificEvents.filter(e => e.parentId !== t.id);
    if (t.stock <= 0) return;

    const intervalMult = (t.frequency === 'interval')
        ? Math.max(1, parseInt(t.intervalDays, 10) || 14)
        : 1;
    const daysLeft = Math.floor((t.stock / (t.instances || 1)) * intervalMult);

    let runOutDateObj = new Date();
    runOutDateObj.setDate(runOutDateObj.getDate() + daysLeft);
    const runOutDateStr = formatDate(runOutDateObj);

    let alertDateObj = new Date(runOutDateObj);
    alertDateObj.setDate(alertDateObj.getDate() - (t.alertDays || 7));
    const alertDateStr = formatDate(alertDateObj);

    specificEvents.push({
        id: 'e_runout_' + t.id + '_' + Date.now(),
        parentId: t.id,
        title: `[!] ${t.title} OUT OF STOCK`,
        date: runOutDateStr,
        color: '#b84b4b'
    });

    if (alertDateStr >= todayStr && t.alertDays > 0) {
        specificEvents.push({
            id: 'e_warn_' + t.id + '_' + Date.now(),
            parentId: t.id,
            title: `[MED] Restock ${t.title}`,
            date: alertDateStr,
            color: '#4c5b73'
        });
    }
}

function quickAddTask(event, categoryName) {
    if (event.key === 'Enter') {
        const title = event.target.value.trim();
        if (!title) return;

        templates.push({
            id: 't_' + Date.now(),
            category: categoryName,
            title: title,
            instances: 1,
            timerMinutes: 25,
            noTimer: false,
            frequency: 'all',
            daysOfWeek: [],
            startDate: todayStr,
            endDate: null,
            color: '#ffffff',
            type: 'untimed',
            timeWindows: []
        });

        saveData();
        renderManager();
        renderTasks();
        renderTracker();
        if (typeof renderCalendar === 'function') renderCalendar();
        if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
        renderDayPlannerModule();
    }
}

function quickAddCalendar(event) {
    if (event.key === 'Enter') {
        const catName = event.target.value.trim();
        if (!catName) return;

        templates.push({
            id: 't_' + Date.now(),
            category: catName,
            title: 'First Task',
            instances: 1,
            timerMinutes: 25,
            noTimer: false,
            frequency: 'all',
            daysOfWeek: [],
            startDate: todayStr,
            endDate: null,
            color: '#ffffff',
            type: 'untimed',
            timeWindows: []
        });

        saveData();
        event.target.value = '';
        renderManager();
        renderTasks();
        renderTracker();
        if (typeof renderCalendar === 'function') renderCalendar();
        if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
        renderDayPlannerModule();
    }
}

// ============================================================================
// TOGGLES & HELPERS MODALE CREAZIONE UNIFICATO (HABIT, ROUTINE, EVENT, MEDICINE)
// ============================================================================

function toggleTaskTimerMode() {
    const modeRadio = document.querySelector('input[name="h-timer-mode"]:checked');
    const isCheckOnly = modeRadio && modeRadio.value === 'checkonly';
    const timerGroup = document.getElementById('h-timer-group');
    if (timerGroup) {
        timerGroup.style.display = isCheckOnly ? 'none' : 'block';
    }
}

function toggleRoutineScheduleType() {
    const isTimed = document.querySelector('input[name="rtn-type"]:checked')?.value === 'timed';
    const timedSec = document.getElementById('rtn-timed-section');
    const untimedSec = document.getElementById('rtn-untimed-section');
    if (timedSec) timedSec.style.display = isTimed ? 'block' : 'none';
    if (untimedSec) untimedSec.style.display = isTimed ? 'none' : 'block';
}

function toggleRoutineTimerMode() {
    const modeRadio = document.querySelector('input[name="rtn-timer-mode"]:checked');
    const isMeasured = modeRadio && modeRadio.value === 'measured';
    const grp = document.getElementById('rtn-timer-group');
    if (grp) grp.display = isMeasured ? 'block' : 'none';
}

function toggleRoutineDays() {
    const freq = document.getElementById('rtn-frequency')?.value;
    const cont = document.getElementById('rtn-days-container');
    if (cont) cont.style.display = (freq === 'specific') ? 'flex' : 'none';
}

function toggleMedFrequencyInputs() {
    const freq = document.getElementById('med-frequency')?.value;
    const intGrp = document.getElementById('med-interval-group');
    const daysGrp = document.getElementById('med-days-container');
    if (intGrp) intGrp.style.display = (freq === 'interval') ? 'block' : 'none';
    if (daysGrp) daysGrp.style.display = (freq === 'specific') ? 'flex' : 'none';
}

function populateMedicineRoutineSelect(selectedRoutineId = 'rtn_evening') {
    const sel = document.getElementById('med-routine-select');
    if (!sel) return;
    sel.innerHTML = '';
    (routinesData || []).forEach(r => {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = r.title;
        if (r.id === selectedRoutineId) opt.selected = true;
        sel.appendChild(opt);
    });
}

function editTask(id) {
    const t = templates.find(x => x.id === id);
    if (!t) return;

    if (t.type === 'medicine') {
        editMedicine(id);
        return;
    }

    document.getElementById('h-id').value = t.id;
    document.getElementById('h-category').value = t.category;
    document.getElementById('h-title').value = t.title;
    document.getElementById('h-startdate').value = t.startDate || todayStr;
    document.getElementById('h-enddate').value = t.endDate || "";

    const colorInput = document.getElementById('h-color');
    colorInput.value = t.color || '#ffffff';
    updateCustomColor(colorInput, 'h-color');

    const hasTimeWindows = t.timeWindows && t.timeWindows.length > 0;
    const isTimed = t.type === 'timed' || hasTimeWindows;

    document.querySelector(`input[name="h-type"][value="${isTimed ? 'timed' : 'untimed'}"]`).checked = true;
    toggleHabitType();

    document.getElementById('h-time-windows-container').innerHTML = '';

    if (isTimed) {
        if (hasTimeWindows) {
            t.timeWindows.forEach(tw => addHabitTimeWindow(tw.start, tw.end, tw.days));
        } else {
            addHabitTimeWindow();
        }
    } else {
        const isCheckOnly = Boolean(t.noTimer || t.timerMinutes === 0);
        const radioVal = isCheckOnly ? 'checkonly' : 'measured';
        const radioEl = document.querySelector(`input[name="h-timer-mode"][value="${radioVal}"]`);
        if (radioEl) radioEl.checked = true;
        toggleTaskTimerMode();

        document.getElementById('h-instances').value = t.instances || 1;
        document.getElementById('h-timer').value = t.timerMinutes > 0 ? t.timerMinutes : 25;
        document.getElementById('h-frequency').value = t.frequency || 'all';
        toggleDays();

        if (t.frequency === 'specific') {
            document.querySelectorAll('#h-days-container input').forEach(cb => {
                cb.checked = t.daysOfWeek && t.daysOfWeek.includes(parseInt(cb.value, 10));
            });
        }
    }

    document.querySelector('input[name="creation-type"][value="habit"]').checked = true;
    toggleCreationType();
    closeModals();
    document.getElementById('creationModal').style.display = 'flex';
}

function editMedicine(id) {
    const m = templates.find(x => x.id === id && x.type === 'medicine');
    if (!m) return;

    populateMedicineRoutineSelect(m.routineId || 'rtn_evening');
    document.getElementById('med-id').value = m.id;
    document.getElementById('med-title').value = m.title;
    document.getElementById('med-instances').value = m.instances || 1;
    document.getElementById('med-stock').value = m.stock ?? 30;
    document.getElementById('med-startdate').value = m.startDate || todayStr;
    document.getElementById('med-alert').value = m.alertDays || 7;
    document.getElementById('med-frequency').value = m.frequency || 'all';
    document.getElementById('med-interval-days').value = m.intervalDays || 14;
    toggleMedFrequencyInputs();

    if (m.frequency === 'specific') {
        document.querySelectorAll('#med-days-container input').forEach(cb => {
            cb.checked = m.daysOfWeek && m.daysOfWeek.includes(parseInt(cb.value, 10));
        });
    }

    document.querySelector('input[name="creation-type"][value="medicine"]').checked = true;
    toggleCreationType();
    closeModals();
    document.getElementById('creationModal').style.display = 'flex';
}

function editRoutine(routineId) {
    const r = (routinesData || []).find(x => x.id === routineId);
    if (!r) return;

    document.getElementById('rtn-id').value = r.id;
    document.getElementById('rtn-title').value = r.title;
    document.getElementById('rtn-startdate').value = r.startDate || todayStr;
    document.getElementById('rtn-enddate').value = r.endDate || '';

    const colorInp = document.getElementById('rtn-color');
    colorInp.value = r.color || '#b08d43';
    updateCustomColor(colorInp, 'rtn-color');

    const hasTw = r.timeWindows && r.timeWindows.length > 0;
    const isTimed = r.type === 'timed' || hasTw;
    document.querySelector(`input[name="rtn-type"][value="${isTimed ? 'timed' : 'untimed'}"]`).checked = true;
    toggleRoutineScheduleType();

    document.getElementById('rtn-time-windows-container').innerHTML = '';
    if (isTimed) {
        if (hasTw) r.timeWindows.forEach(tw => addRoutineTimeWindow(tw.start, tw.end, tw.days));
        else addRoutineTimeWindow();
    } else {
        const isCheckOnly = Boolean(r.noTimer || !r.timerMinutes);
        document.querySelector(`input[name="rtn-timer-mode"][value="${isCheckOnly ? 'checkonly' : 'measured'}"]`).checked = true;
        toggleRoutineTimerMode();
        document.getElementById('rtn-timer').value = r.timerMinutes || 20;
        document.getElementById('rtn-frequency').value = r.frequency || 'all';
        toggleRoutineDays();
        if (r.frequency === 'specific') {
            document.querySelectorAll('#rtn-days-container input').forEach(cb => {
                cb.checked = r.daysOfWeek && r.daysOfWeek.includes(parseInt(cb.value, 10));
            });
        }
    }

    const builder = document.getElementById('rtn-subsections-builder');
    if (builder) {
        builder.innerHTML = '';
        (r.sections || []).forEach(sec => {
            addRoutineFormSubsection(sec.title, (sec.items || []).map(i => i.title), sec.id);
        });
        if ((r.sections || []).length === 0) {
            addRoutineFormSubsection('Steps', []);
        }
    }

    document.querySelector('input[name="creation-type"][value="routine"]').checked = true;
    toggleCreationType();
    closeModals();
    document.getElementById('creationModal').style.display = 'flex';
}

function deleteTask(id) {
    const t = templates.find(x => x.id === id);
    if (!t) return;

    deleteTargetType = 'task';
    deleteTargetId = id;
    document.getElementById('delete-target-name').innerText = `"${t.title}"`;
    document.getElementById('btn-del-single').style.display = 'block';
    document.getElementById('btn-del-future').style.display = 'block';

    closeModals();
    document.getElementById('deleteModal').style.display = 'flex';
}

function deleteEvent(id) {
    const ev = specificEvents.find(e => e.id === id);
    if (ev && ev.extFeed && typeof explainImportedEvent === 'function') { explainImportedEvent(ev); return; }
    specificEvents = specificEvents.filter(e => e.id !== id);
    saveData();
    renderTasks();
    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    renderDayPlannerModule();
}

function openRenameModal(oldName) {
    document.getElementById('r-old-name').value = oldName;
    document.getElementById('r-new-name').value = oldName;
    closeModals();
    document.getElementById('renameModal').style.display = 'flex';
}

document.getElementById('renameForm')?.addEventListener('submit', function(e) {
    e.preventDefault();
    const oldName = document.getElementById('r-old-name').value;
    const newName = document.getElementById('r-new-name').value.trim();

    if (newName && newName !== oldName) {
        templates.forEach(t => {
            if (t.category === oldName) t.category = newName;
        });
        saveData();
        renderTasks();
        renderManager();
        if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
        renderDayPlannerModule();
    }
    closeModals();
});

function deleteCategory(catName) {
    deleteTargetType = 'category';
    deleteTargetId = catName;
    document.getElementById('delete-target-name').innerText = `category "${catName}"`;
    document.getElementById('btn-del-single').style.display = 'block';
    document.getElementById('btn-del-future').style.display = 'block';

    closeModals();
    document.getElementById('deleteModal').style.display = 'flex';
}

function confirmDelete(mode) {
    let targetDate = parseLocalDate(selectedDateStr);
    targetDate.setDate(targetDate.getDate() - 1);
    const yesterdayStr = formatDate(targetDate);

    if (deleteTargetType === 'bulk_manager') {
        templates.forEach(t => {
            if (selectedManagerTasks.has(t.id) || selectedManagerCats.has(t.category)) {
                if (mode === 'single') {
                    if (!t.exceptions) t.exceptions = [];
                    t.exceptions.push(selectedDateStr);
                } else if (mode === 'future') {
                    t.endDate = yesterdayStr;
                }
            }
        });
        if (mode === 'all') {
            templates = templates.filter(t => !selectedManagerTasks.has(t.id) && !selectedManagerCats.has(t.category));
            syncCategoryOrder();
        }
        selectedManagerCats.clear();
        selectedManagerTasks.clear();
    } else if (deleteTargetType === 'task') {
        const t = templates.find(x => x.id === deleteTargetId);
        if (t) {
            if (mode === 'single') {
                if (!t.exceptions) t.exceptions = [];
                t.exceptions.push(selectedDateStr);
            } else if (mode === 'future') {
                t.endDate = yesterdayStr;
            } else if (mode === 'all') {
                templates = templates.filter(x => x.id !== deleteTargetId);
                specificEvents = specificEvents.filter(e => e.parentId !== deleteTargetId);
            }
        }
        selectedManagerTasks.delete(deleteTargetId);
    } else if (deleteTargetType === 'category') {
        if (mode === 'single') {
            templates.forEach(t => {
                if (t.category === deleteTargetId) {
                    if (!t.exceptions) t.exceptions = [];
                    t.exceptions.push(selectedDateStr);
                }
            });
        } else if (mode === 'future') {
            templates.forEach(t => {
                if (t.category === deleteTargetId) t.endDate = yesterdayStr;
            });
        } else if (mode === 'all') {
            templates = templates.filter(x => x.category !== deleteTargetId);
            syncCategoryOrder();
        }
        selectedManagerCats.delete(deleteTargetId);
    } else if (deleteTargetType === 'reference' && mode === 'all') {
        referenceLayers = referenceLayers.filter(r => r.id !== deleteTargetId);
        delete refToggles[deleteTargetId];
    }

    saveData();
    closeModals();
    renderTasks();
    renderTracker();
    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderAvailableTasksForFocus === 'function') renderAvailableTasksForFocus();
    renderDayPlannerModule();
}

function toggleHabitType() {
    const isTimed = document.querySelector('input[name="h-type"]:checked').value === 'timed';
    document.getElementById('timed-section').style.display = isTimed ? 'block' : 'none';
    document.getElementById('untimed-section').style.display = isTimed ? 'none' : 'block';
}

function toggleCreationType() {
    const type = document.querySelector('input[name="creation-type"]:checked').value;
    const hForm = document.getElementById('habitForm');
    const rForm = document.getElementById('routineForm');
    const eForm = document.getElementById('eventForm');
    const mForm = document.getElementById('medicineForm');
    if (hForm) hForm.style.display = type === 'habit' ? 'block' : 'none';
    if (rForm) rForm.style.display = type === 'routine' ? 'block' : 'none';
    if (eForm) eForm.style.display = type === 'event' ? 'block' : 'none';
    if (mForm) mForm.style.display = type === 'medicine' ? 'block' : 'none';
}

function toggleDays() {
    const freq = document.getElementById('h-frequency').value;
    document.getElementById('h-days-container').style.display = (freq === 'specific') ? 'flex' : 'none';
}

function openCreationModal(defaultTab = 'habit') {
    document.getElementById('habitForm').reset();
    document.getElementById('h-id').value = "";
    document.getElementById('h-startdate').value = selectedDateStr;
    document.getElementById('h-color').value = '#ffffff';
    updateCustomColor(document.getElementById('h-color'), 'h-color');

    document.querySelector('input[name="h-type"][value="untimed"]').checked = true;
    toggleHabitType();

    const measuredRadio = document.querySelector('input[name="h-timer-mode"][value="measured"]');
    if (measuredRadio) measuredRadio.checked = true;
    toggleTaskTimerMode();

    document.getElementById('h-time-windows-container').innerHTML = '';
    addHabitTimeWindow();
    toggleDays();

    const rtnForm = document.getElementById('routineForm');
    if (rtnForm) {
        rtnForm.reset();
        document.getElementById('rtn-id').value = '';
        document.getElementById('rtn-startdate').value = selectedDateStr;
        document.getElementById('rtn-color').value = '#b08d43';
        updateCustomColor(document.getElementById('rtn-color'), 'rtn-color');
        document.querySelector('input[name="rtn-type"][value="untimed"]').checked = true;
        toggleRoutineScheduleType();
        document.querySelector('input[name="rtn-timer-mode"][value="checkonly"]').checked = true;
        toggleRoutineTimerMode();
        document.getElementById('rtn-time-windows-container').innerHTML = '';
        addRoutineTimeWindow();
        toggleRoutineDays();
        const builder = document.getElementById('rtn-subsections-builder');
        if (builder) {
            builder.innerHTML = '';
            addRoutineFormSubsection('Steps', []);
        }
    }

    document.getElementById('eventForm').reset();
    document.getElementById('e-date').value = selectedDateStr;
    document.getElementById('e-color').value = '#b84b4b';
    updateCustomColor(document.getElementById('e-color'), 'e-color');

    const medForm = document.getElementById('medicineForm');
    if (medForm) {
        medForm.reset();
        const medIdInp = document.getElementById('med-id');
        if (medIdInp) medIdInp.value = '';
        const medStart = document.getElementById('med-startdate');
        if (medStart) medStart.value = selectedDateStr;
        populateMedicineRoutineSelect('rtn_evening');
        toggleMedFrequencyInputs();
    }

    const targetRadio = document.querySelector(`input[name="creation-type"][value="${defaultTab}"]`)
        || document.querySelector('input[name="creation-type"][value="habit"]');
    if (targetRadio) targetRadio.checked = true;
    toggleCreationType();

    closeModals();
    document.getElementById('creationModal').style.display = 'flex';
}

function openTasksSettingsModal(defaultTab = 'tcfg-tasks') {
    isTasksManagerEditMode = false;
    selectedManagerCats.clear();
    selectedManagerTasks.clear();
    updateTasksManagerEditToolbar();
    renderManager();
    renderRoutinesManagerList();
    renderMedsManagerList();
    renderGhostLayersManagerList();
    closeModals();
    if (typeof switchTasksConfigTab === 'function') switchTasksConfigTab(defaultTab);
    const modal = document.getElementById('tasksSettingsModal');
    if (modal) modal.style.display = 'flex';
}

function openManagerModal() {
    openTasksSettingsModal('tcfg-tasks');
}

function addHabitTimeWindow(start = '', end = '', days = []) {
    const container = document.getElementById('h-time-windows-container');
    if (!container) return;
    const div = document.createElement('div');
    div.className = 'habit-time-window-row';
    div.style.cssText = 'border:1px solid var(--border-color); padding:var(--space-3); margin-bottom:var(--space-3); background:rgba(255,255,255,0.02);';

    const dayLabels = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    const dayVals = [1, 2, 3, 4, 5, 6, 0];
    let checksHtml = '';

    for (let i = 0; i < 7; i++) {
        const checked = days.includes(dayVals[i]) ? 'checked' : '';
        checksHtml += `<label class="day-check"><input type="checkbox" value="${dayVals[i]}" class="tw-day-check" ${checked}> ${dayLabels[i]}</label>`;
    }

    div.innerHTML = `
        <div class="u-flex u-gap-4 u-mb-3">
            <div class="form-group u-grow u-mb-0">
                <label>Start</label>
                <input type="time" class="form-control h-start" value="${start}">
            </div>
            <div class="form-group u-grow u-mb-0">
                <label>End</label>
                <input type="time" class="form-control h-end" value="${end}">
            </div>
            <button type="button" class="icon-btn delete" onclick="this.parentElement.parentElement.remove()" style="margin-top:var(--space-5);" aria-label="Remove">${cxIcon('close', 14)}</button>
        </div>
        <div class="days-checkboxes u-flex u-gap-3">${checksHtml}</div>
    `;
    container.appendChild(div);
}

function addRoutineTimeWindow(start = '', end = '', days = []) {
    const container = document.getElementById('rtn-time-windows-container');
    if (!container) return;
    const div = document.createElement('div');
    div.className = 'rtn-time-window-row';
    div.style.cssText = 'border:1px solid var(--border-color); padding:var(--space-3); margin-bottom:var(--space-3); background:rgba(255,255,255,0.02);';

    const dayLabels = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    const dayVals = [1, 2, 3, 4, 5, 6, 0];
    let checksHtml = '';

    for (let i = 0; i < 7; i++) {
        const checked = days.includes(dayVals[i]) ? 'checked' : '';
        checksHtml += `<label class="day-check"><input type="checkbox" value="${dayVals[i]}" class="tw-day-check" ${checked}> ${dayLabels[i]}</label>`;
    }

    div.innerHTML = `
        <div class="u-flex u-gap-4 u-mb-3">
            <div class="form-group u-grow u-mb-0">
                <label>Start</label>
                <input type="time" class="form-control rtn-start" value="${start}">
            </div>
            <div class="form-group u-grow u-mb-0">
                <label>End</label>
                <input type="time" class="form-control rtn-end" value="${end}">
            </div>
            <button type="button" class="icon-btn delete" onclick="this.parentElement.parentElement.remove()" style="margin-top:var(--space-5);" aria-label="Remove">${cxIcon('close', 14)}</button>
        </div>
        <div class="days-checkboxes u-flex u-gap-3">${checksHtml}</div>
    `;
    container.appendChild(div);
}

function addRoutineFormSubsection(secTitle = '', stepTitlesArray = [], existingSecId = '') {
    const builder = document.getElementById('rtn-subsections-builder');
    if (!builder) return;

    const secBox = document.createElement('div');
    secBox.className = 'rtn-form-sec-box';
    if (existingSecId) secBox.dataset.secId = existingSecId;
    secBox.style.cssText = 'border:1px solid var(--border-color); background:rgba(255,255,255,0.02); padding:var(--space-3); display:flex; flex-direction:column; gap:var(--space-2);';

    secBox.innerHTML = `
        <div class="u-flex u-jc-between u-ai-center u-gap-2">
            <input type="text" class="form-control form-control-sm rtn-sec-name-inp u-bold" placeholder="Sub-section Name (e.g. Grooming, Casa, Chiusura)..." value="${escapeHtml(secTitle)}">
            <button type="button" class="icon-btn delete" onclick="this.parentElement.parentElement.remove()" title="Remove Sub-section">${cxIcon('close', 14)}</button>
        </div>
        <div class="rtn-sec-steps-list u-flex u-col u-gap-1"></div>
        <div class="u-flex u-gap-2">
            <input type="text" class="form-control form-control-sm rtn-new-step-inp" placeholder="+ Add step (e.g. Doccia, Rasatura barba + crema) & press Enter...">
            <button type="button" class="btn btn-sm rtn-add-step-btn">+ Step</button>
        </div>
    `;

    const stepsList = secBox.querySelector('.rtn-sec-steps-list');

    const appendStepRow = (stepText) => {
        const clean = (stepText || '').trim();
        if (!clean) return;
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:var(--space-2); padding:var(--space-1) var(--space-2); background:rgba(255,255,255,0.02); border:1px solid var(--border-color);';
        row.innerHTML = `
            <input type="text" class="form-control form-control-sm rtn-step-val-inp u-border-0" value="${escapeHtml(clean)}" style="background:transparent; padding:2px var(--space-1);">
            <button type="button" class="icon-btn delete" onclick="this.parentElement.remove()" aria-label="Remove">${cxIcon('close', 14)}</button>
        `;
        stepsList.appendChild(row);
    };

    (stepTitlesArray || []).forEach(st => appendStepRow(st));

    const newStepInp = secBox.querySelector('.rtn-new-step-inp');
    const addStepBtn = secBox.querySelector('.rtn-add-step-btn');

    newStepInp.onkeydown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            appendStepRow(newStepInp.value);
            newStepInp.value = '';
        }
    };
    addStepBtn.onclick = () => {
        appendStepRow(newStepInp.value);
        newStepInp.value = '';
        newStepInp.focus();
    };

    builder.appendChild(secBox);
}

// --- SUBMIT HANDLERS ---

document.getElementById('habitForm')?.addEventListener('submit', function(e) {
    e.preventDefault();
    const id = document.getElementById('h-id').value;
    const category = document.getElementById('h-category').value.trim();
    const title = document.getElementById('h-title').value.trim();
    const startDate = document.getElementById('h-startdate').value;
    const endDate = document.getElementById('h-enddate').value || null;
    const color = document.getElementById('h-color').value || '#ffffff';
    const type = document.querySelector('input[name="h-type"]:checked').value;

    let instances = 1, timerMins = 25, noTimer = false, frequency = 'specific', daysOfWeek = [], timeWindows = [];

    if (type === 'timed') {
        document.querySelectorAll('.habit-time-window-row').forEach(row => {
            const start = row.querySelector('.h-start').value;
            const end = row.querySelector('.h-end').value;
            let days = [];
            row.querySelectorAll('.tw-day-check:checked').forEach(cb => {
                const dVal = parseInt(cb.value, 10);
                days.push(dVal);
                if (!daysOfWeek.includes(dVal)) daysOfWeek.push(dVal);
            });
            if (start && end && days.length > 0) timeWindows.push({ start, end, days });
        });
        if (timeWindows.length === 0) {
            alert("Please complete at least one time window with selected days!");
            return;
        }
        const [sh, sm] = timeWindows[0].start.split(':').map(Number);
        const [eh, em] = timeWindows[0].end.split(':').map(Number);
        timerMins = Math.max(5, (eh * 60 + em) - (sh * 60 + sm));
    } else {
        const modeRadio = document.querySelector('input[name="h-timer-mode"]:checked');
        noTimer = (modeRadio && modeRadio.value === 'checkonly');
        instances = parseInt(document.getElementById('h-instances').value, 10) || 1;
        timerMins = noTimer ? 0 : (parseInt(document.getElementById('h-timer').value, 10) || 25);
        frequency = document.getElementById('h-frequency').value;
        if (frequency === 'specific') {
            document.querySelectorAll('#h-days-container input:checked').forEach(cb => {
                daysOfWeek.push(parseInt(cb.value, 10));
            });
            if (daysOfWeek.length === 0) {
                alert("Please select at least one day!");
                return;
            }
        }
    }

    if (id) {
        const t = templates.find(x => x.id === id);
        if (t) {
            Object.assign(t, { category, title, instances, timerMinutes: timerMins, noTimer, frequency, daysOfWeek, startDate, endDate, color, timeWindows, type });
        }
    } else {
        templates.push({
            id: 't_' + Date.now(),
            category, title, instances, timerMinutes: timerMins, noTimer, frequency, daysOfWeek, startDate, endDate, color, timeWindows, type, exceptions: []
        });
    }

    saveData();
    closeModals();
    renderTasks();
    renderTracker();
    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderAvailableTasksForFocus === 'function') renderAvailableTasksForFocus();
    renderDayPlannerModule();
});

document.getElementById('routineForm')?.addEventListener('submit', function(e) {
    e.preventDefault();
    const id = document.getElementById('rtn-id').value;
    const title = document.getElementById('rtn-title').value.trim();
    const startDate = document.getElementById('rtn-startdate').value || todayStr;
    const endDate = document.getElementById('rtn-enddate').value || null;
    const color = document.getElementById('rtn-color').value || '#b08d43';
    const type = document.querySelector('input[name="rtn-type"]:checked').value;

    let timerMinutes = 20, noTimer = true, frequency = 'all', daysOfWeek = [], timeWindows = [];

    if (type === 'timed') {
        document.querySelectorAll('.rtn-time-window-row').forEach(row => {
            const start = row.querySelector('.rtn-start').value;
            const end = row.querySelector('.rtn-end').value;
            let days = [];
            row.querySelectorAll('.tw-day-check:checked').forEach(cb => {
                const dVal = parseInt(cb.value, 10);
                days.push(dVal);
                if (!daysOfWeek.includes(dVal)) daysOfWeek.push(dVal);
            });
            if (start && end && days.length > 0) timeWindows.push({ start, end, days });
        });
        if (timeWindows.length === 0) {
            alert("Please complete at least one time window with selected days!");
            return;
        }
        frequency = 'specific';
        noTimer = false;
        const [sh, sm] = timeWindows[0].start.split(':').map(Number);
        const [eh, em] = timeWindows[0].end.split(':').map(Number);
        timerMinutes = Math.max(5, (eh * 60 + em) - (sh * 60 + sm));
    } else {
        const modeRadio = document.querySelector('input[name="rtn-timer-mode"]:checked');
        noTimer = (modeRadio && modeRadio.value === 'checkonly');
        timerMinutes = noTimer ? 0 : (parseInt(document.getElementById('rtn-timer').value, 10) || 20);
        frequency = document.getElementById('rtn-frequency').value;
        if (frequency === 'specific') {
            document.querySelectorAll('#rtn-days-container input:checked').forEach(cb => {
                daysOfWeek.push(parseInt(cb.value, 10));
            });
            if (daysOfWeek.length === 0) {
                alert("Please select at least one day!");
                return;
            }
        }
    }

    const sections = [];
    document.querySelectorAll('#rtn-subsections-builder .rtn-form-sec-box').forEach((box, idx) => {
        const secName = box.querySelector('.rtn-sec-name-inp').value.trim() || `Section ${idx + 1}`;
        const pendingInp = box.querySelector('.rtn-new-step-inp');
        const items = [];
        box.querySelectorAll('.rtn-step-val-inp').forEach((sInp, sIdx) => {
            const val = sInp.value.trim();
            if (val) {
                items.push({
                    id: `ri_${Date.now()}_${idx}_${sIdx}`,
                    title: val
                });
            }
        });
        if (pendingInp && pendingInp.value.trim()) {
            items.push({
                id: `ri_${Date.now()}_${idx}_p`,
                title: pendingInp.value.trim()
            });
        }
        if (items.length > 0 || secName) {
            sections.push({
                id: box.dataset.secId || `sec_${Date.now()}_${idx}`,
                title: secName,
                items: items
            });
        }
    });

    if (id) {
        const existing = routinesData.find(x => x.id === id);
        if (existing) {
            Object.assign(existing, { title, color, startDate, endDate, type, noTimer, timerMinutes, frequency, daysOfWeek, timeWindows, sections });
        }
    } else {
        routinesData.push({
            id: 'rtn_' + Date.now(),
            title, color, startDate, endDate, type, noTimer, timerMinutes, frequency, daysOfWeek, timeWindows, sections
        });
    }

    saveData();
    closeModals();
    renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    renderDayPlannerModule();
});

document.getElementById('eventForm')?.addEventListener('submit', function(e) {
    e.preventDefault();
    const startVal = document.getElementById('e-start') ? document.getElementById('e-start').value : '';
    const endVal = document.getElementById('e-end') ? document.getElementById('e-end').value : '';

    specificEvents.push({
        id: 'e_' + Date.now(),
        title: document.getElementById('e-title').value.trim(),
        date: document.getElementById('e-date').value,
        start: startVal || null,
        end: endVal || null,
        color: document.getElementById('e-color').value
    });

    saveData();
    closeModals();
    renderTasks();
    if (typeof renderCalendar === 'function') renderCalendar();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    renderDayPlannerModule();
});

document.getElementById('medicineForm')?.addEventListener('submit', function(e) {
    e.preventDefault();
    const id = document.getElementById('med-id') ? document.getElementById('med-id').value : '';
    const catName = 'Medicine';
    if (!categoryOrder.includes(catName)) categoryOrder.push(catName);

    const frequency = document.getElementById('med-frequency') ? document.getElementById('med-frequency').value : 'all';
    const intervalDays = document.getElementById('med-interval-days')
        ? Math.max(1, parseInt(document.getElementById('med-interval-days').value, 10) || 14)
        : 14;
    const routineId = document.getElementById('med-routine-select')
        ? document.getElementById('med-routine-select').value
        : 'rtn_evening';

    const daysOfWeek = [];
    if (frequency === 'specific') {
        document.querySelectorAll('#med-days-container input:checked').forEach(cb => {
            daysOfWeek.push(parseInt(cb.value, 10));
        });
    }

    const medPayload = {
        category: catName,
        title: document.getElementById('med-title').value.trim(),
        routineId: routineId,
        instances: parseInt(document.getElementById('med-instances').value, 10) || 1,
        stock: parseInt(document.getElementById('med-stock').value, 10) || 0,
        alertDays: parseInt(document.getElementById('med-alert').value, 10) || 7,
        startDate: document.getElementById('med-startdate').value || todayStr,
        endDate: null,
        color: '#4c5b73',
        type: 'medicine',
        noTimer: true,
        timerMinutes: 0,
        frequency: frequency,
        intervalDays: intervalDays,
        timeWindows: [],
        daysOfWeek: daysOfWeek
    };

    let targetMed = null;
    if (id) {
        targetMed = templates.find(x => x.id === id);
        if (targetMed) Object.assign(targetMed, medPayload);
    } else {
        targetMed = Object.assign({ id: 'm_' + Date.now() }, medPayload);
        templates.push(targetMed);
    }

    if (targetMed) recalculateMedicineAlerts(targetMed);
    saveData();
    document.getElementById('medicineForm').reset();
    closeModals();
    renderTasks();
    if (typeof renderCalendar === 'function') renderCalendar();
});

// ============================================================================
// DEDICATED [TASKS ⚙] MANAGER: MODALITÀ [EDIT] A MONTE, ROUTINES, MEDICINES
// ============================================================================

function toggleTasksManagerEditMode(forceState = null) {
    isTasksManagerEditMode = forceState !== null ? Boolean(forceState) : !isTasksManagerEditMode;
    if (!isTasksManagerEditMode) {
        selectedManagerCats.clear();
        selectedManagerTasks.clear();
    }
    updateTasksManagerEditToolbar();
    renderManager();
}

function updateTasksManagerEditToolbar() {
    const toggleBtn = document.getElementById('btn-tcfg-toggle-edit');
    const editOneBtn = document.getElementById('btn-tcfg-edit-one');
    const delManyBtn = document.getElementById('btn-tcfg-delete-many');

    const totalSel = selectedManagerCats.size + selectedManagerTasks.size;

    if (toggleBtn) {
        toggleBtn.textContent = isTasksManagerEditMode ? 'Done edit' : 'Edit';
        toggleBtn.classList.toggle('btn-primary', isTasksManagerEditMode);
    }
    if (editOneBtn) {
        editOneBtn.style.display = isTasksManagerEditMode ? 'inline-block' : 'none';
        editOneBtn.disabled = (totalSel !== 1);
    }
    if (delManyBtn) {
        delManyBtn.style.display = isTasksManagerEditMode ? 'inline-block' : 'none';
        delManyBtn.disabled = (totalSel === 0);
        delManyBtn.textContent = `Delete (${totalSel})`;
    }
}

function toggleSelectManagerCat(catName) {
    if (selectedManagerCats.has(catName)) selectedManagerCats.delete(catName);
    else selectedManagerCats.add(catName);
    updateTasksManagerEditToolbar();
    renderManager();
}

function toggleSelectManagerTask(taskId) {
    if (selectedManagerTasks.has(taskId)) selectedManagerTasks.delete(taskId);
    else selectedManagerTasks.add(taskId);
    updateTasksManagerEditToolbar();
    renderManager();
}

function editSelectedManagerItem() {
    const totalSel = selectedManagerCats.size + selectedManagerTasks.size;
    if (totalSel !== 1) return;

    if (selectedManagerCats.size === 1) {
        const catName = Array.from(selectedManagerCats)[0];
        openRenameModal(catName);
    } else if (selectedManagerTasks.size === 1) {
        const taskId = Array.from(selectedManagerTasks)[0];
        editTask(taskId);
    }
}

function deleteSelectedManagerItems() {
    const totalSel = selectedManagerCats.size + selectedManagerTasks.size;
    if (totalSel === 0) return;

    if (totalSel === 1) {
        if (selectedManagerCats.size === 1) {
            deleteCategory(Array.from(selectedManagerCats)[0]);
            return;
        } else {
            deleteTask(Array.from(selectedManagerTasks)[0]);
            return;
        }
    }

    deleteTargetType = 'bulk_manager';
    deleteTargetId = '';
    document.getElementById('delete-target-name').innerText = `${totalSel} selected items`;
    document.getElementById('btn-del-single').style.display = 'block';
    document.getElementById('btn-del-future').style.display = 'block';

    closeModals();
    document.getElementById('deleteModal').style.display = 'flex';
}

function moveCategory(catName, direction) {
    const idx = categoryOrder.indexOf(catName);
    if (idx === -1) return;
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= categoryOrder.length) return;

    const temp = categoryOrder[idx];
    categoryOrder[idx] = categoryOrder[newIdx];
    categoryOrder[newIdx] = temp;

    saveData();
    renderManager();
    renderTasks();
}

function renderManager() {
    const container = document.getElementById('manager-list');
    if (!container) return;
    container.innerHTML = '';
    const frag = document.createDocumentFragment();
    const cats = {};

    templates.filter(t => shouldShowTaskInSettingsManager(t)).forEach(t => {
        if (!cats[t.category]) cats[t.category] = [];
        cats[t.category].push(t);
    });

    syncCategoryOrder();

    categoryOrder.forEach(cat => {
        if (!cats[cat] || cats[cat].length === 0) return;

        const catDiv = document.createElement('div');
        catDiv.className = 'manager-category';

        const headerRow = document.createElement('div');
        headerRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center;';

        const leftPart = document.createElement('div');
        leftPart.style.cssText = 'display:flex; align-items:center; gap:var(--space-3);';

        if (isTasksManagerEditMode) {
            const catCb = document.createElement('div');
            catCb.className = `check-box ${selectedManagerCats.has(cat) ? 'checked' : ''}`;
            catCb.onclick = () => toggleSelectManagerCat(cat);
            leftPart.appendChild(catCb);
        }

        const arrowsCol = document.createElement('div');
        arrowsCol.style.cssText = 'display:flex; flex-direction:column; gap:2px;';

        const btnUp = document.createElement('button');
        btnUp.className = 'icon-btn reorder';
        btnUp.textContent = '▲';
        btnUp.onclick = () => moveCategory(cat, -1);

        const btnDown = document.createElement('button');
        btnDown.className = 'icon-btn reorder';
        btnDown.textContent = '▼';
        btnDown.onclick = () => moveCategory(cat, 1);

        arrowsCol.appendChild(btnUp);
        arrowsCol.appendChild(btnDown);

        const titleEl = document.createElement('h3');
        titleEl.style.cssText = 'margin:0; border:none; padding:0; cursor:pointer;';
        titleEl.textContent = cat;
        if (isTasksManagerEditMode) {
            titleEl.onclick = () => toggleSelectManagerCat(cat);
        }

        leftPart.appendChild(arrowsCol);
        leftPart.appendChild(titleEl);
        headerRow.appendChild(leftPart);
        catDiv.appendChild(headerRow);

        const tasksWrap = document.createElement('div');
        tasksWrap.style.cssText = 'border-top:1px solid var(--border-color); margin-top:var(--space-1); padding-top:var(--space-3);';

        cats[cat].forEach(t => {
            const isSel = selectedManagerTasks.has(t.id);
            const taskRow = document.createElement('div');
            taskRow.className = 'manager-task';
            taskRow.style.cssText = `display:flex; justify-content:space-between; align-items:center; padding: 6px 8px; cursor:${isTasksManagerEditMode ? 'pointer' : 'default'}; background:${isSel ? 'rgba(255,255,255,0.06)' : 'transparent'};`;

            const leftTask = document.createElement('div');
            leftTask.style.cssText = 'display:flex; align-items:center; gap:var(--space-3);';

            if (isTasksManagerEditMode) {
                const tCb = document.createElement('div');
                tCb.className = `check-box ${isSel ? 'checked' : ''}`;
                leftTask.appendChild(tCb);
                taskRow.onclick = () => toggleSelectManagerTask(t.id);
            }

            const mins = typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t) : (t.timerMinutes || 0);
            const durBadge = mins > 0 ? `${mins}m` : 'CHECK-ONLY';
            const dateBadge = isSingleDayTodoTemplate(t) && t.startDate ? ` · @${t.startDate}` : '';
            const spanTitle = document.createElement('span');
            spanTitle.textContent = `${t.title} (${t.instances || 1}x · ${durBadge}${dateBadge})`;

            leftTask.appendChild(spanTitle);
            taskRow.appendChild(leftTask);
            tasksWrap.appendChild(taskRow);
        });

        const quickAddDiv = document.createElement('div');
        quickAddDiv.className = 'quick-add-task';
        quickAddDiv.innerHTML = '<span>+</span>';
        const inputQuick = document.createElement('input');
        inputQuick.type = 'text';
        inputQuick.placeholder = `Add task to ${cat}...`;
        inputQuick.onkeypress = (e) => quickAddTask(e, cat);
        quickAddDiv.appendChild(inputQuick);
        tasksWrap.appendChild(quickAddDiv);

        catDiv.appendChild(tasksWrap);
        frag.appendChild(catDiv);
    });

    container.appendChild(frag);
}

function renderRoutinesManagerList() {
    const cont = document.getElementById('routines-manager-list');
    if (!cont) return;
    cont.innerHTML = '';

    if (!Array.isArray(routinesData) || routinesData.length === 0) {
        cont.innerHTML = '<div class="empty-state">No routines configured</div>';
        return;
    }

    routinesData.forEach((r, idx) => {
        const box = document.createElement('div');
        box.className = 'cfg-box';
        box.style.borderLeft = `3px solid ${r.color || '#ffffff'}`;

        const secSummary = (r.sections || []).map(s => `${s.title} (${(s.items || []).length})`).join(' · ');
        const schedBadge = r.type === 'timed' && r.timeWindows?.length
            ? `TIMED: ${r.timeWindows.map(w => w.start + '-' + w.end).join(', ')}`
            : `Repeats: ${r.frequency || 'all'}${!r.noTimer && r.timerMinutes ? ' · ' + r.timerMinutes + 'm' : ''}`;

        box.innerHTML = `
            <div class="u-flex u-jc-between u-ai-center">
                <div>
                    <strong class="u-fs-sm u-main u-upper">${escapeHtml(r.title)}</strong>
                    <span class="u-fs-xs u-dim u-ml-2">${escapeHtml(schedBadge)}</span>
                    <div class="u-fs-xs u-muted u-mt-1">${escapeHtml(secSummary || 'No sub-sections')}</div>
                </div>
                <div class="u-flex u-gap-2">
                    <button type="button" class="btn btn-sm btn-edit-rtn">Edit</button>
                    <button type="button" class="icon-btn delete btn-del-rtn" aria-label="Remove">${cxIcon('close', 14)}</button>
                </div>
            </div>
        `;

        box.querySelector('.btn-edit-rtn').onclick = () => editRoutine(r.id);
        box.querySelector('.btn-del-rtn').onclick = () => {
            routinesData.splice(idx, 1);
            saveData();
            renderRoutinesManagerList();
            renderTasks();
            if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
            renderDayPlannerModule();
        };

        cont.appendChild(box);
    });
}

function renderMedsManagerList() {
    const cont = document.getElementById('meds-manager-list');
    if (!cont) return;
    cont.innerHTML = '';

    const meds = templates.filter(t => t.type === 'medicine');
    if (meds.length === 0) {
        cont.innerHTML = '<div class="empty-state">No medicines configured — click "+ new medicine" above</div>';
        return;
    }

    meds.forEach(m => {
        const linkedRtn = (routinesData || []).find(r => r.id === m.routineId) || routinesData[0];
        const freqDesc = m.frequency === 'interval'
            ? `Every ${m.intervalDays || 14} days (from ${m.startDate})`
            : (m.frequency === 'specific' ? 'Specific days' : 'Every day');

        const row = document.createElement('div');
        row.className = 'cfg-box';
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; margin-bottom:var(--space-2); border-left:3px solid #4c5b73;';

        row.innerHTML = `
            <div>
                <strong class="u-main u-fs-sm">${escapeHtml(m.title)}</strong>
                <span class="u-fs-xs u-dim u-ml-2">➔ Injected in: <strong>${escapeHtml(linkedRtn ? linkedRtn.title : 'Evening Routine')}</strong></span>
                <div class="u-fs-xs u-muted u-mt-1">
                    ${escapeHtml(freqDesc)} · ${m.instances || 1} dose(s) · Alert ${m.alertDays || 7}d before runout
                </div>
            </div>
            <div class="u-flex u-ai-center u-gap-3">
                <div class="u-flex u-ai-center u-gap-1 u-fs-xs">
                    <span class="u-dim">Stock:</span>
                    <input type="number" class="form-control form-control-sm no-spinners med-stock-quick u-tc" style="width:65px;" value="${m.stock ?? 0}">
                </div>
                <button type="button" class="btn btn-sm btn-edit-med">Edit</button>
                <button type="button" class="icon-btn delete btn-del-med" aria-label="Remove">${cxIcon('close', 14)}</button>
            </div>
        `;

        row.querySelector('.med-stock-quick').onchange = (e) => {
            m.stock = Math.max(0, parseInt(e.target.value, 10) || 0);
            recalculateMedicineAlerts(m);
            saveData();
            renderTasks();
            if (typeof renderCalendar === 'function') renderCalendar();
        };
        row.querySelector('.btn-edit-med').onclick = () => editMedicine(m.id);
        row.querySelector('.btn-del-med').onclick = () => deleteTask(m.id);

        cont.appendChild(row);
    });
}

function renderGhostLayersManagerList() {
    const cont = document.getElementById('ghosts-manager-list');
    if (!cont) return;
    cont.innerHTML = '';

    if (!Array.isArray(referenceLayers) || referenceLayers.length === 0) {
        cont.innerHTML = '<div class="empty-state">No places or timetables yet: press "+ New" above</div>';
        return;
    }

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const order = getPref('ghostKinds');
    [...referenceLayers].sort((a, b) => order.indexOf(ghostKindOf(a)) - order.indexOf(ghostKindOf(b))).forEach((ref, i, arr) => {
        if (i === 0 || ghostKindOf(arr[i - 1]) !== ghostKindOf(ref)) {
            const h = document.createElement('div');
            h.className = 'ghost-kind-head';
            h.innerHTML = `<span>${escapeHtml(GHOST_KINDS[ghostKindOf(ref)].label)}</span><button type="button" class="ghost-btn">+ Add</button>`;
            h.querySelector('button').onclick = () => { window.__nextGhostKind = ghostKindOf(ref); openReferenceModal(); };
            cont.appendChild(h);
        }
        const box = document.createElement('div');
        box.className = 'cfg-box';
        box.style.borderLeft = `3px solid ${ref.color || '#444444'}`;

        const slotsSummary = (ref.timeWindows || []).map(tw => {
            const dStr = (tw.days || []).map(d => dayNames[d]).join(',');
            const arrow = ghostKindOf(ref) === 'transport' ? ghostDirArrow(tw) : '';
            return `${arrow ? arrow + ' ' : ''}${tw.start}–${tw.end} (${dStr})`;
        }).join('  ·  ');

        box.innerHTML = `
            <div class="u-flex u-jc-between u-ai-center u-gap-3">
                <div class="u-grow u-minw0">
                    <strong class="u-fs-sm u-main u-upper">${escapeHtml(ref.title)}</strong>
                    <div class="u-fs-xs u-muted u-mt-1" style="word-break:break-word;">
                        ${escapeHtml(slotsSummary || 'No time windows')}
                    </div>
                </div>
                <div class="u-flex u-gap-2 u-noshrink">
                    <button type="button" class="btn btn-sm btn-edit-ghost">Edit</button>
                    <button type="button" class="icon-btn delete btn-del-ghost" aria-label="Remove">${cxIcon('close', 14)}</button>
                </div>
            </div>
        `;

        box.querySelector('.btn-edit-ghost').onclick = () => openReferenceModal(ref.id);
        box.querySelector('.btn-del-ghost').onclick = () => deleteReference(ref.id);

        cont.appendChild(box);
    });
}

// ============================================================================
// TASKS VIEW: three clear lists instead of ALL / FIXED+RTN / FLEX / TO-DO
//   At a set time  → everything with an hour, in order (lessons, events, trains, planned blocks)
//   Routines       → checklists for the day (under the timed list)
//   Anytime today  → no fixed hour; study subjects fill up with focus time
//   To-do          → one-off things for this day
// ============================================================================

const tvEsc = (s) => escapeHtml(String(s ?? ''));
const tvMin = (hhmm) => (typeof timeToMinutes === 'function' ? timeToMinutes(hhmm) : 0);
const tvDur = (m) => (window.CortexStudy ? CortexStudy.fmtDur(m) : `${Math.round(m)}m`);

// One tap on the box: single tasks toggle; multi-step tasks advance; study subjects = done for the day
function toggleTaskSmart(id, dateStr = selectedDateStr) {
    const t = templates.find(x => x.id === id);
    if (!t) return;
    const inst = t.instances || 1;
    const prev = selectedDateStr;
    selectedDateStr = dateStr;
    try {
        const log = (logs[dateStr] && logs[dateStr][id]) || Array(inst).fill(false);
        const mins = typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t, dateStr) : 0;
        const timeTarget = window.CortexStudy && CortexStudy.isTimeTarget(t, dateStr) && mins > 0;
        const complete = timeTarget ? CortexStudy.progress(t, dateStr).complete : log.filter(Boolean).length >= inst;
        if (inst === 1) { toggleTask(id, 0); return; }
        if (!logs[dateStr]) logs[dateStr] = {};
        if (complete) logs[dateStr][id] = Array(inst).fill(false);
        else if (timeTarget) logs[dateStr][id] = Array(inst).fill(true);
        else { const next = log.findIndex(x => !x); toggleTask(id, next === -1 ? 0 : next); return; }
        saveData();
        renderTasks();
        if (typeof renderTracker === 'function') renderTracker();
    } finally {
        selectedDateStr = prev;
    }
    if (typeof renderTodayModule === 'function') renderTodayModule();
}

// A row: [box] time · title · meta · ▶
function tvRow(o) {
    const row = document.createElement('div');
    row.className = `tv-row ${o.done ? 'is-done' : ''} ${o.info ? 'is-info' : ''} ${o.locked ? 'priority-locked' : ''}`;
    if (o.color) row.style.setProperty('--row-color', o.color);
    row.innerHTML = `
        ${o.check ? `<button type="button" class="check-box ${o.check.checked ? 'checked' : ''} ${o.check.partial ? 'partial' : ''}" aria-label="Mark ${tvEsc(o.title)} done"></button>` : '<span class="tv-dot" aria-hidden="true"></span>'}
        ${o.time ? `<span class="tv-time">${tvEsc(o.time)}</span>` : ''}
        <div class="tv-body">
            <div class="tv-title">${o.titleHtml || tvEsc(o.title)}</div>
            ${o.sub ? `<div class="tv-sub">${o.sub}</div>` : ''}
            ${o.bar !== undefined ? `<div class="tv-bar"><div style="width:${Math.max(0, Math.min(100, o.bar)).toFixed(1)}%"></div></div>` : ''}
        </div>
        ${o.meta ? `<span class="tv-meta">${o.meta}</span>` : ''}
        ${o.onFocus ? '<button type="button" class="ghost-btn tv-play" aria-label="Focus">▶</button>' : ''}`;
    if (o.check) row.querySelector('.check-box').addEventListener('click', (e) => { e.stopPropagation(); o.check.onClick(); });
    if (o.onFocus) row.querySelector('.tv-play').addEventListener('click', (e) => { e.stopPropagation(); o.onFocus(); });
    if (o.onClick) { row.classList.add('is-clickable'); row.addEventListener('click', o.onClick); }
    return row;
}

function tvEmpty(text) {
    const el = document.createElement('div');
    el.className = 'tv-empty';
    el.textContent = text;
    return el;
}

function tvCount(id, done, total) {
    const el = document.getElementById(id);
    if (el) el.textContent = total ? `${done} / ${total}` : '';
}

function renderTasks() {
    const tasksModScrollEl = document.querySelector('#module-tasks .module-body-padded');
    const savedTasksScrollTop = tasksModScrollEl ? tasksModScrollEl.scrollTop : 0;

    const dateBadge = document.getElementById('tasks-date-badge');
    if (dateBadge) {
        const d = parseLocalDate(selectedDateStr);
        dateBadge.textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
    }
    document.getElementById('tasks-view-toggles')?.remove();   // old ALL / FIXED+RTN / FLEX / TO-DO

    const schedContainer = document.getElementById('scheduled-tasks-list');
    const flexContainer = document.getElementById('flexible-tasks-list');
    if (!schedContainer || !flexContainer) return;
    schedContainer.innerHTML = '';
    flexContainer.innerHTML = '';

    const date = selectedDateStr;
    const dayIdx = parseLocalDate(date).getDay();
    const blocksToday = Array.isArray(ephemeralData[date]) ? ephemeralData[date] : [];
    const highDone = typeof areAllHighPriorityTasksDone === 'function' ? areAllHighPriorityTasksDone() : true;
    syncCategoryOrder();

    // ---------- At a set time ----------
    const timed = [];
    let schedDone = 0, schedTotal = 0;
    specificEvents.filter(e => e && e.date === date).forEach(e => {
        timed.push({
            start: e.start ? tvMin(e.start) : -1,
            el: tvRow({
                info: true, color: e.color || '#b84b4b',
                time: e.start ? (e.end ? `${e.start}–${e.end}` : e.start) : 'all day',
                title: e.title,
                onClick: (ev) => { if (typeof openEventQuickEditPopover === 'function') openEventQuickEditPopover(e.id, ev.currentTarget); }
            })
        });
    });
    templates.forEach(t => {
        if (!t || t.type === 'medicine' || !Array.isArray(t.timeWindows) || !t.timeWindows.length || !isTaskActiveOnDate(t, date)) return;
        t.timeWindows.forEach(tw => {
            if (!tw || !tw.days || !tw.days.includes(dayIdx)) return;
            if (plannerExceptions[`${t.id}_${date}_${tw.start}`]) return;
            const inst = t.instances || 1;
            const log = (logs[date] && logs[date][t.id]) || Array(inst).fill(false);
            const ticks = log.filter(Boolean).length;
            const done = ticks >= inst;
            schedTotal++; if (done) schedDone++;
            timed.push({
                start: tvMin(tw.start),
                el: tvRow({
                    color: t.color, time: `${tw.start}–${tw.end}`, title: taskTitleOn(t, date), done,
                    sub: t.category && !String(t.title).toLowerCase().includes(String(t.category).toLowerCase()) ? `<span class="tv-kind">${tvEsc(t.category)}</span>` : '',
                    meta: inst > 1 ? `${ticks}/${inst}` : '',
                    check: { checked: done, partial: !done && ticks > 0, onClick: () => toggleTaskSmart(t.id, date) },
                    locked: t.priority === 'optional' && !highDone
                })
            });
        });
    });
    // Planned blocks (study sessions, placed tasks, trains, focus)
    const refById = (id) => (typeof referenceLayers !== 'undefined' ? referenceLayers : []).find(r => r.id === id);
    blocksToday.forEach(b => {
        if (!b || !b.start || !b.end) return;
        const tpl = b.templateId ? templates.find(x => x.id === b.templateId) : null;
        if (tpl && Array.isArray(tpl.timeWindows) && tpl.timeWindows.length && !b.studyWindowId) {
            // A fixed task moved or resized for this day: still a task to tick, at its new time
            const inst = tpl.instances || 1;
            const log = (logs[date] && logs[date][tpl.id]) || Array(inst).fill(false);
            const ticks = log.filter(Boolean).length;
            const done = ticks >= inst;
            schedTotal++; if (done) schedDone++;
            timed.push({
                start: tvMin(b.start),
                el: tvRow({
                    color: tpl.color, time: `${b.start}–${b.end}`, title: taskTitleOn(tpl, date), done,
                    sub: `<span class="tv-kind">${tvEsc(tpl.category || '')} · moved</span>`,
                    check: { checked: done, partial: !done && ticks > 0, onClick: () => toggleTaskSmart(tpl.id, date) }
                })
            });
            return;
        }
        let kind = '';
        let title = b.title;
        if (b.isTransport) {
            kind = 'transport';
            const ref = refById(b.refId);
            const tw = ref && (ref.timeWindows || []).find(w => w.start === b.start && w.end === b.end);
            const arrow = tw && tw.dir === 'back' ? '← ' : tw && tw.dir === 'out' ? '→ ' : '';
            title = arrow + b.title;
        } else if (b.studyWindowId) {
            const win = window.CortexStudy ? CortexStudy.findWindow(date, b.studyWindowId) : null;
            const ph = b.phase && window.CortexStudy ? CortexStudy.phaseLabel(b.phase) : '';
            kind = `study${win ? ' · ' + tvEsc(win.place) : ''}${ph ? ' · ' + tvEsc(ph) : ''}`;
        }
        timed.push({
            start: tvMin(b.start),
            el: tvRow({ info: true, color: b.color, time: `${b.start}–${b.end}`, title, sub: kind ? `<span class="tv-kind">${kind}</span>` : '' })
        });
    });
    (routinesData || []).forEach(r => {
        if (!r || r.type !== 'timed' || !isRoutineActiveOnDate(r, date)) return;
        (r.timeWindows || []).forEach(tw => {
            if (tw && tw.days && tw.days.includes(dayIdx)) {
                timed.push({ start: tvMin(tw.start), el: tvRow({ info: true, color: r.color, time: `${tw.start}–${tw.end}`, title: r.title }) });
            }
        });
    });
    timed.sort((a, b) => a.start - b.start).forEach(x => schedContainer.appendChild(x.el));
    if (!timed.length) schedContainer.appendChild(tvEmpty('Nothing at a set time this day.'));
    tvCount('tv-count-sched', schedDone, schedTotal);

    // ---------- Anytime today ----------
    let flexDone = 0, flexTotal = 0;
    categoryOrder.forEach(cat => {
        const list = templates.filter(t =>
            t && t.category === cat && t.type !== 'medicine' && !isSingleDayTodoTemplate(t) &&
            !(Array.isArray(t.timeWindows) && t.timeWindows.length) && t.type !== 'timed' &&
            isTaskActiveOnDate(t, date)
        );
        if (!list.length) return;
        const group = document.createElement('div');
        group.className = 'tv-group';
        group.innerHTML = `<div class="tv-group-title">${tvEsc(cat)}</div>`;
        list.forEach(t => {
            const inst = t.instances || 1;
            const log = (logs[date] && logs[date][t.id]) || Array(inst).fill(false);
            const ticks = log.filter(Boolean).length;
            const mins = typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t, date) : 0;
            const timeTarget = window.CortexStudy && CortexStudy.isTimeTarget(t, date) && mins > 0;
            const prog = timeTarget ? CortexStudy.progress(t, date) : null;
            const done = prog ? prog.complete : ticks >= inst;
            flexTotal++; if (done) flexDone++;
            const planned = blocksToday.filter(b => b.templateId === t.id).sort((a, b) => tvMin(a.start) - tvMin(b.start));
            const subBits = [];
            if (planned.length) subBits.push(`planned ${planned.map(b => b.start).join(' · ')}`);
            if (t.load && window.CortexStudy && CortexStudy.LOADS[t.load]) subBits.push(CortexStudy.LOADS[t.load].short.toLowerCase());
            group.appendChild(tvRow({
                color: t.color, title: t.title, done,
                sub: subBits.length ? tvEsc(subBits.join(' · ')) : '',
                meta: prog ? `<b>${tvDur(prog.done)}</b> / ${tvDur(prog.target)}` : (inst > 1 ? `${ticks}/${inst}` : (mins > 0 ? tvDur(mins) : '')),
                bar: prog ? (prog.target > 0 ? (prog.done / prog.target) * 100 : 0) : undefined,
                check: { checked: done, partial: !done && (ticks > 0 || (prog && prog.done > 0)), onClick: () => toggleTaskSmart(t.id, date) },
                onFocus: !done && mins > 0 && date === todayStr ? () => { if (typeof quickStartTaskFocus === 'function') quickStartTaskFocus(t.id); } : null,
                locked: t.priority === 'optional' && !highDone
            }));
        });
        flexContainer.appendChild(group);
    });
    if (!flexTotal) flexContainer.appendChild(tvEmpty('Nothing without a set time this day.'));
    tvCount('tv-count-flex', flexDone, flexTotal);

    renderRoutinesColumn();
    renderTodoColumn();

    if (tasksModScrollEl && savedTasksScrollTop > 0) tasksModScrollEl.scrollTop = savedTasksScrollTop;
}

// --- ROUTINES (+ medicines injected into the evening routine) ---

function isRoutineActiveOnDate(routine, dateStr) {
    if (!routine) return false;
    if (routine.startDate && dateStr < routine.startDate) return false;
    if (routine.endDate && dateStr > routine.endDate) return false;

    const dayOfWeek = parseLocalDate(dateStr).getDay();
    if (routine.type === 'timed' && Array.isArray(routine.timeWindows) && routine.timeWindows.length > 0) {
        return routine.timeWindows.some(tw => tw.days && tw.days.includes(dayOfWeek));
    }

    const freq = routine.frequency || 'all';
    if (freq === 'all') return true;
    if (freq === 'weekdays') return dayOfWeek >= 1 && dayOfWeek <= 5;
    if (freq === 'weekends' || freq === 'weekend') return dayOfWeek === 0 || dayOfWeek === 6;
    if (freq === 'specific' && Array.isArray(routine.daysOfWeek)) {
        return routine.daysOfWeek.includes(dayOfWeek);
    }
    return true;
}

function getRoutineLogStorageKey(routine, dateStr) {
    if ((routine.frequency === 'weekends' || routine.frequency === 'weekend') && typeof getWeekStart === 'function') {
        return 'wk_' + formatDate(getWeekStart(dateStr));
    }
    return dateStr;
}

function toggleRoutineStepCheckbox(routineId, stepId, dateStr = selectedDateStr) {
    const routine = (routinesData || []).find(r => r.id === routineId);
    if (!routine) return;

    const logKey = getRoutineLogStorageKey(routine, dateStr);
    if (!routineLogs[logKey]) routineLogs[logKey] = {};
    routineLogs[logKey][stepId] = !routineLogs[logKey][stepId];

    saveData();
    renderRoutinesColumn();
}

function renderRoutinesColumn() {
    const container = document.getElementById('routines-tasks-list');
    if (!container) return;
    container.innerHTML = '';
    const date = selectedDateStr;
    const activeRoutines = (routinesData || []).filter(r => isRoutineActiveOnDate(r, date));
    const activeMedsToday = templates.filter(t => t.type === 'medicine' && isTaskActiveOnDate(t, date));
    const col = document.getElementById('routines-tasks-col');
    if (col) col.hidden = !activeRoutines.length && !activeMedsToday.length;
    if (!activeRoutines.length && !activeMedsToday.length) { tvCount('tv-count-rtn', 0, 0); return; }

    const defaultEveningRtnId = activeRoutines.find(r => r.id === 'rtn_evening')?.id || activeRoutines[0]?.id;
    let allDone = 0, allTotal = 0;

    activeRoutines.forEach(routine => {
        const rLog = routineLogs[getRoutineLogStorageKey(routine, date)] || {};
        const group = document.createElement('div');
        group.className = 'tv-group';
        group.style.setProperty('--row-color', routine.color || '#ffffff');
        const steps = (routine.sections || []).reduce((a, s) => a + ((s && s.items) ? s.items.length : 0), 0);
        const stepsDone = (routine.sections || []).reduce((a, s) => a + ((s && s.items) ? s.items.filter(it => rLog[it.id]).length : 0), 0);
        group.innerHTML = `<div class="tv-group-title is-routine"><span>${tvEsc(routine.title)}</span><span class="dim">${stepsDone}/${steps}</span></div>`;

        const meds = activeMedsToday.filter(m => m.routineId ? m.routineId === routine.id : routine.id === defaultEveningRtnId);
        meds.forEach(m => {
            const inst = m.instances || 1;
            const log = (logs[date] && logs[date][m.id]) || Array(inst).fill(false);
            const ticks = log.filter(Boolean).length;
            const low = (m.stock || 0) <= (m.alertDays || 7);
            allTotal++; if (ticks >= inst) allDone++;
            group.appendChild(tvRow({
                color: m.color || routine.color, title: m.title, done: ticks >= inst,
                sub: `<span class="${low ? 'tv-warn' : ''}">medicine · ${m.stock ?? 0} left</span>`,
                meta: inst > 1 ? `${ticks}/${inst}` : '',
                check: { checked: ticks >= inst, partial: ticks > 0 && ticks < inst, onClick: () => toggleTaskSmart(m.id, date) }
            }));
        });

        const sameAsTitle = (routine.sections || []).filter(s => s && s.items && s.items.length).length === 1
            && String((routine.sections || []).find(s => s && s.items && s.items.length).title || '').trim().toLowerCase() === String(routine.title || '').trim().toLowerCase();
        (routine.sections || []).forEach(sec => {
            if (!sec || !sec.items || !sec.items.length) return;
            // The section name once, above its steps
            if (!sameAsTitle && sec.title) {
                const h = document.createElement('div');
                h.className = 'tv-subhead';
                h.textContent = sec.title;
                group.appendChild(h);
            }
            sec.items.forEach(item => {
                const on = Boolean(rLog[item.id]);
                allTotal++; if (on) allDone++;
                group.appendChild(tvRow({
                    title: item.title, done: on,
                    check: { checked: on, onClick: () => { toggleRoutineStepCheckbox(routine.id, item.id, date); if (typeof renderTodayModule === 'function') renderTodayModule(); } }
                }));
            });
        });
        container.appendChild(group);
    });
    tvCount('tv-count-rtn', allDone, allTotal);
}

// --- TO-DO ---

function renderTodoColumn() {
    const assignedCont = document.getElementById('assigned-todos-list');
    if (!assignedCont) return;
    const date = selectedDateStr;
    const blocksToday = Array.isArray(ephemeralData[date]) ? ephemeralData[date] : [];
    assignedCont.innerHTML = '';
    const todos = templates.filter(t => isSingleDayTodoTemplate(t) && isTaskActiveOnDate(t, date));
    let done = 0;
    todos.forEach(t => {
        const inst = t.instances || 1;
        const log = (logs[date] && logs[date][t.id]) || Array(inst).fill(false);
        const isDone = log.every(Boolean);
        if (isDone) done++;
        const placed = blocksToday.find(b => b.templateId === t.id);
        assignedCont.appendChild(tvRow({
            title: t.title, done: isDone, time: placed ? placed.start : '',
            check: { checked: isDone, onClick: () => toggleTaskSmart(t.id, date) }
        }));
    });
    if (!todos.length) assignedCont.appendChild(tvEmpty('No to-dos. Write one below.'));
    tvCount('tv-count-todo', done, todos.length);
}

function addGeneralTask(e) {
    if (e.key === 'Enter') {
        e.preventDefault();
        const title = e.target.value.trim();
        if (!title) return;

        if (title.toLowerCase().startsWith('comprare ')) {
            const ideaName = title.substring(9).trim();
            mWishlist.push({ id: 'mw_' + Date.now(), title: ideaName, cost: "", order: mWishlist.length });
            saveMoneyData();
            if (typeof renderMoneyDashboard === 'function') renderMoneyDashboard();
            if (typeof showToast === 'function') showToast(`[WISH] Added "${ideaName}" to Incubator`);
            e.target.value = '';
            return;
        }

        const dayIndex = parseLocalDate(selectedDateStr).getDay();
        const catName = 'General To-Do';
        if (!categoryOrder.includes(catName)) categoryOrder.push(catName);

        templates.push({
            id: 't_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
            isTodo: true,
            category: catName,
            title: title,
            instances: 1,
            timerMinutes: 15,
            noTimer: true,
            frequency: 'specific',
            daysOfWeek: [dayIndex],
            startDate: selectedDateStr,
            endDate: selectedDateStr,
            color: '#ffffff',
            type: 'untimed',
            timeWindows: []
        });

        saveData();
        renderTasks();
        renderDayPlannerModule();
        if (typeof showToast === 'function') showToast(`[TO-DO] Added "${title}" on ${selectedDateStr}`);
        e.target.value = '';
    }
}

function toggleTodoSelection(id) {
    if (selectedTodos.has(id)) selectedTodos.delete(id);
    else selectedTodos.add(id);
    renderGeneralTodos();
}

function deleteGeneralTodo(id) {
    generalTodos = generalTodos.filter(t => t.id !== id);
    selectedTodos.delete(id);
    saveData();
    renderGeneralTodos();
    renderDayPlannerModule();
}

function renderGeneralTodos() {
    const countEl = document.getElementById('unassigned-todo-count');
    if (countEl) countEl.textContent = `${generalTodos.length}`;

    const assignBtn = document.getElementById('btn-assign-todos');
    if (assignBtn) {
        assignBtn.style.display = selectedTodos.size > 0 ? 'block' : 'none';
        assignBtn.textContent = `Assign ${selectedTodos.size} to a date`;
    }

    const container = document.getElementById('general-todo-list');
    if (!container) return;
    container.innerHTML = '';

    if (generalTodos.length === 0) {
        container.innerHTML = '<span class="empty-state u-py-1">Queue empty</span>';
        return;
    }

    const frag = document.createDocumentFragment();
    generalTodos.forEach(t => {
        const isSelected = selectedTodos.has(t.id);
        const item = document.createElement('div');
        item.className = 'task-item';
        item.style.cssText = `padding: 6px 8px; background: rgba(255,255,255,0.02); border: 1px solid ${isSelected ? 'var(--text-main)' : 'rgba(255,255,255,0.05)'}; cursor: pointer;`;
        item.onclick = () => toggleTodoSelection(t.id);

        const left = document.createElement('div');
        left.className = 'task-left';

        const cb = document.createElement('div');
        cb.className = `check-box ${isSelected ? 'checked' : ''}`;
        cb.style.marginRight = '8px';

        const span = document.createElement('span');
        span.style.cssText = `font-size: var(--font-xs); color: ${isSelected ? '#fff' : '#ccc'};`;
        span.textContent = t.title;

        left.appendChild(cb);
        left.appendChild(span);

        const delBtn = document.createElement('button');
        delBtn.className = 'icon-btn delete';
        delBtn.textContent = '×';
        delBtn.onclick = (ev) => { ev.stopPropagation(); deleteGeneralTodo(t.id); };

        item.appendChild(left);
        item.appendChild(delBtn);
        frag.appendChild(item);
    });
    container.appendChild(frag);
}

function openAssignModal() {
    if (selectedTodos.size === 0) return;
    const dateInput = document.getElementById('assign-date');
    if (dateInput) dateInput.value = selectedDateStr;
    closeModals();
    document.getElementById('assignModal').style.display = 'flex';
}

document.getElementById('assignForm')?.addEventListener('submit', function(e) {
    e.preventDefault();
    const dateStr = document.getElementById('assign-date').value;
    const dayIndex = parseLocalDate(dateStr).getDay();

    const catName = 'General To-Do';
    if (!categoryOrder.includes(catName)) categoryOrder.push(catName);

    selectedTodos.forEach(id => {
        const task = generalTodos.find(t => t.id === id);
        if (task) {
            templates.push({
                id: 't_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
                isTodo: true,
                category: catName,
                title: task.title,
                instances: 1,
                timerMinutes: 15,
                noTimer: true,
                frequency: 'specific',
                daysOfWeek: [dayIndex],
                startDate: dateStr,
                endDate: dateStr,
                color: '#ffffff',
                type: 'untimed',
                timeWindows: []
            });
        }
    });

    generalTodos = generalTodos.filter(t => !selectedTodos.has(t.id));
    selectedTodos.clear();
    saveData();
    closeModals();
    renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    renderDayPlannerModule();
});

// ============================================================================
// CONSISTENCY: the squares, the streak and the focus hours live in the weekly review (js/modules/review.js)
// ============================================================================

function openTrackerModal() {
    closeModals();
    if (typeof navigateToSection === 'function') navigateToSection('today', 'review');
}

function computeConsistencyMetrics() {
    let earliestDate = todayStr;
    templates.forEach(t => {
        if (t.startDate && t.startDate < earliestDate) earliestDate = t.startDate;
    });

    const start = parseLocalDate(earliestDate);
    const today = parseLocalDate(todayStr);
    const diffDays = Math.ceil(Math.abs(today - start) / (1000 * 60 * 60 * 24));
    const todayStats = getStatsForDate(todayStr);

    let streak = 0;
    let checkD = new Date(todayObj);
    if (todayStats.completed === 0) checkD.setDate(checkD.getDate() - 1);

    for (let k = 0; k < 365; k++) {
        const dStr = formatDate(checkD);
        const st = getStatsForDate(dStr);
        if (st.total > 0 && st.completed > 0) {
            streak++;
            checkD.setDate(checkD.getDate() - 1);
        } else {
            break;
        }
    }

    return { diffDays, todayStats, streak };
}

// Something you ticked changed the numbers of the week: redraw the review if it is on screen
function renderTracker() {
    const el = document.getElementById('module-review');
    if (el && el.isConnected && !el.closest('#module-registry') && typeof renderReviewModule === 'function') renderReviewModule();
}

// ============================================================================
// MODULO ATOMICO 10: DAY PLANNER (CON MOBILE TAP-TO-PLACE E PROTEZIONE SCROLL)
// ============================================================================

function openPlanTomorrowModal() {
    closeModals();
    if (!planBuilderDateStr || planBuilderDateStr < todayStr) {
        planBuilderDateStr = tomorrowStr;
    }
    if (typeof summonModule === 'function') {
        summonModule('plan');
    }
    renderDayPlannerModule();
}

// Plan → Day is always editable (the view / edit switch is gone, December 2026):
//   computer  drag a block to move it, its lower edge to stretch it, right click to remove it
//   phone     hold a block, then drag; or tap it: its sheet moves it 15 minutes at a time
//   both      tap something "to place", then one of the free slots that appear on the day;
//             tap an empty hour for what you can put there (a task, a study window)
let currentDayPlanMode = 'edit';
function toggleDayPlanMode() { renderDayPlannerModule(); }   // old buttons and commands still call it

function setPlanBuilderDate(dateStr) {
    const clamped = (!dateStr || dateStr < todayStr) ? todayStr : dateStr;
    planBuilderDateStr = clamped;
    if (typeof selectDate === 'function' && selectedDateStr !== clamped) {
        selectDate(clamped);
    } else {
        renderDayPlannerModule();
    }
}

function shiftPlanBuilderDate(daysOffset) {
    ensurePlanBuilderDateValid();
    const d = parseLocalDate(planBuilderDateStr);
    d.setDate(d.getDate() + daysOffset);
    const nextStr = formatDate(d);
    setPlanBuilderDate(nextStr < todayStr ? todayStr : nextStr);
}

// Which places and timetables show on this device's Day (kept on the device, not synced):
// trains and buses beside the timeline unless you hide them, other timetables only if you show them,
// study places never (they only say where and when you can study, in the study window)
let dayPlanRefToggles = safeJsonParse(cortexStore.getItem('day_plan_ref_toggles'), {});

function isPlanLayerShown(ref) {
    if (!ref) return false;
    const kind = typeof ghostKindOf === 'function' ? ghostKindOf(ref) : 'other';
    if (kind === 'study') return false;
    const v = dayPlanRefToggles[ref.id];
    return kind === 'transport' ? v !== false : v === true;
}

function togglePlanGhostLayer(refId) {
    const ref = (referenceLayers || []).find(r => r && r.id === refId);
    if (!ref) return;
    dayPlanRefToggles[refId] = !isPlanLayerShown(ref);
    try {
        cortexStore.setItem('day_plan_ref_toggles', JSON.stringify(dayPlanRefToggles));
    } catch (e) {}
    renderDayPlannerModule();
}

const planUndoToast = (msg) => {
    if (typeof window.cortexActionToast === 'function' && typeof performGlobalUndo === 'function') window.cortexActionToast(msg, () => performGlobalUndo());
    else if (typeof showToast === 'function') showToast(msg);
};

// A run of a train or bus becomes part of the day (and counts as busy time), or stops being it
function toggleConfirmTransportSlot(dateStr, refId, refTitle, color, startStr, endStr) {
    if (!Array.isArray(ephemeralData[dateStr])) {
        ephemeralData[dateStr] = [];
    }

    const existingIdx = ephemeralData[dateStr].findIndex(b =>
        b.isTransport && b.refId === refId && b.start === startStr && b.end === endStr
    );

    const taking = existingIdx === -1;
    if (!taking) {
        ephemeralData[dateStr].splice(existingIdx, 1);
    } else {
        const durMins = Math.max(5, timeToMinutes(endStr) - timeToMinutes(startStr));
        ephemeralData[dateStr].push({
            id: 'tr_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            isTransport: true,
            refId: refId,
            title: refTitle,
            category: 'Transport',
            color: color || '#4c5b73',
            start: startStr,
            end: endStr,
            minutes: durMins,
            blocksUsed: 1
        });
    }

    saveData();
    renderDayPlannerModule();
    renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (taking) planUndoToast(`${refTitle} ${startStr} is on your day`);
}

// maxMins: the room there is where you put it (a free slot): a longer task takes only that much
function placeItemOnDayTimeline(payload, targetDateStr, startTimeStr, maxMins = null) {
    if (!Array.isArray(ephemeralData[targetDateStr])) {
        ephemeralData[targetDateStr] = [];
    }
    const fit = (mins) => (maxMins && maxMins >= 5 ? Math.min(mins, maxMins) : mins);

    if (payload.sourceType === 'unassigned_todo') {
        const todoItem = generalTodos.find(x => x.id === payload.todoId);
        if (!todoItem) return;

        const dayIdx = parseLocalDate(targetDateStr).getDay();
        const catName = 'General To-Do';
        if (!categoryOrder.includes(catName)) categoryOrder.push(catName);

        const newTemplateId = 't_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
        templates.push({
            id: newTemplateId,
            isTodo: true,
            category: catName,
            title: todoItem.title,
            instances: 1,
            timerMinutes: 15,
            noTimer: true,
            frequency: 'specific',
            daysOfWeek: [dayIdx],
            startDate: targetDateStr,
            endDate: targetDateStr,
            color: '#ffffff',
            type: 'untimed',
            timeWindows: []
        });

        generalTodos = generalTodos.filter(x => x.id !== payload.todoId);
        selectedTodos.delete(payload.todoId);

        const startMins = timeToMinutes(startTimeStr);
        const endMins = Math.min(24 * 60, startMins + fit(15));
        ephemeralData[targetDateStr].push({
            id: 'eb_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            templateId: newTemplateId,
            title: todoItem.title,
            category: 'To-Do',
            color: '#ffffff',
            start: minutesToTimeStr(startMins),
            end: minutesToTimeStr(endMins),
            minutes: endMins - startMins,
            blocksUsed: 1
        });

        saveData();
        renderDayPlannerModule();
        renderTasks();
        if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
        planUndoToast(`${todoItem.title} at ${minutesToTimeStr(startMins)}`);
        return;
    }

    const t = templates.find(x => x.id === payload.templateId);
    if (!t) return;

    const isTodo = isSingleDayTodoTemplate(t);
    const rawMins = typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t, targetDateStr) : (t.timerMinutes || 0);
    // what is left of it (from the "to place" list), else one unit
    const want = payload.durationMins || (rawMins > 0 ? rawMins : 15);
    const durationMins = isTodo ? fit(15) : fit(Math.max(5, want));

    const startMins = timeToMinutes(startTimeStr);
    const endMins = Math.min(24 * 60, startMins + durationMins);

    ephemeralData[targetDateStr].push({
        id: 'eb_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        templateId: t.id,
        title: t.title,
        category: isTodo ? 'To-Do' : t.category,
        color: t.color || '#ffffff',
        start: minutesToTimeStr(startMins),
        end: minutesToTimeStr(endMins),
        minutes: endMins - startMins,
        blocksUsed: 1
    });

    saveData();
    renderDayPlannerModule();
    renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    planUndoToast(`${t.title} at ${minutesToTimeStr(startMins)}–${minutesToTimeStr(endMins)}`);
}

function removeTomorrowTimelineBlock(dateStr, blockId) {
    if (!Array.isArray(ephemeralData[dateStr])) return;
    ephemeralData[dateStr] = ephemeralData[dateStr].filter(b => b.id !== blockId);
    saveData();
    renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    renderDayPlannerModule();
}

function renderPlanTomorrowModal() {
    renderDayPlannerModule();
}

// ----------------------------------------------------------------------------
// What is free on a day: everything not taken by a block, a study window, a fixed task,
// a routine, an event or a train you take; on today only from now. Meals don't count.
// ----------------------------------------------------------------------------
function planFreeSlots(date, minLen = 15) {
    const S = window.CortexStudy;
    if (!S) return [];
    const busy = S.busyIntervals(date, null);
    S.getWindows(date).forEach(w => {
        const s = timeToMinutes(w.start), e = timeToMinutes(w.end);
        if (e > s) busy.push({ s, e });
    });
    busy.sort((a, b) => a.s - b.s);
    let from = Math.round(CORTEX_DAY.start * 60);
    if (date === todayStr) {
        const n = getNow();
        from = Math.max(from, Math.ceil((n.getHours() * 60 + n.getMinutes()) / 15) * 15);
    }
    const to = Math.round(CORTEX_DAY.end * 60);
    return S.freeSegments(from, to, busy).filter(g => g.e - g.s >= minLen);
}

// ----------------------------------------------------------------------------
// The week, one row: a day = its name, its date and the study planned on it
// ----------------------------------------------------------------------------
function renderPlanWeekStrip(targetDate) {
    const box = document.getElementById('plan-week-strip');
    if (!box) return;
    const ws = getWeekStart(targetDate);
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const prevEnd = new Date(ws); prevEnd.setDate(ws.getDate() - 1);
    const days = names.map((n, i) => {
        const d = new Date(ws); d.setDate(ws.getDate() + i);
        const ds = formatDate(d);
        const past = ds < todayStr;
        const study = window.CortexStudy && !past ? CortexStudy.dayStudy(ds).total : 0;
        const h = study >= 60 ? `${(study / 60).toFixed(study % 60 ? 1 : 0)}h` : (study > 0 ? `${study}m` : '');
        return `<button type="button" class="pw-day ${ds === targetDate ? 'is-sel' : ''} ${ds === todayStr ? 'is-today' : ''}" data-pw-date="${ds}" ${past ? 'disabled' : ''} aria-pressed="${ds === targetDate}" aria-label="${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}${study ? `, ${h} of study` : ''}">
            <span class="pw-wd">${n}</span><b>${d.getDate()}</b><small>${h}</small>
        </button>`;
    }).join('');
    box.innerHTML = `
        <button type="button" class="pw-nav" data-pw-shift="-7" aria-label="Week before" ${formatDate(prevEnd) < todayStr ? 'disabled' : ''}>${cxIcon('left', 16)}</button>
        <div class="pw-days">${days}</div>
        <button type="button" class="pw-nav" data-pw-shift="7" aria-label="Week after">${cxIcon('right', 16)}</button>`;
    if (!box.dataset.bound) {
        box.dataset.bound = '1';
        box.addEventListener('click', (e) => {
            const d = e.target.closest('[data-pw-date]');
            if (d && !d.disabled) { setPlanBuilderDate(d.dataset.pwDate); return; }
            const s = e.target.closest('[data-pw-shift]');
            if (s && !s.disabled) shiftPlanBuilderDate(parseInt(s.dataset.pwShift, 10));
        });
    }
}

// ----------------------------------------------------------------------------
// To place: flexible tasks with what is left of them today, to-dos of the day, the to-do inbox
// ----------------------------------------------------------------------------
function planToPlaceItems(targetDate, customBlocks) {
    const fmtH = (m) => (window.CortexStudy ? CortexStudy.fmtDur(m) : `${m}m`);
    const flex = [];
    let totalCommittedMins = 0;
    templates.filter(t => {
        if (!t || t.type === 'medicine' || isSingleDayTodoTemplate(t)) return false;
        if (t.type === 'timed' || (t.timeWindows && t.timeWindows.length > 0)) return false;
        return isTaskActiveOnDate(t, targetDate);
    }).forEach(t => {
        const rawMins = typeof getTaskDurationMinutes === 'function' ? getTaskDurationMinutes(t, targetDate) : (t.timerMinutes || 0);
        let unitMins = rawMins > 0 ? rawMins : 15;
        const totalInstances = t.instances || 1;
        const timeBased = rawMins > 0 && window.CortexStudy;
        const targetMins = timeBased ? CortexStudy.targetFor(t, targetDate) : totalInstances * unitMins;
        // left = target − what you already did (timer or ticks) − what is still planned ahead
        const doneMins = timeBased ? CortexStudy.progress(t, targetDate).done : 0;
        const placedMins = customBlocks
            .filter(b => b.templateId === t.id && (!timeBased || CortexStudy.isAhead(b, targetDate)))
            .reduce((acc, b) => acc + ((timeToMinutes(b.end) - timeToMinutes(b.start)) || b.minutes || 0), 0);
        const leftMins = Math.max(0, targetMins - doneMins - placedMins);
        const remaining = timeBased ? (leftMins >= 5 ? 1 : 0) : Math.max(0, totalInstances - customBlocks.filter(b => b.templateId === t.id).length);
        if (timeBased && leftMins > 0) unitMins = Math.min(unitMins, leftMins);
        totalCommittedMins += timeBased ? targetMins : totalInstances * unitMins;
        flex.push({
            key: 't:' + t.id,
            payload: { kind: 'new_item', sourceType: 'flexible_task', templateId: t.id, title: t.title, durationMins: unitMins, color: t.color || '#ffffff' },
            title: t.title,
            cat: t.category || '',
            color: t.color || '#ffffff',
            open: remaining > 0,
            short: remaining <= 0 ? (timeBased && doneMins >= targetMins ? 'done' : 'placed') : (timeBased ? `${fmtH(leftMins)} left` : `${remaining} left`),
            sub: timeBased
                ? `${fmtH(targetMins)} today · ${doneMins > 0 ? `${fmtH(doneMins)} done · ` : ''}${placedMins > 0 ? `${fmtH(placedMins)} planned · ` : ''}<strong>${leftMins > 0 ? `${fmtH(leftMins)} left` : (doneMins >= targetMins ? 'done ✓' : 'all planned')}</strong>`
                : `${totalInstances}× · <strong>${remaining} left</strong>`
        });
    });

    const todo = [];
    templates.filter(t => isSingleDayTodoTemplate(t) && isTaskActiveOnDate(t, targetDate) && !customBlocks.some(b => b.templateId === t.id)).forEach(t => {
        todo.push({
            key: 't:' + t.id,
            payload: { kind: 'new_item', sourceType: 'assigned_todo', templateId: t.id, title: t.title, durationMins: 15, color: '#ffffff' },
            title: t.title, cat: 'To-do', color: '#ffffff', open: true, short: '15m', sub: 'For this day · 15m'
        });
    });
    generalTodos.forEach(item => {
        todo.push({
            key: 'g:' + item.id,
            payload: { kind: 'new_item', sourceType: 'unassigned_todo', todoId: item.id, title: item.title, durationMins: 15, color: '#ffffff' },
            title: item.title, cat: 'Inbox', color: 'var(--text-dim)', open: true, short: '15m', sub: 'Inbox · 15m', loose: true
        });
    });
    return { flex, todo, totalCommittedMins };
}

const planItemKeyOf = (p) => (p ? (p.todoId ? 'g:' + p.todoId : 't:' + p.templateId) : '');

function selectPlanItemToPlace(payload) {
    const same = planItemKeyOf(mobileSelectedPlanItemToPlace) === planItemKeyOf(payload);
    mobileSelectedPlanItemToPlace = same ? null : payload;
    planScrollToSlot = !same;
    closePlanSheet();
    renderDayPlannerModule();
}
let planScrollToSlot = false;

function renderDayPlannerModule() {
    // an edge of a study window is being dragged: redrawing now would pull it from under your finger
    if (window.CortexStudy && CortexStudy.isStretching && CortexStudy.isStretching()) return;
    const targetDate = ensurePlanBuilderDateValid();
    const dateLbl = document.getElementById('plan-mod-date-label');
    if (!dateLbl) return;

    const isMob = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const targetDateObj = parseLocalDate(targetDate);

    dateLbl.textContent = targetDateObj.toLocaleDateString('en-GB', isMob ? { weekday: 'long', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long' });
    const totalEl = document.getElementById('plan-mod-study-total');
    if (totalEl) totalEl.textContent = window.CortexStudy ? CortexStudy.totalText(CortexStudy.dayStudy(targetDate)) : '';
    renderPlanWeekStrip(targetDate);

    const customBlocks = Array.isArray(ephemeralData[targetDate]) ? ephemeralData[targetDate] : [];

    // Trains and buses, the layers menu and the meals beside the timeline: js/modules/day-side.js
    if (window.CortexDaySide) CortexDaySide.render(targetDate);

    const { flex, todo, totalCommittedMins } = planToPlaceItems(targetDate, customBlocks);
    const selKey = planItemKeyOf(mobileSelectedPlanItemToPlace);
    // the item you picked was placed or is gone: nothing is picked any more
    if (selKey && ![...flex, ...todo].some(it => it.key === selKey && it.open)) mobileSelectedPlanItemToPlace = null;
    const sel = planItemKeyOf(mobileSelectedPlanItemToPlace);
    const draft = Boolean(window.CortexStudyDraft && CortexStudyDraft.isActive('plan'));

    // Computer: the column on the left, only when something waits (or a study window is being drawn)
    const leftCol = document.getElementById('plan-mod-left-col');
    const anyOpen = [...flex, ...todo].some(it => it.open);
    if (leftCol) leftCol.hidden = isMob || (!draft && !anyOpen && !flex.length);

    const rowHtml = (it) => `
        <div class="plan-item ${it.open ? '' : 'is-done'} ${sel === it.key ? 'is-selected' : ''} ${it.loose ? 'is-loose' : ''}" data-plan-item="${escapeHtml(it.key)}" style="--c:${escapeHtml(it.color)}" ${it.open ? 'role="button" tabindex="0"' : ''} title="${it.open ? 'Click, then click a free time on the day (or drag it there)' : ''}">
            <div class="plan-item-main">
                <div class="plan-item-title">${it.cat ? `<span class="u-dim">${escapeHtml(it.cat)}</span> ` : ''}${escapeHtml(it.title)}</div>
                <div class="plan-item-sub">${it.sub}</div>
            </div>
            ${sel === it.key ? '<span class="plan-item-hint">pick a free time</span>' : ''}
        </div>`;
    const bindRows = (root, list) => {
        root.querySelectorAll('[data-plan-item]').forEach(el => {
            const it = list.find(x => x.key === el.dataset.planItem);
            if (!it || !it.open) return;
            el.addEventListener('click', () => selectPlanItemToPlace(it.payload));
            el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPlanItemToPlace(it.payload); } });
            if (!isMob) bindPlanTimelineDragSource(el, it.payload);
        });
    };

    const availCont = document.getElementById('plan-mod-available-blocks');
    if (availCont && !isMob) {
        availCont.innerHTML = flex.length ? flex.map(rowHtml).join('') : '<div class="empty-state u-py-1">No flexible tasks for this day</div>';
        bindRows(availCont, flex);
        const badgeEl = document.getElementById('plan-mod-workload-badge');
        if (badgeEl) badgeEl.textContent = totalCommittedMins ? `${(totalCommittedMins / 60).toFixed(1)}h with no fixed time` : '';
    }
    const inboxCont = document.getElementById('plan-mod-inbox');
    const todoSec = document.getElementById('plan-sec-todo');
    if (todoSec) todoSec.hidden = isMob || !todo.length;
    if (inboxCont && !isMob) {
        inboxCont.innerHTML = todo.map(rowHtml).join('');
        bindRows(inboxCont, todo);
    }

    // Phone: what is left to place in one row above the day (nothing left = no row)
    const tray = document.getElementById('plan-tray');
    if (tray) {
        const open = [...flex, ...todo].filter(it => it.open);
        tray.hidden = !isMob || draft || !open.length;
        if (!tray.hidden) {
            const picked = open.find(it => it.key === sel);
            tray.innerHTML = `
                <div class="plan-tray-head">${picked
                    ? `<span><b>${escapeHtml(picked.title)}</b>: tap a free time on the day</span><button type="button" class="ghost-btn" data-tray-cancel>Cancel</button>`
                    : `<span>To place</span><span class="u-dim">tap one, then a free time</span>`}</div>
                <div class="plan-tray-row">${open.map(it => `
                    <button type="button" class="plan-chip ${sel === it.key ? 'is-selected' : ''}" data-plan-item="${escapeHtml(it.key)}" style="--c:${escapeHtml(it.color)}" aria-pressed="${sel === it.key}">
                        <span class="plan-chip-t">${escapeHtml(it.title)}</span><span class="plan-chip-s">${escapeHtml(it.short)}</span>
                    </button>`).join('')}</div>`;
            tray.querySelectorAll('[data-plan-item]').forEach(el => {
                const it = open.find(x => x.key === el.dataset.planItem);
                if (it) el.addEventListener('click', () => selectPlanItemToPlace(it.payload));
            });
            tray.querySelector('[data-tray-cancel]')?.addEventListener('click', () => selectPlanItemToPlace(mobileSelectedPlanItemToPlace));
        } else {
            tray.innerHTML = '';
        }
    }

    renderDayPlannerTimelineCanvas(targetDate);
    // A study window being drawn on this day: its panel and the window over the timeline (study-draft.js)
    if (window.CortexStudyDraft) CortexStudyDraft.mountPlan();
    refreshPlanSheet();
}

// ============================================================================
// TIMELINE OF THE DAY: blocks, free slots, sheets
// ============================================================================

function ensurePlanTimelineGhostEl() {
    if (!planTimelineGhostEl) {
        planTimelineGhostEl = document.createElement('div');
        planTimelineGhostEl.className = 'custom-drag-ghost';
        document.body.appendChild(planTimelineGhostEl);
    }
    return planTimelineGhostEl;
}

function bindPlanTimelineDragSource(el, payload) {
    el.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        if (['BUTTON', 'INPUT', 'SELECT'].includes(e.target.tagName)) return;
        e.preventDefault();
        e.stopPropagation();

        planTimelineDragState = {
            mode: payload.kind,
            payload: payload,
            startX: e.clientX,
            startY: e.clientY,
            isDragging: false,
            currentSnappedTime: null,
            currentDurationMins: payload.durationMins || 15
        };
    });
}

// A block gets new times: one of yours moves; a fixed task (or an event) changes only on that day
function applyPlanBlockTimes(targetDate, p, startMins, durMins) {
    if (!Array.isArray(ephemeralData[targetDate])) ephemeralData[targetDate] = [];
    const list = ephemeralData[targetDate];
    const s = Math.max(0, Math.min(24 * 60 - 5, startMins));
    const endMins = Math.min(24 * 60, s + Math.max(5, durMins));
    const newStartStr = minutesToTimeStr(s);
    const newEndStr = minutesToTimeStr(endMins);
    let newId = p.blockId;

    if (p.blockKind === 'ephemeral_task') {
        const b = list.find(x => x.id === p.blockId);
        if (!b) return null;
        b.start = newStartStr;
        b.end = newEndStr;
        b.minutes = endMins - s;
        if (window.CortexStudy) CortexStudy.markPinned(b);
    } else if (p.blockKind === 'event') {
        const ev = specificEvents.find(x => x.id === p.blockId);
        if (!ev) return null;
        ev.start = newStartStr;
        ev.end = newEndStr;
    } else if (p.blockKind === 'fixed_task') {
        plannerExceptions[`${p.blockId}_${targetDate}_${p.origStart}`] = true;
        newId = 'eb_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
        list.push({
            id: newId,
            templateId: p.blockId,
            title: p.title,
            category: p.category,
            color: p.color,
            start: newStartStr,
            end: newEndStr,
            minutes: endMins - s,
            blocksUsed: 1
        });
    } else {
        return null;
    }

    saveData();
    renderDayPlannerModule();
    renderTasks();
    if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
    if (typeof renderCalendar === 'function') renderCalendar();
    return { id: newId, kind: p.blockKind === 'fixed_task' ? 'ephemeral_task' : p.blockKind, start: newStartStr, end: newEndStr };
}

let planJustDragged = 0;

// ----------------------------------------------------------------------------
// The sheet: a block (move it 15 minutes at a time, longer, shorter, remove) or an empty hour
// (what can go there). Under the finger on a computer, at the bottom on the phone.
// ----------------------------------------------------------------------------
let planSheetState = null;

function closePlanSheet() {
    planSheetState = null;
    document.getElementById('plan-sheet')?.remove();
}

function planSheetEl(anchor) {
    let el = document.getElementById('plan-sheet');
    if (!el) {
        el = document.createElement('div');
        el.id = 'plan-sheet';
        el.className = 'plan-sheet';
        el.setAttribute('role', 'dialog');
        document.body.appendChild(el);
        el.addEventListener('click', onPlanSheetClick);
    }
    const isMob = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    el.classList.toggle('is-docked', isMob);
    if (!isMob && anchor) {
        const w = 280;
        el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, anchor.x + 12))}px`;
        el.style.top = `${Math.max(8, Math.min(window.innerHeight - 260, anchor.y - 20))}px`;
    } else {
        el.style.left = el.style.top = '';
    }
    return el;
}

function openPlanBlockSheet(date, b, anchor) {
    planSheetState = { type: 'block', date, kind: b.kind, id: b.id, anchor };
    refreshPlanSheet();
}

function openPlanAddSheet(date, mins, anchor) {
    planSheetState = { type: 'add', date, mins, anchor };
    refreshPlanSheet();
}

// The block of the sheet, as it is now (after a move it may have a new id: a fixed task became yours)
function planSheetBlock() {
    const st = planSheetState;
    if (!st || st.type !== 'block') return null;
    const list = Array.isArray(ephemeralData[st.date]) ? ephemeralData[st.date] : [];
    if (st.kind === 'ephemeral_task') {
        const b = list.find(x => x.id === st.id);
        return b ? { kind: st.kind, id: b.id, title: b.title, category: b.category, color: b.color, start: b.start, end: b.end, windowId: b.studyWindowId || '', isTransport: b.isTransport, phase: b.phase } : null;
    }
    if (st.kind === 'event') {
        const ev = specificEvents.find(x => x.id === st.id);
        return ev ? { kind: 'event', id: ev.id, title: ev.title, category: 'Event', color: ev.color, start: ev.start, end: ev.end } : null;
    }
    if (st.kind === 'fixed_task') {
        const t = templates.find(x => x.id === st.id);
        return t && st.start ? { kind: 'fixed_task', id: t.id, title: taskTitleOn(t, st.date), category: t.category, color: t.color, start: st.start, end: st.end } : null;
    }
    return null;
}

function refreshPlanSheet() {
    const st = planSheetState;
    if (!st) return;
    if (st.date !== (typeof planBuilderDateStr !== 'undefined' ? planBuilderDateStr : st.date)) { closePlanSheet(); return; }
    const fmtH = (m) => (window.CortexStudy ? CortexStudy.fmtDur(m) : `${m}m`);
    if (st.type === 'block') {
        const b = planSheetBlock();
        if (!b) { closePlanSheet(); return; }
        const s = timeToMinutes(b.start), e = timeToMinutes(b.end);
        const el = planSheetEl(st.anchor);
        el.style.setProperty('--c', b.color || 'var(--text-main)');
        el.innerHTML = `
            <div class="plan-sheet-head">
                <div class="plan-sheet-title">${b.isTransport ? cxIcon('train', 14) + ' ' : ''}${escapeHtml(b.title)}</div>
                <button type="button" class="hdr-icon" data-ps="close" aria-label="Close">${cxIcon('close', 16)}</button>
            </div>
            <div class="plan-sheet-time"><b>${escapeHtml(b.start)}–${escapeHtml(b.end)}</b> <span class="u-dim">· ${fmtH(e - s)}${b.category ? ` · ${escapeHtml(b.category)}` : ''}</span></div>
            ${b.isTransport ? '' : `
            <div class="plan-sheet-grid">
                <span class="u-dim">Move</span>
                <button type="button" class="btn btn-sm" data-ps="move" data-d="-15">−15m</button>
                <button type="button" class="btn btn-sm" data-ps="move" data-d="15">+15m</button>
                <span class="u-dim">Length</span>
                <button type="button" class="btn btn-sm" data-ps="len" data-d="-15" ${e - s <= 15 ? 'disabled' : ''}>Shorter</button>
                <button type="button" class="btn btn-sm" data-ps="len" data-d="15">Longer</button>
            </div>`}
            <div class="plan-sheet-foot">
                ${b.windowId && window.CortexStudy ? `<button type="button" class="btn btn-sm" data-ps="window">Study window</button>` : '<span></span>'}
                <button type="button" class="btn btn-sm plan-sheet-del" data-ps="remove">${b.isTransport ? 'Not taking it' : 'Remove'}</button>
            </div>`;
        return;
    }
    // an empty hour
    const m = st.mins;
    const gap = planFreeSlots(st.date, 5).find(g => m >= g.s && m < g.e);
    const room = gap ? gap.e - m : 60;
    const { flex, todo } = planToPlaceItems(st.date, Array.isArray(ephemeralData[st.date]) ? ephemeralData[st.date] : []);
    const open = [...flex, ...todo].filter(it => it.open);
    st.items = open;
    st.room = room;
    const el = planSheetEl(st.anchor);
    el.style.removeProperty('--c');
    el.innerHTML = `
        <div class="plan-sheet-head">
            <div class="plan-sheet-title">${minutesToTimeStr(m)}${gap ? ` <span class="u-dim">· free until ${minutesToTimeStr(gap.e)}</span>` : ''}</div>
            <button type="button" class="hdr-icon" data-ps="close" aria-label="Close">${cxIcon('close', 16)}</button>
        </div>
        ${window.CortexStudy ? `<button type="button" class="btn btn-primary btn-sm plan-sheet-study" data-ps="study">${cxIcon('study', 14)} Study window from ${minutesToTimeStr(m)}</button>` : ''}
        ${open.length ? `<div class="plan-sheet-label u-dim">Put here</div>
        <div class="plan-sheet-items">${open.map((it, i) => `<button type="button" class="plan-chip" data-ps="place" data-i="${i}" style="--c:${escapeHtml(it.color)}"><span class="plan-chip-t">${escapeHtml(it.title)}</span><span class="plan-chip-s">${escapeHtml(it.short)}</span></button>`).join('')}</div>` : ''}`;
}

function onPlanSheetClick(e) {
    const btn = e.target.closest('[data-ps]');
    const st = planSheetState;
    if (!btn || !st) return;
    const act = btn.dataset.ps;
    if (act === 'close') { closePlanSheet(); return; }
    if (st.type === 'add') {
        if (act === 'study') {
            const start = minutesToTimeStr(st.mins);
            const end = minutesToTimeStr(Math.min(CORTEX_DAY.end * 60, st.mins + Math.max(30, Math.min(120, st.room || 120))));
            closePlanSheet();
            CortexStudy.openEditor(st.date, { host: 'plan', start, end });
            return;
        }
        if (act === 'place') {
            const it = (st.items || [])[parseInt(btn.dataset.i, 10)];
            closePlanSheet();
            if (it) { mobileSelectedPlanItemToPlace = null; placeItemOnDayTimeline(it.payload, st.date, minutesToTimeStr(st.mins), st.room); }
        }
        return;
    }
    const b = planSheetBlock();
    if (!b) { closePlanSheet(); return; }
    const s = timeToMinutes(b.start), len = timeToMinutes(b.end) - s;
    const p = { blockKind: b.kind, blockId: b.id, origStart: b.start, title: b.title, category: b.category, color: b.color };
    const d = parseInt(btn.dataset.d, 10) || 0;
    if (act === 'move' || act === 'len') {
        const r = act === 'move' ? applyPlanBlockTimes(st.date, p, s + d, len) : applyPlanBlockTimes(st.date, p, s, Math.max(15, len + d));
        if (r) { st.kind = r.kind; st.id = r.id; refreshPlanSheet(); }
        return;
    }
    if (act === 'window') { closePlanSheet(); CortexStudy.openEditor(st.date, { id: b.windowId, host: 'plan' }); return; }
    if (act === 'remove') {
        closePlanSheet();
        if (b.kind === 'ephemeral_task') removeTomorrowTimelineBlock(st.date, b.id);
        else if (b.kind === 'fixed_task') {
            plannerExceptions[`${b.id}_${st.date}_${b.start}`] = true;
            saveData();
            renderWeeklyPlanner();
            renderDayPlannerModule();
            renderTasks();
            renderTracker();
            planUndoToast(`${b.title} is off this day`);
        } else if (b.kind === 'event') deleteEvent(b.id);
    }
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && planSheetState) closePlanSheet(); });
document.addEventListener('pointerdown', (e) => {
    if (!planSheetState) return;
    if (e.target.closest('#plan-sheet, #plan-mod-day-canvas, #plan-tray, #action-toast')) return;
    closePlanSheet();
}, true);

function renderDayPlannerTimelineCanvas(targetDate) {
    const labelsCol = document.getElementById('plan-mod-time-labels');
    const canvasCol = document.getElementById('plan-mod-day-canvas');
    if (!labelsCol || !canvasCol) return;

    const isMob = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;

    const startHour = CORTEX_DAY.start; // Settings → Appearance → Day hours
    const totalHeight = (CORTEX_DAY.end - startHour) * tmwTimelineZoom;
    const minAtY = (clientY, step = 15) => {
        const rect = canvasCol.getBoundingClientRect();
        const relY = Math.max(0, Math.min(totalHeight, clientY - rect.top));
        const rawMins = Math.round(((relY / tmwTimelineZoom) + startHour) * 60);
        return Math.max(Math.round(startHour * 60), Math.min(CORTEX_DAY.end * 60 - step, Math.floor(rawMins / step) * step));
    };

    const phaseCol = document.getElementById('plan-mod-phase-labels');
    if (typeof renderPhaseLabelsColumn === 'function') {
        renderPhaseLabelsColumn(phaseCol, tmwTimelineZoom);
    }

    labelsCol.innerHTML = '';
    labelsCol.style.height = `${totalHeight}px`;

    const lbl630 = document.createElement('div');
    lbl630.className = 'time-label';
    lbl630.style.top = '0px';
    lbl630.textContent = minutesToTimeStr(startHour * 60);
    labelsCol.appendChild(lbl630);

    for (let h = Math.floor(startHour) + 1; h < CORTEX_DAY.end; h++) {
        const tl = document.createElement('div');
        tl.className = 'time-label';
        tl.style.top = `${(h - startHour) * tmwTimelineZoom}px`;
        tl.textContent = `${String(h).padStart(2, '0')}:00`;
        labelsCol.appendChild(tl);
    }

    canvasCol.innerHTML = '';
    canvasCol.style.height = `${totalHeight}px`;
    canvasCol.classList.toggle('is-placing', Boolean(mobileSelectedPlanItemToPlace));

    // A tap on the day: with something picked it goes there; on an empty hour, what can go there
    canvasCol.onclick = (e) => {
        if (e.target.closest('button, .block-absolute, .study-band, .study-grip, .sd-overlay, .plan-slot')) return;
        if (Date.now() - planJustDragged < 350) return;
        if (window.CortexStudyDraft && CortexStudyDraft.isActive('plan')) return;
        const mins = minAtY(e.clientY);
        if (mobileSelectedPlanItemToPlace) {
            const toPlace = mobileSelectedPlanItemToPlace;
            mobileSelectedPlanItemToPlace = null;
            const gap = planFreeSlots(targetDate, 5).find(g => mins >= g.s && mins < g.e);
            placeItemOnDayTimeline(toPlace, targetDate, minutesToTimeStr(mins), gap ? gap.e - mins : null);
            return;
        }
        openPlanAddSheet(targetDate, mins, { x: e.clientX, y: e.clientY });
    };

    if (typeof appendDayPhaseBandsToColumn === 'function') {
        appendDayPhaseBandsToColumn(canvasCol, tmwTimelineZoom, true);
    }

    for (let half = Math.ceil(startHour * 2); half <= CORTEX_DAY.end * 2; half++) {
        const hDec = half / 2;
        const line = document.createElement('div');
        line.className = 'grid-line-abs';
        line.style.top = `${(hDec - startHour) * tmwTimelineZoom}px`;
        if (half % 2 !== 0) line.style.opacity = '0.35';
        canvasCol.appendChild(line);
    }

    // Study windows: the band behind the sessions (js/modules/study.js). Meals and trains have their own columns (day-side.js)
    if (window.CortexStudy) CortexStudy.decorateDayCanvas(canvasCol, targetDate, tmwTimelineZoom, startHour);

    const dropIndicator = document.createElement('div');
    dropIndicator.id = 'plan-mod-drop-indicator';
    dropIndicator.className = 'plan-drop';
    const dropBadge = document.createElement('span');
    dropBadge.id = 'plan-mod-drop-badge';
    dropIndicator.appendChild(dropBadge);
    canvasCol.appendChild(dropIndicator);

    const dayIdx = parseLocalDate(targetDate).getDay();
    const customBlocks = Array.isArray(ephemeralData[targetDate]) ? ephemeralData[targetDate] : [];

    // 1. Other timetables you chose to see (gym hours, office hours…): a light hatch behind the day.
    //    A tap puts that time on your day. Trains are in their own column, study places never here.
    (referenceLayers || []).forEach(ref => {
        if (!ref || !Array.isArray(ref.timeWindows) || ghostKindOf(ref) !== 'other' || !isPlanLayerShown(ref)) return;
        ref.timeWindows.forEach(tw => {
            if (!tw.days || !tw.days.includes(dayIdx)) return;
            if (customBlocks.some(b => b.isTransport && b.refId === ref.id && b.start === tw.start && b.end === tw.end)) return;
            const top = timeToPx(tw.start, tmwTimelineZoom);
            const height = Math.max(timeToPx(tw.end, tmwTimelineZoom) - top, 12);
            const block = document.createElement('div');
            block.className = 'block-absolute block-ref kind-other plan-ref';
            block.style.cssText = `top:${top}px; height:${height}px; --ref-color:${ref.color || '#777777'};`;
            block.title = `${ref.title} ${tw.start}–${tw.end}: tap to put it on your day`;
            if (height >= 18) block.innerHTML = `<span class="ref-label">${escapeHtml(ref.title)} <span class="u-dim">${tw.start}–${tw.end}</span></span>`;
            block.onclick = (e) => {
                e.stopPropagation();
                if (mobileSelectedPlanItemToPlace) return;
                toggleConfirmTransportSlot(targetDate, ref.id, ref.title, ref.color, tw.start, tw.end);
            };
            canvasCol.appendChild(block);
        });
    });

    // 2. The blocks of the day
    const timelineBlocks = [];

    templates.forEach(t => {
        if (t && isTaskActiveOnDate(t, targetDate) && t.timeWindows && t.timeWindows.length > 0) {
            t.timeWindows.forEach(tw => {
                if (tw.days && tw.days.includes(dayIdx)) {
                    if (plannerExceptions[`${t.id}_${targetDate}_${tw.start}`]) return;
                    const top = timeToPx(tw.start, tmwTimelineZoom);
                    const height = Math.max(timeToPx(tw.end, tmwTimelineZoom) - top, 10);
                    timelineBlocks.push({
                        kind: 'fixed_task', id: t.id, title: taskTitleOn(t, targetDate), category: t.category,
                        color: t.color || '#ffffff', start: tw.start, end: tw.end,
                        minutes: timeToMinutes(tw.end) - timeToMinutes(tw.start),
                        top, height, bottom: top + height
                    });
                }
            });
        }
    });

    (routinesData || []).forEach(r => {
        if (r && r.type === 'timed' && isRoutineActiveOnDate(r, targetDate) && Array.isArray(r.timeWindows)) {
            r.timeWindows.forEach(tw => {
                if (tw.days && tw.days.includes(dayIdx)) {
                    const top = timeToPx(tw.start, tmwTimelineZoom);
                    const height = Math.max(timeToPx(tw.end, tmwTimelineZoom) - top, 10);
                    timelineBlocks.push({
                        kind: 'routine', id: r.id, title: r.title, category: 'Routine',
                        color: r.color || '#b08d43', start: tw.start, end: tw.end,
                        minutes: timeToMinutes(tw.end) - timeToMinutes(tw.start),
                        top, height, bottom: top + height
                    });
                }
            });
        }
    });

    customBlocks.forEach(cb => {
        const top = timeToPx(cb.start, tmwTimelineZoom);
        const height = Math.max(timeToPx(cb.end, tmwTimelineZoom) - top, 10);
        timelineBlocks.push({
            kind: 'ephemeral_task',
            id: cb.id,
            templateId: cb.templateId,
            windowId: cb.studyWindowId || '',
            isTransport: cb.isTransport,
            title: cb.title,
            category: cb.category || 'Planned',
            phase: cb.phase && window.CortexStudy ? CortexStudy.phaseLabel(cb.phase) : '',
            color: cb.color || '#ffffff',
            start: cb.start,
            end: cb.end,
            minutes: cb.minutes || (timeToMinutes(cb.end) - timeToMinutes(cb.start)),
            top, height, bottom: top + height
        });
    });

    specificEvents.forEach(e => {
        if (e && e.date === targetDate && e.start && e.end) {
            const top = timeToPx(e.start, tmwTimelineZoom);
            const height = Math.max(timeToPx(e.end, tmwTimelineZoom) - top, 10);
            timelineBlocks.push({
                kind: 'event', id: e.id, title: e.title, category: 'Event',
                color: e.color || '#b84b4b', start: e.start, end: e.end,
                minutes: timeToMinutes(e.end) - timeToMinutes(e.start),
                top, height, bottom: top + height
            });
        }
    });

    computeOverlapColumns(timelineBlocks);

    timelineBlocks.forEach(b => {
        const block = document.createElement('div');
        block.className = `block-absolute ${b.kind === 'event' ? 'block-event' : 'block-task'} ${b.isTransport ? 'is-trip' : ''}`;
        if (b.windowId) { block.dataset.win = b.windowId; block.dataset.block = b.id; }
        const widthPct = 100 / (b.totalCols || 1);
        const leftPct = (b.colIndex || 0) * widthPct;
        const isSmall = b.height < 18;
        const isDraggableKind = (b.kind === 'ephemeral_task' && !b.isTransport) || b.kind === 'fixed_task' || b.kind === 'event';

        block.style.cssText = `
            top: ${b.top}px;
            height: ${b.height}px;
            left: calc(${leftPct}% + 2px);
            width: calc(${widthPct}% - 4px);
            --c: ${b.color};
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: ${isSmall ? '0 6px' : '3px 8px'};
            font-size: ${isSmall ? '0.62rem' : 'var(--font-xs)'};
            cursor: ${isDraggableKind ? 'grab' : 'pointer'};
            z-index: 10;
        `;

        const infoSpan = document.createElement('span');
        infoSpan.style.cssText = 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap; pointer-events:none;';
        infoSpan.innerHTML = `${b.isTransport ? cxIcon('train', 12) + ' ' : ''}<b>${escapeHtml(b.title)}</b>&ensp;<span class="u-dim">${b.start}–${b.end}${b.phase ? ` · ${escapeHtml(b.phase)}` : ''}</span>`;
        block.appendChild(infoSpan);

        const removeBlockAction = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            if (b.kind === 'ephemeral_task') {
                removeTomorrowTimelineBlock(targetDate, b.id);
            } else if (b.kind === 'fixed_task') {
                plannerExceptions[`${b.id}_${targetDate}_${b.start}`] = true;
                saveData();
                renderWeeklyPlanner();
                renderDayPlannerModule();
                renderTasks();
                renderTracker();
            } else if (b.kind === 'event') {
                deleteEvent(b.id);
            }
        };

        if (b.kind !== 'routine') {
            block.oncontextmenu = removeBlockAction;
            // a tap (not the end of a drag): the sheet of the block
            block.addEventListener('click', (e) => {
                if (e.target.closest('button, .plan-block-resize-handle')) return;
                if (Date.now() - planJustDragged < 350) return;
                e.stopPropagation();
                openPlanBlockSheet(targetDate, b, { x: e.clientX, y: e.clientY });
            });
        }

        if (isDraggableKind || b.isTransport) {
            const delBtn = document.createElement('button');
            delBtn.className = 'icon-btn delete';
            delBtn.style.cssText = 'font-size:var(--font-2xs); z-index:15;';
            delBtn.textContent = '×';
            delBtn.title = b.isTransport ? 'Not taking it' : 'Remove from this day';
            delBtn.onclick = removeBlockAction;
            block.appendChild(delBtn);
        }

        if (isDraggableKind) {
            bindPlanTimelineDragSource(block, {
                kind: 'move_block',
                blockKind: b.kind,
                blockId: b.id,
                origStart: b.start,
                title: b.title,
                category: b.category,
                color: b.color,
                durationMins: b.minutes
            });

            const resizeHandle = document.createElement('div');
            resizeHandle.className = 'plan-block-resize-handle';
            resizeHandle.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                planTimelineDragState = {
                    mode: 'resize_block',
                    payload: {
                        blockKind: b.kind,
                        blockId: b.id,
                        origStart: b.start,
                        title: b.title,
                        category: b.category,
                        color: b.color,
                        startTimeStr: b.start,
                        startMins: timeToMinutes(b.start),
                        durationMins: b.minutes
                    },
                    startX: e.clientX,
                    startY: e.clientY,
                    isDragging: false,          // a tap on the edge is a tap: it opens the sheet
                    currentSnappedTime: b.start,
                    currentDurationMins: b.minutes
                };
                document.body.style.cursor = 'ns-resize';
            });
            block.appendChild(resizeHandle);
        }

        canvasCol.appendChild(block);
    });

    // 3. Something picked to place: the free slots of the day, one tap each
    if (mobileSelectedPlanItemToPlace) {
        const p = mobileSelectedPlanItemToPlace;
        const fmtH = (m) => (window.CortexStudy ? CortexStudy.fmtDur(m) : `${m}m`);
        const slots = planFreeSlots(targetDate, 15);
        const dur = p.durationMins || 15;
        // where in the slot it goes: where you point (15 minutes at a time), as far as it fits
        const startIn = (g, clientY) => {
            const takes = Math.min(dur, g.e - g.s);
            const at = clientY === null ? g.s : minAtY(clientY);
            return { s: Math.max(g.s, Math.min(at, g.e - takes)), takes };
        };
        const indicator = dropIndicator;
        slots.forEach(g => {
            const top = ((g.s / 60) - startHour) * tmwTimelineZoom;
            const h = ((g.e - g.s) / 60) * tmwTimelineZoom;
            const short = g.e - g.s < dur;
            const slot = document.createElement('button');
            slot.type = 'button';
            slot.className = 'plan-slot';
            slot.style.cssText = `top:${top + 1}px; height:${Math.max(16, h - 2)}px;`;
            slot.innerHTML = `<span>${cxIcon('add', 14)} ${minutesToTimeStr(g.s)}–${minutesToTimeStr(g.e)} free${short ? ` <span class="u-dim">· ${fmtH(g.e - g.s)} fit</span>` : ''}</span>`;
            slot.setAttribute('aria-label', `Put ${p.title} at ${minutesToTimeStr(g.s)}`);
            // a computer shows where it would go
            slot.addEventListener('mousemove', (e) => {
                const at = startIn(g, e.clientY);
                indicator.style.display = 'block';
                indicator.style.top = `${((at.s / 60) - startHour) * tmwTimelineZoom}px`;
                indicator.style.height = `${Math.max(10, (at.takes / 60) * tmwTimelineZoom)}px`;
                indicator.firstChild.textContent = `${minutesToTimeStr(at.s)}–${minutesToTimeStr(at.s + at.takes)}`;
            });
            slot.addEventListener('mouseleave', () => { indicator.style.display = 'none'; });
            slot.onclick = (e) => {
                e.stopPropagation();
                const at = startIn(g, e.detail === 0 ? null : e.clientY);   // keyboard: the start of the slot
                mobileSelectedPlanItemToPlace = null;
                placeItemOnDayTimeline(p, targetDate, minutesToTimeStr(at.s), g.e - at.s);
            };
            canvasCol.appendChild(slot);
        });
        if (!slots.length) {
            const none = document.createElement('div');
            none.className = 'plan-slot-none';
            none.textContent = 'No free time left on this day: tap an hour to put it there anyway.';
            canvasCol.appendChild(none);
        }
        // bring the first free slot into view (once, when you pick)
        if (planScrollToSlot && slots.length) {
            planScrollToSlot = false;
            const scroller = document.getElementById('plan-mod-timeline-scroll');
            const y = ((slots[0].s / 60) - startHour) * tmwTimelineZoom;
            if (scroller) requestAnimationFrame(() => scroller.scrollTo({ top: Math.max(0, y - 40), behavior: 'smooth' }));
        }
    }

    if (typeof drawCurrentTimeLine === 'function') {
        drawCurrentTimeLine();
    }
}

window.addEventListener('mousemove', (e) => {
    if (!planTimelineDragState) return;

    const dist = Math.hypot(e.clientX - planTimelineDragState.startX, e.clientY - planTimelineDragState.startY);
    if (!planTimelineDragState.isDragging && dist > 6) {
        planTimelineDragState.isDragging = true;
        if (planTimelineDragState.mode !== 'resize_block') {
            const ghost = ensurePlanTimelineGhostEl();
            ghost.textContent = planTimelineDragState.payload.title;
            ghost.style.display = 'block';
            document.body.style.cursor = 'grabbing';
        }
    }

    if (!planTimelineDragState.isDragging) return;

    if (planTimelineDragState.mode !== 'resize_block' && planTimelineGhostEl) {
        planTimelineGhostEl.style.left = `${e.clientX + 12}px`;
        planTimelineGhostEl.style.top = `${e.clientY + 12}px`;
    }

    const canvasCol = document.getElementById('plan-mod-day-canvas');
    const indicator = document.getElementById('plan-mod-drop-indicator');
    const badge = document.getElementById('plan-mod-drop-badge');
    if (!canvasCol || !indicator || !badge) return;

    const rect = canvasCol.getBoundingClientRect();
    const startHour = CORTEX_DAY.start;
    const totalHeight = (CORTEX_DAY.end - startHour) * tmwTimelineZoom;

    if (planTimelineDragState.mode === 'resize_block') {
        const relY = Math.max(0, Math.min(totalHeight, e.clientY - rect.top));
        const hoverMins = Math.round((((relY / tmwTimelineZoom) + startHour) * 60) / 5) * 5;
        const startMins = planTimelineDragState.payload.startMins;
        const newDur = Math.max(5, Math.min(24 * 60 - startMins, hoverMins - startMins));

        planTimelineDragState.currentDurationMins = newDur;
        const endStr = minutesToTimeStr(startMins + newDur);
        const topPx = timeToPx(planTimelineDragState.payload.startTimeStr, tmwTimelineZoom);
        const heightPx = Math.max(8, (newDur / 60) * tmwTimelineZoom);

        indicator.style.display = 'block';
        indicator.style.top = `${topPx}px`;
        indicator.style.height = `${heightPx}px`;
        badge.textContent = `${planTimelineDragState.payload.startTimeStr}–${endStr} (${newDur}m)`;
        return;
    }

    if (e.clientX >= rect.left - 30 && e.clientX <= rect.right + 30 && e.clientY >= rect.top && e.clientY <= rect.bottom) {
        const relY = Math.max(0, Math.min(totalHeight, e.clientY - rect.top));
        const rawMins = Math.round(((relY / tmwTimelineZoom) + startHour) * 60);
        const snappedMins = Math.max(Math.round(startHour * 60), Math.min(CORTEX_DAY.end * 60 - 5, Math.round(rawMins / 5) * 5));
        const snappedTimeStr = minutesToTimeStr(snappedMins);
        const dur = planTimelineDragState.currentDurationMins || 15;
        const endStr = minutesToTimeStr(Math.min(24 * 60, snappedMins + dur));

        planTimelineDragState.currentSnappedTime = snappedTimeStr;

        const topPx = timeToPx(snappedTimeStr, tmwTimelineZoom);
        const heightPx = Math.max(10, (dur / 60) * tmwTimelineZoom);

        indicator.style.display = 'block';
        indicator.style.top = `${topPx}px`;
        indicator.style.height = `${heightPx}px`;
        badge.textContent = `Drop at ${snappedTimeStr}–${endStr} (${dur}m)`;
    } else {
        planTimelineDragState.currentSnappedTime = null;
        indicator.style.display = 'none';
    }
});

window.addEventListener('mouseup', () => {
    if (!planTimelineDragState) return;

    const state = planTimelineDragState;
    planTimelineDragState = null;

    if (planTimelineGhostEl) planTimelineGhostEl.style.display = 'none';
    const indicator = document.getElementById('plan-mod-drop-indicator');
    if (indicator) indicator.style.display = 'none';
    document.body.style.cursor = '';

    if (!state.isDragging) return;
    planJustDragged = Date.now();

    const targetDate = ensurePlanBuilderDateValid();

    if (state.mode === 'resize_block' && state.currentDurationMins >= 5) {
        const p = state.payload;
        applyPlanBlockTimes(targetDate, p, timeToMinutes(p.startTimeStr), state.currentDurationMins);
        return;
    }

    if (state.mode === 'move_block' && state.currentSnappedTime) {
        const p = state.payload;
        applyPlanBlockTimes(targetDate, p, timeToMinutes(state.currentSnappedTime), p.durationMins || 15);
        return;
    }

    if (state.mode === 'new_item' && state.currentSnappedTime) {
        placeItemOnDayTimeline(state.payload, targetDate, state.currentSnappedTime);
    }
});

renderTracker();