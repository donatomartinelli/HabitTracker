// --- js/core/navigator.js ---
// APP SHELL NAVIGATION
//
// Cortex has two ways to look at things:
//   1. SECTIONS (default) — Today · Plan · Notes · Study · Money · Gym · Food.
//      Each section shows one module at a time, with tabs when it has more than one.
//   2. TILES — the free-form tiling dashboard (drag, split, saved views).
//
// The menu is the dock: floating glass at the bottom, on the computer and on the phone (≤ 768px wide, automatic).
// Built on top of the existing tiling engine (layoutTree + renderQuadrantLayout),
// so every module keeps working unchanged.

const NAV_SECTIONS = {
    today:  { label: 'Today',  tabs: [{ key: 'today', label: 'Overview' }, { key: 'tasks', label: 'Tasks' }, { key: 'review', label: 'Weekly review' }] },
    plan:   { label: 'Plan',   tabs: [{ key: 'plan', label: 'Day' }, { key: 'planner', label: 'Week' }, { key: 'calendar', label: 'Calendar' }] },
    notes:  { label: 'Notes',  tabs: [{ key: 'notes', label: 'Notes' }] },
    study:  { label: 'Study',  tabs: [{ key: 'uni', label: 'University' }, { key: 'reading', label: 'Reading' }] },
    anki:   { label: 'Anki',   tabs: [{ key: 'anki', label: 'Anki' }] },
    money:  { label: 'Money',  tabs: [{ key: 'money', label: 'Money' }] },
    gym:    { label: 'Gym',    tabs: [{ key: 'gym', label: 'Gym' }] },
    food:   { label: 'Food',   tabs: [{ key: 'diet', label: 'Food' }] },
    ai:     { label: 'AI',     tabs: [{ key: 'ai', label: 'Chats' }] }
};
const NAV_ORDER = ['today', 'plan', 'notes', 'study', 'anki', 'money', 'gym', 'food', 'ai'];
// Gym and food were one section, Health, until December 2026: what pointed at it points at the one you were on
const OLD_SECTIONS = { health: (tab) => (tab === 'diet' ? 'food' : 'gym') };
const NAV_STATE_KEY = 'cortex_nav_state';
const NAV_TILES_KEY = 'cortex_tiles_tree';
const NAV_MOBILE_BREAKPOINT = 768;

let navState = (function () {
    try {
        const s = JSON.parse(cortexStore.getItem(NAV_STATE_KEY) || 'null');
        if (s && OLD_SECTIONS[s.section]) {
            const tab = (s.lastTab || {})[s.section];
            s.section = OLD_SECTIONS[s.section](tab);
            if (s.lastTab) delete s.lastTab.health;
        }
        if (s && (s.mode === 'tiles' || NAV_SECTIONS[s.section])) return Object.assign({ lastTab: {} }, s);
    } catch (e) { /* ignore */ }
    return { mode: 'section', section: 'today', lastTab: {}, lastSub: {} };
})();
if (!navState.lastSub) navState.lastSub = {};

// Cards for Today or for a layout of yours, not pages to go to
const CARD_ONLY_VIEWS = ['notes_write'];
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
// Optional modules: each tab except Today's can be switched off, on each device by itself: the phone can
// keep only Plan and Gym while the computer has everything. What a device hides is the preference 'hidden'
// of its look (js/core/prefs.js), so the computer can change the phone's too (Settings → Modules).
// Switching off only hides it; the data stays and comes back when switched on.
// ('cortex_modules' is the old switch that hid a module everywhere: still read, written only to undo it.)
// ------------------------------------------------------------------
const MODULES_KEY = 'cortex_modules';
const OPTIONAL_MODULES = [
    { key: 'plan', section: 'plan', label: 'Day plan', desc: 'Timeline of your day with fixed blocks and routines' },
    { key: 'planner', section: 'plan', label: 'Week planner', desc: 'Seven days side by side, with your trains and timetables' },
    { key: 'calendar', section: 'plan', label: 'Calendar', desc: 'Month grid and events' },
    { key: 'notes', section: 'notes', label: 'Notes', desc: 'Folders, quick capture, links between notes' },
    { key: 'uni', section: 'study', label: 'University', desc: 'Exams, credits, exam dates, study pace' },
    { key: 'reading', section: 'study', label: 'Reading', desc: 'The book you are reading, pages per night, reading goals' },
    { key: 'anki', section: 'anki', label: 'Anki', desc: 'Your Anki decks: what is due, how much of each exam you have seen, review on the computer' },
    { key: 'money', section: 'money', label: 'Money', desc: 'Your bank balance and movements, piggy banks, spending analysis, subscriptions' },
    { key: 'gym', section: 'gym', label: 'Gym', desc: 'Workout splits and progressive weights' },
    { key: 'diet', section: 'food', label: 'Food', desc: 'Meals, macros and body weight' },
    { key: 'ai', section: 'ai', label: 'AI', desc: 'Chats with an AI that knows your Cortex and changes it, with your OK' }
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

const isOptional = (key) => OPTIONAL_MODULES.some(m => m.key === key);
// What a device hides: its own from its preferences, the others' from their looks (Settings → Modules on the computer)
function hiddenOn(kind) {
    const mine = typeof MY_KIND === 'undefined' || kind === MY_KIND;
    if (mine) return (typeof getPref === 'function' && getPref('hidden')) || {};
    const look = (typeof getPref === 'function' ? getPref('looks') : {})[kind];
    return look && look.hidden && typeof look.hidden === 'object' ? look.hidden : defaultHiddenOf(kind);
}
function isModuleOnFor(key, kind) {
    return !isOptional(key) || (enabledModules[key] !== false && hiddenOn(kind)[key] !== true);
}
function isModuleEnabled(key) {
    return isModuleOnFor(key, typeof MY_KIND !== 'undefined' ? MY_KIND : 'computer');
}
function visibleTabs(secKey) {
    const s = NAV_SECTIONS[secKey];
    return s ? s.tabs.filter(t => isModuleEnabled(t.key)) : [];
}
function isSectionEnabled(secKey) { return visibleTabs(secKey).length > 0; }
function visibleSections() { return NAV_ORDER.filter(isSectionEnabled); }

// One module on one device (kind: phone | tablet | computer; this one when left out)
function setModuleOn(key, on, kind = typeof MY_KIND !== 'undefined' ? MY_KIND : 'computer') {
    if (!isOptional(key)) { setModuleEnabled(key, on); return; }
    // the old switch hid it everywhere: it becomes hidden on each device, then this one changes
    if (enabledModules[key] === false) {
        enabledModules[key] = true;
        cortexStore.setItem(MODULES_KEY, JSON.stringify(enabledModules));
        (typeof LOOK_KINDS !== 'undefined' ? LOOK_KINDS : ['phone', 'tablet', 'computer']).forEach(k => { if (k !== kind) writeHidden(k, key, true); });
    }
    writeHidden(kind, key, !on);
    if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    afterModulesChanged();
}
function writeHidden(kind, key, hide) {
    const next = Object.assign({}, hiddenOn(kind), { [key]: hide });
    if (typeof MY_KIND === 'undefined' || kind === MY_KIND) setPref('hidden', next, { rerender: false });
    else if (typeof saveLookOf === 'function') saveLookOf(kind, { hidden: next });
}
// The labs (and the old callers, as onboarding) switch a module on or off everywhere
function setModuleEnabled(key, on) {
    if (isOptional(key) && on) {
        (typeof LOOK_KINDS !== 'undefined' ? LOOK_KINDS : []).forEach(k => { if (hiddenOn(k)[key]) writeHidden(k, key, false); });
    }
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
window.afterModulesChanged = afterModulesChanged;
window.setModuleOn = setModuleOn;
window.isModuleOnFor = isModuleOnFor;
window.isModuleEnabled = isModuleEnabled;
window.isSectionEnabled = isSectionEnabled;

// Modules (More → Modules): on the computer a switch for each device, elsewhere one for the device in your hand
function modulesHtml() {
    const kinds = typeof MY_KIND !== 'undefined' && MY_KIND === 'computer' && !window.CortexGuest ? ['phone', 'tablet', 'computer'] : [typeof MY_KIND !== 'undefined' ? MY_KIND : 'computer'];
    const many = kinds.length > 1;
    const name = (k) => (window.CortexDevices ? CortexDevices.nameOf(k) : k);
    const groups = NAV_ORDER.filter(k => k !== 'today').map(sec => {
        const mods = OPTIONAL_MODULES.filter(m => m.section === sec);
        return mods.map(m => `
            <div class="modules-row is-devices">
                <span class="modules-name">${cxIcon(sec, 16)}${m.label}</span>
                <span class="modules-desc">${m.desc}</span>
                <span class="modules-devs" role="group" aria-label="${m.label}: where it is on">
                    ${kinds.map(k => {
                        const on = isModuleOnFor(m.key, k);
                        return `<button type="button" class="modules-dev ${on ? 'is-on' : ''}" data-mod-on="${m.key}" data-kind="${k}" aria-pressed="${on}" title="${m.label} on the ${name(k).toLowerCase()}: ${on ? 'on' : 'off'}">${many ? cxIcon(k, 16) : ''}<span>${many ? name(k) : on ? 'On' : 'Off'}</span></button>`;
                    }).join('')}
                </span>
            </div>`).join('');
    }).join('');
    return { groups, many };
}

function openModulesPanel() {
    closeMoreSheet();
    const root = document.getElementById('modals-root');
    if (!root) return;
    document.getElementById('modules-panel')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'modules-panel';
    wrap.className = 'modules-overlay';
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
    const draw = () => {
        const { groups, many } = modulesHtml();
        wrap.innerHTML = `
        <div class="modules-panel" role="dialog" aria-modal="true" aria-labelledby="modules-title">
            <div class="modules-head">
                <span id="modules-title" class="section-label">Modules</span>
                <button type="button" class="hdr-icon" data-close aria-label="Close">${cxIcon('close')}</button>
            </div>
            <p class="modules-intro">${many ? 'Each device keeps only what you use on it.' : `Only on this ${(window.CortexDevices ? CortexDevices.nameOf(MY_KIND) : 'device').toLowerCase()}.`} What you switch off disappears there. Its data stays.</p>
            <div class="modules-group">${groups}</div>
            ${labs}
            <div class="modules-foot"><button type="button" class="btn btn-primary btn-sm" data-close>Done</button></div>
        </div>`;
    };
    draw();
    wrap.addEventListener('click', (e) => {
        if (e.target === wrap || e.target.closest('[data-close]')) { wrap.remove(); return; }
        const b = e.target.closest('[data-mod-on]');
        if (b) {
            setModuleOn(b.dataset.modOn, b.getAttribute('aria-pressed') !== 'true', b.dataset.kind);
            draw();
            wrap.querySelector(`[data-mod-on="${b.dataset.modOn}"][data-kind="${b.dataset.kind}"]`)?.focus();
        }
    });
    wrap.addEventListener('change', (e) => {
        const cb = e.target.closest('[data-mod]');
        if (cb) setModuleEnabled(cb.dataset.mod, cb.checked);
    });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') wrap.remove(); });
    root.appendChild(wrap);
    wrap.querySelector('button')?.focus();
}
window.modulesHtml = modulesHtml;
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
    if (window.CortexArrange) CortexArrange.stop();
    const views = ['all', ...getSubmodulesOf(tab).filter(k => !CARD_ONLY_VIEWS.includes(k))];
    const dir = views.indexOf(subKey) - views.indexOf(navState.lastSub[tab] || 'all');
    navState.lastSub[tab] = subKey;
    saveNavState();
    mountModuleForNav(tab);
    renderSectionTabs();
    if (dir) enterPage(dir);
}

function rememberTilesLayout() {
    if (navState.mode === 'tiles' && typeof layoutTree !== 'undefined' && layoutTree) {
        cortexStore.setItem(NAV_TILES_KEY, JSON.stringify(layoutTree));
    }
}

function navigateToSection(secKey, tabKey = null) {
    if (tabKey === 'streak') { secKey = 'today'; tabKey = 'review'; }     // the consistency tracker is part of the review now
    if (OLD_SECTIONS[secKey]) secKey = OLD_SECTIONS[secKey](tabKey);
    if (!NAV_SECTIONS[secKey]) return;
    // A switched-off section falls back to Today; a switched-off tab to the first one still on
    if (!isSectionEnabled(secKey)) { secKey = 'today'; tabKey = null; }
    const vis = visibleTabs(secKey);
    // put the page back together while navState still points at the tab you were arranging
    if (window.CortexArrange) CortexArrange.stop();
    rememberTilesLayout();
    let tab = tabKey || navState.lastTab[secKey] || vis[0].key;
    if (!vis.some(t => t.key === tab)) tab = vis[0].key;
    const changed = navState.mode !== 'section' || navState.section !== secKey || navState.lastTab[secKey] !== tab;
    const from = navState.mode === 'section' ? placeOf(navState.section, navState.lastTab[navState.section]) : -1;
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
    if (changed) enterPage(placeOf(secKey, tab) - from);
}

// Where a page sits, left to right: the sections as in the dock, the tabs inside them
function placeOf(secKey, tabKey) {
    const sec = NAV_SECTIONS[secKey];
    return sec ? NAV_ORDER.indexOf(secKey) * 10 + Math.max(0, sec.tabs.findIndex(t => t.key === tabKey)) : -1;
}
// A page comes in from the side it is on: from the right when you go right, from the left when you go left.
// Only when you change page, never on a redraw
function enterPage(dir) {
    const content = document.getElementById('app-content-wrapper');
    if (!content || !window.CortexMotion || CortexMotion.reduced()) return;
    content.classList.remove('cx-enter');
    void content.offsetWidth;
    content.style.setProperty('--from', dir < 0 ? '-36px' : '36px');
    content.classList.add('cx-enter');
    clearTimeout(content._enterT);
    content._enterT = setTimeout(() => content.classList.remove('cx-enter'), 420);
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
        if (window.CortexArrange) CortexArrange.restage();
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
    const current = getMacroDefaultSubtree(tab);
    if (shape === JSON.stringify(layoutShape(current))) return;
    setOwnTree(tab, layoutTree);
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
    if (ownTree(tab)) setOwnTree(tab, null);
    navState.lastSub[tab] = 'all';
    saveNavState();
    mountModuleForNav(tab);
    renderNavChrome();
}
window.persistSectionLayout = persistSectionLayout;
window.prepareSectionEdit = prepareSectionEdit;
window.resetSectionLayout = resetSectionLayout;

// Saving or deleting a view updates the list of views in More
['saveCurrentWorkspacePreset', 'deleteWorkspacePreset'].forEach(fn => {
    const orig = window[fn];
    if (typeof orig !== 'function') return;
    window[fn] = function (...args) {
        const r = orig.apply(this, args);
        try { renderNavChrome(); } catch (e) { /* not ready yet */ }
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
// Chrome: section tabs, dock, More
// ------------------------------------------------------------------

function renderNavChrome() {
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

// Arrange is a button of the header, left of Sync; while the page is loose it is the way out
function renderArrangeButton() {
    const btn = document.getElementById('btn-arrange-hdr');
    if (!btn) return;
    const on = Boolean(window.CortexArrange && CortexArrange.on());
    btn.hidden = !window.CortexArrange || !CortexArrange.allowed() || isPhoneNow();
    btn.classList.toggle('is-on', on);
    btn.innerHTML = cxIcon(on ? 'check' : 'arrange', 18);
    btn.setAttribute('aria-label', on ? 'Done arranging' : 'Arrange this page');
    btn.title = on ? 'Done (E)' : 'Arrange this page (E)';
    if (!btn.onclick) btn.onclick = () => CortexArrange.toggle();
}

function renderSectionTabs() {
    const bar = document.getElementById('section-tabs');
    if (!bar) return;
    renderArrangeButton();

    if (navState.mode === 'tiles') {
        const presets = (typeof workspacePresets !== 'undefined' ? workspacePresets : []);
        const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s)) : String(s));
        bar.innerHTML = `
            <span class="section-tabs-title">Tiles</span>
            <div class="section-tabs-list">
                ${presets.map(p => `<button type="button" class="section-tab" data-preset="${esc(p.id)}">${esc(p.name)}</button>`).join('')}
            </div>`;
        bar.hidden = false;
        bar.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
            if (typeof applyWorkspacePreset === 'function') applyWorkspacePreset(b.dataset.preset);
        }));
        return;
    }

    const sec = NAV_SECTIONS[navState.section];
    const secTabs = visibleTabs(navState.section);
    const activeTab = sec && secTabs.length ? (navState.lastTab[navState.section] || secTabs[0].key) : null;
    const subs = activeTab ? getSubmodulesOf(activeTab).filter(k => !CARD_ONLY_VIEWS.includes(k)) : [];
    if (!sec || (secTabs.length < 2 && subs.length < 2)) {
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
    const chev = cxIcon('down', 14);
    const tabBtn = (on, attr, label) => `<button type="button" role="tab" class="section-tab ${on ? 'active' : ''}" aria-selected="${on}" ${attr}>${label}</button>`;
    bar.hidden = false;
    bar.innerHTML = `
        <div class="section-tabs-list" role="tablist" aria-label="${sec.label}">
            ${tabsAreViews ? shown.map(v => tabBtn(v === view, `data-sub="${v.key}"`, v.label)).join('') : secTabs.length > 1 ? secTabs.map(t => tabBtn(t.key === activeTab, `data-tab="${t.key}"`, t.label)).join('') : ''}
            ${tabsAreViews && folded.length ? `<button type="button" class="section-tab ${inFold ? 'active' : ''}" data-views aria-haspopup="menu" aria-expanded="false">${inFold ? view.label : 'More'} ${chev}</button>` : ''}
        </div>
        ${!tabsAreViews && folded.length ? `<button type="button" class="section-view" data-views aria-haspopup="menu" aria-expanded="false" title="The views of ${escapeHtml((secTabs.find(t => t.key === activeTab) || sec).label)}">${view ? view.label : 'Views'} ${chev}</button>` : ''}`;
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

// ------------------------------------------------------------------
// The dock: floating glass at the bottom, on the computer and on the phone. It holds Today, the sections
// you chose (Settings → Appearance) or use, More and the command bar. One light pill marks where you are:
// it slides from one place to the next, and onto More while More is open.
// Every place is an icon; only the one you are in says its name.
// ------------------------------------------------------------------
const isPhoneNow = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
function dockSections() {
    const others = visibleSections().filter(k => k !== 'today');
    const own = (typeof getPref === 'function' ? getPref('dock') : []).filter(k => others.includes(k));
    if (own.length) return { slots: own, inMore: others.filter(k => !own.includes(k)) };
    // On a computer there is room for all of them: only what you have not opened for three weeks goes under More
    const quiet = window.CortexUsage ? CortexUsage.quietSections() : [];
    if (!isPhoneNow()) return { slots: others.filter(k => !quiet.includes(k)), inMore: others.filter(k => quiet.includes(k)) };
    const most = window.CortexGuest ? CortexGuest.dock : window.CortexUsage ? CortexUsage.slots() : [];
    const picked = most.filter(k => others.includes(k));
    const use = picked.concat(others.filter(k => !picked.includes(k))).slice(0, 3);
    const slots = others.filter(k => use.includes(k));            // the sections keep their usual order
    return { slots, inMore: others.filter(k => !slots.includes(k)) };
}

const DOCK_KEY = (k) => `Alt ${visibleSections().indexOf(k) + 1}`;

let dockBuilt = '';          // what the dock holds now: it is rebuilt only when that changes, so the pill can slide
function renderBottomBar() {
    const nav = document.getElementById('mobile-bottom-nav');
    if (!nav) return;
    document.body.classList.add('has-dock');
    nav.style.display = 'flex';
    const { slots, inMore } = dockSections();
    const keys = ['today', ...slots];
    const built = `${isPhoneNow()}:${keys.join()}`;
    if (built !== dockBuilt || !nav.querySelector('.dock-pill')) {
        dockBuilt = built;
        nav.innerHTML = `
            <span class="dock-pill" aria-hidden="true"></span>
            ${keys.map(k => `<button type="button" class="dock-item" data-sec="${k}" aria-label="${NAV_SECTIONS[k].label}" title="${NAV_SECTIONS[k].label} (${DOCK_KEY(k)})">${cxIcon(k, 20)}<span class="dock-name">${NAV_SECTIONS[k].label}</span></button>`).join('')}
            <button type="button" class="dock-item" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More" title="More">${cxIcon('more', 20)}<span class="dock-name">More</span></button>
            <button type="button" class="dock-item dock-cmd" data-cmd aria-label="Type a command, a sentence or a search" title="Command bar (Ctrl K)">${cxIcon('command', 20)}</button>`;
        nav.querySelectorAll('[data-sec]').forEach(b => onPress(b, () => navigateToSection(b.dataset.sec)));
        nav.querySelector('[data-cmd]').addEventListener('click', () => { closeMoreSheet(); if (typeof openTerminal === 'function') openTerminal(); });
        nav.querySelector('[data-more]').addEventListener('click', toggleMoreSheet);
        if (window.CortexGlass) CortexGlass.refresh();
    }
    const open = isMoreOpen();
    const onMore = open || navState.mode === 'tiles' || inMore.includes(navState.section);
    // a section that lives under More: More says its name
    nav.querySelector('[data-more] .dock-name').textContent = !open && onMore && navState.mode !== 'tiles' ? NAV_SECTIONS[navState.section].label : 'More';
    const icons = [...nav.querySelectorAll('.dock-item > .cx-i')], x = (el) => el.getBoundingClientRect().left;
    const before = icons.map(x), left = x(nav);
    nav.querySelectorAll('.dock-item:not(.dock-cmd)').forEach(b => {
        const here = b.dataset.sec ? !onMore && navState.section === b.dataset.sec : onMore;
        b.classList.toggle('active', here);
        if (here && b.dataset.sec) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    nav.querySelector('[data-more]').setAttribute('aria-expanded', String(open));
    // the icons make room for the name: they glide there with the pill
    if (nav._placed && !(window.CortexMotion && CortexMotion.reduced())) {
        icons.forEach(el => { if (el._slide) el._slide.cancel(); });
        const now = x(nav), after = icons.map(x);
        icons.forEach((el, i) => {
            const by = (before[i] - left) - (after[i] - now);
            if (Math.abs(by) > 0.5) el._slide = el.animate([{ transform: `translateX(${by}px)` }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)' });
        });
    }
    nav._placed = true;
    placeDockPill(nav);
}

// The pill goes to the place that is lit: it stretches towards it, then closes in on it
function placeDockPill(nav, still = false) {
    const pill = nav.querySelector('.dock-pill'), on = nav.querySelector('.dock-item.active');
    if (!pill || !on || !on.offsetWidth) { if (pill) pill.style.opacity = on ? '' : '0'; return; }
    const to = { x: on.offsetLeft, w: on.offsetWidth };
    const was = pill._at;
    if (was && was.x === to.x && was.w === to.w) return;
    // where it is right now, also halfway through a slide
    let from = was;
    if (was && pill._anim && pill._anim.playState === 'running') {
        const p = pill.getBoundingClientRect(), n = nav.getBoundingClientRect();
        from = { x: p.left - n.left - nav.clientLeft, w: p.width };
    }
    pill._at = to;
    pill.style.opacity = '';
    pill.style.width = `${to.w}px`;
    pill.style.transform = `translateX(${to.x}px)`;
    if (pill._anim) { pill._anim.cancel(); pill._anim = null; }
    if (still || !from || !pill.animate || (window.CortexMotion && CortexMotion.reduced())) return;
    // it pulls longer as it leaves and gathers again as it arrives; the names it passes over turn dark (css/skin.css)
    const far = Math.abs(to.x - from.x), wide = Math.max(from.w, to.w) + Math.min(64, far * 0.4);
    const mid = (from.x + from.w / 2 + to.x + to.w / 2) / 2 + Math.sign(to.x - from.x) * far * 0.08 - wide / 2;
    pill._anim = pill.animate([
        { transform: `translateX(${from.x}px)`, width: `${from.w}px`, easing: 'cubic-bezier(0.45, 0, 0.7, 0.8)' },
        { transform: `translateX(${mid}px)`, width: `${wide}px`, offset: 0.4, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1.1)' },
        { transform: `translateX(${to.x}px)`, width: `${to.w}px` }
    ], { duration: 360 });
}

// ------------------------------------------------------------------
// Saved views (More)
// ------------------------------------------------------------------
function openSavedView(presetId) {
    rememberTilesLayout();
    navState.mode = 'tiles';
    navState.preset = presetId;
    saveNavState();
    document.body.classList.add('tiles-mode');
    closeMoreSheet();
    if (typeof applyWorkspacePreset === 'function') applyWorkspacePreset(presetId);
    renderNavChrome();
}

// ------------------------------------------------------------------
// More: a small glass menu that grows out of its button. The page behind stays as it is.
// ------------------------------------------------------------------
const isMoreOpen = () => { const s = document.getElementById('more-sheet'); return Boolean(s && !s.hidden); };

function toggleMoreSheet() {
    const sheet = document.getElementById('more-sheet');
    if (!sheet) return;
    if (!sheet.hidden) { closeMoreSheet(); return; }
    const esc = (s) => escapeHtml(String(s));
    const item = (attrs, icon, label, hint = '') =>
        `<button type="button" role="menuitem" class="more-item" ${attrs}>${cxIcon(icon)}<span>${label}</span>${hint ? `<span class="dim">${hint}</span>` : ''}</button>`;
    const { inMore } = dockSections();
    const desk = window.CortexWidget === 'dock';
    const usual = window.CortexUsage ? CortexUsage.usualNow() : [];
    const views = typeof workspacePresets !== 'undefined' ? workspacePresets : [];
    const groups = [
        inMore.map(k => item(`data-sec="${k}"`, k, NAV_SECTIONS[k].label)),
        usual.map((k, i) => item(`data-usual="${k}"`, CortexIcons.has(k) ? k : CortexUsage.sectionOf(k), esc(CortexUsage.label(k)), i === 0 ? 'usually now' : '')),
        views.map(p => item(`data-view-id="${esc(p.id)}"`, 'arrange', esc(p.name))),
        [
            // the dock on the Windows desktop (js/core/widgets.js): editing the desktop is here
            desk ? item('data-act="desk"', 'arrange', 'Edit the desktop', '<kbd>Alt Shift E</kbd>') : '',
            item('data-act="note"', 'note', 'Quick note'),
            isPhoneNow() ? item('data-act="undo"', 'undo', 'Undo') : '',
            item('data-act="modules"', 'modules', 'Modules'),
            item('data-act="account"', 'user', 'Account'),
            item('data-act="settings"', 'settings', 'Settings', isPhoneNow() || desk ? '' : '<kbd>,</kbd>'),
            item('data-act="help"', 'help', 'Help', isPhoneNow() || desk ? '' : '<kbd>?</kbd>')
        ].filter(Boolean)
    ].filter(g => g.length);
    sheet.innerHTML = `<div class="more-panel" role="menu" aria-label="More">${groups.map(g => g.join('')).join('<div class="more-sep" role="separator"></div>')}</div>`;
    sheet.hidden = false;
    const panel = sheet.firstElementChild, nav = document.getElementById('mobile-bottom-nav'), btn = nav.querySelector('[data-more]');
    // above its button, and inside the window
    const b = btn.getBoundingClientRect(), d = nav.getBoundingClientRect();
    const mid = b.left + b.width / 2, w = panel.offsetWidth;
    const left = Math.max(12, Math.min(innerWidth - 12 - w, mid - w / 2));
    panel.style.left = `${left}px`;
    panel.style.bottom = `${innerHeight - d.top + 8}px`;
    panel.style.maxHeight = `${Math.max(200, d.top - 24)}px`;
    panel.style.transformOrigin = `${mid - left}px 100%`;
    // the dock along the top of the screen: More opens under it
    if (desk && document.documentElement.dataset.edge === 'top') {
        panel.style.bottom = 'auto';
        panel.style.top = `${d.bottom + 8}px`;
        panel.style.maxHeight = `${Math.max(200, innerHeight - d.bottom - 24)}px`;
        panel.style.transformOrigin = `${mid - left}px 0`;
    }
    renderBottomBar();

    sheet.querySelectorAll('[data-sec]').forEach(x => x.addEventListener('click', () => navigateToSection(x.dataset.sec)));
    sheet.querySelectorAll('[data-usual]').forEach(x => x.addEventListener('click', () => navigateToSection(CortexUsage.sectionOf(x.dataset.usual), x.dataset.usual)));
    sheet.querySelectorAll('[data-view-id]').forEach(x => x.addEventListener('click', () => openSavedView(x.dataset.viewId)));
    const acts = {
        undo: () => { if (typeof performGlobalUndo === 'function') performGlobalUndo(); },
        note: () => { if (typeof openQuickNoteModal === 'function') openQuickNoteModal(); },
        settings: () => { if (typeof openSettingsModal === 'function') openSettingsModal(); },
        help: () => { if (typeof openShortcutsHelp === 'function') openShortcutsHelp(); },
        modules: () => openModulesPanel(),
        account: () => { if (typeof openAccountPanel === 'function') openAccountPanel(); },
        desk: () => { if (window.CortexWidgets && CortexWidgets.edit) CortexWidgets.edit(); }
    };
    sheet.querySelectorAll('[data-act]').forEach(x => x.addEventListener('click', () => { closeMoreSheet(); acts[x.dataset.act](); }));
    panel.addEventListener('keydown', (e) => {
        const all = [...panel.querySelectorAll('.more-item')], i = all.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1) + all.length) % all.length].focus(); }
        if (e.key === 'Tab') closeMoreSheet();
    });
    if (!isPhoneNow()) panel.querySelector('.more-item').focus({ preventScroll: true });
}

function closeMoreSheet(focusButton = false) {
    const sheet = document.getElementById('more-sheet');
    if (!sheet || sheet.hidden) return;
    const gone = () => { sheet.hidden = true; sheet.innerHTML = ''; };
    if (window.CortexMotion) CortexMotion.leave(sheet, gone, { panel: '.more-panel' }); else gone();
    renderBottomBar();
    if (focusButton) document.querySelector('#mobile-bottom-nav [data-more]')?.focus({ preventScroll: true });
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
    if (!initial && window.CortexArrange && CortexArrange.on()) {
        skipSectionPersist = true;
        try { CortexArrange.stop(); } finally { skipSectionPersist = false; }
    }
    isMobileViewMode = wantMobile;
    document.body.classList.toggle('mobile-view-mode', wantMobile);
    if (typeof hideMobileGymQuickStepper === 'function' && !wantMobile) hideMobileGymQuickStepper();
    // Settings → General → Start screen
    if (initial && typeof getPref === 'function') {
        const start = getPref('startScreen');
        const first = OLD_SECTIONS[start] ? OLD_SECTIONS[start]() : start;
        if (first && first !== 'last' && NAV_SECTIONS[first] && isSectionEnabled(first)) {
            navState.mode = 'section';
            navState.section = first;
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
    startFromNewLayouts();
    dropStrayToday();
    applyResponsiveMode(true);

    let resizeTimer = null, tall = isTallScreen();
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            applyResponsiveMode(false);
            // a tablet turned: the pages with no arrangement of their own go from side by side to one above the other
            // (a keyboard coming up makes the screen look wide: not while you type)
            if (isTallScreen() === tall || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) return;
            tall = !tall;
            const tab = navState.lastTab[navState.section];
            if (navState.mode === 'section' && !isMobileViewMode && isMacroContainerKey(tab) && !ownTree(tab) && !(window.CortexArrange && CortexArrange.on())) mountModuleForNav(tab);
        }, 150);
    });

    document.addEventListener('keydown', (e) => {
        if (!CortexKeys.appKeys()) return;
        if (e.key === 'Escape' && isMoreOpen()) { e.stopPropagation(); closeMoreSheet(true); }
        // Alt+1..7 → sections, Alt+0 → tiles
        if (e.altKey && !e.ctrlKey && !e.metaKey) {
            const n = parseInt(e.key, 10);
            const vis = visibleSections();
            if (n >= 1 && n <= vis.length) { e.preventDefault(); navigateToSection(vis[n - 1]); }
            if (e.key === '0') { e.preventDefault(); navigateToTiles(); }
        }
    });
    document.getElementById('more-sheet')?.addEventListener('pointerdown', (e) => {
        if (e.target.id === 'more-sheet') { e.preventDefault(); closeMoreSheet(); }
    });
    // the pill stays on its place when the dock changes width (window, font)
    const nav = document.getElementById('mobile-bottom-nav');
    if (nav && window.ResizeObserver) new ResizeObserver(() => placeDockPill(nav, true)).observe(nav);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => nav && placeDockPill(nav, true));
});
