// --- js/core/navigator.js ---
// APP SHELL NAVIGATION
//
// Cortex has two ways to look at things:
//   1. SECTIONS (default) — Today · Plan · Notes · Study · Money · Health.
//      Each section shows one module at a time, with tabs when it has more than one.
//   2. TILES — the free-form tiling dashboard (drag, split, saved views).
//
// Desktop: left rail. Phone (≤ 768px wide, automatic): bottom bar + "More" sheet.
// Built on top of the existing tiling engine (layoutTree + renderQuadrantLayout),
// so every module keeps working unchanged.

const NAV_SECTIONS = {
    today:  { label: 'Today',  tabs: [{ key: 'today', label: 'Overview' }, { key: 'tasks', label: 'Tasks' }, { key: 'review', label: 'Weekly review' }] },
    plan:   { label: 'Plan',   tabs: [{ key: 'plan', label: 'Day' }, { key: 'planner', label: 'Week' }, { key: 'calendar', label: 'Calendar' }] },
    notes:  { label: 'Notes',  tabs: [{ key: 'notes', label: 'Notes' }] },
    study:  { label: 'Study',  tabs: [{ key: 'uni', label: 'University' }, { key: 'math', label: 'Math' }, { key: 'reading', label: 'Reading' }] },
    money:  { label: 'Money',  tabs: [{ key: 'money', label: 'Money' }] },
    health: { label: 'Health', tabs: [{ key: 'gym', label: 'Gym' }, { key: 'diet', label: 'Diet' }, { key: 'streak', label: 'Streak' }] }
};
const NAV_ORDER = ['today', 'plan', 'notes', 'study', 'money', 'health'];
const NAV_STATE_KEY = 'cortex_nav_state';
const NAV_TILES_KEY = 'cortex_tiles_tree';
const NAV_MOBILE_BREAKPOINT = 768;

let navState = (function () {
    try {
        const s = JSON.parse(cortexStore.getItem(NAV_STATE_KEY) || 'null');
        if (s && (s.mode === 'tiles' || NAV_SECTIONS[s.section])) return Object.assign({ lastTab: {} }, s);
    } catch (e) { /* ignore */ }
    return { mode: 'section', section: 'today', lastTab: {}, lastSub: {} };
})();
if (!navState.lastSub) navState.lastSub = {};

// Sub-modules of a "container" module (e.g. University → Roadmap, Lectures...)
function getSubmodulesOf(tabKey) {
    const subs = (typeof MACRO_SUBMODULES_MAP !== 'undefined' && MACRO_SUBMODULES_MAP[tabKey]) || [];
    return subs.filter(k => k !== tabKey && typeof dashboardModules !== 'undefined' && dashboardModules[k]);
}
function shortModuleName(key) {
    const n = (dashboardModules[key] && dashboardModules[key].name) || key;
    return n.replace(/^.*?:\s*/, '');
}

// ------------------------------------------------------------------
// Optional modules: each tab except Today's can be switched off.
// Switching off only hides it; the data stays and comes back when switched on.
// ------------------------------------------------------------------
const MODULES_KEY = 'cortex_modules';
const OPTIONAL_MODULES = [
    { key: 'plan', section: 'plan', label: 'Day plan', desc: 'Timeline of your day with fixed blocks and routines' },
    { key: 'planner', section: 'plan', label: 'Week planner', desc: 'Seven days side by side, with ghost layers' },
    { key: 'calendar', section: 'plan', label: 'Calendar', desc: 'Month grid and events' },
    { key: 'notes', section: 'notes', label: 'Notes', desc: 'Folders, quick capture, links between notes' },
    { key: 'uni', section: 'study', label: 'University', desc: 'Exams, credits, exam dates, study pace' },
    { key: 'math', section: 'study', label: 'Math practice', desc: 'Problem sets and mental math drills' },
    { key: 'reading', section: 'study', label: 'Reading', desc: 'The book you are reading, pages per night, reading goals' },
    { key: 'money', section: 'money', label: 'Money', desc: 'Your bank balance and movements, piggy banks, spending analysis, subscriptions' },
    { key: 'gym', section: 'health', label: 'Gym', desc: 'Workout splits and progressive weights' },
    { key: 'diet', section: 'health', label: 'Diet', desc: 'Meals, macros and body weight' },
    { key: 'streak', section: 'health', label: 'Streak', desc: 'Consistency grid and focus hours' }
];
// Labs: personal or advanced integrations, off by default for new users
const LAB_MODULES = [
    { key: 'lab_bridge', label: 'Calendar and bank email bridge', desc: 'Google Apps Script bridge: Google/Apple calendars and bank notification emails' }
];
function labAutoDefault(key) {
    try {
        if (key === 'lab_bridge') return Boolean(cortexStore.getItem('cortex_bridge_url'));
    } catch (e) { /* ignore */ }
    return false;
}
function isLabEnabled(key) {
    if (typeof enabledModules !== 'undefined' && typeof enabledModules[key] === 'boolean') return enabledModules[key];
    return labAutoDefault(key);
}
function applyLabClasses() {
    document.body.classList.toggle('lab-bridge-off', !isLabEnabled('lab_bridge'));
}
window.isLabEnabled = isLabEnabled;

let enabledModules = (function () {
    try {
        const v = JSON.parse(cortexStore.getItem(MODULES_KEY) || 'null');
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
})();

function isModuleEnabled(key) {
    return !OPTIONAL_MODULES.some(m => m.key === key) || enabledModules[key] !== false;
}
function visibleTabs(secKey) {
    const s = NAV_SECTIONS[secKey];
    return s ? s.tabs.filter(t => isModuleEnabled(t.key)) : [];
}
function isSectionEnabled(secKey) { return visibleTabs(secKey).length > 0; }
function visibleSections() { return NAV_ORDER.filter(isSectionEnabled); }

function setModuleEnabled(key, on) {
    enabledModules[key] = Boolean(on);
    cortexStore.setItem(MODULES_KEY, JSON.stringify(enabledModules));
    if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    afterModulesChanged();
}
// Called by cloud-sync when another device changed the selection
function applyEnabledModules(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    enabledModules = Object.assign({}, obj);
    cortexStore.setItem(MODULES_KEY, JSON.stringify(enabledModules));
    afterModulesChanged();
}
function afterModulesChanged() {
    applyLabClasses();
    if (navState.mode === 'section') {
        const tab = navState.lastTab[navState.section];
        if (!isSectionEnabled(navState.section) || (tab && !isModuleEnabled(tab))) navigateToSection(navState.section);
        else renderNavChrome();
    } else {
        renderNavChrome();
    }
    if (typeof renderTodayModule === 'function') renderTodayModule();
}
window.isModuleEnabled = isModuleEnabled;
window.isSectionEnabled = isSectionEnabled;

function openModulesPanel() {
    closeMoreSheet();
    const root = document.getElementById('modals-root');
    if (!root) return;
    document.getElementById('modules-panel')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'modules-panel';
    wrap.className = 'modules-overlay';
    const groups = NAV_ORDER.filter(k => k !== 'today').map(sec => {
        const mods = OPTIONAL_MODULES.filter(m => m.section === sec);
        return `
            <div class="modules-group">
                <div class="modules-group-title">${NAV_SECTIONS[sec].label}</div>
                ${mods.map(m => `
                    <label class="modules-row" for="mod-${m.key}">
                        <input type="checkbox" id="mod-${m.key}" data-mod="${m.key}" ${isModuleEnabled(m.key) ? 'checked' : ''}>
                        <span class="modules-name">${m.label}</span>
                        <span class="modules-desc">${m.desc}</span>
                    </label>`).join('')}
            </div>`;
    }).join('');
    const labs = `
            <div class="modules-group">
                <div class="modules-group-title">Labs</div>
                ${LAB_MODULES.map(m => `
                    <label class="modules-row" for="mod-${m.key}">
                        <input type="checkbox" id="mod-${m.key}" data-mod="${m.key}" ${isLabEnabled(m.key) ? 'checked' : ''}>
                        <span class="modules-name">${m.label}</span>
                        <span class="modules-desc">${m.desc}</span>
                    </label>`).join('')}
            </div>`;
    wrap.innerHTML = `
        <div class="modules-panel" role="dialog" aria-modal="true" aria-labelledby="modules-title">
            <div class="modules-head">
                <span id="modules-title" class="section-label">Modules</span>
                <button type="button" class="hdr-icon" data-close aria-label="Close">×</button>
            </div>
            <p class="modules-intro">Turn on only what you use. Today is always on. Switching a module off hides it everywhere; your data stays and comes back when you switch it on again.</p>
            ${groups}
            ${labs}
            <div class="modules-foot"><button type="button" class="btn btn-primary btn-sm" data-close>Done</button></div>
        </div>`;
    wrap.addEventListener('click', (e) => {
        if (e.target === wrap || e.target.closest('[data-close]')) wrap.remove();
    });
    wrap.addEventListener('change', (e) => {
        const cb = e.target.closest('[data-mod]');
        if (cb) setModuleEnabled(cb.dataset.mod, cb.checked);
    });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') wrap.remove(); });
    root.appendChild(wrap);
    wrap.querySelector('input')?.focus();
}
window.openModulesPanel = openModulesPanel;

function saveNavState() {
    cortexStore.setItem(NAV_STATE_KEY, JSON.stringify(navState));
}

function findSectionForModule(modKey) {
    const leaf = String(modKey || '');
    for (const secKey of NAV_ORDER) {
        const sec = NAV_SECTIONS[secKey];
        for (const tab of sec.tabs) {
            if (tab.key === leaf) return { secKey, tabKey: tab.key };
            const subs = (typeof MACRO_SUBMODULES_MAP !== 'undefined' && MACRO_SUBMODULES_MAP[tab.key]) || [];
            if (subs.includes(leaf)) return { secKey, tabKey: tab.key };
        }
    }
    return null;
}

// ------------------------------------------------------------------
// Rendering a section / tiles
// ------------------------------------------------------------------

let skipSectionPersist = false;

function mountModuleForNav(modKey) {
    skipSectionPersist = true;
    try { mountModuleForNavInner(modKey); } finally { skipSectionPersist = false; }
}

function mountModuleForNavInner(modKey) {
    if (typeof isHudMode !== 'undefined' && isHudMode && typeof toggleHudMode === 'function') toggleHudMode(false);
    if (typeof isMobileViewMode !== 'undefined' && isMobileViewMode && typeof mountMobileSingleModule === 'function') {
        mountMobileSingleModule(modKey);
        return;
    }
    const sub = navState.lastSub[modKey];
    if (sub && sub !== 'all' && dashboardModules[sub]) {
        layoutTree = makePaneNode(sub);
    } else {
        layoutTree = (typeof isMacroContainerKey === 'function' && isMacroContainerKey(modKey))
            ? getMacroDefaultSubtree(modKey)
            : makePaneNode(modKey);
    }
    renderQuadrantLayout();
}

function navigateToSub(subKey) {
    const tab = navState.lastTab[navState.section];
    if (!tab) return;
    // one single view is not something you arrange: leave the editing first (it saves the overview)
    if (subKey !== 'all' && typeof isLayoutEditMode !== 'undefined' && isLayoutEditMode && typeof toggleLayoutEditMode === 'function') toggleLayoutEditMode(false);
    navState.lastSub[tab] = subKey;
    saveNavState();
    mountModuleForNav(tab);
    renderSectionTabs();
}

function rememberTilesLayout() {
    if (navState.mode === 'tiles' && typeof layoutTree !== 'undefined' && layoutTree) {
        cortexStore.setItem(NAV_TILES_KEY, JSON.stringify(layoutTree));
    }
}

function navigateToSection(secKey, tabKey = null) {
    if (!NAV_SECTIONS[secKey]) return;
    // A switched-off section falls back to Today; a switched-off tab to the first one still on
    if (!isSectionEnabled(secKey)) { secKey = 'today'; tabKey = null; }
    const vis = visibleTabs(secKey);
    // leave the editing while navState still points at the tab you were arranging
    if (typeof isLayoutEditMode !== 'undefined' && isLayoutEditMode && typeof toggleLayoutEditMode === 'function') toggleLayoutEditMode(false);
    rememberTilesLayout();
    let tab = tabKey || navState.lastTab[secKey] || vis[0].key;
    if (!vis.some(t => t.key === tab)) tab = vis[0].key;
    const changed = navState.mode !== 'section' || navState.section !== secKey || navState.lastTab[secKey] !== tab;
    navState.mode = 'section';
    navState.section = secKey;
    navState.lastTab[secKey] = tab;
    saveNavState();
    if (window.CortexUsage) CortexUsage.enter(tab);
    document.body.classList.remove('tiles-mode');
    mountModuleForNav(tab);
    renderNavChrome();
    closeMoreSheet();
    const content = document.getElementById('app-content-wrapper');
    if (content) content.scrollTop = 0;
    // a new section comes in with a short fade: not on every redraw
    if (changed && content && window.CortexMotion && !CortexMotion.reduced()) {
        content.classList.remove('cx-enter');
        void content.offsetWidth;
        content.classList.add('cx-enter');
        clearTimeout(content._enterT);
        content._enterT = setTimeout(() => content.classList.remove('cx-enter'), 160);
    }
}

function navigateToTiles() {
    navState.mode = 'tiles';
    saveNavState();
    document.body.classList.add('tiles-mode');
    closeMoreSheet();
    if (typeof isMobileViewMode !== 'undefined' && isMobileViewMode) {
        // On a phone, tiles = your saved views (one module at a time)
        if (typeof openQuickSwitcherModal === 'function') openQuickSwitcherModal();
        renderNavChrome();
        return;
    }
    let saved = null;
    try { saved = JSON.parse(cortexStore.getItem(NAV_TILES_KEY) || 'null'); } catch (e) { saved = null; }
    layoutTree = saved || (typeof DEFAULT_LAYOUT_TREE !== 'undefined' ? JSON.parse(JSON.stringify(DEFAULT_LAYOUT_TREE)) : makePaneNode('today'));
    renderQuadrantLayout();
    renderNavChrome();
}

// Keep the saved tiles layout in sync while the user rearranges tiles
(function hookTilesPersistence() {
    if (typeof renderQuadrantLayout !== 'function') return;
    const orig = renderQuadrantLayout;
    window.renderQuadrantLayout = renderQuadrantLayout = function (...args) {
        const r = orig.apply(this, args);
        if (navState.mode === 'tiles' && !(typeof isMobileViewMode !== 'undefined' && isMobileViewMode)) rememberTilesLayout();
        else persistSectionLayout();
        return r;
    };
})();

// ------------------------------------------------------------------
// Arranging a section (E): the tab's overview is saved as you change it (macroDefaultTrees, synced)
// ------------------------------------------------------------------
function layoutShape(node) {
    if (!node) return null;
    if (node.type === 'pane') return node.module;
    return [node.dir, Math.round((node.ratio || 0.5) * 100), (node.children || []).map(layoutShape)];
}
function persistSectionLayout() {
    if (skipSectionPersist || navState.mode !== 'section') return;
    if (typeof isLayoutEditMode === 'undefined' || !isLayoutEditMode || !layoutTree) return;
    if (typeof isMobileViewMode !== 'undefined' && isMobileViewMode) return;
    const tab = navState.lastTab[navState.section];
    if (!tab || typeof macroDefaultTrees === 'undefined') return;
    const shape = JSON.stringify(layoutShape(layoutTree));
    const current = macroDefaultTrees[tab] || (typeof getMacroDefaultSubtree === 'function' ? getMacroDefaultSubtree(tab) : null);
    if (shape === JSON.stringify(layoutShape(current))) return;
    macroDefaultTrees[tab] = JSON.parse(JSON.stringify(layoutTree));
    saveMacroDefaultTrees();
    if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    if (navState.lastSub[tab] && navState.lastSub[tab] !== 'all') { navState.lastSub[tab] = 'all'; saveNavState(); }
    renderSectionTabs();
}
function prepareSectionEdit() {
    if (navState.mode !== 'section' || (typeof isMobileViewMode !== 'undefined' && isMobileViewMode)) return;
    const tab = navState.lastTab[navState.section];
    if (tab && navState.lastSub[tab] && navState.lastSub[tab] !== 'all') {
        navState.lastSub[tab] = 'all';
        saveNavState();
        mountModuleForNav(tab);
        renderSectionTabs();
    }
}
function resetSectionLayout() {
    const tab = navState.lastTab[navState.section];
    if (!tab) return;
    if (typeof macroDefaultTrees !== 'undefined' && macroDefaultTrees[tab]) {
        delete macroDefaultTrees[tab];
        saveMacroDefaultTrees();
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    }
    navState.lastSub[tab] = 'all';
    saveNavState();
    mountModuleForNav(tab);
    renderNavChrome();
    if (typeof renderEditDockChips === 'function') renderEditDockChips();
    if (typeof showToast === 'function') showToast('[LAYOUT] Back to the original arrangement');
}
window.persistSectionLayout = persistSectionLayout;
window.prepareSectionEdit = prepareSectionEdit;
window.resetSectionLayout = resetSectionLayout;

// Saving or deleting a view updates the list of views in the rail
['saveCurrentWorkspacePreset', 'deleteWorkspacePreset'].forEach(fn => {
    const orig = window[fn];
    if (typeof orig !== 'function') return;
    window[fn] = function (...args) {
        const r = orig.apply(this, args);
        try { renderNavChrome(); } catch (e) { /* rail not ready yet */ }
        return r;
    };
});

// Commands / old code that set a view directly (e.g. "show money") → keep the nav in sync
(function hookSetModulesView() {
    if (typeof setModulesView !== 'function') return;
    const orig = setModulesView;
    window.setModulesView = setModulesView = function (keys, ...rest) {
        const list = (keys || []).filter(Boolean);
        if (list.length === 1) {
            const hit = findSectionForModule(list[0]);
            if (hit) {
                navigateToSection(hit.secKey, hit.tabKey);
                return true;
            }
        }
        // More than one module = a custom arrangement → tiles
        navState.mode = 'tiles';
        saveNavState();
        document.body.classList.add('tiles-mode');
        const r = orig.call(this, keys, ...rest);
        renderNavChrome();
        return r;
    };
})();

// ------------------------------------------------------------------
// Chrome: rail, section tabs, bottom bar, more sheet
// ------------------------------------------------------------------

function renderNavChrome() {
    renderRail();
    renderSectionTabs();
    renderBottomBar();
}

// With the mouse a section opens as you press, not when you let go: about a tenth of a second sooner.
// Touch keeps the click (a press may be the start of a scroll), and so does the keyboard.
function onPress(el, fn) {
    let pressed = 0;
    el.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0 || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
        pressed = Date.now();
        fn();
    });
    el.addEventListener('click', () => {
        if (pressed && Date.now() - pressed < 1500) { pressed = 0; return; }
        fn();
    });
}

let railLessOpen = false;
function renderRail() {
    const rail = document.getElementById('app-rail');
    if (!rail) return;
    const isHere = (k) => navState.mode === 'section' && navState.section === k;
    const order = visibleSections();
    const item = (k) => {
        const active = isHere(k), n = order.indexOf(k) + 1;
        return `<button type="button" class="rail-item ${active ? 'active' : ''}" data-sec="${k}" ${active ? 'aria-current="page"' : ''}><span>${NAV_SECTIONS[k].label}</span><kbd class="rail-key" aria-hidden="true" title="Alt + ${n}">${n}</kbd></button>`;
    };
    // What you use (js/core/usage.js): the sections keep their order, only what is around them changes
    const quiet = window.CortexUsage ? CortexUsage.quietSections() : [];
    const items = visibleSections().filter(k => !quiet.includes(k)).map(item).join('');
    const folded = visibleSections().filter(k => quiet.includes(k));
    const lessHtml = folded.length ? `
            <button type="button" class="rail-item rail-quiet" data-less aria-expanded="${railLessOpen}" title="Not opened for three weeks. Open one and it goes back to its place"><span>Less used, ${folded.length}</span><span class="rail-key">${railLessOpen ? '−' : '+'}</span></button>
            ${railLessOpen ? `<div class="rail-less">${folded.map(item).join('')}</div>` : ''}` : '';
    const usual = window.CortexUsage ? CortexUsage.usualNow() : [];
    const usualHtml = usual.length ? `
        <div class="rail-group rail-usual" aria-label="What you usually open now">
            <div class="rail-label">Usually now</div>
            ${usual.map(k => `<button type="button" class="rail-item" data-usual="${k}">${escapeHtml(CortexUsage.label(k))}</button>`).join('')}
        </div>` : '';
    const presets = (typeof workspacePresets !== 'undefined' ? workspacePresets : []);
    const viewsHtml = presets.length ? `
        <div class="rail-group rail-views" aria-label="Saved views">
            <div class="rail-label">Views</div>
            ${presets.map(p => `<button type="button" class="rail-item rail-view ${navState.mode === 'tiles' && navState.preset === p.id ? 'active' : ''}" data-preset="${escapeHtml(String(p.id))}" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</button>`).join('')}
        </div>` : '';
    rail.innerHTML = `
        <div class="rail-top">
            <div class="rail-group">${items}${lessHtml}</div>
            ${usualHtml}
            ${viewsHtml}
        </div>
        <div class="rail-group rail-bottom">
            <button type="button" class="rail-item rail-quiet" data-modules title="Choose which modules you use">Modules</button>
            <button type="button" class="rail-item rail-quiet" data-account title="Sign in and sync your devices">Account</button>
            <button type="button" class="rail-item rail-quiet" data-help title="Everything Cortex does (?)">Help</button>
        </div>`;
    rail.querySelectorAll('[data-sec]').forEach(b => onPress(b, () => navigateToSection(b.dataset.sec)));
    rail.querySelectorAll('[data-usual]').forEach(b => onPress(b, () => navigateToSection(CortexUsage.sectionOf(b.dataset.usual), b.dataset.usual)));
    rail.querySelector('[data-less]')?.addEventListener('click', () => { railLessOpen = !railLessOpen; renderRail(); rail.querySelector('[data-less]')?.focus(); });
    rail.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => openSavedView(b.dataset.preset)));
    rail.querySelector('[data-modules]')?.addEventListener('click', openModulesPanel);
    rail.querySelector('[data-account]')?.addEventListener('click', () => { if (typeof openAccountPanel === 'function') openAccountPanel(); });
    rail.querySelector('[data-help]')?.addEventListener('click', () => { if (typeof openShortcutsHelp === 'function') openShortcutsHelp(); });
}

function renderSectionTabs() {
    const bar = document.getElementById('section-tabs');
    if (!bar) return;

    if (navState.mode === 'tiles') {
        const presets = (typeof workspacePresets !== 'undefined' ? workspacePresets : []);
        const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s)) : String(s));
        bar.innerHTML = `
            <span class="section-tabs-title">Tiles</span>
            <div class="section-tabs-list">
                ${presets.map(p => `<button type="button" class="section-tab" data-preset="${esc(p.id)}">${esc(p.name)}</button>`).join('')}
            </div>
            <button type="button" class="btn btn-sm" data-edit-layout>Edit layout</button>`;
        bar.hidden = false;
        bar.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
            if (typeof applyWorkspacePreset === 'function') applyWorkspacePreset(b.dataset.preset);
        }));
        bar.querySelector('[data-edit-layout]')?.addEventListener('click', () => {
            if (typeof toggleLayoutEditMode === 'function') toggleLayoutEditMode();
        });
        return;
    }

    const sec = NAV_SECTIONS[navState.section];
    const secTabs = visibleTabs(navState.section);
    const activeTab = sec && secTabs.length ? (navState.lastTab[navState.section] || secTabs[0].key) : null;
    const subs = activeTab ? getSubmodulesOf(activeTab) : [];
    const composable = activeTab && !(typeof isMobileViewMode !== 'undefined' && isMobileViewMode);
    if (!sec || (secTabs.length < 2 && subs.length < 2 && !composable)) {
        bar.hidden = true;
        bar.innerHTML = '';
        return;
    }
    // One row, whatever the section: its tabs, or (when it has only one) the views of that tab.
    // With both, the views fold into one button that says which one you are looking at.
    const phone = typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    let overview = false;
    try {
        overview = !phone && typeof getMacroDefaultSubtree === 'function' && typeof collectLeafPanes === 'function'
            && collectLeafPanes(getMacroDefaultSubtree(activeTab)).length > 1;
    } catch (e) { overview = false; }
    const views = subs.length >= 2 ? [...(overview ? [{ key: 'all', label: 'Overview' }] : []), ...subs.map(k => ({ key: k, label: shortModuleName(k) }))] : [];
    const saved = phone && typeof activeMobileModKey !== 'undefined' ? activeMobileModKey : (navState.lastSub[activeTab] || 'all');
    const view = views.find(v => v.key === saved) || views[0] || null;
    const tabsAreViews = secTabs.length < 2 && views.length > 0;
    // more views than fit in a row: the first four stay, the others are one click away
    const shown = tabsAreViews ? (views.length > 6 ? views.slice(0, 4) : views) : [];
    const folded = tabsAreViews ? views.slice(shown.length) : views;
    const inFold = view && folded.includes(view);
    const chev = '<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4"><path d="m2 3.5 3 3 3-3"/></svg>';
    const tabBtn = (on, attr, label) => `<button type="button" role="tab" class="section-tab ${on ? 'active' : ''}" aria-selected="${on}" ${attr}>${label}</button>`;
    const editing = typeof isLayoutEditMode !== 'undefined' && isLayoutEditMode;
    const onToday = activeTab === 'today' && window.CortexToday;
    const arranging = onToday ? CortexToday.isArranging() : editing;
    bar.hidden = false;
    bar.innerHTML = `
        <div class="section-tabs-list" role="tablist" aria-label="${sec.label}">
            ${tabsAreViews ? shown.map(v => tabBtn(v === view, `data-sub="${v.key}"`, v.label)).join('') : secTabs.length > 1 ? secTabs.map(t => tabBtn(t.key === activeTab, `data-tab="${t.key}"`, t.label)).join('') : ''}
            ${tabsAreViews && folded.length ? `<button type="button" class="section-tab ${inFold ? 'active' : ''}" data-views aria-haspopup="menu" aria-expanded="false">${inFold ? view.label : 'More'} ${chev}</button>` : ''}
        </div>
        ${!tabsAreViews && folded.length ? `<button type="button" class="section-view" data-views aria-haspopup="menu" aria-expanded="false" title="The views of ${escapeHtml((secTabs.find(t => t.key === activeTab) || sec).label)}">${view ? view.label : 'Views'} ${chev}</button>` : ''}
        ${phone ? '' : `<button type="button" class="section-compose ${arranging ? 'active' : ''}" data-edit-layout title="Arrange this page your way (E)">${arranging ? 'Done' : 'Arrange'}</button>`}`;
    bar.querySelector('[data-edit-layout]')?.addEventListener('click', () => { arrangeHere(); renderSectionTabs(); });
    bar.querySelectorAll('[data-tab]').forEach(b => onPress(b, () => navigateToSection(navState.section, b.dataset.tab)));
    const openView = (k) => { if (phone && typeof mountMobileSingleModule === 'function') { mountMobileSingleModule(k, false); renderSectionTabs(); } else navigateToSub(k); };
    bar.querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => openView(b.dataset.sub)));
    const more = bar.querySelector('[data-views]');
    more?.addEventListener('click', () => openViewMenu(more, folded, view, openView));
    // the tab you are on is always in sight (the row scrolls on the phone)
    const act = bar.querySelector('.section-tab.active'), list = bar.querySelector('.section-tabs-list');
    if (act && list && list.scrollWidth > list.clientWidth) list.scrollLeft = Math.max(0, act.offsetLeft - list.offsetLeft - 24);
}

// The views that do not have a tab of their own
function openViewMenu(btn, views, current, pick) {
    const old = document.getElementById('view-menu');
    if (old) { old.remove(); if (old.dataset.of === btn.textContent) return; }
    const menu = document.createElement('div');
    menu.id = 'view-menu';
    menu.className = 'view-menu';
    menu.dataset.of = btn.textContent;
    menu.setAttribute('role', 'menu');
    menu.innerHTML = views.map(v => `<button type="button" role="menuitemradio" aria-checked="${v === current}" class="${v === current ? 'active' : ''}" data-view="${v.key}">${v.label}</button>`).join('');
    document.body.appendChild(menu);
    const r = btn.getBoundingClientRect();
    menu.style.top = `${r.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
    btn.setAttribute('aria-expanded', 'true');
    const close = () => { menu.remove(); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', keys, true); };
    const away = (e) => { if (!menu.contains(e.target) && !btn.contains(e.target)) close(); };
    const items = [...menu.querySelectorAll('button')];
    const keys = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    };
    menu.addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) { close(); pick(b.dataset.view); } });
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', keys, true);
    (menu.querySelector('.active') || items[0])?.focus({ preventScroll: true });
}

// E, or "Arrange": on Today you move its cards, anywhere else the panes of the tab
function arrangeHere() {
    const onToday = navState.mode === 'section' && navState.section === 'today' && (navState.lastTab.today || 'today') === 'today';
    const editing = typeof isLayoutEditMode !== 'undefined' && isLayoutEditMode;
    if (onToday && !editing && window.CortexToday) { CortexToday.arrange(); return; }
    if (typeof toggleLayoutEditMode === 'function') toggleLayoutEditMode();
}

// ------------------------------------------------------------------
// The dock: floating glass at the bottom. On the phone always, on a computer if you choose it
// (Settings → Appearance). It holds Today, the sections you chose or use most, the command bar and More.
// ------------------------------------------------------------------
const isPhoneNow = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
const dockOn = () => isPhoneNow() || (typeof getPref === 'function' && getPref('nav') === 'dock');
function dockSections() {
    const others = visibleSections().filter(k => k !== 'today');
    const own = (typeof getPref === 'function' ? getPref('dock') : []).filter(k => others.includes(k));
    if (own.length) return { slots: own, inMore: others.filter(k => !own.includes(k)) };
    if (!isPhoneNow()) return { slots: others, inMore: [] };
    const picked = window.CortexUsage ? CortexUsage.slots().filter(k => others.includes(k)) : [];
    const use = picked.concat(others.filter(k => !picked.includes(k))).slice(0, 3);
    const slots = others.filter(k => use.includes(k));            // the sections keep their usual order
    return { slots, inMore: others.filter(k => !slots.includes(k)) };
}
const phoneSections = dockSections;

const ICON_CMD = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m4 6 4 4-4 4M10 14h6"/></svg>';

function renderBottomBar() {
    const nav = document.getElementById('mobile-bottom-nav');
    if (!nav) return;
    document.body.classList.toggle('has-dock', dockOn());
    if (!dockOn()) { nav.style.display = 'none'; nav.innerHTML = ''; return; }
    nav.style.display = 'flex';
    const isActive = (k) => navState.mode === 'section' && navState.section === k;
    const { slots, inMore } = dockSections();
    const moreActive = navState.mode === 'tiles' || inMore.includes(navState.section);
    const tab = (k) => `<button type="button" class="dock-item ${isActive(k) ? 'active' : ''}" data-sec="${k}" ${isActive(k) ? 'aria-current="page"' : ''}>${NAV_SECTIONS[k].label}</button>`;
    nav.innerHTML = `
        ${tab('today')}${slots.map(tab).join('')}
        <button type="button" class="dock-item ${moreActive ? 'active' : ''}" data-more aria-haspopup="dialog">More</button>
        <button type="button" class="dock-item dock-cmd" data-cmd aria-label="Type a command, a sentence or a search" title="Command bar (Ctrl K)">${ICON_CMD}</button>`;
    nav.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => navigateToSection(b.dataset.sec)));
    nav.querySelector('[data-cmd]')?.addEventListener('click', () => { if (typeof openTerminal === 'function') openTerminal(); });
    nav.querySelector('[data-more]')?.addEventListener('click', toggleMoreSheet);
    if (window.CortexGlass) CortexGlass.refresh();
}

// ------------------------------------------------------------------
// Saved views in the rail
// ------------------------------------------------------------------
function openSavedView(presetId) {
    rememberTilesLayout();
    navState.mode = 'tiles';
    navState.preset = presetId;
    saveNavState();
    document.body.classList.add('tiles-mode');
    if (typeof applyWorkspacePreset === 'function') applyWorkspacePreset(presetId);
    renderNavChrome();
}


function toggleMoreSheet() {
    const sheet = document.getElementById('more-sheet');
    if (!sheet) return;
    if (!sheet.hidden) { closeMoreSheet(); return; }
    const item = (attrs, label, hint = '') =>
        `<button type="button" class="more-item" ${attrs}><span>${label}</span>${hint ? `<span class="dim">${hint}</span>` : ''}</button>`;
    const hints = { plan: 'Day · week · calendar', notes: 'Folders · graph', study: 'University · math · reading', money: 'Balance · bills', health: 'Gym · diet · streak' };
    const { inMore } = phoneSections();
    sheet.innerHTML = `
        <div class="more-panel" role="dialog" aria-label="More">
            ${inMore.map(k => item(`data-sec="${k}"`, NAV_SECTIONS[k].label, hints[k] || '')).join('')}
            ${inMore.length ? '<div class="more-sep"></div>' : ''}
            ${item('data-act="account"', 'Account and sync', 'Sign in on your devices')}
            ${item('data-act="modules"', 'Modules', 'Choose what you use')}
            ${isPhoneNow() ? item('data-act="undo"', 'Undo', 'The last change') : ''}
            ${(typeof workspacePresets !== 'undefined' ? workspacePresets : []).length ? item('data-act="views"', 'Saved views', 'Your own arrangements') : ''}
            ${item('data-act="note"', 'Quick note')}
            ${item('data-act="settings"', 'Settings')}
            ${item('data-act="help"', 'Help', 'Everything Cortex does')}
        </div>`;
    sheet.hidden = false;
    sheet.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => navigateToSection(b.dataset.sec)));
    const acts = {
        views: () => navigateToTiles(),
        undo: () => { closeMoreSheet(); if (typeof performGlobalUndo === 'function') performGlobalUndo(); },
        note: () => { closeMoreSheet(); if (typeof openQuickNoteModal === 'function') openQuickNoteModal(); },
        settings: () => { closeMoreSheet(); if (typeof openSettingsModal === 'function') openSettingsModal(); },
        help: () => { closeMoreSheet(); if (typeof openShortcutsHelp === 'function') openShortcutsHelp(); },
        modules: () => openModulesPanel(),
        account: () => { closeMoreSheet(); if (typeof openAccountPanel === 'function') openAccountPanel(); }
    };
    sheet.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => acts[b.dataset.act]()));
}

function closeMoreSheet() {
    const sheet = document.getElementById('more-sheet');
    if (sheet) { sheet.hidden = true; sheet.innerHTML = ''; }
}

// ------------------------------------------------------------------
// Automatic desktop ↔ phone layout (no more [DESK]/[MOB] toggle)
// ------------------------------------------------------------------

function applyResponsiveMode(initial = false) {
    const wantMobile = window.innerWidth <= NAV_MOBILE_BREAKPOINT;
    if (typeof isMobileViewMode === 'undefined') return;
    // Desktop HUD pod shrinks the window on purpose: that's not a phone, leave the layout alone
    if (typeof isHudMode !== 'undefined' && isHudMode) return;
    if (!initial && wantMobile === isMobileViewMode) return;
    // phone ↔ computer while arranging: stop arranging first, so a phone view is never saved as a layout
    if (!initial && typeof isLayoutEditMode !== 'undefined' && isLayoutEditMode && typeof toggleLayoutEditMode === 'function') {
        skipSectionPersist = true;
        try { toggleLayoutEditMode(false); } finally { skipSectionPersist = false; }
    }
    isMobileViewMode = wantMobile;
    document.body.classList.toggle('mobile-view-mode', wantMobile);
    if (typeof hideMobileGymQuickStepper === 'function' && !wantMobile) hideMobileGymQuickStepper();
    // Settings → General → Start screen
    if (initial && typeof getPref === 'function') {
        const start = getPref('startScreen');
        if (start && start !== 'last' && NAV_SECTIONS[start] && isSectionEnabled(start)) {
            navState.mode = 'section';
            navState.section = start;
        }
    }
    restoreNavView();
    // Show/hide the phone-only bars (top date strip, bottom bar)
    if (typeof syncMobileModeUI === 'function') syncMobileModeUI();
    renderNavChrome();
}

function restoreNavView() {
    if (navState.mode === 'tiles' && !isMobileViewMode) navigateToTiles();
    else navigateToSection(NAV_SECTIONS[navState.section] ? navState.section : 'today');
}

window.addEventListener('DOMContentLoaded', () => {
    // Window controls (minimize/close) only make sense in the desktop app
    document.body.classList.toggle('is-tauri', Boolean(window.__TAURI__));
    applyLabClasses();

    // The old manual switch is gone: layout follows the window width
    cortexStore.removeItem('cortex_force_mobile');
    applyResponsiveMode(true);

    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => applyResponsiveMode(false), 150);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeMoreSheet();
        // Alt+1..6 → sections, Alt+0 → tiles
        if (e.altKey && !e.ctrlKey && !e.metaKey) {
            const n = parseInt(e.key, 10);
            const vis = visibleSections();
            if (n >= 1 && n <= vis.length) { e.preventDefault(); navigateToSection(vis[n - 1]); }
            if (e.key === '0') { e.preventDefault(); navigateToTiles(); }
        }
    });
    document.getElementById('more-sheet')?.addEventListener('click', (e) => {
        if (e.target.id === 'more-sheet') closeMoreSheet();
    });
});
