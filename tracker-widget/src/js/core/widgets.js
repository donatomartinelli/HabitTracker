// --- js/core/widgets.js ---
// CORTEX ON THE DESKTOP (the Windows app): widgets, start with Windows, Settings → Desktop.
//
// Any view of the app can go out on the desktop: a module (Day plan, Week, Notes, Courses, Workout…)
// or a piece of Today (Timer, Timeline, Tasks today, Next exam…). src-tauri/src/widgets.rs makes the
// windows and remembers where each one is, screen by screen.
//
// How one looks: bare text on your desktop, with its name in a capsule on top. Point at it and the glass
// of the app comes up around it. Click the capsule to fold the widget into it (and again to open it);
// drag the capsule to move it. Let go of it over the Cortex window and it goes back into the app.
//
// The bridge with the app:
//   Settings → Desktop     every view, on or off; when it shows (always, while you focus, when you don't);
//                          the map of your screens, and Arrange for each one
//   Arrange (E)            each piece has "Put on the desktop"; pull a piece out of the window and it
//                          becomes a widget where you let go (js/core/arrange.js)
//   Alt+Shift+D            all the widgets in front of your windows, until you click elsewhere
//   Alt+Shift+E            arrange the screen the pointer is on: a grid comes up (desk.html), the widgets
//                          snap to it; Done and the grid goes
// A widget is a copy: the view stays in the app too, with the same data.
//
// A widget's page is the whole app started as a satellite (js/core/boot.js: window.CortexWidget). It reads
// your data from this computer and saves nothing itself. The windows talk on one channel (BroadcastChannel,
// same site): what changes in one goes to the others as the synced state (buildLocalSyncState, the same one
// your phone gets) and is merged three ways like a sync (js/core/sync-merge.js), so two changes made at the
// same moment both stay. The main window saves it and syncs it. When the main window starts again (a new
// version, a restored backup) the widgets ask it for the state again; after an update they reload.
//
// With a widget on, closing the main window only hides it: Cortex stays, next to the clock (src-tauri/src/lib.rs).

(function () {
    'use strict';

    const T = window.__TAURI__;
    const ME = window.CortexWidget || 'main';
    const IS_WIDGET = ME !== 'main';

    // What can go on the desktop. Pieces: the cards of Today (the HUD's), small.
    const PIECES = [
        ['timer', 'now', 'Timer', 'The running timer, or what comes next', 336, 144],
        ['card_timeline', 'timeline', 'Timeline', 'The next hours: sessions and events', 336, 312],
        ['card_tasks', 'tasks', 'Tasks today', 'Everything active today, with its progress', 336, 360],
        ['card_study', 'study', 'Study windows', 'Where and when you study today', 360, 312],
        ['card_meals', 'meals', 'Meals', 'Eaten or not, one meal at a time', 336, 288],
        ['card_routines', 'routines', 'Routines', 'Your routine checklists', 336, 312],
        ['card_exam', 'exam', 'Next exam', 'Days left and how much you studied for it', 312, 168]
    ].map(([key, card, name, desc, w, h]) => ({ key, card, name, desc, w, h, group: 'Pieces of Today', sec: 'today', tab: 'today' }));
    // Views: a module as it is in the app. sw = its switch in Settings → Modules.
    const VIEWS = [
        ['today', 'today', 'Today', 'The Today page', 384, 552, null, 'Today', 'today', 'today'],
        ['review', 'review', 'Weekly review', 'The week in numbers, habits and consistency', 552, 528, null, 'Today', 'today', 'review'],
        ['tasks', 'tasks', 'All tasks', 'Today and the other days, with to-dos and routines', 384, 528, null, 'Today', 'today', 'tasks'],
        ['day', 'plan', 'Day plan', 'The day hour by hour, to plan and change', 408, 672, 'plan', 'Plan', 'plan', 'plan'],
        ['planner', 'planner', 'Week', 'Seven days side by side', 744, 432, 'planner', 'Plan', 'plan', 'planner'],
        ['cal_grid', 'cal_grid', 'Month', 'The whole month and its events', 528, 432, 'calendar', 'Plan', 'plan', 'calendar'],
        ['cal_agenda', 'cal_agenda', 'Agenda', 'What is on the day you pick in the month', 336, 360, 'calendar', 'Plan', 'plan', 'calendar'],
        ['notes_browse', 'notes_browse', 'Notes', 'Your notes, and what each one links to', 480, 552, 'notes', 'Notes', 'notes', 'notes'],
        ['notes_write', 'notes_write', 'Write a note', 'A blank sheet, always ready', 384, 360, 'notes', 'Notes', 'notes', 'notes'],
        ['notes_ask', 'notes_ask', 'Ask your notes', 'A question, answered from what you wrote', 408, 432, 'notes', 'Notes', 'notes', 'notes'],
        ['notes_graph', 'notes_graph', 'Graph of the notes', 'How your notes link to each other', 480, 432, 'notes', 'Notes', 'notes', 'notes'],
        ['uni_roadmap', 'uni_roadmap', 'Courses', 'What is left, with the days to each exam', 432, 480, 'uni', 'Study', 'study', 'uni'],
        ['uni_lectures', 'uni_lectures', 'Lectures', 'The week of lectures', 552, 432, 'uni', 'Study', 'study', 'uni'],
        ['uni_appeals', 'uni_appeals', 'Exam dates and fees', 'The dates you can choose from, and what you pay', 432, 432, 'uni', 'Study', 'study', 'uni'],
        ['uni_libretto', 'uni_libretto', 'Grades', 'Exams passed and your average', 408, 432, 'uni', 'Study', 'study', 'uni'],
        ['reading', 'reading', 'Reading', 'The book you are on and your pages per night', 384, 432, 'reading', 'Study', 'study', 'reading'],
        ['m_summary', 'm_summary', 'Money summary', 'What you have and what is free to spend', 384, 336, 'money', 'Money', 'money', 'money'],
        ['m_tx', 'm_tx', 'Transactions', 'Money in and out, to add and search', 432, 528, 'money', 'Money', 'money', 'money'],
        ['m_analytics', 'm_analytics', 'Spending', 'Where the money goes', 432, 432, 'money', 'Money', 'money', 'money'],
        ['m_vaults', 'm_vaults', 'Piggy banks', 'What you are saving for', 384, 384, 'money', 'Money', 'money', 'money'],
        ['m_chart', 'm_chart', 'Balance', 'Your balance over time', 480, 336, 'money', 'Money', 'money', 'money'],
        ['m_bills', 'm_bills', 'Subscriptions', 'What comes out every month', 384, 408, 'money', 'Money', 'money', 'money'],
        ['m_incubator', 'm_incubator', 'Wishlist', 'What you would like to buy, and when you can', 384, 408, 'money', 'Money', 'money', 'money'],
        ['gym_today', 'gym_today', 'Workout', 'Today’s exercises and weights', 408, 528, 'gym', 'Gym', 'gym', 'gym'],
        ['gym_split', 'gym_split', 'Training split', 'Which day trains what', 432, 408, 'gym', 'Gym', 'gym', 'gym'],
        ['diet_today', 'diet_today', 'Meals today', 'What to eat, with calories and macros', 408, 528, 'diet', 'Food', 'food', 'diet'],
        ['diet_week', 'diet_week', 'Meal plan', 'The meals of the week', 552, 432, 'diet', 'Food', 'food', 'diet'],
        ['diet_foods', 'diet_foods', 'Foods', 'Your foods and their macros', 432, 432, 'diet', 'Food', 'food', 'diet'],
        ['diet_weight', 'diet_weight', 'Body weight', 'Your weight over time', 432, 336, 'diet', 'Food', 'food', 'diet']
    ].map(([key, mod, name, desc, w, h, sw, group, sec, tab]) => ({ key, mod, name, desc, w, h, sw, group, sec, tab }));
    const ALL = PIECES.concat(VIEWS);
    const GROUPS = ['Pieces of Today', 'Today', 'Plan', 'Notes', 'Study', 'Money', 'Gym', 'Food'];
    const find = (key) => ALL.find(k => k.key === key) || null;
    // the views of the modules switched on for this computer (Settings → Modules)
    const offered = () => ALL.filter(k => !k.sw || typeof isModuleEnabled !== 'function' || isModuleEnabled(k.sw));
    // A piece of Arrange (js/core/arrange.js) as a widget: a card of Today, or a view
    function keyFor(card, mod) {
        if (card) { const p = PIECES.find(x => x.card === card); return p ? p.key : null; }
        if (!mod) return null;
        const v = VIEWS.find(x => x.mod === mod);
        return v ? v.key : null;
    }

    if (!T || !T.core || typeof BroadcastChannel !== 'function') {
        window.CortexWidgets = { available: false, kinds: ALL, keyFor: () => null, changed() {}, live: () => false, applying: () => false, reloadAll() {} };
        return;
    }
    const invoke = (cmd, args) => T.core.invoke(cmd, args);
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const icon = (name, size) => (window.cxIcon ? cxIcon(name, size) : '');
    const say = (msg) => { if (typeof showToast === 'function') showToast(msg); };
    const thisWindow = () => (T.webviewWindow && T.webviewWindow.getCurrentWebviewWindow ? T.webviewWindow.getCurrentWebviewWindow() : T.window.getCurrentWindow());

    // ------------------------------------------------------------------
    // The channel between the windows
    // ------------------------------------------------------------------
    const ch = new BroadcastChannel('cortex-desktop');
    const post = (m) => { try { ch.postMessage(Object.assign({ from: ME }, m)); } catch (e) { console.warn('[widgets]', e); } };

    let agreed = null;        // the state last received from another window: what we have in common (the merge base)
    let lastSent = null;
    let applyingNow = false;
    let sendTimer = null;
    const live = new Set();   // main window: the widgets that are up

    const stateNow = () => (typeof buildLocalSyncState === 'function' ? buildLocalSyncState() : null);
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
        const now = stateNow();
        if (!now) return;
        if (!force && ((agreed && same(now, agreed)) || (lastSent && same(now, lastSent)))) return;
        lastSent = now;
        post({ t: 'state', data: now });
    }

    function receive(data) {
        if (!data || typeof data !== 'object' || typeof applyFullCortexCloudPayload !== 'function') return;
        const local = stateNow();
        // changed here too since the last state from the others: both kept
        const mine = Boolean(agreed && local && !same(local, agreed));
        const next = mine && window.CortexMerge ? CortexMerge.mergeStates(agreed, local, data, { localWins: false }).merged : data;
        let applied = false;
        if (!local || !same(next, local)) {
            applyingNow = true;
            try { applied = applyFullCortexCloudPayload({ data: next }) !== false; } finally { applyingNow = false; }
        }
        agreed = stateNow();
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
        // the grid of a screen being arranged (desk.html): what can be added there, and adding it
        else if (m.t === 'desk-catalog?') post({ t: 'desk-catalog', groups: GROUPS, items: offered().map(k => ({ key: k.key, name: k.name, group: k.group, on: Boolean(info && info.widgets[k.key] && info.widgets[k.key].on) })) });
        else if (m.t === 'desk-put' && find(m.key)) put(m.key, m.screen).catch(() => {});
    };

    // A widget asked for the whole app: this window comes forward, on that page
    function showHere(m) {
        invoke('show_main_window').catch(() => {});
        if (typeof isHudMode !== 'undefined' && isHudMode && typeof toggleHudMode === 'function') toggleHudMode(false);
        if (m.focus) { if (typeof openFullscreenFocusOverlay === 'function') openFullscreenFocusOverlay(); return; }
        if (m.timer) { if (typeof openTimerModal === 'function') openTimerModal(); return; }
        if (m.settings) { if (typeof openSettingsPage === 'function') openSettingsPage(m.settings); return; }
        if (m.sec && typeof navigateToSection === 'function') navigateToSection(m.sec, m.tab || null);
    }

    // ------------------------------------------------------------------
    // A widget
    // ------------------------------------------------------------------
    let redraw = () => {};
    let me = null;            // its entry in ALL
    let folded = false;
    let whenNow = '';
    const WHEN = { '': 'Always', focus: 'While you focus', free: 'When not focusing' };

    // laid out like the computer whatever its width: a narrow window is not a phone (js/core/navigator.js)
    if (IS_WIDGET) {
        window.applyResponsiveMode = () => {
            if (typeof isMobileViewMode !== 'undefined') isMobileViewMode = false;
            document.body.classList.remove('mobile-view-mode');
        };
        // the glass of a widget is the app's tint drawn by the page, with the corners of the app: never the
        // window's own blur, which fills the whole rectangle (Settings → Appearance keeps it for the app)
        let cleared = false;
        window.applyWindowEffect = async () => {
            if (cleared) return;
            cleared = true;
            try { await T.window.getCurrentWindow().clearEffects(); } catch (e) { /* none */ }
        };
    }

    function mountWidget() {
        me = find(ME);
        if (!me) return;
        const root = document.documentElement;
        root.dataset.widget = ME;
        document.body.classList.add('cx-widget');
        // always see-through: the desktop is behind it (at the tint chosen for the app, Settings → Appearance)
        window.isTransparentOn = () => true;
        if (typeof applyPrefs === 'function') applyPrefs();

        // the capsule: its name, what it says now; drag it to move the widget, click it to fold it
        const cap = document.createElement('div');
        cap.className = 'wg-cap';
        cap.innerHTML = `
            <button type="button" class="wg-pill" data-wg-pill aria-label="${esc(me.name)}: fold or open, drag to move">
                <span class="wg-dot" aria-hidden="true"></span><span class="wg-name">${esc(me.name)}</span><span class="wg-glance" data-wg-glance hidden></span>
            </button>
            <span class="wg-tools">
                <button type="button" class="wg-btn" data-wg-open title="Open in Cortex" aria-label="Open ${esc(me.name)} in Cortex">${icon('open', 14)}</button>
                <button type="button" class="wg-btn" data-wg-arrange title="Arrange this screen (Alt+Shift+E)" aria-label="Arrange the widgets on this screen">${icon('arrange', 14)}</button>
            </span>`;
        document.body.prepend(cap);
        grip(cap.querySelector('[data-wg-pill]'), () => setFold(!folded));
        cap.querySelector('[data-wg-open]').addEventListener('click', () => openInMain({ sec: me.sec, tab: me.tab }));
        cap.querySelector('[data-wg-arrange]').addEventListener('click', () => invoke('desk_edit', { screen: 'cursor' }).catch(() => {}));

        // arranging the screen it is on: a frame you move it by, and its choices
        const cover = document.createElement('div');
        cover.className = 'wg-edit';
        cover.hidden = true;
        cover.innerHTML = `
            <div class="wg-edit-bar">
                <span class="wg-edit-name">${esc(me.name)}</span>
                <button type="button" class="wg-chip" data-wg-fold>Capsule</button>
                <button type="button" class="wg-chip" data-wg-when title="When it shows">Always</button>
                <button type="button" class="wg-chip" data-wg-off title="Take it off the desktop" aria-label="Take ${esc(me.name)} off the desktop">${icon('close', 12)}</button>
            </div>
            <div class="wg-edit-hint">Drag to move, edges to size</div>`;
        document.body.appendChild(cover);
        grip(cover, null);
        cover.querySelector('[data-wg-fold]').addEventListener('click', () => setFold(!folded));
        cover.querySelector('[data-wg-when]').addEventListener('click', () => {
            const next = { '': 'focus', focus: 'free', free: '' }[whenNow] ?? '';
            invoke('widget_when', { key: ME, when: next }).then(() => { whenNow = next; paintCover(); }).catch(() => {});
        });
        cover.querySelector('[data-wg-off]').addEventListener('click', () => {
            post({ t: 'bye' });
            invoke('widget_set', { key: ME, on: false }).catch(() => {});
        });
        // arranging starts or stops on its screen (src-tauri/src/widgets.rs: restack)
        try { thisWindow().listen('desk-edit', (e) => setEditing(Boolean(e.payload))).catch(() => {}); } catch (e) { /* no events */ }

        // what needs the whole app opens in it
        window.navigateToSection = (sec, tab) => openInMain({ sec, tab });
        window.openFullscreenFocusOverlay = () => openInMain({ focus: true });
        window.openSettingsPage = (sec) => openInMain({ settings: sec || 'general' });
        window.openSettingsModal = (sec) => openInMain({ settings: sec || 'general' });

        if (me.card) {
            // a piece is too small for the window that picks what to focus on: that opens in Cortex
            window.openTimerModal = () => openInMain({ timer: true });
            mountCard(me.card);
        } else mountModule(me.mod);

        // what it was last time: folded, when it shows, the screen being arranged
        invoke('widgets_info').then((i) => {
            const w = i && i.widgets && i.widgets[ME];
            if (!w) return;
            whenNow = w.when || '';
            if (w.folded) { folded = true; root.toggleAttribute('data-folded', true); }
            setEditing(Boolean(i.editing && i.editing === w.screen));
            paintCover();
        }).catch(() => {});

        glance();
        setInterval(glance, me.card === 'now' ? 1000 : 20000);
        window.addEventListener('pagehide', () => post({ t: 'bye' }));
        post({ t: 'hello' });
    }

    function paintCover() {
        const c = document.querySelector('.wg-edit');
        if (!c) return;
        c.querySelector('[data-wg-fold]').textContent = folded ? 'Open' : 'Capsule';
        c.querySelector('[data-wg-when]').textContent = WHEN[whenNow] || 'Always';
    }
    function setEditing(on) {
        document.documentElement.toggleAttribute('data-editing', Boolean(on));
        const c = document.querySelector('.wg-edit');
        if (c) c.hidden = !on;
    }

    // Press and drag: the window moves (Windows moves it, src-tauri/src/widgets.rs). Press and let go: a click.
    function grip(el, click) {
        el.addEventListener('pointerdown', (e) => {
            const b = e.target.closest('button');
            if (e.button !== 0 || (b && b !== el)) return;
            const x0 = e.screenX, y0 = e.screenY;
            let gone = false;
            const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
            const move = (ev) => {
                if (gone || Math.hypot(ev.screenX - x0, ev.screenY - y0) < 4) return;
                gone = true;
                stop();
                T.window.getCurrentWindow().startDragging().catch(() => {});
            };
            const up = () => { stop(); if (!gone && click) click(); };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
        });
    }

    // Folded: the window is only its capsule, as wide as what the capsule says now
    let foldW = 0;
    async function setFold(on) {
        folded = Boolean(on);
        document.documentElement.toggleAttribute('data-folded', folded);
        paintCover();
        await new Promise(r => requestAnimationFrame(r));
        const r = document.querySelector('[data-wg-pill]').getBoundingClientRect();
        foldW = Math.ceil(r.right + 6);
        invoke('widget_fold', { key: ME, folded, w: foldW, h: Math.ceil(r.bottom + 6) }).catch(() => {});
    }
    function fitFold() {
        if (!folded) return;
        const r = document.querySelector('[data-wg-pill]').getBoundingClientRect();
        const w = Math.ceil(r.right + 6);
        if (Math.abs(w - foldW) < 3) return;
        foldW = w;
        invoke('widget_fold', { key: ME, folded: true, w, h: Math.ceil(r.bottom + 6) }).catch(() => {});
    }

    // What the capsule says: the time left of a running focus, how much of today is done
    function glance() {
        const out = document.querySelector('[data-wg-glance]');
        if (!out || !me) return;
        let text = '', lit = false;
        try {
            const running = typeof focusPlaylist !== 'undefined' && focusPlaylist.length > 0 && currentPlaylistIndex < focusPlaylist.length;
            if (me.card === 'now' && running) {
                const s = Math.max(0, Math.round(typeof timeRemaining === 'number' ? timeRemaining : 0));
                const item = focusPlaylist[currentPlaylistIndex] || {};
                text = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}${item.title ? ` · ${item.title}` : ''}`;
                lit = !isPomodoroPaused;
            } else if (['today', 'tasks', 'card_tasks'].includes(ME) && window.CortexToday && CortexToday.counts) {
                const c = CortexToday.counts();
                if (c.total) text = `${c.done}/${c.total}`;
            }
        } catch (e) { /* the module is not ready yet */ }
        out.textContent = text;
        out.hidden = !text;
        document.documentElement.toggleAttribute('data-lit', lit);
        fitFold();
    }

    function openInMain(m) {
        invoke('show_main_window').catch(() => {});
        post(Object.assign({ t: 'show' }, m));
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
        redraw = () => { const m = dashboardModules[mod]; if (m && typeof m.render === 'function') m.render(); glance(); };
    }

    // A piece: a card of Today (the HUD's), redrawn when the minute, the timer or the data change
    function mountCard(card) {
        window.renderQuadrantLayout = () => {};     // nothing else is drawn in this window
        const wrap = document.getElementById('app-content-wrapper');
        if (!wrap) return;
        wrap.innerHTML = '<div id="wg-card" class="wg-card"></div>';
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
            sig = next;
            // a card with nothing to say says so: a widget is never an empty frame
            const html = CortexToday.cardHtml(card) || `<div class="today-empty">${card === 'exam' ? 'No exam ahead.' : 'Nothing to show today.'}</div>`;
            box.innerHTML = `<div class="today-card hud-card" data-card="${esc(card)}">${html}</div>`;
            CortexToday.bindCards(box);
        };
        redraw = () => { draw(true); glance(); };
        draw(true);
        setInterval(() => draw(false), 1000);
        wrap.addEventListener('click', () => setTimeout(() => draw(true), 0));
    }

    // ------------------------------------------------------------------
    // The main window: the bridge, Settings → Desktop, quitting, the widgets after a reload
    // ------------------------------------------------------------------
    let info = null;          // src-tauri/src/widgets.rs: { screens, widgets: { key: { on, name, screen, x, y, w, h, folded, when } }, autostart, editing }
    let infoAt = 0;

    async function refresh() {
        try { info = await invoke('widgets_info'); infoAt = Date.now(); } catch (e) { info = null; }
        return info;
    }
    // On the desktop: on the screen of the Cortex window, or the one asked for
    async function put(key, screen) {
        const k = find(key);
        if (!k) return info;
        info = await invoke('widget_set', { key, on: true, name: k.name, w: k.w, h: k.h, screen: screen || 'main' });
        say(`${k.name} is on the desktop`);
        return info;
    }
    async function setOn(key, on) {
        if (on) return put(key);
        info = await invoke('widget_set', { key, on: false });
        live.delete(key);
        return info;
    }
    async function setWhen(key, when) {
        info = await invoke('widget_when', { key, when });
        return info;
    }
    async function place(key, screen, x, y) {
        info = await invoke('widget_place', { key, screen, x, y });
        return info;
    }
    async function setAutostart(on) {
        const now = await invoke('autostart_set', { on });
        if (info) info.autostart = now;
        return now;
    }
    // A piece held in Arrange: if it leaves the window it becomes a widget (src-tauri/src/widgets.rs: tear)
    function watch(key) {
        const k = find(key);
        if (!k) return;
        invoke('widget_watch', { key, name: k.name, w: k.w, h: k.h }).then((out) => { if (out) refresh(); }).catch(() => {});
    }
    const peek = () => invoke('desk_peek', {}).catch(() => {});
    async function arrangeHere() {
        const i = await refresh();
        try { info = await invoke('desk_edit', { screen: i && i.editing ? null : 'cursor' }); } catch (e) { /* no screen */ }
    }

    // Settings → Desktop (js/core/settings-page.js calls these two)
    function settingsHtml() {
        if (!info) return '<p class="cx-group-note">Looking at your screens…</p>';
        const sw = (id, on, attrs) => `<label class="cx-switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${attrs || ''}><span class="cx-switch-track" aria-hidden="true"></span></label>`;
        const row = (name, desc, control) => `
            <div class="cx-row"><div class="cx-row-text"><div class="cx-row-name">${name}</div>${desc ? `<div class="cx-row-desc">${desc}</div>` : ''}</div>
            <div class="cx-row-control">${control}</div></div>`;
        const group = (title, inner, note) => `<section class="cx-group">${title ? `<h3 class="cx-group-title">${title}</h3>` : ''}<div class="cx-group-body">${inner}</div>${note ? `<p class="cx-group-note">${note}</p>` : ''}</section>`;
        const when = (k, w) => `<select class="cx-select wg-when" data-wg-when="${k.key}" aria-label="When ${esc(k.name)} shows">${Object.entries(WHEN).map(([v, l]) => `<option value="${v}" ${(w.when || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
        const list = offered();
        const groups = GROUPS.map(g => {
            const items = list.filter(k => k.group === g);
            if (!items.length) return '';
            return group(g, items.map(k => {
                const w = info.widgets[k.key] || {};
                return row(esc(k.name), esc(k.desc), `${w.on ? when(k, w) : ''}${sw(`cx-wg-${k.key}`, w.on, `data-wg-on="${k.key}"`)}`);
            }).join(''));
        }).join('');
        const S = (info.screens || []).slice().sort((a, b) => (b.primary - a.primary) || (a.x - b.x));
        return `
            ${group('', row('Start with Windows', 'When you sign in Cortex opens hidden: your widgets and the icon next to the clock are there.', sw('cx-autostart', info.autostart)))}
            ${group('Your screens', `${mapHtml()}<div class="wg-arrange">${S.map(s => `<button type="button" class="btn btn-sm" data-wg-edit="${esc(s.id)}">${info.editing === s.id ? 'Done arranging' : `Arrange ${esc(s.name.toLowerCase().startsWith('main') ? 'the main screen' : s.name)}`}</button>`).join('')}</div>`,
                'Arrange a screen and a grid comes up on it: move and size its widgets, they snap to the grid. At other times move a widget by its capsule; let go of it over this window and it goes back into Cortex. Alt+Shift+D brings all of them in front of your windows, Alt+Shift+E arranges the screen the pointer is on.')}
            ${groups}
            <p class="cx-group-note">A widget is bare text on your desktop; point at it and the glass comes up. Click its capsule to fold it, drag the capsule to move it. In Arrange (E) every piece of a page has a button to put it on the desktop, or pull it out of the window. With a widget on, closing this window keeps Cortex next to the clock.</p>
        `;
    }

    // The screens as they are arranged in Windows, and the widgets on them, to scale
    function mapHtml() {
        const S = info.screens || [];
        if (!S.length) return '<p class="cx-group-note">No screen found.</p>';
        const minX = Math.min(...S.map(s => s.x)), minY = Math.min(...S.map(s => s.y));
        const maxX = Math.max(...S.map(s => s.x + s.w)), maxY = Math.max(...S.map(s => s.y + s.h));
        const W = maxX - minX, H = maxY - minY;
        const pc = (v, of) => `${(v / of * 100).toFixed(3)}%`;
        const screens = S.map(s => `
            <div class="wg-screen ${s.primary ? 'is-main' : ''} ${info.editing === s.id ? 'is-editing' : ''}" data-screen="${esc(s.id)}" style="left:${pc(s.x - minX, W)};top:${pc(s.y - minY, H)};width:${pc(s.w, W)};height:${pc(s.h, H)}">
                <span class="wg-screen-name">${esc(s.name)}</span>
            </div>`).join('');
        const boxes = Object.entries(info.widgets).map(([key, w]) => {
            const s = w && S.find(x => x.id === w.screen);
            if (!w || !w.on || !s) return '';
            const x = s.x + w.x * s.scale - minX, y = s.y + w.y * s.scale - minY;
            return `<button type="button" class="wg-box" data-wg-box="${esc(key)}" style="left:${pc(x, W)};top:${pc(y, H)};width:${pc(w.w * s.scale, W)};height:${pc((w.folded ? 36 : w.h) * s.scale, H)}" aria-label="${esc(w.name)}: drag it to another place">${esc(w.name)}</button>`;
        }).join('');
        return `<div class="wg-map" style="aspect-ratio:${W} / ${H};max-width:calc(260px * ${(W / H).toFixed(4)})" data-wg-map data-min-x="${minX}" data-min-y="${minY}" data-w="${W}" data-h="${H}">${screens}${boxes}</div>`;
    }

    function bindSettings(page, rerender) {
        const main = page.querySelector('.cx-main') || page;
        // the screens may have changed since last time
        if (!info || Date.now() - infoAt > 1500) {
            const before = JSON.stringify(info);
            refresh().then(() => { if (JSON.stringify(info) !== before) rerender(); });
        }
        if (!info) return;
        const fail = (e) => { say(String(e && e.message || e)); rerender(); };
        main.querySelector('#cx-autostart')?.addEventListener('change', (e) => { setAutostart(e.target.checked).then(rerender, fail); });
        main.querySelectorAll('[data-wg-on]').forEach(t => t.addEventListener('change', () => { setOn(t.dataset.wgOn, t.checked).then(rerender, fail); }));
        main.querySelectorAll('[data-wg-when]').forEach(s => s.addEventListener('change', () => { setWhen(s.dataset.wgWhen, s.value).then(rerender, fail); }));
        main.querySelectorAll('[data-wg-edit]').forEach(b => b.addEventListener('click', () => {
            invoke('desk_edit', { screen: info.editing === b.dataset.wgEdit ? null : b.dataset.wgEdit }).then((n) => { info = n; rerender(); }, fail);
        }));

        const map = main.querySelector('[data-wg-map]');
        if (!map) return;
        map.querySelectorAll('[data-wg-box]').forEach(box => box.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const key = box.dataset.wgBox;
            const r = map.getBoundingClientRect(), b = box.getBoundingClientRect();
            const grabX = e.clientX - b.left, grabY = e.clientY - b.top;
            box.setPointerCapture(e.pointerId);
            box.classList.add('is-moving');
            const move = (ev) => {
                box.style.left = `${ev.clientX - grabX - r.left}px`;
                box.style.top = `${ev.clientY - grabY - r.top}px`;
            };
            const up = (ev) => {
                box.removeEventListener('pointermove', move);
                box.removeEventListener('pointerup', up);
                box.removeEventListener('pointercancel', up);
                // from map pixels to real ones: the screen under the pointer, the widget's top left on it
                const kx = Number(map.dataset.w) / r.width, ky = Number(map.dataset.h) / r.height;
                const px = Number(map.dataset.minX) + (ev.clientX - r.left) * kx, py = Number(map.dataset.minY) + (ev.clientY - r.top) * ky;
                const S = info.screens;
                const inside = S.find(s => px >= s.x && py >= s.y && px < s.x + s.w && py < s.y + s.h);
                const s = inside || S.slice().sort((a, c) => Math.hypot(px - a.x - a.w / 2, py - a.y - a.h / 2) - Math.hypot(px - c.x - c.w / 2, py - c.y - c.h / 2))[0];
                const left = px - grabX * kx, top = py - grabY * ky;
                place(key, s.id, (left - s.x) / s.scale, (top - s.y) / s.scale).then(rerender, fail);
            };
            box.addEventListener('pointermove', move);
            box.addEventListener('pointerup', up);
            box.addEventListener('pointercancel', up);
        }));
    }

    if (!IS_WIDGET && T.event && typeof T.event.listen === 'function') {
        // Quit from the icon next to the clock: what is not written yet is written first
        T.event.listen('cortex-quit', async () => {
            try { if (window.cortexStore && cortexStore.flush) await cortexStore.flush(); } catch (e) { /* closing anyway */ }
            invoke('app_quit').catch(() => {});
        }).catch(() => {});
        // A piece pulled out of the window in Arrange is a widget now: it stays in the page too
        T.event.listen('widget-torn', (e) => {
            if (window.CortexArrange && CortexArrange.cancel) CortexArrange.cancel();
            const k = find(e.payload);
            if (k) say(`${k.name} is on the desktop`);
        }).catch(() => {});
        // A widget let go over this window: back in the app, on its page
        T.event.listen('widget-home', (e) => {
            const k = find(e.payload);
            live.delete(e.payload);
            refresh();
            if (!k) return;
            if (typeof navigateToSection === 'function') navigateToSection(k.sec, k.tab);
            say(`${k.name} is back in Cortex`);
        }).catch(() => {});
    }

    // Widgets shown only while you focus, or only when you don't: a look every two seconds
    let studying = null;
    function watchFocus() {
        const on = typeof isFocusRunning === 'function' ? Boolean(isFocusRunning()) : false;
        if (on === studying) return;
        studying = on;
        invoke('widgets_studying', { on }).catch(() => {});
    }

    window.CortexWidgets = {
        available: true,
        kinds: ALL,
        keyFor,
        has: (key) => Boolean(find(key)),
        nameOf: (key) => (find(key) ? find(key).name : key),
        changed,
        // the main window is hidden but its widgets are up: it keeps syncing for them (js/core/cloud-sync.js)
        live: () => live.size > 0,
        applying: () => applyingNow,
        // before the main window reloads for a new version: the widgets too
        reloadAll: () => post({ t: 'reload' }),
        refresh, settingsHtml, bindSettings, put, watch, peek, arrangeHere
    };

    window.addEventListener('DOMContentLoaded', () => {
        if (IS_WIDGET) { setTimeout(mountWidget, 0); return; }
        // the main window is up (again): the widgets ask for the state
        post({ t: 'main-up' });
        refresh();
        setInterval(watchFocus, 2000);
    });
})();
