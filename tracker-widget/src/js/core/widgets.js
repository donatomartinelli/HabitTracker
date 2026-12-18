// --- js/core/widgets.js ---
// CORTEX AS THE DESKTOP (the Windows app): widgets, the dock, start with Windows, Settings → Desktop.
//
// A widget is a view of the app alone on the desktop: a cell like a module of Cortex (its glass, its rim,
// its corners), with no name on it, that you use as you use it in the app. Pointing at it changes nothing.
// Today is four of them: Now (the timer, or what comes next), Today's tasks, Exam and today (the three
// numbers), Coming up. Some views can also be compact: then the cell holds the card that Today has for
// them (the day plan as the timeline of the next hours…), drawn for the cell: only its lists scroll. The
// sizes are the ones of iOS, cells GAP apart (20 px): small, medium, large, extra large; in edit mode you
// size it as you like. One of each kind: the gallery does not offer what is already on the desktop.
//
// Two ways to have Cortex here (Settings → Desktop): App, only its window, as any program; Immersive, the
// desktop: no big window, the widgets on your screens, and the sections come out of the dock as panels.
//
// The dock is the dock of Cortex itself (js/core/navigator.js renderBottomBar: Today, your sections, More,
// the command bar, the pill) on the top or bottom edge of the primary screen. A section comes out of it as a
// panel (src-tauri/src/panels.rs, mountPanel): two thirds of the screen, its tabs in a column along its
// left edge, ⤢ for all the room, ✕ back into the dock; two side by side at most. More holds Edit the desktop.
// Edit mode (js/core/desk.js, src-tauri/src/widgets.rs): a veil over every screen; the widgets stand still
// with "−" to take them away, ⚙ for their options (size, compact or whole) and a corner to size them;
// moved near another they line up with it, and guides show it; + opens the gallery; ✓ ends. Alt+Shift+E
// does the same as the dock's button. The first time, the desktop comes ready: Today's four widgets and a
// sheet for notes (seed).
//
// The notes widget is a sheet that is always blank: Enter saves, in the folder at its top right (a menu;
// it stays until you change it). Pinned from the menu, the folder is fixed: only its name shows, until the
// pin is taken off. Its options live with the widget (widget_opts), not in the synced data.
//
// The screens connected now are a situation, with its own widgets, primary screen and dock: Cortex knows
// it when the screens change (Settings → Desktop: rename them, forget them).
//
// A widget's page (and the dock's) is the whole app started as a satellite (js/core/boot.js:
// window.CortexWidget). It reads your data from this computer and saves nothing itself. The windows talk on
// one channel (BroadcastChannel, same site): what changes in one goes to the others as the synced state
// (buildLocalSyncState, the same one your phone gets) and is merged three ways like a sync
// (js/core/sync-merge.js), so two changes made at the same moment both stay. The main window saves it and
// syncs it. When the main window starts again (a new version, a restored backup) the widgets ask it for the
// state again; after an update they reload.
//
// Immersive, the desktop stays when you close the main window: Cortex goes on next to the clock. App, closing
// it quits (src-tauri/src/lib.rs).

(function () {
    'use strict';

    const T = window.__TAURI__;
    const ME = window.CortexWidget || 'main';
    const IS_WIDGET = ME !== 'main';

    // The sizes, page pixels: the window; the cell is inside it (INSET all round, room for "−" and ⚙), so
    // windows side by side touch and their cells are 20 px apart: S 150, M 320 × 150, L 320, XL 660 × 320
    const SIZES = { s: [170, 170], m: [340, 170], l: [340, 340], xl: [680, 340] };
    const SIZE_NAMES = { s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large' };
    // Views: a module as it is in the app. card = the card of Today it can be, compact; sw = its switch in
    // Settings → Modules; size = the one the gallery picks first.
    const VIEWS = [
        ['tasks', 'tasks', 'tasks', 'Today’s tasks', 'What is left today, to tick off; whole, every day with to-dos and routines', null, 'Today', 'today', 'tasks', 'l'],
        ['review', 'review', null, 'Weekly review', 'The week in numbers, habits and consistency', null, 'Today', 'today', 'review', 'xl'],
        ['day', 'plan', 'timeline', 'Day plan', 'The day hour by hour; compact, the next hours', 'plan', 'Plan', 'plan', 'plan', 'l'],
        ['planner', 'planner', null, 'Week', 'Seven days side by side', 'planner', 'Plan', 'plan', 'planner', 'xl'],
        ['cal_grid', 'cal_grid', null, 'Month', 'The whole month and its events', 'calendar', 'Plan', 'plan', 'calendar', 'xl'],
        ['cal_agenda', 'cal_agenda', null, 'Agenda', 'What is on the day you pick in the month', 'calendar', 'Plan', 'plan', 'calendar', 'l'],
        ['notes_browse', 'notes_browse', null, 'Notes', 'Your notes, and what each one links to', 'notes', 'Notes', 'notes', 'notes', 'l'],
        ['notes_write', 'notes_write', null, 'Write a note', 'A blank sheet, always ready', 'notes', 'Notes', 'notes', 'notes', 'l'],
        ['notes_ask', 'notes_ask', null, 'Ask your notes', 'A question, answered from what you wrote', 'notes', 'Notes', 'notes', 'notes', 'l'],
        ['notes_graph', 'notes_graph', null, 'Graph of the notes', 'How your notes link to each other', 'notes', 'Notes', 'notes', 'notes', 'xl'],
        ['uni_roadmap', 'uni_roadmap', 'exam', 'Courses', 'What is left, with the days to each exam; compact, the next exam', 'uni', 'Study', 'study', 'uni', 'l'],
        ['uni_lectures', 'uni_lectures', null, 'Lectures', 'The week of lectures', 'uni', 'Study', 'study', 'uni', 'xl'],
        ['uni_appeals', 'uni_appeals', null, 'Exam dates and fees', 'The dates you can choose from, and what you pay', 'uni', 'Study', 'study', 'uni', 'l'],
        ['uni_libretto', 'uni_libretto', null, 'Grades', 'Exams passed and your average', 'uni', 'Study', 'study', 'uni', 'l'],
        ['reading', 'reading', null, 'Reading', 'The book you are on and your pages per night', 'reading', 'Study', 'study', 'reading', 'l'],
        ['anki', 'anki', 'anki', 'Anki', 'What is due and how much of the next exam you have seen; compact, a tap starts the review', 'anki', 'Study', 'anki', 'anki', 'm'],
        ['m_summary', 'm_summary', null, 'Money summary', 'What you have and what is free to spend', 'money', 'Money', 'money', 'money', 'm'],
        ['m_tx', 'm_tx', null, 'Transactions', 'Money in and out, to add and search', 'money', 'Money', 'money', 'money', 'l'],
        ['m_analytics', 'm_analytics', null, 'Spending', 'Where the money goes', 'money', 'Money', 'money', 'money', 'l'],
        ['m_vaults', 'm_vaults', null, 'Piggy banks', 'What you are saving for', 'money', 'Money', 'money', 'money', 'l'],
        ['m_chart', 'm_chart', null, 'Balance', 'Your balance over time', 'money', 'Money', 'money', 'money', 'xl'],
        ['m_bills', 'm_bills', null, 'Subscriptions', 'What comes out every month', 'money', 'Money', 'money', 'money', 'l'],
        ['m_incubator', 'm_incubator', null, 'Wishlist', 'What you would like to buy, and when you can', 'money', 'Money', 'money', 'money', 'l'],
        ['gym_today', 'gym_today', null, 'Workout', 'Today’s exercises and weights', 'gym', 'Gym', 'gym', 'gym', 'l'],
        ['gym_split', 'gym_split', null, 'Training split', 'Which day trains what', 'gym', 'Gym', 'gym', 'gym', 'l'],
        ['diet_today', 'diet_today', 'meals', 'Meals today', 'What to eat, with calories and macros; compact, one meal at a time', 'diet', 'Food', 'food', 'diet', 'l'],
        ['diet_week', 'diet_week', null, 'Meal plan', 'The meals of the week', 'diet', 'Food', 'food', 'diet', 'xl'],
        ['diet_foods', 'diet_foods', null, 'Foods', 'Your foods and their macros', 'diet', 'Food', 'food', 'diet', 'l'],
        ['diet_weight', 'diet_weight', null, 'Body weight', 'Your weight over time', 'diet', 'Food', 'food', 'diet', 'xl']
    ].map(([key, mod, card, name, desc, sw, group, sec, tab, size]) => ({ key, mod, card, name, desc, sw, group, sec, tab, size }));
    // Cards of Today with no module of their own: only compact
    const CARDS = [
        ['timer', 'now', 'Now', 'What you are on, with the timer; or what comes next', 'm'],
        ['facts', 'facts', 'Exam and today', 'Days to the next exam, focus and tasks done today', 'm'],
        ['events', 'events', 'Coming up', 'What has a time today, and the events of the next days', 'l'],
        ['card_study', 'study', 'Study windows', 'Where and when you study today', 'l'],
        ['card_routines', 'routines', 'Routines', 'Your routine checklists', 'l']
    ].map(([key, card, name, desc, size]) => ({ key, mod: null, card, name, desc, sw: null, group: 'Today', sec: 'today', tab: 'today', size }));
    // Today first, in the order of its four widgets
    const FIRST = ['timer', 'tasks', 'facts', 'events'];
    const ALL = VIEWS.concat(CARDS).sort((a, b) => (FIRST.includes(b.key) - FIRST.includes(a.key)) || (FIRST.indexOf(a.key) - FIRST.indexOf(b.key)));
    // A widget of before: the whole Today page is Now
    const LEGACY = { today: 'timer' };
    const GROUPS = ['Today', 'Plan', 'Notes', 'Study', 'Money', 'Gym', 'Food'];
    const find = (key) => ALL.find(k => k.key === key) || null;
    // the views of the modules switched on for this computer (Settings → Modules)
    const offered = () => ALL.filter(k => !k.sw || typeof isModuleEnabled !== 'function' || isModuleEnabled(k.sw));
    // which sizes make sense: compact from small up, whole from medium up
    const sizesOf = (k, compact) => (compact ? ['s', 'm', 'l'] : ['m', 'l', 'xl']);
    // a spot of that size (a pixel or two off after a move on a screen at 125%)
    const sizeIs = (k, p) => Math.abs(SIZES[k][0] - p.w) <= 2 && Math.abs(SIZES[k][1] - p.h) <= 2;
    // compact first for Today: there a card is the point
    // compact first for Today, and for Anki (what is due, one tap to review)
    const kindsOf = (k) => (k.mod && k.card ? (k.group === 'Today' || k.key === 'anki' ? ['compact', 'whole'] : ['whole', 'compact']) : k.mod ? ['whole'] : ['compact']);

    if (!T || !T.core || typeof BroadcastChannel !== 'function') {
        window.CortexWidgets = { available: false, kinds: ALL, changed() {}, live: () => false, applying: () => false, reloadAll() {} };
        return;
    }
    const invoke = (cmd, args) => T.core.invoke(cmd, args);
    const listen = (name, fn) => { try { T.event.listen(name, fn).catch(() => {}); } catch (e) { /* no events */ } };
    // only what is sent to this window (event.listen hears what is sent to any of them)
    const listenHere = (name, fn) => {
        try { T.webviewWindow.getCurrentWebviewWindow().listen(name, fn).catch(() => {}); } catch (e) { listen(name, fn); }
    };
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const icon = (name, size) => (window.cxIcon ? cxIcon(name, size) : '');
    const say = (msg) => { if (typeof showToast === 'function') showToast(msg); };
    const thisWindow = () => T.window.getCurrentWindow();

    // ------------------------------------------------------------------
    // The channel between the windows
    // ------------------------------------------------------------------
    const ch = new BroadcastChannel('cortex-desktop');
    const post = (m) => { try { ch.postMessage(Object.assign({ from: ME }, m)); } catch (e) { console.warn('[widgets]', e); } };

    let agreed = null;        // the state last received from or sent to the other windows: what we have in common (the merge base)
    let lastSent = null;
    let applyingNow = false;
    let sendTimer = null;
    const live = new Set();   // main window: the widgets (and the dock) that are up

    const stateNow = () => (typeof buildLocalSyncState === 'function' ? buildLocalSyncState() : null);
    // A widget offers what you changed in it, never a layout: its page is one view, not the tabs of Cortex.
    // What it says about layouts is always the last it was told.
    const LAYOUT = ['macroDefaultTrees', 'workspacePresets'];
    const offer = () => {
        const s = stateNow();
        if (s && IS_WIDGET && ME !== 'panel' && agreed) LAYOUT.forEach(k => { if (k in agreed) s[k] = agreed[k]; });
        return s;
    };
    const same = (a, b) => (window.CortexMerge ? CortexMerge.same(a, b) : JSON.stringify(a) === JSON.stringify(b));

    // Something changed here (a save, or a sync with your other devices): the others get it, a moment later
    function changed() {
        if (applyingNow) return;
        if (!IS_WIDGET && !live.size) return;
        clearTimeout(sendTimer);
        sendTimer = setTimeout(() => send(false), 80);
    }
    function send(force) {
        clearTimeout(sendTimer);
        sendTimer = null;
        const now = offer();
        if (!now) return;
        if (!force && ((agreed && same(now, agreed)) || (lastSent && same(now, lastSent)))) return;
        lastSent = now;
        // sent is agreed (what the others do not take comes back merged): a change and its opposite, one
        // after the other (ticked and unticked, done and undone), both reach them
        agreed = now;
        post({ t: 'state', data: now });
    }

    function receive(data) {
        if (!data || typeof data !== 'object' || typeof applyFullCortexCloudPayload !== 'function') return;
        const local = offer();
        // changed here too since the last state from the others: both kept
        const mine = Boolean(agreed && local && !same(local, agreed));
        const next = mine && window.CortexMerge ? CortexMerge.mergeStates(agreed, local, data, { localWins: false }).merged : data;
        let applied = false;
        if (!local || !same(next, local)) {
            applyingNow = true;
            try { applied = applyFullCortexCloudPayload({ data: next }) !== false; } finally { applyingNow = false; }
        }
        agreed = stateNow();
        if (IS_WIDGET && ME !== 'panel' && agreed) LAYOUT.forEach(k => { if (k in next) agreed[k] = next[k]; });
        // the merge has something the sender did not: it gets it back
        if (mine && !same(next, data)) { lastSent = agreed; post({ t: 'state', data: agreed }); }
        if (applied && !IS_WIDGET && typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();   // saved, and to your other devices
        if (applied && IS_WIDGET) redraw();
    }

    ch.onmessage = (e) => {
        const m = e.data || {};
        if (!m || m.from === ME) return;
        if (m.t === 'state') { receive(m.data); return; }
        if (IS_WIDGET) {
            if (m.t === 'main-up') post({ t: 'hello' });
            else if (m.t === 'reload') setTimeout(() => location.reload(), 300 + Math.random() * 700);
            return;
        }
        // the main window
        if (m.t === 'hello') { live.add(m.from); send(true); }
        else if (m.t === 'bye') live.delete(m.from);
        else if (m.t === 'show') showHere(m);
        // the gallery of edit mode (desk.html): what can go on the desktop
        else if (m.t === 'desk-catalog?') refresh().then(() => post({ t: 'desk-catalog', groups: GROUPS, sizes: SIZES, sizeNames: SIZE_NAMES, items: catalog() }));
    };

    // One of each kind: what is on the desktop already is not offered
    function catalog() {
        const on = (info && info.widgets) || {};
        const has = (k) => Boolean(on[k.key] || Object.keys(LEGACY).some(old => LEGACY[old] === k.key && on[old]));
        return offered().filter(k => !has(k)).map(k => ({
            key: k.key, name: k.name, desc: k.desc, group: k.group, icon: k.sec, size: k.size,
            kinds: kindsOf(k),
            sizes: { whole: sizesOf(k, false), compact: sizesOf(k, true) },
            on: false
        }));
    }

    // The dock, a widget or a panel asked for the whole app: this window comes forward, on that page
    // (immersive: where a panel would be, src-tauri/src/widgets.rs show_main)
    const MAIN_ACTS = {
        modules: () => typeof openModulesPanel === 'function' && openModulesPanel(),
        account: () => typeof openAccountPanel === 'function' && openAccountPanel(),
        help: () => typeof openShortcutsHelp === 'function' && openShortcutsHelp()
    };
    // Immersive, the window hidden and called only for Settings: closing Settings hides it again
    let onlyFor = false;
    document.addEventListener('cx-settings-closed', () => {
        if (!onlyFor) return;
        onlyFor = false;
        invoke('desk_info').then((i) => { if (i && i.mode !== 'app') thisWindow().close(); }).catch(() => {});
    });
    function showHere(m) {
        // was it hidden? asked before it shows
        const asked = !IS_WIDGET && m.settings
            ? Promise.all([thisWindow().isVisible(), invoke('desk_info')]).then(([shown, i]) => { onlyFor = !shown && Boolean(i) && i.mode !== 'app'; }).catch(() => {})
            : Promise.resolve();
        asked.then(() => invoke('show_main_window').catch(() => {}));
        if (m.hud) { if (typeof toggleHudMode === 'function' && !isHudMode) toggleHudMode(true); return; }
        if (typeof isHudMode !== 'undefined' && isHudMode && typeof toggleHudMode === 'function') toggleHudMode(false);
        if (m.focus) { if (typeof openFullscreenFocusOverlay === 'function') openFullscreenFocusOverlay(); return; }
        if (m.timer) { if (typeof openTimerModal === 'function') openTimerModal(); return; }
        if (m.settings) { if (typeof openSettingsPage === 'function') openSettingsPage(m.settings); return; }
        if (m.act && MAIN_ACTS[m.act]) { MAIN_ACTS[m.act](); return; }
        if (m.sec && typeof navigateToSection === 'function') navigateToSection(m.sec, m.tab || null);
        // the Anki widget, Cortex as App: the review starts in the window (js/modules/anki.js)
        if (m.act === 'review' && window.CortexAnkiView) setTimeout(() => CortexAnkiView.reviewHere(), 200);
    }
    // A section comes out of the dock as a panel (immersive); what only the window of Cortex does goes to it
    // A section goes in the panel out (one at a time); beside it only when asked: ⊞ in a panel, Ctrl+click
    // or the middle button in the dock
    let besideNext = false;
    function openInMain(m) {
        const beside = besideNext || Boolean(m.beside);
        besideNext = false;
        if (m.sec && !m.settings && !m.focus && !m.timer && !m.hud) {
            invoke('panel_open', { sec: m.sec, tab: m.tab || null, act: m.act || null, beside }).catch(() => toMain(m));
            return;
        }
        toMain(m);
    }
    function toMain(m) {
        // Settings: the window shows itself, once it knows it was hidden (showHere)
        if (!m.settings) invoke('show_main_window').catch(() => {});
        post(Object.assign({ t: 'show' }, m));
    }

    // ------------------------------------------------------------------
    // A satellite: a widget, or the dock
    // ------------------------------------------------------------------
    let redraw = () => {};
    let editing = false;

    if (IS_WIDGET) {
        // laid out like the computer whatever its width: a narrow window is not a phone (js/core/navigator.js)
        window.applyResponsiveMode = () => {
            if (typeof isMobileViewMode !== 'undefined') isMobileViewMode = false;
            document.body.classList.remove('mobile-view-mode');
        };
        // the glass is the app's tint drawn by the page, with the corners of the app: never the window's own
        // blur, which fills the whole rectangle (Settings → Appearance keeps it for the app)
        let cleared = false;
        window.applyWindowEffect = async () => {
            if (cleared) return;
            cleared = true;
            try { await T.window.getCurrentWindow().clearEffects(); } catch (e) { /* none */ }
        };
    }

    // what needs the whole app opens in it: a section as a panel; Settings, the focus, the HUD in the window.
    // A panel goes to its sections itself, and says which one it shows (the dock lights it).
    function sendAppToMain(kind) {
        if (kind === 'panel') {
            const real = window.navigateToSection;
            window.navigateToSection = (sec, tab) => {
                real(sec, tab);
                if (typeof navState !== 'undefined' && navState.section) invoke('panel_shows', { sec: navState.section }).catch(() => {});
                if (window.CortexPanel) CortexPanel.titled();
            };
            window.toggleHudMode = () => toMain({ hud: true });
        } else {
            // only for you (a click, a key, the command bar): the page itself goes to sections when it syncs,
            // and that opened panels nobody asked for
            const yours = () => !navigator.userActivation || navigator.userActivation.isActive;
            window.navigateToSection = (sec, tab) => { if (yours() && NAV_SECTIONS[sec]) openInMain({ sec, tab }); };
            window.openQuickNoteModal = () => openInMain({ sec: 'notes', act: 'note' });
            window.openModulesPanel = () => toMain({ act: 'modules' });
            window.openAccountPanel = () => toMain({ act: 'account' });
            window.openShortcutsHelp = () => toMain({ act: 'help' });
        }
        window.openFullscreenFocusOverlay = () => toMain({ focus: true });
        window.openSettingsPage = (sec) => toMain({ settings: sec || 'general' });
        window.openSettingsModal = (sec) => toMain({ settings: sec || 'general' });
    }

    function satellite(kind) {
        const root = document.documentElement;
        root.dataset.widget = kind;
        document.body.classList.add('cx-widget');
        // always see-through: the desktop is behind it
        window.isTransparentOn = () => true;
        if (typeof applyPrefs === 'function') applyPrefs();
        sendAppToMain(kind);
        if (kind !== 'dock' && kind !== 'panel') {
            // App mode: it glides back into the dock, shrinking away (src-tauri/src/widgets.rs fly_home)
            listen('desk-leave', () => { root.dataset.leave = ''; });
            // back to Immersive: it comes out of the dock (the way to the dock, from its middle)
            const a = window.__CORTEX_ARRIVE__;
            if (Array.isArray(a) && !(window.CortexMotion && CortexMotion.reduced())) {
                const cl = (v, m) => Math.round(Math.max(-m, Math.min(m, Number(v) || 0)));
                root.style.setProperty('--ax', `${cl(a[0], innerWidth * 0.6)}px`);
                root.style.setProperty('--ay', `${cl(a[1], innerHeight * 0.6)}px`);
                root.dataset.arrive = '';
                setTimeout(() => { delete root.dataset.arrive; }, 1400);
            }
        }
        listen('desk-edit', (e) => setEditing(Boolean(e.payload)));
        invoke('desk_info').then((i) => setEditing(Boolean(i && i.editing))).catch(() => {});
        window.addEventListener('pagehide', () => post({ t: 'bye' }));
        post({ t: 'hello' });
    }

    let onEditing = () => {};
    function setEditing(on) {
        editing = Boolean(on);
        document.documentElement.toggleAttribute('data-editing', editing);
        onEditing(editing);
    }

    // What this widget is on the desktop now (src-tauri/src/widgets.rs: its spot, with its opts)
    let mine = null;
    const lookMine = () => invoke('desk_info').then((i) => { mine = (i && i.widgets && i.widgets[ME]) || null; return mine; }).catch(() => null);

    // Put it again: this size, compact or whole, where it is (or the first free place). A Cortex from
    // before widget_place: the gallery's way, which also finds it a free place.
    const place = (w, h, compact) => invoke('widget_place', { key: ME, w, h, compact })
        .catch(() => invoke('widget_add', { key: ME, w, h, compact }))
        .catch((e) => say(String(e && e.message || e)));

    function mountWidget() {
        const me = find(LEGACY[ME] || ME);
        if (!me) return;
        const compact = !me.mod || (window.__CORTEX_COMPACT__ === true && Boolean(me.card));
        if (compact) document.documentElement.dataset.compact = '';
        satellite(ME);

        // edit mode: it stands still; "−" takes it away, ⚙ its options, the corner sizes it, anywhere else moves it
        const cover = document.createElement('div');
        cover.className = 'wg-edit';
        cover.hidden = true;
        cover.innerHTML = `
            <button type="button" class="wg-minus" aria-label="Take ${esc(me.name)} off the desktop" title="Take it off the desktop">${icon('minus', 14)}</button>
            <button type="button" class="wg-gear" aria-label="Options of ${esc(me.name)}" title="Options" aria-expanded="false">${icon('settings', 14)}</button>
            <span class="wg-corner" title="Drag to size it"></span>
            <div class="wg-opts" role="dialog" aria-label="Options of ${esc(me.name)}" hidden></div>`;
        document.body.appendChild(cover);
        const opts = cover.querySelector('.wg-opts'), gear = cover.querySelector('.wg-gear');
        cover.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || e.target.closest('.wg-minus, .wg-gear, .wg-opts')) return;
            e.preventDefault();
            const w = thisWindow();
            if (e.target.closest('.wg-corner')) w.startResizeDragging('SouthEast').catch(() => {});
            else w.startDragging().catch(() => {});
        });
        cover.querySelector('.wg-minus').addEventListener('click', () => {
            post({ t: 'bye' });
            invoke('widget_remove', { key: ME }).catch(() => {});
        });

        // ⚙: its size and, for a view that can be both, compact or whole
        const kinds = kindsOf(me);
        const showOpts = (on) => {
            opts.hidden = !on;
            gear.setAttribute('aria-expanded', String(on));
            if (!on) return;
            const sizes = sizesOf(me, compact);
            const now = mine ? sizes.find(k => sizeIs(k, mine)) : null;
            opts.innerHTML = `
                <div class="wg-opts-row"><span>Size</span><div class="wg-seg" role="group" aria-label="Size">${sizes.map(k =>
                    `<button type="button" data-size="${k}" aria-pressed="${k === now}" class="${k === now ? 'is-on' : ''}" title="${SIZE_NAMES[k]}">${k.toUpperCase()}</button>`).join('')}</div></div>
                ${kinds.length > 1 ? `<div class="wg-opts-row"><span>Show</span><div class="wg-seg" role="group" aria-label="Compact or whole">${kinds.map(k =>
                    `<button type="button" data-kind="${k}" aria-pressed="${(k === 'compact') === compact}" class="${(k === 'compact') === compact ? 'is-on' : ''}">${k === 'compact' ? 'Card' : 'Whole'}</button>`).join('')}</div></div>` : ''}`;
        };
        gear.addEventListener('click', () => { if (opts.hidden) lookMine().then(() => showOpts(true)); else showOpts(false); });
        opts.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            if (b.dataset.size) { const [w, h] = SIZES[b.dataset.size]; place(w, h, compact).then(() => lookMine().then(() => showOpts(true))); return; }
            if (b.dataset.kind) {
                const toCompact = b.dataset.kind === 'compact';
                if (toCompact === compact) return;
                // the size it has, if it makes sense for the other kind
                const ok = sizesOf(me, toCompact);
                const now = mine ? ok.find(k => sizeIs(k, mine)) : null;
                const [w, h] = now ? [mine.w, mine.h] : SIZES[ok.includes(me.size) ? me.size : ok[1] || ok[0]];
                place(w, h, toCompact);
            }
        });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !opts.hidden) { e.preventDefault(); showOpts(false); } });
        onEditing = (on) => { cover.hidden = !on; if (!on) showOpts(false); };

        if (compact) {
            // a card is too small for the window that picks what to focus on: that opens in Cortex
            window.openTimerModal = () => openInMain({ timer: true });
            mountCard(me.card);
        } else if (me.key === 'notes_write') mountNote();
        else mountModule(me.mod);
    }

    // A view: the module itself, alone in the window
    function mountModule(mod) {
        const show = () => {
            if (typeof makePaneNode !== 'function' || typeof renderQuadrantLayout !== 'function') return;
            layoutTree = makePaneNode(mod);
            document.body.classList.remove('tiles-mode');
            renderQuadrantLayout();
        };
        window.mountModuleForNav = show;
        show();
        redraw = () => { const m = dashboardModules[mod]; if (m && typeof m.render === 'function') m.render(); };
    }

    // Compact: a card of Today filling the cell, redrawn when the minute, the timer or the data change.
    // The cell never scrolls: its lists do (css/shell.css).
    function mountCard(card) {
        window.renderQuadrantLayout = () => {};     // nothing else is drawn in this window
        const wrap = document.getElementById('app-content-wrapper');
        if (!wrap) return;
        wrap.innerHTML = `<div class="quadrant-cell wg-cell"><div id="wg-card" class="wg-card" data-kind="${esc(card)}"></div></div>`;
        let sig = '';
        const draw = (force) => {
            const box = document.getElementById('wg-card');
            if (!box || !window.CortexToday) return;
            const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
            const now = running
                ? `${typeof focusSessionId !== 'undefined' ? focusSessionId : ''}:${currentPlaylistIndex}:${isPomodoroPaused}:${typeof isOverstudy === 'function' && isOverstudy()}`
                : 'idle';
            const next = `${new Date().getMinutes()}|${now}`;
            if (!force && next === sig) { if (running && card === 'now') CortexToday.liveTick(box); return; }
            // never under the pointer's feet while a list is being scrolled… only its place is kept
            const list = box.querySelector('.today-tasks, .hud-timeline, .wg-evs, .today-routines');
            const top = list ? list.scrollTop : 0;
            sig = next;
            // a card with nothing to say says so: a widget is never an empty frame
            const html = CortexToday.cardHtml(card) || `<div class="today-empty">${card === 'exam' ? 'No exam ahead.' : 'Nothing to show today.'}</div>`;
            box.innerHTML = `<div class="today-card" data-card="${esc(card)}">${html}</div>`;
            const again = box.querySelector('.today-tasks, .hud-timeline, .wg-evs, .today-routines');
            if (again) again.scrollTop = top;
            CortexToday.bindCards(box);
        };
        redraw = () => draw(true);
        draw(true);
        setInterval(() => draw(false), 1000);
        wrap.addEventListener('click', () => setTimeout(() => draw(true), 0));
    }

    // The notes widget: a blank sheet. Enter saves (Shift+Enter: a new line) in the folder at the top right.
    // The folder is a menu and stays until you change it; the pin beside a folder fixes it: then only its
    // name shows, with the pin to take it off.
    function mountNote() {
        window.renderQuadrantLayout = () => {};
        const wrap = document.getElementById('app-content-wrapper');
        if (!wrap) return;
        wrap.innerHTML = `
            <div class="quadrant-cell wg-cell"><div class="wg-note">
                <div class="wg-note-head"></div>
                <textarea class="wg-note-text" placeholder="Write. Enter saves" aria-label="Note" spellcheck="true"></textarea>
                <div class="wg-note-said" aria-live="polite"></div>
            </div></div>`;
        const head = wrap.querySelector('.wg-note-head'), ta = wrap.querySelector('.wg-note-text'), said = wrap.querySelector('.wg-note-said');
        let o = {}, open = false, saidTimer = 0;
        const folders = () => (typeof noteCategories !== 'undefined' && Array.isArray(noteCategories) ? noteCategories : []);
        const fallback = () => (typeof getTargetCategoryForWrite === 'function' ? getTargetCategoryForWrite() : 'Inbox');
        const folder = () => (o.folder && folders().includes(o.folder) ? o.folder : fallback());
        const pinned = () => o.pinned === '1' && Boolean(o.folder) && folders().includes(o.folder);
        const keep = (next) => { o = next; invoke('widget_opts', { key: ME, opts: o }).catch(() => {}); };
        const draw = () => {
            const f = folder();
            ta.setAttribute('aria-label', `Note in ${f}`);
            head.innerHTML = pinned()
                ? `<button type="button" class="wg-pin is-on" data-unpin aria-label="Take the pin off ${esc(f)}" title="Take the pin off">${icon('pin', 14)}</button><span class="wg-folder is-fixed">${esc(f)}</span>`
                : `<button type="button" class="wg-folder" data-menu aria-haspopup="menu" aria-expanded="${open}">${esc(f)}${icon('down', 14)}</button>
                   ${open ? `<div class="wg-menu" role="menu" aria-label="Folders">${folders().map(c => `
                        <div class="wg-menu-row">
                            <button type="button" role="menuitemradio" aria-checked="${c === f}" class="wg-pick ${c === f ? 'is-on' : ''}" data-pick="${esc(c)}">${esc(c)}</button>
                            <button type="button" class="wg-pin" data-pin="${esc(c)}" aria-label="Pin ${esc(c)}: every note goes there" title="Pin: every note goes here">${icon('pin', 14)}</button>
                        </div>`).join('')}</div>` : ''}`;
        };
        head.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            if (b.hasAttribute('data-menu')) open = !open;
            else if (b.dataset.pick) { keep({ folder: b.dataset.pick }); open = false; ta.focus(); }
            else if (b.dataset.pin) { keep({ folder: b.dataset.pin, pinned: '1' }); open = false; ta.focus(); }
            else if (b.hasAttribute('data-unpin')) keep({ folder: o.folder });
            draw();
        });
        document.addEventListener('pointerdown', (e) => { if (open && !head.contains(e.target)) { open = false; draw(); } });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { open = false; draw(); } });
        const save = () => {
            const text = ta.value;
            const n = text.trim() && typeof addNote === 'function' ? addNote(text, folder(), true) : null;
            if (!n) return;
            ta.value = '';
            said.textContent = `Saved in ${n.folder || folder()}`;
            clearTimeout(saidTimer);
            saidTimer = setTimeout(() => { said.textContent = ''; }, 2500);
        };
        ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); } });
        lookMine().then((m) => { o = Object.assign({}, (m && m.opts) || {}); draw(); });
        redraw = draw;
        draw();
    }

    // ------------------------------------------------------------------
    // The dock on the desktop: the dock of Cortex itself (js/core/navigator.js renderBottomBar), the same
    // icons, names, pill, More and command bar. A section comes out as a panel; the sections out are lit, the
    // pill on the one in front (event "panels"). More (with Edit the desktop) and the command bar open out of
    // it: its window grows for them first (dock_room) and shrinks back once they are closed. In edit mode it is
    // the bar: Add (the gallery, js/core/desk.js), the next screen, Done; dragged, it goes to the other edge
    // or to another screen.
    // ------------------------------------------------------------------
    function mountDock() {
        satellite('dock');
        window.renderQuadrantLayout = () => {};
        const root = document.documentElement;
        const nav = document.getElementById('mobile-bottom-nav');
        if (!nav) return;
        let edge = 'bottom', screens = [], primary = '', lit = [];
        const nextScreen = () => {
            const S = screens.slice().sort((a, b) => a.x - b.x || a.y - b.y);
            return S.length > 1 ? S[(S.findIndex(s => s.id === primary) + 1) % S.length] : null;
        };

        // the window grows for More or the command bar (page pixels: along the edge, away from it), then
        // waits until it is that big
        let room = null;
        const grow = (what) => new Promise((done) => {
            if (room === what) { done(); return; }
            room = what;
            const [long, thick] = what === 'cmd' ? [Math.min(740, screen.availWidth - 40), 620] : [440, 560];
            invoke('dock_room', { long, thick }).catch(() => {});
            let over = false;
            const go = () => { if (over) return; over = true; window.removeEventListener('resize', go); requestAnimationFrame(() => done()); };
            window.addEventListener('resize', go);
            setTimeout(go, 300);
        });
        const toastUp = () => Boolean(document.querySelector('#terminal-toast.show'));
        const settle = () => {
            if (!room || isMoreOpen() || isAskBarExpanded) return;
            if (toastUp()) { setTimeout(settle, 500); return; }
            room = null;
            invoke('dock_room', { long: null, thick: null }).catch(() => {});
        };
        const more0 = window.toggleMoreSheet, close0 = window.closeMoreSheet, open0 = window.openTerminal, shut0 = window.closeTerminal;
        window.toggleMoreSheet = () => {
            if (editing) return;
            if (isMoreOpen()) { closeMoreSheet(); return; }
            grow('more').then(more0);
        };
        window.closeMoreSheet = (f) => { const was = isMoreOpen(); close0(f); if (was) setTimeout(settle, 280); };
        window.openTerminal = () => {
            if (editing) return;
            if (isAskBarExpanded) { open0(); return; }
            if (isMoreOpen()) close0();
            grow('cmd').then(open0);
        };
        window.closeTerminal = () => { shut0(); setTimeout(settle, 460); };

        // what is lit: the panels out; the pill on the one in front (none: no pill)
        const light = () => {
            const front = (lit.find(x => x[1]) || lit[0] || [])[0] || '';
            navState.mode = 'section';
            navState.section = front || 'none';
            renderBottomBar();
            nav.querySelectorAll('.dock-item[data-sec]').forEach(b => b.classList.toggle('is-out', lit.some(x => x[0] === b.dataset.sec)));
        };
        let wasEditing = null;
        const draw = () => {
            root.dataset.edge = edge;
            if (editing) {
                const next = nextScreen();
                const now = `edit|${next ? next.id : ''}`;
                if (wasEditing !== now) {
                    wasEditing = now;
                    nav.innerHTML = `
                        <button type="button" class="dock-item dd-word" data-add aria-label="Add a widget" title="Add a widget">${icon('add', 20)}<span>Add</span></button>
                        ${next ? `<button type="button" class="dock-item dd-word" data-screen="${esc(next.id)}" title="The dock and the primary screen go to ${esc(next.name)}">${icon('computer', 20)}<span>${esc(next.name)}</span></button>` : ''}
                        <span class="dd-line" aria-hidden="true"></span>
                        <button type="button" class="dock-item dd-word is-done" data-edit aria-label="Done" title="Done (Esc)">${icon('check', 20)}<span>Done</span></button>`;
                    dockBuilt = '';
                }
            } else {
                if (wasEditing) { wasEditing = null; dockBuilt = ''; }
                light();
            }
            requestAnimationFrame(fit);
        };
        // the window as big as the dock, and a margin all round; where its icons are (panels come out of them)
        const fit = () => {
            const r = nav.getBoundingClientRect();
            if (!r.width) return;
            invoke('dock_fit', { long: r.width + 16, thick: r.height + 16 }).catch(() => {});
            if (editing) return;
            const icons = {};
            nav.querySelectorAll('.dock-item[data-sec], .dock-item[data-more]').forEach(b => {
                const x = b.getBoundingClientRect();
                icons[b.dataset.sec || 'more'] = [Math.round(x.left + x.width / 2 - r.left), Math.round(x.top + x.height / 2 - r.top)];
            });
            // in the page of the dock when it is alone in its window (a margin of 8 all round)
            Object.keys(icons).forEach(k => { icons[k] = [icons[k][0] + 8, icons[k][1] + 8]; });
            invoke('dock_icons', { icons }).catch(() => {});
        };
        if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(fit)).observe(nav);
        const look = () => invoke('desk_info').then((i) => {
            if (!i) return;
            screens = i.screens || [];
            primary = i.primary || '';
            if (i.dock) edge = i.dock;
            draw();
        }).catch(() => {});
        let dragged = false;
        nav.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b || dragged) { dragged = false; return; }
            if (!editing) return;
            if (b.hasAttribute('data-edit')) { invoke('desk_edit', { on: false }).catch(() => {}); return; }
            if (b.hasAttribute('data-add')) { post({ t: 'desk-gallery' }); return; }
            if (b.dataset.screen) invoke('desk_primary', { screen: b.dataset.screen }).then(look).catch(() => {});
        }, true);
        // Ctrl (or Shift) + click, or the middle button, on a section: beside the panel out, not in its place
        const besideOf = (e) => !editing && e.target.closest('.dock-item[data-sec]');
        nav.addEventListener('click', (e) => {
            if (!(e.ctrlKey || e.metaKey || e.shiftKey) || !besideOf(e)) return;
            besideNext = true;
            setTimeout(() => { besideNext = false; }, 0);
        }, true);
        nav.addEventListener('mousedown', (e) => { if (e.button === 1 && besideOf(e)) e.preventDefault(); });
        nav.addEventListener('auxclick', (e) => {
            const b = e.button === 1 && besideOf(e);
            if (!b) return;
            e.preventDefault();
            besideNext = true;
            navigateToSection(b.dataset.sec);
            besideNext = false;
        });
        // in edit mode the dock moves: to the other edge, or another screen (that one becomes the primary one).
        // A press that moves is a drag; one that stays is a click on the button under it.
        let press = null;
        nav.addEventListener('pointerdown', (e) => {
            dragged = false;
            press = editing && e.button === 0 ? [e.clientX, e.clientY] : null;
        });
        nav.addEventListener('pointermove', (e) => {
            if (!press || !(e.buttons & 1) || Math.hypot(e.clientX - press[0], e.clientY - press[1]) < 5) return;
            press = null;
            dragged = true;
            thisWindow().startDragging().catch(() => {});
        });
        nav.addEventListener('pointerup', () => { press = null; });
        // Esc ends edit mode (or closes the gallery first), as on the screen's own page
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && editing) { e.preventDefault(); post({ t: 'desk-esc' }); }
        });
        listen('dock-edge', (e) => { edge = String(e.payload || 'bottom'); draw(); });
        listen('desk-changed', look);
        listenHere('panels', (e) => { lit = Array.isArray(e.payload) ? e.payload : []; if (!editing) draw(); });
        // under your windows again: what it had open closes
        listenHere('dock-down', () => { if (isMoreOpen()) closeMoreSheet(); if (isAskBarExpanded) closeTerminal(); });
        // App mode: the widgets went into it, and it goes too
        listenHere('dock-leave', () => { root.dataset.leave = ''; });
        onEditing = (on) => { if (on) { if (isMoreOpen()) close0(); if (isAskBarExpanded) shut0(); } draw(); if (on) look(); };
        redraw = draw;
        look();
        draw();
    }

    // ------------------------------------------------------------------
    // A panel (immersive mode, src-tauri/src/panels.rs): a section of Cortex out of the dock, with all it has
    // (its tabs in a column along the left edge, its pages, its keys). It comes out of its icon and goes back
    // into it. ⤢ all the room (again: back to its place), ✕ back into the dock; nothing else closes it.
    // ------------------------------------------------------------------
    function mountPanel() {
        const root = document.documentElement;
        root.dataset.away = '';
        satellite('panel');
        // the column: ✕ and ⤢, the section's name, its tabs (the header's own, moved here)
        const side = document.createElement('aside');
        side.className = 'pn-side';
        side.innerHTML = `
            <div class="pn-ctl">
                <button type="button" class="pn-btn" data-pn-close aria-label="Close" title="Close: back into the dock">${icon('close', 16)}</button>
                <button type="button" class="pn-btn" data-pn-big aria-label="All the screen" title="All the screen">${icon('full', 16)}</button>
                <button type="button" class="pn-btn" data-pn-beside aria-haspopup="menu" aria-expanded="false" aria-label="Open another beside" title="Open another beside (or Ctrl+click in the dock)">${icon('beside', 16)}</button>
            </div>
            <div class="pn-menu" role="menu" data-pn-menu hidden></div>
            <div class="pn-title" data-pn-title></div>`;
        const tabs = document.getElementById('section-tabs');
        if (tabs) side.appendChild(tabs);
        document.body.appendChild(side);
        const frame = document.createElement('div');
        frame.className = 'pn-frame';
        frame.setAttribute('aria-hidden', 'true');
        document.body.prepend(frame);

        let away = true, big = false, moving = null;
        const reduced = () => Boolean(window.CortexMotion && CortexMotion.reduced());
        const titled = () => {
            const sec = typeof navState !== 'undefined' && NAV_SECTIONS[navState.section];
            side.querySelector('[data-pn-title]').textContent = sec ? sec.label : '';
            document.title = sec ? `Cortex · ${sec.label}` : 'Cortex';
        };
        window.CortexPanel = { titled };
        // out of its icon (x, y in this page), growing; back into it, shrinking
        const play = (frames, ms, ease, at) => {
            if (moving) moving.cancel();
            const b = document.body;
            b.style.transformOrigin = at ? `${at[0]}px ${at[1]}px` : '50% 100%';
            if (reduced()) { moving = null; return Promise.resolve(); }
            moving = b.animate(frames, { duration: ms, easing: ease, fill: 'both' });
            return moving.finished.catch(() => {});
        };
        const enter = (from) => {
            away = false;
            delete root.dataset.away;
            play([{ transform: 'scale(0.06)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.999 }, { transform: 'none', opacity: 1 }], 420, 'cubic-bezier(0.2, 0.9, 0.25, 1)', from)
                .then(() => { if (!away && moving) { moving.cancel(); moving = null; } });
        };
        const leave = (to) => {
            away = true;
            return play([{ transform: 'none', opacity: 1 }, { transform: 'scale(0.06)', opacity: 0 }], 280, 'cubic-bezier(0.55, 0, 0.85, 0.35)', to)
                .then(() => { if (away) root.dataset.away = ''; });
        };
        const ACTS = {
            note: () => typeof openQuickNoteModal === 'function' && openQuickNoteModal(),
            // the Anki widget: the panel opens on the review (js/modules/anki.js)
            review: () => window.CortexAnkiView && CortexAnkiView.reviewHere()
        };
        const go = (g) => {
            if (!g || !g.sec) return;
            if (typeof isMoreOpen === 'function' && isMoreOpen()) closeMoreSheet();
            navigateToSection(g.sec, g.tab || null);
            titled();
            if (away) enter(Array.isArray(g.from) ? g.from : null);
            if (g.act && ACTS[g.act]) setTimeout(ACTS[g.act], away ? 0 : 200);
        };
        const close = async () => {
            if (away) return;
            const to = await invoke('panel_point').catch(() => null);
            await leave(Array.isArray(to) ? to : null);
            invoke('panel_close').catch(() => {});
        };
        const setBig = (on) => {
            big = Boolean(on);
            const b = side.querySelector('[data-pn-big]');
            b.innerHTML = icon(big ? 'small' : 'full', 16);
            b.setAttribute('aria-label', big ? 'Back to its place' : 'All the screen');
            b.title = b.getAttribute('aria-label');
            root.toggleAttribute('data-big', big);
        };
        // ⊞: which section to open beside this one
        const menu = side.querySelector('[data-pn-menu]'), besideBtn = side.querySelector('[data-pn-beside]');
        const shut = () => { menu.hidden = true; besideBtn.setAttribute('aria-expanded', 'false'); };
        besideBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!menu.hidden) { shut(); return; }
            const here = typeof navState !== 'undefined' ? navState.section : '';
            const list = (typeof visibleSections === 'function' ? visibleSections() : Object.keys(NAV_SECTIONS)).filter(k => k !== here && NAV_SECTIONS[k]);
            menu.innerHTML = `<div class="pn-menu-head">Beside this one</div>` + list.map(k =>
                `<button type="button" role="menuitem" class="pn-menu-item" data-beside="${esc(k)}">${icon(k, 16)}<span>${esc(NAV_SECTIONS[k].label)}</span></button>`).join('');
            menu.hidden = false;
            besideBtn.setAttribute('aria-expanded', 'true');
            const first = menu.querySelector('.pn-menu-item');
            if (first) first.focus();
        });
        menu.addEventListener('click', (e) => {
            const b = e.target.closest('[data-beside]');
            if (!b) return;
            shut();
            invoke('panel_open', { sec: b.dataset.beside, tab: null, act: null, beside: true }).catch(() => {});
        });
        document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) shut(); });
        document.addEventListener('keydown', (e) => {
            if (menu.hidden) return;
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); besideBtn.focus(); return; }
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            const items = [...menu.querySelectorAll('.pn-menu-item')];
            const at = items.indexOf(document.activeElement);
            const next = items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
            if (next) { e.preventDefault(); next.focus(); }
        }, true);
        side.querySelector('[data-pn-close]').addEventListener('click', close);
        side.querySelector('[data-pn-big]').addEventListener('click', () => invoke('panel_big', { on: !big }).catch(() => {}));
        listenHere('panel-go', (e) => go(e.payload));
        listenHere('panel-leave', () => { leave(null); });
        listenHere('panel-close-asked', close);
        listenHere('panel-big', (e) => setBig(e.payload));
        invoke('panel_ready').then(go).catch(() => {});
    }

    // ------------------------------------------------------------------
    // The main window: Settings → Desktop, quitting, the widgets after a reload
    // ------------------------------------------------------------------
    let info = null;          // src-tauri/src/widgets.rs: { screens, situation, name, primary, dock, editing, widgets, situations, autostart, grid }
    let infoAt = 0;
    let shown = null;         // Settings → Desktop, while it is on screen: its rerender

    async function refresh() {
        try { info = await invoke('desk_info'); infoAt = Date.now(); } catch (e) { info = null; }
        if (shown && !document.body.contains(shown.page)) shown = null;
        if (shown) shown.rerender();
        return info;
    }
    // App mode has no desktop to edit: it says where to change that
    const edit = () => invoke('desk_edit', { on: null }).catch((e) => { if (e) say(String(e)); });
    async function setAutostart(on) {
        const now = await invoke('autostart_set', { on });
        if (info) info.autostart = now;
        return now;
    }

    // The first time on this computer the desktop comes ready, on the primary screen and clear of the dock:
    // Today's tasks and a sheet for notes on the right; Now, Exam and today, Coming up on the left. Once:
    // after that the desktop is yours (what you take away stays away). A Cortex from before widget_place
    // cannot put them where they go: it waits for the next one.
    const READY = 'cortex_desk_ready';
    async function seed(i) {
        if (!i || i.mode === 'app' || !window.cortexStore || cortexStore.getItem(READY) === '1') return;
        if (Object.keys(i.widgets || {}).length) { cortexStore.setItem(READY, '1'); return; }
        const s = (i.screens || []).find(x => x.id === i.primary) || (i.screens || [])[0];
        if (!s) return;
        const sw = s.w / s.scale;
        // the windows (page pixels): a column 10 px in from each edge, so the cells are 20 px in (the dock is
        // in the middle of the top or the bottom)
        const left = 10, right = sw - SIZES.l[0] - 10;
        const plan = [
            ['tasks', right, 10, 'l', true], ['notes_write', right, 350, 'l', false],
            ['timer', left, 10, 'm', true], ['facts', left, 180, 'm', true], ['events', left, 350, 'l', true]
        ];
        const on = offered();
        try {
            for (const [key, x, y, size, compact] of plan) {
                if (!on.includes(find(key))) continue;
                const [w, h] = SIZES[size];
                await invoke('widget_place', { key, screen: s.id, x, y, w, h, compact });
            }
            cortexStore.setItem(READY, '1');
            refresh();
        } catch (e) { console.warn('[widgets] the ready desktop waits for a newer Cortex', e); }
    }

    const EDGE_NAMES = { top: 'Top', bottom: 'Bottom' };

    // Settings → Desktop (js/core/settings-page.js calls these two)
    function settingsHtml() {
        if (!info) return '<p class="cx-group-note">Looking at your screens…</p>';
        const sw = (id, on, attrs) => `<label class="cx-switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${attrs || ''}><span class="cx-switch-track" aria-hidden="true"></span></label>`;
        const row = (name, desc, control, stack) => `
            <div class="cx-row ${stack ? 'is-stack' : ''}"><div class="cx-row-text"><div class="cx-row-name">${name}</div>${desc ? `<div class="cx-row-desc">${desc}</div>` : ''}</div>
            <div class="cx-row-control">${control}</div></div>`;
        const group = (title, inner, note) => `<section class="cx-group">${title ? `<h3 class="cx-group-title">${title}</h3>` : ''}<div class="cx-group-body">${inner}</div>${note ? `<p class="cx-group-note">${note}</p>` : ''}</section>`;
        const seg = (name, options, value) => `<div class="cx-seg" role="radiogroup" data-wg-seg="${name}">${options.map(o =>
            `<button type="button" role="radio" aria-checked="${o.value === value}" class="${o.value === value ? 'active' : ''}" data-value="${esc(o.value)}" ${o.off ? 'disabled' : ''} ${o.title ? `title="${esc(o.title)}"` : ''}>${esc(o.label)}</button>`).join('')}</div>`;

        const S = (info.screens || []).slice().sort((a, b) => a.x - b.x || a.y - b.y);
        const primary = S.find(s => s.id === info.primary) || S[0];
        const look = typeof getPref === 'function' ? getPref('deskLook') : { follow: true };
        const clear = Math.round((look.glassClear ?? 0.5) * 100);
        const count = Object.keys(info.widgets || {}).length;
        const app = info.mode === 'app';
        const mode = group('', row('Cortex is', app
            ? 'App: only its window, as any program. Closing it quits Cortex.'
            : 'Immersive: the desktop. Widgets on your screens, the dock of Cortex on the primary one; the sections come out of it as panels.',
        seg('mode', [{ value: 'immersive', label: 'Immersive' }, { value: 'app', label: 'App' }], info.mode || 'immersive')),
        app ? 'Immersive again: the dock comes back and your widgets come out of it.' : 'App: the widgets go back into the dock, and the dock goes.');
        if (app) return `${mode}${group('', row('Start with Windows', 'When you sign in Cortex opens hidden, its icon next to the clock.', sw('cx-autostart', info.autostart)))}`;
        return `
            ${mode}
            ${group('', `
                ${row('Edit the desktop', `Add widgets, move and size them (they line up 20 px apart), their options from ⚙, the primary screen and the dock’s edge. <kbd class="cx-kbd">Alt Shift E</kbd>`, `<button type="button" class="cx-btn is-primary" data-wg-edit>${info.editing ? 'Done' : 'Edit'}</button>`)}
                ${row('Start with Windows', 'When you sign in Cortex opens hidden: the dock, your widgets and the icon next to the clock are there.', sw('cx-autostart', info.autostart))}
            `)}
            ${group(`Now: ${esc(info.name)}`, `
                ${S.length > 1 ? row('Primary screen', 'The dock is on it.', seg('primary', S.map(s => ({ value: s.id, label: s.name })), primary && primary.id)) : ''}
                ${row('Dock', 'The edge it lies along. Not the taskbar’s.', seg('dock', ['bottom', 'top'].map(e => ({ value: e, label: EDGE_NAMES[e], off: primary && primary.bar === e, title: primary && primary.bar === e ? 'The taskbar is there' : '' })), info.dock))}
                ${row('Widgets', count ? `${count} on ${S.length > 1 ? 'these screens' : 'this screen'}` : 'None yet: + in edit mode.', '')}
            `, 'The screens connected now are a situation: Cortex remembers its widgets, its primary screen and its dock, and puts them back when you connect the same screens. A new situation starts with what the primary screen had.')}
            ${group('Situations', (info.situations || []).map(x => `
                <div class="cx-list-row wg-sit">
                    <input type="text" class="cx-input" value="${esc(x.name)}" maxlength="40" data-wg-name="${esc(x.key)}" aria-label="Name of the situation">
                    <span class="cx-row-desc">${x.screens === 1 ? 'One screen' : `${x.screens} screens`} · ${x.widgets === 1 ? '1 widget' : `${x.widgets} widgets`}</span>
                    ${x.now ? '<span class="wg-now">Now</span>' : `<button type="button" class="cx-btn is-quiet" data-wg-forget="${esc(x.key)}">Forget</button>`}
                </div>`).join(''))}
            ${group('Widgets look', `
                ${row('Like Cortex', 'Glass, clearness and corners as in Settings → Appearance. Off: their own, the same on every screen.', sw('cx-wg-follow', look.follow !== false))}
                ${look.follow === false ? `
                    ${row('Made of', '', seg('surface', [{ value: 'liquid', label: 'Liquid glass' }, { value: 'frosted', label: 'Frosted' }, { value: 'solid', label: 'Solid' }], look.surface))}
                    ${look.surface === 'solid' ? '' : row('How clear', '', `<span class="cx-inline"><input type="range" min="0" max="100" step="5" value="${clear}" data-wg-clear class="cx-range" aria-label="How clear the widgets are"><span class="cx-range-val" data-wg-clear-val>${clear}%</span></span>`)}
                    ${row('Corners', '', seg('corners', [{ value: 'square', label: 'Square' }, { value: 'soft', label: 'Soft' }, { value: 'round', label: 'Round' }], look.corners))}` : ''}
            `)}
        `;
    }

    function setLook(part) {
        if (typeof getPref !== 'function') return;
        setPref('deskLook', Object.assign({}, getPref('deskLook'), part), { rerender: false });
        changed();
    }

    function bindSettings(page, rerender) {
        shown = { page, rerender };
        const main = page.querySelector('.cx-main') || page;
        // the screens may have changed since last time
        if (!info || Date.now() - infoAt > 1500) {
            const before = JSON.stringify(info);
            invoke('desk_info').then((i) => { info = i; infoAt = Date.now(); if (JSON.stringify(info) !== before) rerender(); }).catch(() => {});
        }
        if (!info) return;
        const fail = (e) => { say(String(e && e.message || e)); rerender(); };
        const took = (i) => { info = i; rerender(); };
        main.querySelector('[data-wg-edit]')?.addEventListener('click', () => { invoke('desk_edit', { on: !info.editing }).then(took, fail); });
        main.querySelector('#cx-autostart')?.addEventListener('change', (e) => { setAutostart(e.target.checked).then(rerender, fail); });
        main.querySelectorAll('[data-wg-seg] button').forEach(b => b.addEventListener('click', () => {
            const name = b.closest('[data-wg-seg]').dataset.wgSeg, v = b.dataset.value;
            if (name === 'mode') { b.closest('[data-wg-seg]').querySelectorAll('button').forEach(x => { x.disabled = true; }); invoke('desk_mode', { mode: v }).then(took, fail); }
            else if (name === 'primary') invoke('desk_primary', { screen: v }).then(took, fail);
            else if (name === 'dock') invoke('desk_dock', { edge: v }).then(took, fail);
            else { setLook({ [name]: v }); rerender(); }
        }));
        main.querySelector('#cx-wg-follow')?.addEventListener('change', (e) => { setLook({ follow: e.target.checked }); rerender(); });
        const range = main.querySelector('[data-wg-clear]');
        range?.addEventListener('input', () => { main.querySelector('[data-wg-clear-val]').textContent = `${range.value}%`; });
        range?.addEventListener('change', () => setLook({ glassClear: Number(range.value) / 100 }));
        main.querySelectorAll('[data-wg-name]').forEach(i => i.addEventListener('change', () => { invoke('desk_situation', { key: i.dataset.wgName, name: i.value }).then(took, fail); }));
        main.querySelectorAll('[data-wg-forget]').forEach(b => b.addEventListener('click', () => { invoke('desk_situation', { key: b.dataset.wgForget, forget: true }).then(took, fail); }));
    }

    if (!IS_WIDGET) {
        // Quit from the icon next to the clock: what is not written yet is written first
        listen('cortex-quit', async () => {
            try { if (window.cortexStore && cortexStore.flush) await cortexStore.flush(); } catch (e) { /* closing anyway */ }
            invoke('app_quit').catch(() => {});
        });
        listen('desk-changed', () => refresh());
        listen('desk-edit', () => refresh());
    }

    window.CortexWidgets = {
        available: true,
        kinds: ALL,
        has: (key) => Boolean(find(key)),
        nameOf: (key) => (find(key) ? find(key).name : key),
        changed,
        // the main window is hidden but the desktop is up: it keeps syncing for it (js/core/cloud-sync.js)
        live: () => live.size > 0,
        applying: () => applyingNow,
        // before the main window reloads for a new version: the widgets and the dock too
        reloadAll: () => post({ t: 'reload' }),
        refresh, settingsHtml, bindSettings, edit,
        // a section in a panel (immersive) or in the window, with something to do there (act)
        open: (m) => openInMain(m)
    };

    window.addEventListener('DOMContentLoaded', () => {
        if (ME === 'dock') { setTimeout(mountDock, 0); return; }
        if (ME === 'panel') { setTimeout(mountPanel, 0); return; }
        if (IS_WIDGET) { setTimeout(mountWidget, 0); return; }
        // the main window is up (again): the widgets ask for the state
        post({ t: 'main-up' });
        refresh().then(seed);
    });
})();
