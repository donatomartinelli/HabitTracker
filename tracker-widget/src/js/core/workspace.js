// --- js/core/workspace.js ---
// Tiling Window Manager: Universal MACRO_SUBMODULES_MAP for ALL Modules, 60fps rAF Resizer, Floating Dock Menus & Tactical HUD Pod

const dashboardModules = {
    // 1. CALENDAR & SUB-MODULES
    'calendar': {
        name: 'Calendar',
        id: 'module-calendar',
        minW: () => 220,
        minH: () => 170,
        render: () => { if (typeof renderCalendar === 'function') renderCalendar(); }
    },
    'cal_grid': {
        name: 'Calendar: Month',
        id: 'module-cal-grid',
        minW: () => 220,
        minH: () => 170,
        render: () => {
            if (typeof renderCalendarAtomGrid === 'function') renderCalendarAtomGrid();
            else if (typeof renderCalendar === 'function') renderCalendar();
        }
    },
    'cal_agenda': {
        name: 'Calendar: Events of the day',
        id: 'module-cal-agenda',
        minW: () => 200,
        minH: () => 120,
        render: () => {
            if (typeof renderCalendarAtomAgenda === 'function') renderCalendarAtomAgenda();
            else if (typeof renderCalendarDaySummary === 'function') renderCalendarDaySummary();
        }
    },

    // 2. TASKS
    'tasks': {
        name: 'Tasks',
        id: 'module-tasks',
        minW: () => Math.max(155, Math.floor(window.innerWidth * 0.125)),
        minH: () => 145,
        render: () => { if (typeof renderTasks === 'function') renderTasks(); }
    },

    // 3. NOTES: the notes, the questions to them, the graph (and a blank sheet, for Today)
    'notes': {
        name: 'Notes',
        id: 'module-notes',
        minW: () => Math.max(170, Math.floor(window.innerWidth * 0.14)),
        minH: () => 145,
        render: () => { if (typeof renderNoteCategories === 'function') renderNoteCategories(); }
    },
    'notes_write': {
        name: 'Notes: Quick note',
        id: 'module-notes-write',
        minW: () => 210,
        minH: () => 145,
        render: () => { if (typeof renderNotesAtomWrite === 'function') renderNotesAtomWrite(); }
    },
    'notes_browse': {
        name: 'Notes: Notes',
        id: 'module-notes-browse',
        minW: () => 240,
        minH: () => 150,
        render: () => { if (typeof renderNotesAtomBrowse === 'function') renderNotesAtomBrowse(); }
    },
    'notes_ask': {
        name: 'Notes: Ask',
        id: 'module-notes-ask',
        minW: () => 240,
        minH: () => 180,
        render: () => { if (typeof renderNotesAtomAsk === 'function') renderNotesAtomAsk(); }
    },
    'notes_graph': {
        name: 'Notes: Graph',
        id: 'module-notes-graph',
        minW: () => 260,
        minH: () => 180,
        render: () => { if (typeof renderNotesAtomGraph === 'function') renderNotesAtomGraph(); }
    },

    // 4. WEEKLY PLANNER
    'planner': {
        name: 'Week planner',
        id: 'module-planner',
        minW: () => Math.max(420, Math.floor(window.innerWidth * 0.35)),
        minH: () => 210,
        render: () => { if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner(); }
    },

    // 5. DAY PLANNER
    'plan': {
        name: 'Day plan',
        id: 'module-plan',
        minW: () => 360,
        minH: () => 210,
        render: () => { if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule(); }
    },

    // 6. DIET & SUB-MODULES
    'diet': {
        name: 'Diet',
        id: 'module-diet',
        minW: () => 240,
        minH: () => 170,
        render: () => { if (typeof renderDiet === 'function') renderDiet(); }
    },
    'diet_today': {
        name: 'Diet: Today',
        id: 'module-diet-today',
        minW: () => 230,
        minH: () => 160,
        render: () => {
            if (typeof renderDietAtomToday === 'function') renderDietAtomToday();
            else if (typeof renderDiet === 'function') renderDiet();
        }
    },
    'diet_week': {
        name: 'Diet: Week',
        id: 'module-diet-week',
        minW: () => 320,
        minH: () => 180,
        render: () => {
            if (typeof renderDietAtomWeek === 'function') renderDietAtomWeek();
            else if (typeof renderDiet === 'function') renderDiet();
        }
    },

    // 7. GYM & SUB-MODULES
    'gym': {
        name: 'Gym',
        id: 'module-gym',
        minW: () => 235,
        minH: () => 170,
        render: () => { if (typeof renderGymDashboard === 'function') renderGymDashboard(); }
    },
    'gym_today': {
        name: 'Gym: Workout',
        id: 'module-gym-today',
        minW: () => 235,
        minH: () => 170,
        render: () => {
            if (typeof renderGymAtomToday === 'function') renderGymAtomToday();
            else if (typeof renderGymDashboard === 'function') renderGymDashboard();
        }
    },
    'gym_split': {
        name: 'Gym: The split',
        id: 'module-gym-split',
        minW: () => 280,
        minH: () => 180,
        render: () => {
            if (typeof renderGymAtomSplit === 'function') renderGymAtomSplit();
            else if (typeof renderGymDashboard === 'function') renderGymDashboard();
        }
    },

    // 8. MONEY & 7 SUB-MODULES
    'money': {
        name: 'Money',
        id: 'module-money',
        minW: () => 250,
        minH: () => 170,
        render: () => { if (typeof renderMoneyAllActivePanes === 'function') renderMoneyAllActivePanes(); }
    },
    'm_summary': {
        name: 'Money: Summary',
        id: 'module-m-summary',
        minW: () => 220,
        minH: () => 105,
        render: () => { if (typeof renderMoneyAtomSummary === 'function') renderMoneyAtomSummary(); }
    },
    'm_vaults': {
        name: 'Money: Piggy banks',
        id: 'module-m-vaults',
        minW: () => 220,
        minH: () => 130,
        render: () => { if (typeof renderMoneyAtomVaults === 'function') renderMoneyAtomVaults(); }
    },
    'm_chart': {
        name: 'Money: Balance',
        id: 'module-m-chart',
        minW: () => 220,
        minH: () => 125,
        render: () => { if (typeof renderMoneyAtomChart === 'function') renderMoneyAtomChart(); }
    },
    'm_tx': {
        name: 'Money: Transactions',
        id: 'module-m-tx',
        minW: () => 240,
        minH: () => 150,
        render: () => { if (typeof renderMoneyAtomTransactions === 'function') renderMoneyAtomTransactions(); }
    },
    'm_bills': {
        name: 'Money: Subscriptions',
        id: 'module-m-bills',
        minW: () => 200,
        minH: () => 130,
        render: () => { if (typeof renderMoneyAtomBills === 'function') renderMoneyAtomBills(); }
    },
    'm_analytics': {
        name: 'Money: Spending',
        id: 'module-m-analytics',
        minW: () => 260,
        minH: () => 170,
        render: () => { if (typeof renderMoneyAtomAnalytics === 'function') renderMoneyAtomAnalytics(); }
    },
    'm_incubator': {
        name: 'Money: Wishlist',
        id: 'module-m-incubator',
        minW: () => 250,
        minH: () => 160,
        render: () => { if (typeof renderMoneyAtomIncubator === 'function') renderMoneyAtomIncubator(); }
    },

    // 10. UNIVERSITY & SUB-MODULES
    'uni': {
        name: 'University',
        id: 'module-uni',
        minW: () => 280,
        minH: () => 190,
        render: () => { if (typeof renderUniDashboard === 'function') renderUniDashboard(); }
    },
    'uni_roadmap': {
        name: 'Uni: Courses',
        id: 'module-uni-roadmap',
        minW: () => 260,
        minH: () => 170,
        render: () => {
            if (typeof renderUniAtomRoadmap === 'function') renderUniAtomRoadmap();
            else if (typeof renderUniDashboard === 'function') renderUniDashboard();
        }
    },
    'uni_lectures': {
        name: 'Uni: Lectures',
        id: 'module-uni-lectures',
        minW: () => 250,
        minH: () => 160,
        render: () => {
            if (typeof renderUniAtomLectures === 'function') renderUniAtomLectures();
            else if (typeof renderUniDashboard === 'function') renderUniDashboard();
        }
    },
    'uni_appeals': {
        name: 'Uni: Dates',
        id: 'module-uni-appeals',
        minW: () => 250,
        minH: () => 160,
        render: () => {
            if (typeof renderUniAtomAppeals === 'function') renderUniAtomAppeals();
            else if (typeof renderUniDashboard === 'function') renderUniDashboard();
        }
    },
    'uni_libretto': {
        name: 'Uni: Grades',
        id: 'module-uni-libretto',
        minW: () => 250,
        minH: () => 160,
        render: () => {
            if (typeof renderUniAtomLibretto === 'function') renderUniAtomLibretto();
            else if (typeof renderUniDashboard === 'function') renderUniDashboard();
        }
    },
    // 12. READING (js/modules/reading.js)
    'reading': {
        name: 'Reading',
        id: 'module-reading',
        minW: () => 260,
        minH: () => 200,
        render: () => { if (typeof renderReadingModule === 'function') renderReadingModule(); }
    },
    // 14. ANKI (js/modules/anki.js)
    'anki': {
        name: 'Anki',
        id: 'module-anki',
        minW: () => 300,
        minH: () => 220,
        render: () => { if (typeof renderAnkiModule === 'function') renderAnkiModule(); }
    },
    // 13. AI (js/ai/assistant.js)
    'ai': {
        name: 'AI',
        id: 'module-ai',
        minW: () => 300,
        minH: () => 260,
        render: () => { if (typeof renderAiModule === 'function') renderAiModule(); }
    },
};

const PRIMARY_MODULE_KEYS = ['calendar', 'tasks', 'notes', 'planner', 'plan', 'diet', 'gym', 'money', 'uni', 'reading', 'anki', 'ai'];
const ALL_MODULE_KEYS = Object.keys(dashboardModules);

const MACRO_SUBMODULES_MAP = {
    'calendar': ['cal_grid', 'cal_agenda'],
    'tasks':    ['tasks'],
    'notes':    ['notes_browse', 'notes_ask', 'notes_graph', 'notes_write'],
    'planner':  ['planner'],
    'plan':     ['plan'],
    'diet':     ['diet_today', 'diet_week'],
    'gym':      ['gym_today', 'gym_split'],
    'money':    ['m_summary', 'm_tx', 'm_analytics', 'm_vaults', 'm_chart', 'm_bills', 'm_incubator'],
    'uni':      ['uni_roadmap', 'uni_lectures', 'uni_appeals', 'uni_libretto'],
    'reading':  ['reading'],
    'anki':     ['anki'],
    'ai':       ['ai']
};

let macroDefaultTrees = safeJsonParse(cortexStore.getItem('tracker_macro_default_trees'), {});
let isLayoutEditMode = false;      // the panes of a page are loose (js/core/arrange.js)

// How the panes of a page sit. The tablet has its own ('tablet/plan'); until it does, it shows the computer's.
// The phone shows one view at a time and has none.
const TREE_OF = typeof MY_KIND !== 'undefined' && MY_KIND === 'tablet' ? 'tablet/' : '';
const ownTree = (key) => macroDefaultTrees[TREE_OF + key] || macroDefaultTrees[key] || null;
function setOwnTree(key, tree) {
    if (tree) macroDefaultTrees[TREE_OF + key] = JSON.parse(JSON.stringify(tree));
    else delete macroDefaultTrees[TREE_OF + key];
    if (window.CortexGuest) { CortexGuest.saveTree(TREE_OF + key, tree); return; }
    saveMacroDefaultTrees();
    if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
}


function saveMacroDefaultTrees() {
    if (typeof persistKeysMap === 'function') {
        persistKeysMap({ 'tracker_macro_default_trees': macroDefaultTrees });
    } else {
        cortexStore.setItem('tracker_macro_default_trees', JSON.stringify(macroDefaultTrees));
    }
}

// A tablet held upright: panes go one above the other instead of side by side
const isTallScreen = () => window.innerHeight > window.innerWidth;

// Calendar, university and notes were laid out again in December 2026: an arrangement made for the old
// ones would hide it, so once, on every device, they start from the new one
function startFromNewLayouts() {
    if (window.CortexGuest || cortexStore.getItem('cortex_layout_round') === '2026-12') return;
    cortexStore.setItem('cortex_layout_round', '2026-12');
    let any = false;
    ['calendar', 'uni', 'notes'].forEach(k => {
        delete navState.lastSub[k];
        [k, `tablet/${k}`].forEach(key => { if (macroDefaultTrees[key]) { delete macroDefaultTrees[key]; any = true; } });
    });
    saveNavState();
    if (!any) return;
    saveMacroDefaultTrees();
    if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
}

// Today is a board of cards, never a pane of another tab (the gallery leaves it out). A Today widget on the
// desktop could once save its own page as the layout of the tab Cortex was on (Plan → Day became Today):
// such a layout is dropped and the tab is back to its own (js/core/arrange.js keeps widgets out now)
function dropStrayToday() {
    if (window.CortexGuest || window.CortexWidget) return;
    const hasToday = (n) => Boolean(n && (n.type === 'pane' ? n.module === 'today' : Array.isArray(n.children) && n.children.some(hasToday)));
    const stray = Object.keys(macroDefaultTrees).filter(key => key.replace(/^tablet\//, '') !== 'today' && hasToday(macroDefaultTrees[key]));
    if (!stray.length) return;
    stray.forEach(key => { delete macroDefaultTrees[key]; });
    saveMacroDefaultTrees();
    if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
}

// Restituisce l'albero di default per qualsiasi Macro-Modulo (con fallback automatico finché non unisci le Branch 2-4)
function getMacroDefaultSubtree(macroKey) {
    if (macroKey === 'today') return makePaneNode('today');     // Overview is a board of cards, not panes
    if (ownTree(macroKey)) return JSON.parse(JSON.stringify(ownTree(macroKey)));
    if (macroKey === 'money') {
        // Summary on top; movements on the left; where the money goes and the piggy banks on the right
        return makeSplitNode('col', 0.26,
            makePaneNode('m_summary'),
            makeSplitNode('row', 0.54,
                makePaneNode('m_tx'),
                makeSplitNode('col', 0.58, makePaneNode('m_analytics'), makePaneNode('m_vaults'))
            )
        );
    }
    if (macroKey === 'calendar') {
        if (typeof renderCalendarAtomGrid === 'function') {
            // The month, with the day you pick beside it; under it on a screen taller than wide
            return makeSplitNode(...(isTallScreen() ? ['col', 0.6] : ['row', 0.74]), makePaneNode('cal_grid'), makePaneNode('cal_agenda'));
        }
        return makePaneNode('calendar');
    }
    if (macroKey === 'diet') {
        if (typeof renderDietAtomToday === 'function') {
            return makeSplitNode('col', 0.54, makePaneNode('diet_today'), makePaneNode('diet_week'));
        }
        return makePaneNode('diet');
    }
    if (macroKey === 'gym') {
        if (typeof renderGymAtomToday === 'function') {
            return makePaneNode('gym_today');
        }
        return makePaneNode('gym');
    }
    if (macroKey === 'uni') {
        if (typeof renderUniAtomRoadmap === 'function') {
            // All of it at once: the courses on the left, the week, the dates and the grades on the right
            const below = makeSplitNode('row', 0.5, makePaneNode('uni_appeals'), makePaneNode('uni_libretto'));
            return isTallScreen()
                ? makeSplitNode('col', 0.4, makePaneNode('uni_roadmap'), makeSplitNode('col', 0.46, makePaneNode('uni_lectures'), below))
                : makeSplitNode('row', 0.5, makePaneNode('uni_roadmap'), makeSplitNode('col', 0.44, makePaneNode('uni_lectures'), below));
        }
        return makePaneNode('uni');
    }
    if (macroKey === 'notes') {
        if (typeof renderNotesAtomBrowse === 'function') {
            return makePaneNode('notes_browse');
        }
        return makePaneNode('notes');
    }
    return makePaneNode(macroKey);
}

function makePaneNode(modKey) {
    return {
        id: 'pane_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
        type: 'pane',
        module: modKey
    };
}

function makeSplitNode(dir, ratio, childA, childB) {
    return {
        id: 'split_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
        type: 'split',
        dir: dir,
        ratio: Math.max(0.125, Math.min(0.875, ratio || 0.5)),
        children: [childA, childB]
    };
}

function collectLeafPanes(node, out = []) {
    if (!node) return out;
    if (node.type === 'pane') {
        if (dashboardModules[node.module]) out.push(node);
        return out;
    }
    if (node.type === 'split' && Array.isArray(node.children)) {
        collectLeafPanes(node.children[0], out);
        collectLeafPanes(node.children[1], out);
    }
    return out;
}

function isMacroContainerKey(modKey) {
    if (modKey === 'money') return true;
    if (modKey === 'today') return false;
    if (ownTree(modKey)) return true;
    if (modKey === 'calendar' && typeof renderCalendarAtomGrid === 'function') return true;
    if (modKey === 'diet' && typeof renderDietAtomToday === 'function') return true;
    if (modKey === 'gym' && typeof renderGymAtomToday === 'function') return true;
    if (modKey === 'uni' && typeof renderUniAtomRoadmap === 'function') return true;
    if (modKey === 'notes' && typeof renderNotesAtomBrowse === 'function') return true;
    return false;
}

function sanitizeLayoutTree(node, seenModules = new Set()) {
    if (!node) return null;
    if (node.type === 'pane') {
        let mod = node.module;
        if (mod === 'daily') mod = 'tasks';
        if (mod === 'health') mod = 'diet';
        if (isMacroContainerKey(mod)) {
            const expanded = getMacroDefaultSubtree(mod);
            if (expanded.type !== 'pane' || expanded.module !== mod) {
                return sanitizeLayoutTree(expanded, seenModules);
            }
        }
        if (!dashboardModules[mod] || seenModules.has(mod)) return null;
        seenModules.add(mod);
        node.module = mod;
        if (!node.id) node.id = 'pane_' + Math.random().toString(36).slice(2, 9);
        return node;
    }
    if (node.type === 'split' && Array.isArray(node.children)) {
        const left = sanitizeLayoutTree(node.children[0], seenModules);
        const right = sanitizeLayoutTree(node.children[1], seenModules);
        if (!left && !right) return null;
        if (!left) return right;
        if (!right) return left;
        node.children = [left, right];
        node.ratio = Math.max(0.12, Math.min(0.88, parseFloat(node.ratio) || 0.5));
        if (!node.id) node.id = 'split_' + Math.random().toString(36).slice(2, 9);
        return node;
    }
    return null;
}

function replacePaneNode(node, targetPaneId, replacerFn) {
    if (!node) return null;
    if (node.type === 'pane') {
        if (node.id === targetPaneId) return replacerFn(node);
        return node;
    }
    if (node.type === 'split') {
        node.children[0] = replacePaneNode(node.children[0], targetPaneId, replacerFn);
        node.children[1] = replacePaneNode(node.children[1], targetPaneId, replacerFn);
        return node;
    }
    return node;
}

function getSubtreeMinWidth(node) {
    if (!node) return 150;
    if (node.type === 'pane') {
        const mod = dashboardModules[node.module];
        return mod ? mod.minW() : 200;
    }
    if (node.type === 'split') {
        const w0 = getSubtreeMinWidth(node.children[0]);
        const w1 = getSubtreeMinWidth(node.children[1]);
        return node.dir === 'row' ? (w0 + w1 + 6) : Math.max(w0, w1);
    }
    return 200;
}

function getSubtreeMinHeight(node) {
    if (!node) return 140;
    if (node.type === 'pane') {
        const mod = dashboardModules[node.module];
        return mod ? mod.minH() : 160;
    }
    if (node.type === 'split') {
        const h0 = getSubtreeMinHeight(node.children[0]);
        const h1 = getSubtreeMinHeight(node.children[1]);
        return node.dir === 'col' ? (h0 + h1 + 6) : Math.max(h0, h1);
    }
    return 160;
}

// ============================================================================
// SCELTA SCHERMATA DI AVVIO (STARTUP VIEW)
// ============================================================================

function applyStartupViewPreferenceOnBoot() {
    if (!startupView || startupView === 'last') {
        layoutTree = sanitizeLayoutTree(layoutTree, new Set());
        return;
    }
    if (startupView === 'zero') {
        layoutTree = null;
        return;
    }
    if (startupView.startsWith('mod:')) {
        const modKey = startupView.slice(4);
        if (dashboardModules[modKey]) {
            const node = MACRO_SUBMODULES_MAP[modKey] ? getMacroDefaultSubtree(modKey) : makePaneNode(modKey);
            layoutTree = sanitizeLayoutTree(node, new Set());
            return;
        }
    }
    if (startupView.startsWith('preset:')) {
        const presetId = startupView.slice(7);
        const p = workspacePresets.find(x => x.id === presetId);
        if (p && p.tree !== undefined) {
            layoutTree = p.tree ? JSON.parse(JSON.stringify(p.tree)) : null;
            return;
        }
    }
    layoutTree = sanitizeLayoutTree(layoutTree, new Set());
}

function setStartupViewPreference(modeStr) {
    startupView = modeStr || 'last';
    saveWorkspaceState();

    let label = 'Last Active Layout';
    if (startupView === 'zero') label = '0 // Zero-UI';
    else if (startupView.startsWith('mod:')) {
        const m = dashboardModules[startupView.slice(4)];
        if (m) label = m.name;
    } else if (startupView.startsWith('preset:')) {
        const p = workspacePresets.find(x => x.id === startupView.slice(7));
        if (p) label = p.name;
    }
    if (typeof showToast === 'function') {
        showToast(`[STARTUP] ${label}`);
    }
}

// ============================================================================
// RENDERIZZAZIONE PRINCIPALE DEL WORKSPACE TILING
// ============================================================================

function initDashboard() {
    applyStartupViewPreferenceOnBoot();
    renderQuadrantLayout();
}

function returnAllModulesToRegistry() {
    const registry = document.getElementById('module-registry');
    if (!registry) return;
    ALL_MODULE_KEYS.forEach(key => {
        const modEl = document.getElementById(dashboardModules[key].id);
        if (modEl && modEl.parentElement !== registry) {
            registry.appendChild(modEl);
        }
    });
}

function addModuleToTilingLayout(modKey, opts = {}) {
    if (!dashboardModules[modKey]) return;

    if (!opts.asPane && isMacroContainerKey(modKey)) {
        layoutTree = getMacroDefaultSubtree(modKey);
        renderQuadrantLayout();
        return;
    }

    const leaves = collectLeafPanes(layoutTree);

    if (leaves.some(l => l.module === modKey)) {
        dashboardModules[modKey].render();
        return;
    }

    if (!layoutTree || leaves.length === 0) {
        layoutTree = makePaneNode(modKey);
        renderQuadrantLayout();
        return;
    }

    let largestPaneId = leaves[leaves.length - 1].id;
    let largestArea = -1;
    let splitDirection = 'row';

    document.querySelectorAll('.quadrant-cell').forEach(cell => {
        const r = cell.getBoundingClientRect();
        const area = r.width * r.height;
        if (area > largestArea) {
            largestArea = area;
            largestPaneId = cell.dataset.paneId;
            splitDirection = r.width >= r.height ? 'row' : 'col';
        }
    });

    const newPane = makePaneNode(modKey);
    layoutTree = replacePaneNode(layoutTree, largestPaneId, (oldPane) => {
        const ratio = splitDirection === 'row' ? getOptimalInitialRatio(oldPane.module, modKey) : 0.5;
        return makeSplitNode(splitDirection, ratio, oldPane, newPane);
    });

    renderQuadrantLayout();
}

function renderQuadrantLayout() {
    const wrapper = document.getElementById('app-content-wrapper');
    if (!wrapper) return;

    returnAllModulesToRegistry();
    wrapper.innerHTML = '';

    layoutTree = sanitizeLayoutTree(layoutTree, new Set());
    const leaves = collectLeafPanes(layoutTree);

    activeSlots = leaves.map(p => p.module);
    activeLeft = activeSlots[0] || 'tasks';
    activeRight = activeSlots[1] || 'planner';

    renderHudPod();

    if (!layoutTree || leaves.length === 0) {
        layoutTree = null;
        saveWorkspaceState();
        return;
    }

    let paneCounter = { val: 0 };
    const domTree = buildTilingDomNode(layoutTree, paneCounter, leaves.length);
    if (domTree) wrapper.appendChild(domTree);

    leaves.forEach(leaf => {
        const modInfo = dashboardModules[leaf.module];
        if (modInfo) {
            try {
                modInfo.render();
                if ((leaf.module === 'm_chart' || leaf.module === 'money') && typeof drawSteppedChart === 'function') {
                    setTimeout(drawSteppedChart, 20);
                }
            } catch (err) {
                console.error(`[CORTEX] Error rendering module "${leaf.module}":`, err);
            }
        }
    });

    saveWorkspaceState();
}

function buildTilingDomNode(node, paneCounter, totalPanes) {
    if (!node) return null;

    if (node.type === 'pane') {
        paneCounter.val++;
        const modKey = node.module;
        const modInfo = dashboardModules[modKey];
        if (!modInfo) return null;

        const cell = document.createElement('div');
        cell.className = 'quadrant-cell';
        cell.dataset.paneId = node.id;
        cell.dataset.module = modKey;
        cell.style.flex = '1 1 0%';

        const body = document.createElement('div');
        body.className = 'quadrant-body';

        const modElement = document.getElementById(modInfo.id);
        if (modElement) body.appendChild(modElement);

        cell.appendChild(body);
        return cell;
    }

    if (node.type === 'split' && Array.isArray(node.children)) {
        const splitEl = document.createElement('div');
        splitEl.className = `tiling-split dir-${node.dir || 'row'}`;
        splitEl.style.flex = '1 1 0%';

        const childEl0 = buildTilingDomNode(node.children[0], paneCounter, totalPanes);
        const childEl1 = buildTilingDomNode(node.children[1], paneCounter, totalPanes);
        if (!childEl0 || !childEl1) return childEl0 || childEl1;

        const r = Math.max(0.125, Math.min(0.875, parseFloat(node.ratio) || 0.5));
        childEl0.style.flex = `${r} 1 0%`;
        childEl1.style.flex = `${1 - r} 1 0%`;
        if (node.dir === 'col') childEl0.classList.add('is-high');      // not at the bottom: the dock does not cover it

        const resizer = document.createElement('div');
        resizer.className = (node.dir || 'row') === 'row' ? 'resizer-vertical' : 'resizer-horizontal';

        attachSplitResizer(resizer, splitEl, node, childEl0, childEl1);

        splitEl.appendChild(childEl0);
        splitEl.appendChild(resizer);
        splitEl.appendChild(childEl1);
        return splitEl;
    }

    return null;
}

// Resizer fluido a 60fps con requestAnimationFrame e blocco pointer-events sui figli
function attachSplitResizer(resizerEl, splitEl, splitNode, childEl0, childEl1) {
    resizerEl.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        resizerEl.classList.add('dragging');
        document.body.classList.add('is-resizing-split');
        document.body.style.userSelect = 'none';
        document.body.style.cursor = splitNode.dir === 'row' ? 'ew-resize' : 'ns-resize';

        let rafId = null;

        const onMouseMove = (moveEvent) => {
            const clientX = moveEvent.clientX;
            const clientY = moveEvent.clientY;

            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                const rect = splitEl.getBoundingClientRect();

                if (splitNode.dir === 'row') {
                    const totalW = rect.width;
                    if (totalW <= 100) return;

                    const minW0 = getSubtreeMinWidth(splitNode.children[0]);
                    const minW1 = getSubtreeMinWidth(splitNode.children[1]);

                    let minRatio = minW0 / totalW;
                    let maxRatio = (totalW - minW1) / totalW;

                    if (minRatio > maxRatio) {
                        const sumMin = minW0 + minW1;
                        minRatio = maxRatio = minW0 / (sumMin || 1);
                    }

                    minRatio = Math.max(0.125, Math.min(0.875, minRatio));
                    maxRatio = Math.max(minRatio, Math.min(0.875, maxRatio));

                    const rawRatio = (clientX - rect.left) / totalW;
                    const clampedRatio = Math.max(minRatio, Math.min(maxRatio, rawRatio));

                    splitNode.ratio = clampedRatio;
                    childEl0.style.flex = `${clampedRatio} 1 0%`;
                    childEl1.style.flex = `${1 - clampedRatio} 1 0%`;
                } else {
                    const totalH = rect.height;
                    if (totalH <= 100) return;

                    const minH0 = getSubtreeMinHeight(splitNode.children[0]);
                    const minH1 = getSubtreeMinHeight(splitNode.children[1]);

                    let minRatio = Math.max(0.12, minH0 / totalH);
                    let maxRatio = Math.min(0.88, (totalH - minH1) / totalH);
                    if (minRatio > maxRatio) minRatio = maxRatio = 0.5;

                    const rawRatio = (clientY - rect.top) / totalH;
                    const clampedRatio = Math.max(minRatio, Math.min(maxRatio, rawRatio));

                    splitNode.ratio = clampedRatio;
                    childEl0.style.flex = `${clampedRatio} 1 0%`;
                    childEl1.style.flex = `${1 - clampedRatio} 1 0%`;
                }
            });
        };

        const onMouseUp = () => {
            if (rafId) cancelAnimationFrame(rafId);
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            resizerEl.classList.remove('dragging');
            document.body.classList.remove('is-resizing-split');
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
            saveWorkspaceState();
            if (typeof renderWeeklyPlanner === 'function') renderWeeklyPlanner();
            if (typeof renderDayPlannerModule === 'function') renderDayPlannerModule();
            if ((activeSlots.includes('m_chart') || activeSlots.includes('money')) && typeof drawSteppedChart === 'function') {
                setTimeout(drawSteppedChart, 15);
            }
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    });
}

// ============================================================================
// ============================================================================

function getOptimalInitialRatio(modLeft, modRight) {
    if (modLeft === 'tasks' && modRight === 'planner') return 0.38;
    if (modLeft === 'planner' && modRight === 'tasks') return 0.62;
    return 0.5;
}

function changePaneModuleById(paneId, newModKey) {
    if (!dashboardModules[newModKey]) return;
    if (isMacroContainerKey(newModKey)) {
        layoutTree = replacePaneNode(layoutTree, paneId, () => getMacroDefaultSubtree(newModKey));
        renderQuadrantLayout();
        return;
    }
    const leaves = collectLeafPanes(layoutTree);
    const targetLeaf = leaves.find(l => l.id === paneId);
    if (!targetLeaf) return;

    const otherLeaf = leaves.find(l => l.module === newModKey && l.id !== paneId);
    if (otherLeaf) {
        otherLeaf.module = targetLeaf.module;
    }
    targetLeaf.module = newModKey;
    renderQuadrantLayout();
}

function setQuadrantCount(targetCount) {
    const n = parseInt(targetCount, 10) || 0;
    if (n <= 0) {
        layoutTree = null;
        renderQuadrantLayout();
        return;
    }
    if (!layoutTree) {
        layoutTree = makePaneNode('tasks');
        renderQuadrantLayout();
    }
}

function summonModule(modKey) {
    if (isHudMode) toggleHudMode(false);
    addModuleToTilingLayout(modKey);
}

function switchModule(side, rawModKey) {
    let modKey = rawModKey === 'daily' ? 'tasks' : (rawModKey === 'health' ? 'diet' : rawModKey);
    if (!dashboardModules[modKey]) return;
    const leaves = collectLeafPanes(layoutTree);
    if (leaves.length === 0) {
        layoutTree = isMacroContainerKey(modKey) ? getMacroDefaultSubtree(modKey) : makePaneNode(modKey);
        renderQuadrantLayout();
        return;
    }
    const targetLeaf = (side === 'right' && leaves.length >= 2) ? leaves[1] : leaves[0];
    changePaneModuleById(targetLeaf.id, modKey);
}

// ============================================================================
// SAVED VIEWS
// ============================================================================

function applyWorkspacePreset(presetId) {
    const p = workspacePresets.find(x => x.id === presetId);
    if (!p) return;

    if (p.tree !== undefined) {
        layoutTree = p.tree ? JSON.parse(JSON.stringify(p.tree)) : null;
    }

    renderQuadrantLayout();
    if (typeof showToast === 'function') showToast(`[VIEW] ${p.name}`);
}

function saveCurrentWorkspacePreset(inputId = 'new-preset-name-input') {
    const inp = document.getElementById(inputId);
    const name = (inp ? inp.value : '').trim();
    if (!name) return;

    const clonedTree = layoutTree ? JSON.parse(JSON.stringify(layoutTree)) : null;
    const existing = workspacePresets.find(p => p.name === name);
    if (existing) {
        existing.tree = clonedTree;
    } else {
        workspacePresets.push({
            id: 'ws_' + Date.now(),
            name: name,
            tree: clonedTree
        });
    }

    if (inp) inp.value = '';
    saveWorkspaceState();
    if (typeof showToast === 'function') showToast(`[SAVED] "${name}"`);
}

function deleteWorkspacePreset(presetId) {
    if (startupView === `preset:${presetId}`) {
        startupView = 'last';
    }
    workspacePresets = workspacePresets.filter(p => p.id !== presetId);
    saveWorkspaceState();
}

window.onclick = function(event) {
    if (!event.target.matches('.dropdown-btn') && !event.target.closest('.module-title')) {
        const dropdowns = document.getElementsByClassName("dropdown-content");
        for (let i = 0; i < dropdowns.length; i++) {
            dropdowns[i].classList.remove('show');
        }
    }
};

document.addEventListener('keydown', (e) => {
    if (!CortexKeys.appKeys()) return;
    if (CortexKeys.isTyping(e)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const anyModalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');
    const termOverlay = document.getElementById('terminalOverlay');
    if (anyModalOpen || (termOverlay && termOverlay.style.display === 'flex')) return;

    if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        if (window.CortexArrange) CortexArrange.toggle();
    }
});

// ============================================================================
// SOVRAPPOSIZIONE DIRETTA MODULI (USATA DA QUICK-SWITCHER V E BARRA DSL)
// ============================================================================

function resolveModuleKeyFromText(rawText) {
    const q = (rawText || '').trim().toLowerCase();
    if (!q) return null;
    if (dashboardModules[q]) return q;

    const aliasesMap = {
        'daily tasks': 'tasks',
        'daily': 'tasks',
        'task': 'tasks',
        'note': 'notes',
        'weekly planner': 'planner',
        'week': 'planner',
        'day planner': 'plan',
        'plan tomorrow': 'plan',
        'plan': 'plan',
        'monthly calendar': 'calendar',
        'cal': 'calendar',
        'calendar grid': 'cal_grid',
        'day events': 'cal_agenda',
        'agenda': 'cal_agenda',
        'diet & macros': 'diet',
        'macros': 'diet',
        'diet today': 'diet_today',
        'diet week': 'diet_week',
        'gym split': 'gym',
        'workout': 'gym',
        'palestra': 'gym',
        'gym today': 'gym_today',
        'consistency': 'review',
        'streak': 'review',
        'habits': 'review',
        'focus ledger': 'review',
        'university': 'uni',
        'uni roadmap': 'uni_roadmap',
        'uni lectures': 'uni_lectures',
        'uni appeals': 'uni_appeals',
        'uni libretto': 'uni_libretto',
        'money summary': 'm_summary',
        'summary': 'm_summary',
        'money vaults': 'm_vaults',
        'vaults': 'm_vaults',
        'money chart': 'm_chart',
        'chart': 'm_chart',
        'money transactions': 'm_tx',
        'money tx': 'm_tx',
        'transactions': 'm_tx',
        'tx': 'm_tx',
        'money bills': 'm_bills',
        'bills': 'm_bills',
        'money analytics': 'm_analytics',
        'analytics': 'm_analytics',
        'cats': 'm_analytics',
        'money incubator': 'm_incubator',
        'incubator': 'm_incubator',
        'wishlist': 'm_incubator',
        'piggy banks': 'm_vaults',
        'piggy': 'm_vaults',
        'salvadanai': 'm_vaults',
        'spending': 'm_analytics',
        'spese': 'm_analytics',
        'subscriptions': 'm_bills',
        'abbonamenti': 'm_bills',
        'movimenti': 'm_tx',
        'notes write': 'notes_write',
        'write': 'notes_write',
        'notes browse': 'notes_browse',
        'browse': 'notes_browse',
        'notes ask': 'notes_ask',
        'ask notes': 'notes_ask',
        'notes graph': 'notes_graph',
        'graph': 'notes_graph',
        'reading': 'reading',
        'books': 'reading',
        'libri': 'reading',
        'lettura': 'reading'
    };
    if (aliasesMap[q]) return aliasesMap[q];

    for (const k of ALL_MODULE_KEYS) {
        const nameLower = dashboardModules[k].name.toLowerCase();
        if (k.startsWith(q) || nameLower === q || nameLower.startsWith(q)) {
            return k;
        }
    }
    return null;
}

function setModulesView(modKeysArray) {
    const validMods = [];
    (modKeysArray || []).forEach(k => {
        const resolved = dashboardModules[k] ? k : resolveModuleKeyFromText(k);
        if (resolved && !validMods.includes(resolved)) {
            validMods.push(resolved);
        }
    });

    if (validMods.length === 0) return false;

    if (isHudMode) {
        toggleHudMode(false);
    }

    const makeNodeForKey = (k) => {
        if (isMacroContainerKey(k)) return getMacroDefaultSubtree(k);
        return makePaneNode(k);
    };

    const buildBalancedSubtree = (keys, depth = 0) => {
        if (keys.length === 1) return makeNodeForKey(keys[0]);
        if (keys.length === 2) {
            const dir = (depth % 2 === 0) ? 'row' : 'col';
            const ratio = dir === 'row' ? getOptimalInitialRatio(keys[0], keys[1]) : 0.5;
            return makeSplitNode(dir, ratio, makeNodeForKey(keys[0]), makeNodeForKey(keys[1]));
        }
        const mid = Math.ceil(keys.length / 2);
        const leftKeys = keys.slice(0, mid);
        const rightKeys = keys.slice(mid);
        const dir = (depth % 2 === 0) ? 'row' : 'col';
        const ratio = leftKeys.length / keys.length;
        return makeSplitNode(dir, ratio, buildBalancedSubtree(leftKeys, depth + 1), buildBalancedSubtree(rightKeys, depth + 1));
    };

    layoutTree = buildBalancedSubtree(validMods, 0);
    renderQuadrantLayout();

    if (typeof showToast === 'function') {
        const names = validMods.map(k => dashboardModules[k].name).join(' + ');
        showToast(`[VIEW] ${names}`);
    }
    return true;
}

// ============================================================================
// HUD: the small always-on-top window (H) & MULTI-MONITOR PHYSICAL MEMORY
// ============================================================================
// Same cards as Today (timer, timeline, study windows, tasks, meals, routines), in the order and
// with the ones you choose in Settings → HUD; "compact" keeps only the timer and the search.
// The search box on top is the command bar: it searches your data and runs commands right there.
// Anything that needs the whole app (opening a note, a section, editing a study window) leaves the HUD.

let isHudMode = false;
let isHudTempExpanded = false;

let savedNormalPhysicalSize = null;
let savedNormalPhysicalPos = null;
let savedHudPodPhysicalPos = null;

// The window follows what it shows: as tall as its cards (up to most of the screen, then it
// scrolls), and two columns side by side when one column would not fit. It re-fits when the
// cards change, when the search results open, and when you switch compact on or off; a size you
// set by dragging the edge stays until the cards change.
const HUD_POD_WIDTH = 340;
const HUD_WIDE_WIDTH = 660;
let hudWide = false;
let hudFitTimer = null;
let hudFitPasses = 0;          // window resizes we asked for, after which we measure again
let hudGliding = false;        // … and one of them is moving right now
let hudMorphing = false;       // the app is turning into the HUD, or back
let hudWanted = null;          // H pressed again meanwhile: where to go next
let hudNormalFrame = null;     // the whole window as it was, in real pixels, maximized or not

// The window moves and resizes in one continuous movement, drawn by the desktop app itself, frame by
// frame (src-tauri/src/lib.rs, glide_window). → the frame it had before; null where it cannot.
async function glideWindow(goal) {
    const core = window.__TAURI__ && window.__TAURI__.core;
    if (!core || typeof core.invoke !== 'function') return null;
    try {
        return await core.invoke('glide_window', Object.assign({ physical: false, x: null, y: null, corner: false, ms: 300, maximize: false }, goal)) || null;
    } catch (e) {
        return null;
    }
}

// First guess, used while the HUD opens (the fit corrects it right after)
function hudPodSize() {
    const compact = typeof getPref === 'function' && getPref('hudCompact');
    return { width: hudWide && !compact ? HUD_WIDE_WIDTH : HUD_POD_WIDTH, height: compact ? 236 : 420 };
}
function hudMaxHeight() {
    const avail = (window.screen && screen.availHeight) || 900;
    return Math.max(300, Math.min(860, Math.round(avail * 0.86)));
}
// Bars on top + the cards at their natural height (the body is let loose for a moment to measure it)
function hudMeasure() {
    const pod = document.getElementById('hud-tactical-pod');
    const body = document.getElementById('hud-pod-body');
    if (!pod || !body) return null;
    const bars = ['.hud-pod-topbar', '.hud-pod-search', '#hud-pod-staging']
        .reduce((s, sel) => s + ((pod.querySelector(sel) || {}).offsetHeight || 0), 0) + 2;   // + the pod border
    const prev = body.getAttribute('style');
    body.style.flex = '0 0 auto'; body.style.height = 'auto'; body.style.overflow = 'visible';
    const natural = body.offsetHeight;
    const cs = getComputedStyle(body);
    const kids = Array.from(body.children);
    // one card under the other, whatever the layout is now: this decides one column or two
    const stacked = kids.reduce((s, k) => s + k.offsetHeight, 0) + 10 * Math.max(0, kids.length - 1)
        + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    if (prev === null) body.removeAttribute('style'); else body.setAttribute('style', prev);
    const results = document.getElementById('hud-pod-results');
    const resultsH = results && !results.hidden ? results.offsetHeight + 12 : 0;
    return { bars, natural, stacked, count: kids.length, resultsH };
}
// The size the HUD will have, measured while the window still has its old one: one movement, straight to it
function hudTargetSize() {
    const pod = document.getElementById('hud-tactical-pod');
    const compact = typeof getPref === 'function' && getPref('hudCompact');
    const maxH = hudMaxHeight();
    const at = (w, wide) => {
        pod.style.setProperty('--hud-w', `${w - 2}px`);      // minus the border
        pod.classList.toggle('is-wide', wide);
        return hudMeasure();
    };
    let m = at(HUD_POD_WIDTH, false);
    hudWide = !compact && m.count >= 3 && m.bars + m.stacked > maxH;
    if (hudWide) m = at(HUD_WIDE_WIDTH, true);
    return { width: hudWide ? HUD_WIDE_WIDTH : HUD_POD_WIDTH, height: Math.max(150, Math.min(maxH, Math.round(m.bars + m.natural))) };
}
function scheduleHudFit(delay = 60) {
    if (!window.__TAURI__) return;
    clearTimeout(hudFitTimer);
    hudFitTimer = setTimeout(fitHudWindow, delay);
}
function fitHudWindow() {
    hudFitTimer = null;
    if (!isHudMode || isHudTempExpanded || hudMorphing) return;
    const pod = document.getElementById('hud-tactical-pod');
    const m = hudMeasure();
    if (!pod || !m) return;
    const maxH = hudMaxHeight();
    const compact = typeof getPref === 'function' && getPref('hudCompact');
    let wide = hudWide;
    if (compact || m.count < 3) wide = false;
    else if (!wide && m.bars + m.stacked > maxH) wide = true;
    else if (wide && m.bars + m.stacked < maxH - 80) wide = false;      // some slack, so it does not flip back and forth
    const width = wide ? HUD_WIDE_WIDTH : HUD_POD_WIDTH;
    let height;
    if (wide !== hudWide) {
        // new layout: a first guess now, the real measure once the window has its new width
        hudWide = wide;
        pod.classList.toggle('is-wide', wide);
        height = wide ? m.bars + Math.round(m.stacked * 0.55) : m.bars + m.stacked;
        hudFitPasses = 2;
    } else {
        height = m.bars + m.natural;
    }
    // the search results drop over the cards: room for them while they are open (grow, never shrink while typing)
    if (m.resultsH) height = Math.max(height, m.bars - ((document.getElementById('hud-pod-staging') || {}).offsetHeight || 0) + m.resultsH, window.innerHeight);
    height = Math.max(150, Math.min(maxH, Math.round(height)));
    if (Math.abs(height - window.innerHeight) <= 2 && Math.abs(width - window.innerWidth) <= 2) { hudFitPasses = 0; return; }
    if (!hudFitPasses) hudFitPasses = 1;
    setHudWindowSize(width, height);
}
// The cards changed: the window grows or shrinks into its new size, it does not jump
async function setHudWindowSize(width, height) {
    if (hudMorphing) return;
    hudGliding = true;
    const before = await glideWindow({ width, height, ms: 150 });
    hudGliding = false;
    if (before) {
        if (hudFitPasses > 0) { hudFitPasses--; scheduleHudFit(40); }
        return;
    }
    const t = window.__TAURI__;
    const win = t && t.window && typeof t.window.getCurrentWindow === 'function' ? t.window.getCurrentWindow() : null;
    if (!win) { hudFitPasses = 0; return; }
    try {
        const Size = (t.dpi && t.dpi.LogicalSize) || t.window.LogicalSize;
        await win.setSize(Size ? new Size(Math.round(width), Math.round(height)) : { type: 'Logical', width: Math.round(width), height: Math.round(height) });
        // growing must not push the bottom (or the right side) off the screen: all in physical pixels,
        // from the window itself (the browser's screenX lags behind a move that just happened)
        const mon = typeof win.currentMonitor === 'function' ? await win.currentMonitor().catch(() => null) : null;
        const area = mon && (mon.workArea || { position: mon.position, size: mon.size });
        if (!area || typeof win.outerPosition !== 'function') return;
        const pos = await win.outerPosition();
        const sf = mon.scaleFactor || 1, margin = 8 * sf;
        const maxX = area.position.x + area.size.width - width * sf - margin;
        const maxY = area.position.y + area.size.height - height * sf - margin;
        const x = Math.round(Math.max(area.position.x, Math.min(pos.x, maxX)));
        const y = Math.round(Math.max(area.position.y, Math.min(pos.y, maxY)));
        if (x !== pos.x || y !== pos.y) {
            const Pos = (t.dpi && t.dpi.PhysicalPosition) || t.window.PhysicalPosition;
            await win.setPosition(Pos ? new Pos(x, y) : { type: 'Physical', x, y });
        }
    } catch (e) {
        hudFitPasses = 0;
        console.warn('[HUD] resize', e);
    }
}
window.addEventListener('resize', () => {
    if (!isHudMode || hudMorphing || hudGliding || hudFitPasses <= 0) return;      // a size you dragged yourself stays
    hudFitPasses--;
    scheduleHudFit(40);
});

let hudPodStagedCommands = [];
let hudLastSig = '';

function hudCardKeys() {
    if (typeof getPref !== 'function') return ['now', 'timeline', 'tasks'];
    // ghost HUD (Alt+Shift+G, js/core/desktop.js): the timer only
    if (getPref('hudCompact') || document.body.classList.contains('hud-ghost')) return ['now'];
    return (getPref('hudCards') || []).filter(c => c && c.on).map(c => c.key);
}

// opts.tick: called every second by the clock; redraws only when the minute or the timer state changed
function renderHudPod(opts = {}) {
    if (!isHudMode) return;
    const pod = document.getElementById('hud-tactical-pod');
    const body = document.getElementById('hud-pod-body');
    if (!pod || !body || !window.CortexToday) return;

    const compact = typeof getPref === 'function' && getPref('hudCompact');
    pod.classList.toggle('is-compact', Boolean(compact));
    if (compact) { hudWide = false; pod.classList.remove('is-wide'); }

    const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
    const keys = hudCardKeys();
    const sig = [new Date().getMinutes(), running ? `${currentPlaylistIndex}:${isPomodoroPaused}` : 'idle', keys.join(',')].join('|');
    if (opts.tick && sig === hudLastSig) {
        if (running) CortexToday.liveTick(body);
        return;
    }
    // never rebuild the cards under a field you are typing in: once you leave it
    if (CortexKeys.isWriting() && body.contains(document.activeElement)) {
        if (running) CortexToday.liveTick(body);
        CortexKeys.afterTyping('hud', () => renderHudPod({ force: true }));
        return;
    }
    hudLastSig = sig;
    const keep = body.scrollTop;
    const snap = window.CortexMotion ? CortexMotion.snapshot(body) : null;
    const html = keys.map(k => {
        const h = CortexToday.cardHtml(k);
        return h ? `<div class="today-card hud-card" data-card="${k}">${h}</div>` : '';
    }).join('');
    body.innerHTML = html || '<div class="today-empty">Nothing to show. Choose the HUD cards in Settings → HUD.</div>';
    CortexToday.bindCards(body);
    body.scrollTop = keep;
    if (snap) CortexMotion.replay(body, snap);
    scheduleHudFit();
}

// What needs the whole app leaves the HUD first
function leaveHudFor(fn) {
    if (isHudMode) toggleHudMode(false);
    if (typeof fn === 'function') setTimeout(fn, 60);
}

// ---------------------------------------------------------------------------
// The search box: the same results as the command bar, shown inside the HUD
// ---------------------------------------------------------------------------
let hudItems = [];
let hudSel = 0;
const HUD_APP_GROUPS = ['FOUND IN YOUR DATA', 'IN YOUR NOTES', 'GO TO', 'SWITCHED OFF'];

function hudBuildGroups(q) {
    const groups = typeof cortexPaletteBuild === 'function' ? cortexPaletteBuild(q) : [];
    // notes too (the command bar leaves them out; here a quick look-up is the point)
    if (q.trim().length >= 3 && typeof cortexSearch === 'function') {
        const notes = cortexSearch(q, 30).filter(r => r.kind === 'Note' || r.kind === 'Notes').slice(0, 3)
            .map(r => ({ label: r.title, hint: r.sub, run: r.run }));
        if (notes.length) {
            const at = groups.findIndex(g => g.title === 'GO TO');
            groups.splice(at < 0 ? groups.length : at, 0, { title: 'In your notes', items: notes });
        }
    }
    // the "nothing matched" hint only when nothing else is there
    const shown = groups.length > 1 ? groups.filter(g => g.title !== 'NOTHING MATCHED') : groups;
    return shown.map(g => Object.assign({}, g, {
        items: g.items.map(it => Object.assign({}, it, { where: g.title === 'ASK AI' ? 'ai' : (HUD_APP_GROUPS.includes(g.title) ? 'app' : 'here') }))
    }));
}

function renderHudResults() {
    const input = document.getElementById('hud-pod-input');
    const box = document.getElementById('hud-pod-results');
    if (!input || !box) return;
    const open = document.activeElement === input;
    if (!open) { box.hidden = true; box.innerHTML = ''; hudItems = []; scheduleHudFit(160); return; }
    const groups = hudBuildGroups(input.value);
    hudItems = [];
    const esc = (x) => (typeof escapeHtml === 'function' ? escapeHtml(String(x ?? '')) : String(x ?? ''));
    box.innerHTML = groups.filter(g => g.items.length).map(g => `
        <div class="hud-res-group">${esc(g.title)}</div>
        ${g.items.map(it => {
            const i = hudItems.push(it) - 1;
            return `<div class="hud-res-item ${i === hudSel ? 'active' : ''}" data-hud-res="${i}" role="option">
                <span class="hud-res-label">${esc(it.label)}${it.where === 'app' ? ' <span class="dim">↗</span>' : ''}</span>
                <span class="hud-res-hint">${esc(it.hint || '')}</span>
            </div>`;
        }).join('')}`).join('');
    if (hudSel >= hudItems.length) hudSel = 0;
    box.hidden = !hudItems.length;
    scheduleHudFit(30);
}

function paintHudSelection() {
    document.querySelectorAll('#hud-pod-results .hud-res-item').forEach((r, i) => r.classList.toggle('active', i === hudSel));
    document.querySelector('#hud-pod-results .hud-res-item.active')?.scrollIntoView({ block: 'nearest' });
}

async function hudAskAi(text) {
    const input = document.getElementById('hud-pod-input');
    if (typeof translateNaturalLanguageToDslWithGemini !== 'function' || !input) return;
    input.disabled = true;
    const oldPh = input.placeholder;
    input.value = '';
    input.placeholder = 'AI is reading it…';
    try {
        const asking = translateNaturalLanguageToDslWithGemini(text);
        const cmds = await (window.CortexMotion ? CortexMotion.pending(input, asking) : asking);
        if (Array.isArray(cmds) && cmds.length > 0) { hudPodStagedCommands.push(...cmds); renderHudPodStaging(); }
    } catch (err) {
        if (typeof showToast === 'function') showToast(`[AI ERROR] ${err.message}`);
    }
    input.disabled = false;
    input.placeholder = oldPh;
    input.focus();
}

function fillHudInput(it) {
    const input = document.getElementById('hud-pod-input');
    if (!it || !input || (it.fill === undefined && !it.cmd)) return false;
    input.value = it.fill !== undefined ? it.fill : it.cmd;
    hudSel = 0;
    renderHudResults();
    return true;
}

function activateHudItem(it) {
    const input = document.getElementById('hud-pod-input');
    if (!it || !input) return;
    const typed = input.value.trim();
    if (it.where === 'ai') { hudAskAi(typed); return; }
    if (!it.run) { fillHudInput(it); return; }      // a completion or a suggestion to fill in
    input.value = '';
    input.blur();
    renderHudResults();
    if (it.where === 'app') { leaveHudFor(it.run); return; }
    hudWatchNav = true;
    try { it.run(); } finally { hudWatchNav = false; }
    renderHudPod();
}

// Something run from the HUD opened a section of the app: show the app
let hudWatchNav = false;
function wrapNavigationForHud() {
    if (typeof navigateToSection !== 'function' || navigateToSection.__hud) return;
    const orig = navigateToSection;
    const wrapped = function (...args) {
        if (isHudMode && hudWatchNav) toggleHudMode(false);
        return orig.apply(this, args);
    };
    wrapped.__hud = true;
    window.navigateToSection = navigateToSection = wrapped;
}

function wireHudPod() {
    wrapNavigationForHud();
    const input = document.getElementById('hud-pod-input');
    const box = document.getElementById('hud-pod-results');
    const body = document.getElementById('hud-pod-body');
    if (!input || input.dataset.wired) return;
    input.dataset.wired = '1';
    input.addEventListener('focus', () => { hudSel = 0; renderHudResults(); });
    input.addEventListener('blur', () => setTimeout(renderHudResults, 120));
    input.addEventListener('input', () => { hudSel = 0; renderHudResults(); });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); if (hudItems.length) { hudSel = (hudSel + 1) % hudItems.length; paintHudSelection(); } return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); if (hudItems.length) { hudSel = (hudSel - 1 + hudItems.length) % hudItems.length; paintHudSelection(); } return; }
        if (e.key === 'Tab') { e.preventDefault(); fillHudInput(hudItems[hudSel]); return; }
        if (e.key === 'Escape') {
            e.preventDefault();
            hudPodStagedCommands = [];
            renderHudPodStaging();
            input.value = '';
            input.blur();
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            const val = input.value.trim();
            if (!val) { if (hudPodStagedCommands.length > 0) confirmHudPodStaging(); return; }
            // several commands separated by ";" → queued for review
            if (val.includes(';')) {
                hudPodStagedCommands.push(...val.split(';').map(x => x.trim()).filter(Boolean));
                input.value = '';
                renderHudPodStaging();
                renderHudResults();
                return;
            }
            if (hudItems[hudSel]) { activateHudItem(hudItems[hudSel]); return; }
            if (typeof isValidDslCommand === 'function' && isValidDslCommand(val)) {
                executeTerminalCommand(val);
                input.value = '';
                renderHudResults();
                renderHudPod();
            }
        }
    });
    if (box) {
        box.addEventListener('mousedown', (e) => {
            const row = e.target.closest('[data-hud-res]');
            if (!row) return;
            e.preventDefault();
            hudSel = parseInt(row.dataset.hudRes, 10);
            activateHudItem(hudItems[hudSel]);
        });
        box.addEventListener('mousemove', (e) => {
            const row = e.target.closest('[data-hud-res]');
            if (row && parseInt(row.dataset.hudRes, 10) !== hudSel) { hudSel = parseInt(row.dataset.hudRes, 10); paintHudSelection(); }
        });
    }
    // Cards: opening a section or editing a study window happens in the whole app
    if (body) {
        body.addEventListener('click', (e) => {
            if (e.target.closest('[data-nav], [data-study-edit], [data-study-new]')) toggleHudMode(false);
        }, true);
    }
    // In the HUD, Ctrl+K and / go to its own search box
    window.addEventListener('keydown', (e) => {
        if (!isHudMode || isHudTempExpanded) return;
        if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !CortexKeys.isTyping(e))) {
            e.preventDefault();
            e.stopImmediatePropagation();
            input.focus();
        }
    }, true);
}

function renderHudPodStaging() {
    const box = document.getElementById('hud-pod-staging');
    if (!box) return;

    scheduleHudFit();
    if (hudPodStagedCommands.length === 0) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
    }

    box.style.display = 'flex';
    box.innerHTML = `
        <div class="u-flex u-jc-between u-ai-center u-fs-2xs u-gold u-bold">
            <span>Staged (${hudPodStagedCommands.length})</span>
            <div class="u-flex u-gap-1">
                <button type="button" class="btn btn-sm u-fs-2xs" style="padding:1px var(--space-1);" id="hud-stg-cancel">Cancel</button>
                <button type="button" class="btn btn-primary btn-sm u-fs-2xs" style="padding:1px var(--space-2);" id="hud-stg-run">Run</button>
            </div>
        </div>
        <div class="u-col u-gap-1" id="hud-stg-list" style="display:flex;"></div>
    `;

    const listEl = box.querySelector('#hud-stg-list');
    hudPodStagedCommands.forEach((cmd, idx) => {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'form-control form-control-sm';
        inp.style.cssText = 'padding:var(--space-1) var(--space-2); font-size:var(--font-2xs);';
        inp.value = cmd;
        inp.oninput = () => { hudPodStagedCommands[idx] = inp.value.trim(); };
        inp.onkeydown = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); confirmHudPodStaging(); }
            else if (e.key === 'Escape') { e.preventDefault(); hudPodStagedCommands = []; renderHudPodStaging(); }
        };
        listEl.appendChild(inp);
    });

    box.querySelector('#hud-stg-cancel').onclick = () => {
        hudPodStagedCommands = [];
        renderHudPodStaging();
    };
    box.querySelector('#hud-stg-run').onclick = confirmHudPodStaging;
}

function confirmHudPodStaging() {
    let count = 0;
    hudPodStagedCommands.forEach(c => {
        if (c && executeTerminalCommand(c)) count++;
    });
    hudPodStagedCommands = [];
    renderHudPodStaging();
    renderHudPod();
    if (count > 0 && typeof showToast === 'function') {
        showToast(`[EXECUTED] ${count} command(s)`);
    }
}

function updateGlobalClock() {
    const now = getNow();
    const currentDayStr = formatDate(now);

    if (currentDayStr !== todayStr) {
        const wasOnToday = (selectedDateStr === todayStr);
        todayStr = currentDayStr;
        const tmw = new Date(now);
        tmw.setDate(now.getDate() + 1);
        tomorrowStr = formatDate(tmw);
        if (wasOnToday) selectedDateStr = todayStr;
        renderQuadrantLayout();
    }

    const timeStr = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const dayName = days[now.getDay()];
    const dayNum = now.getDate().toString().padStart(2, '0');
    const fullClockText = `${timeStr} · ${dayName} ${Number(dayNum)}`;

    const clockEl = document.getElementById('global-clock');
    if (clockEl) clockEl.innerText = fullClockText;

    const podClockEl = document.getElementById('hud-pod-clock');
    if (podClockEl) podClockEl.innerText = fullClockText;

    if (isHudMode) renderHudPod({ tick: true });
}

setInterval(updateGlobalClock, 1000);

window.addEventListener('DOMContentLoaded', () => {
    updateGlobalClock();
    initDashboard();

    wireHudPod();
});

async function applyTauriWindowGeometry(width, height, alwaysOnTop = null, physicalPos = null) {
    try {
        const tauriObj = window.__TAURI__;
        if (!tauriObj || !tauriObj.window) return;
        const appWin = typeof tauriObj.window.getCurrentWindow === 'function'
            ? tauriObj.window.getCurrentWindow()
            : null;
        if (!appWin) return;

        try {
            if (typeof appWin.isMaximized === 'function' && await appWin.isMaximized()) {
                await appWin.unmaximize();
            }
        } catch (e) {}

        try {
            if (typeof appWin.isFullscreen === 'function' && await appWin.isFullscreen()) {
                await appWin.setFullscreen(false);
            }
        } catch (e) {}

        try {
            if (typeof appWin.setMinSize === 'function') {
                await appWin.setMinSize(null);
            }
        } catch (e) {}

        try {
            if (alwaysOnTop !== null && typeof appWin.setAlwaysOnTop === 'function') {
                await appWin.setAlwaysOnTop(Boolean(alwaysOnTop));
            }
        } catch (e) {}

        if (typeof appWin.setSize === 'function') {
            const LogicalSizeCtor = (tauriObj.dpi && tauriObj.dpi.LogicalSize)
                || (tauriObj.window && tauriObj.window.LogicalSize);
            if (LogicalSizeCtor) {
                await appWin.setSize(new LogicalSizeCtor(Math.round(width), Math.round(height)));
            } else {
                await appWin.setSize({ type: 'Logical', width: Math.round(width), height: Math.round(height) });
            }
        }

        if (physicalPos && typeof physicalPos.x === 'number' && typeof physicalPos.y === 'number' && typeof appWin.setPosition === 'function') {
            try {
                const PhysicalPosCtor = (tauriObj.dpi && tauriObj.dpi.PhysicalPosition)
                    || (tauriObj.window && tauriObj.window.PhysicalPosition);
                if (PhysicalPosCtor) {
                    await appWin.setPosition(new PhysicalPosCtor(Math.round(physicalPos.x), Math.round(physicalPos.y)));
                } else {
                    await appWin.setPosition({ type: 'Physical', x: Math.round(physicalPos.x), y: Math.round(physicalPos.y) });
                }
            } catch (e) {}
        }
    } catch (err) {
        console.warn('[HUD MODE] Tauri window resize warning:', err);
    }
}

// H: the whole app turns into the small window and back. What you see is one movement: the app fades,
// the cards of the HUD are already in place at their own size, and the window closes in around them.
// Going back the window opens first, then the app is there again.
async function toggleHudMode(forceState = null) {
    const now = hudMorphing && hudWanted !== null ? hudWanted : isHudMode;
    const nextState = forceState !== null ? Boolean(forceState) : !now;
    if (hudMorphing) { hudWanted = nextState; return; }
    if (nextState === isHudMode) return;
    hudMorphing = true;
    hudWanted = null;
    try {
        if (nextState) await enterHud(); else await leaveHud();
    } finally {
        hudMorphing = false;
        document.body.classList.remove('hud-morph', 'hud-out');
    }
    if (isHudMode) scheduleHudFit(30);
    if (hudWanted !== null && hudWanted !== isHudMode) { const w = hudWanted; hudWanted = null; await toggleHudMode(w); }
}

const hudPause = (ms) => new Promise(r => setTimeout(r, ms));
function tauriWindow() {
    const t = window.__TAURI__;
    return t && t.window && typeof t.window.getCurrentWindow === 'function' ? t.window.getCurrentWindow() : null;
}

async function enterHud() {
    const appWin = tauriWindow(), body = document.body;
    if (window.innerHeight > 200) {
        savedNormalPhysicalSize = { width: Math.max(600, window.innerWidth || 1100), height: Math.max(400, window.innerHeight || 620) };
        if (appWin) {
            try {
                const pos = await appWin.outerPosition();
                if (pos && typeof pos.x === 'number') savedNormalPhysicalPos = { x: pos.x, y: pos.y };
            } catch (e) { /* it will come back where it is */ }
        }
    }
    isHudMode = true;
    isHudTempExpanded = false;
    body.classList.remove('hud-temp-expanded');
    if (!appWin) {                       // in the browser there is no window to shrink
        body.classList.add('hud-mode');
        renderHudPod();
        return;
    }

    body.classList.add('hud-morph');     // the cards over the app, which fades
    hudLastSig = '';
    renderHudPod();
    clearTimeout(hudFitTimer);
    const sz = hudTargetSize();
    const ready = appWin.setAlwaysOnTop(true).catch(() => {});
    await hudPause(90);
    await ready;
    body.classList.add('hud-mode');      // from here the app is not laid out any more: the window is free to run
    const pod = savedHudPodPhysicalPos;
    const before = await glideWindow({ width: sz.width, height: sz.height, x: pod ? pod.x : null, y: pod ? pod.y : null, corner: !pod, ms: 360 });
    if (before) hudNormalFrame = before;
    else await applyTauriWindowGeometry(sz.width, sz.height, true, savedHudPodPhysicalPos);
}

async function leaveHud() {
    const appWin = tauriWindow(), body = document.body;
    if (window.CortexDesktop && CortexDesktop.ghost()) await CortexDesktop.setGhost(false);
    isHudMode = false;
    isHudTempExpanded = false;
    if (appWin) {
        try {
            const p = await appWin.outerPosition();
            if (p && typeof p.x === 'number') savedHudPodPhysicalPos = { x: p.x, y: p.y };
        } catch (e) { /* next time it opens in the corner */ }
        document.getElementById('hud-tactical-pod')?.style.setProperty('--hud-w', `${window.innerWidth - 2}px`);
        body.classList.add('hud-morph', 'hud-out');       // the cards stay where they are and fade
        const f = hudNormalFrame;
        const moved = f ? await glideWindow({ physical: true, width: f.width, height: f.height, x: f.x, y: f.y, ms: 360, maximize: f.maximized }) : null;
        if (!moved) await applyTauriWindowGeometry(savedNormalPhysicalSize ? savedNormalPhysicalSize.width : 1100, savedNormalPhysicalSize ? savedNormalPhysicalSize.height : 620, false, savedNormalPhysicalPos);
        else appWin.setAlwaysOnTop(false).catch(() => {});
        body.classList.add('hud-back');                   // the app comes back with a short fade
        setTimeout(() => body.classList.remove('hud-back'), 200);
    }
    body.classList.remove('hud-mode', 'hud-temp-expanded', 'hud-morph', 'hud-out');
    renderQuadrantLayout();
}

async function setHudTemporaryExpansion(shouldExpand) {
    if (!isHudMode) return;
    const w = savedNormalPhysicalSize ? savedNormalPhysicalSize.width : 1100;
    const h = savedNormalPhysicalSize ? savedNormalPhysicalSize.height : 620;

    if (shouldExpand && !isHudTempExpanded) {
        isHudTempExpanded = true;
        document.body.classList.add('hud-temp-expanded');
        const f = hudNormalFrame;
        const pod = f ? await glideWindow({ physical: true, width: f.width, height: f.height, x: f.x, y: f.y, ms: 220 }) : null;
        if (pod) savedHudPodPhysicalPos = { x: pod.x, y: pod.y };
        else await applyTauriWindowGeometry(w, h, true, savedNormalPhysicalPos);
    } else if (!shouldExpand && isHudTempExpanded) {
        isHudTempExpanded = false;
        document.body.classList.remove('hud-temp-expanded');
        const sz = hudPodSize(), p = savedHudPodPhysicalPos;
        const moved = await glideWindow({ width: sz.width, height: sz.height, x: p ? p.x : null, y: p ? p.y : null, corner: !p, ms: 220 });
        if (!moved) await applyTauriWindowGeometry(sz.width, sz.height, true, p);
        scheduleHudFit(30);
    }
}

document.addEventListener('keydown', (e) => {
    if (!CortexKeys.appKeys()) return;     // T, H, V: not in the dock nor in a widget
    if (e.altKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        toggleHudMode();
        return;
    }

    if (CortexKeys.isTyping(e)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    const termOverlay = document.getElementById('terminalOverlay');
    if (termOverlay && termOverlay.classList.contains('show')) return;

    const qsModal = document.getElementById('quickSwitcherModal');
    if (qsModal && qsModal.style.display === 'flex' && (e.key === 'v' || e.key === 'V')) {
        e.preventDefault();
        closeModals();
        return;
    }

    const anyModalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');
    if (anyModalOpen) return;

    if ((e.key === 't' || e.key === 'T') && window.__TAURI__ && typeof toggleTransparent === 'function') {
        e.preventDefault();
        toggleTransparent();
    } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        toggleHudMode();
    } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        if (typeof openQuickSwitcherModal === 'function') openQuickSwitcherModal();
    }
});