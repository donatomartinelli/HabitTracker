// --- js/core/settings-page.js ---
// SETTINGS: one full page instead of the old numbered modal.
//
// Left: sections (on the phone: a list, then the section with a back button).
// Each row = name + one line of explanation on the left, the control on the right.
// Sections: General · Appearance · Today · Focus & study · HUD · Modules · Account & sync · Data · Commands · Labs · About
//
// Older code still calls openSettingsModal('tab-ai' | 'tab-system' | 'tab-workspace'): those names map to sections here.
// Some controls keep the element ids that other files update (cloud sync, Gemini keys, bridge, aliases).

(function () {
    'use strict';

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const SECTIONS = [
        { key: 'general',    label: 'General' },
        { key: 'appearance', label: 'Appearance' },
        { key: 'today',      label: 'Today' },
        { key: 'study',      label: 'Focus & study' },
        { key: 'hud',        label: 'HUD' },
        { key: 'background', label: 'Background' },
        { key: 'modules',    label: 'Modules' },
        { key: 'account',    label: 'Account & sync' },
        { key: 'iphone',     label: 'iPhone' },
        { key: 'data',       label: 'Data' },
        { key: 'commands',   label: 'Commands' },
        { key: 'labs',       label: 'Labs', lab: true },
        { key: 'about',      label: 'About' }
    ];
    const LEGACY_TABS = { 'tab-workspace': 'general', 'tab-ai': 'commands', 'tab-system': 'data' };

    let current = 'general';
    let phoneDetail = false;

    const isPhone = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const isTauri = () => Boolean(window.__TAURI__);

    // ------------------------------------------------------------------
    // Building blocks
    // ------------------------------------------------------------------
    function row(name, desc, control, opts = {}) {
        return `
            <div class="cx-row ${opts.stack ? 'is-stack' : ''}" ${opts.id ? `id="${opts.id}"` : ''}>
                <div class="cx-row-text">
                    <div class="cx-row-name">${name}</div>
                    ${desc ? `<div class="cx-row-desc">${desc}</div>` : ''}
                </div>
                <div class="cx-row-control">${control}</div>
            </div>`;
    }
    function group(title, inner, note = '') {
        return `
            <section class="cx-group">
                ${title ? `<h3 class="cx-group-title">${title}</h3>` : ''}
                <div class="cx-group-body">${inner}</div>
                ${note ? `<p class="cx-group-note">${note}</p>` : ''}
            </section>`;
    }
    function toggle(id, on, attrs = '') {
        return `<label class="cx-switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${attrs}><span class="cx-switch-track" aria-hidden="true"></span></label>`;
    }
    function seg(name, options, value) {
        return `<div class="cx-seg" role="radiogroup" data-seg="${name}">${options.map(o =>
            `<button type="button" role="radio" aria-checked="${o.value === value}" class="${o.value === value ? 'active' : ''}" data-value="${esc(o.value)}" ${o.style ? `style="${o.style}"` : ''}>${esc(o.label)}</button>`).join('')}</div>`;
    }
    function button(label, attrs, kind = '') {
        return `<button type="button" class="cx-btn ${kind}" ${attrs}>${label}</button>`;
    }
    function timeOptions(from, to, step, value) {
        const out = [];
        for (let m = from; m <= to; m += step) {
            const v = m >= 1440 ? '24:00' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
            out.push(`<option value="${v}" ${v === value ? 'selected' : ''}>${v}</option>`);
        }
        return out.join('');
    }

    // ------------------------------------------------------------------
    // Sections
    // ------------------------------------------------------------------
    function sectionGeneral() {
        const start = typeof getPref === 'function' ? getPref('startScreen') : 'last';
        const secs = (typeof visibleSections === 'function' ? visibleSections() : ['today']).map(k => ({ value: k, label: (NAV_SECTIONS[k] || {}).label || k }));
        const startSel = `<select class="cx-select" data-pref-select="startScreen">
            <option value="last" ${start === 'last' ? 'selected' : ''}>Where I left off</option>
            ${secs.map(s => `<option value="${esc(s.value)}" ${start === s.value ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
        </select>`;
        const views = (typeof workspacePresets !== 'undefined' ? workspacePresets : []);
        const viewsHtml = views.length
            ? views.map(p => `
                <div class="cx-list-row">
                    <span>${esc(p.name)}</span>
                    <span class="cx-list-actions">
                        ${button('Open', `data-view-open="${esc(p.id)}"`, 'is-quiet')}
                        ${button('Delete', `data-view-del="${esc(p.id)}"`, 'is-quiet is-danger')}
                    </span>
                </div>`).join('')
            : '<div class="cx-empty">No saved views. Arrange the panels of a page, then save them here.</div>';
        return `
            ${group('Start', row('Start screen', 'What Cortex opens when you launch it.', startSel))}
            ${group('Day hours', `
                ${row('Day starts at', 'Top of the day and week timelines.', `<select class="cx-select" data-pref-select="dayStart">${timeOptions(240, 600, 30, getPref('dayStart'))}</select>`)}
                ${row('Day ends at', 'Bottom of the timelines.', `<select class="cx-select" data-pref-select="dayEnd">${timeOptions(1200, 1440, 30, getPref('dayEnd'))}</select>`)}
            `, 'The day phases (early morning, late morning, afternoon, evening) keep their times and stretch to these limits. The same on all your devices.')}
            ${isPhone() ? '' : group('Your own pages', `
                ${row('Put panels side by side', 'Any module next to any other: drag them where you want. Press E on any page except Today, which has its own Arrange.', button('Arrange panels', 'data-act="edit-layout"'))}
                ${row('Save this arrangement', 'Keep the panels you have now as a named view.', `<span class="cx-inline"><input type="text" class="cx-input" id="cx-view-name" placeholder="View name" maxlength="40">${button('Save', 'data-act="save-view"')}</span>`)}
                <div class="cx-list">${viewsHtml}</div>`)}
            ${group('Help', row('Everything Cortex does', 'Sections and modules, what you can type, the keys and every setting. Shortcut: ?', button('Open Help', 'data-act="shortcuts"')))}
        `;
    }

    function sectionAppearance() {
        const accent = getPref('accent');
        const presetHit = (typeof ACCENT_PRESETS !== 'undefined' ? ACCENT_PRESETS : []).find(p => p.color.toLowerCase() === accent.toLowerCase());
        const swatches = `
            <div class="cx-swatches" role="radiogroup" aria-label="Accent colour">
                ${(typeof ACCENT_PRESETS !== 'undefined' ? ACCENT_PRESETS : []).map(p => `<button type="button" class="cx-swatch ${presetHit && presetHit.id === p.id ? 'active' : ''}" style="--sw:${p.color}" data-accent="${p.color}" aria-label="${esc(p.label)}" title="${esc(p.label)}"></button>`).join('')}
                <label class="cx-swatch is-custom ${presetHit ? '' : 'active'}" style="--sw:${esc(accent)}" title="Custom colour"><input type="color" value="${esc(accent)}" data-accent-custom aria-label="Custom accent colour"></label>
            </div>`;
        const fontNow = (() => { try { return localStorage.getItem('cortex_font') || 'vt323'; } catch (e) { return 'vt323'; } })();
        const fonts = seg('font', [
            { value: 'vt323', label: 'Terminal', style: "font-family:'VT323',monospace!important;font-size-adjust:.56" },
            { value: 'jetbrains', label: 'JetBrains', style: "font-family:'JetBrains Mono',monospace!important" },
            { value: 'space', label: 'Space', style: "font-family:'Space Mono',monospace!important" },
            { value: 'classic', label: 'System', style: 'font-family:var(--font-system)!important' }
        ], fontNow);
        const red = typeof isRedMode !== 'undefined' && isRedMode;
        const theme = getPref('theme');
        const themes = `
            <div class="cx-themes" role="radiogroup" aria-label="Theme">
                ${(typeof THEMES !== 'undefined' ? THEMES : []).map(t => `
                    <button type="button" class="cx-theme ${t.id === theme ? 'active' : ''}" data-theme-pick="${esc(t.id)}" role="radio" aria-checked="${t.id === theme}"
                        style="--tb:${t.bg};--tf:${t.fg};--td:${t.dim};--ta:${t.accent}">
                        <span class="cx-theme-prev ${t.glass ? 'is-glass' : ''}"><b>12:04</b><i></i><span>study 45m</span></span>
                        <span class="cx-theme-name">${esc(t.label)}</span>
                    </button>`).join('')}
            </div>`;
        const surface = getPref('surface');
        const clear = Math.round(getPref('glassClear') * 100);
        const surfaces = `
            <div class="cx-themes cx-surfaces" role="radiogroup" aria-label="What the cards are made of">
                ${(typeof SURFACES !== 'undefined' ? SURFACES : []).map(s => `
                    <button type="button" class="cx-theme ${s.id === surface ? 'active' : ''}" data-surface-pick="${esc(s.id)}" role="radio" aria-checked="${s.id === surface}">
                        <span class="cx-surface-prev is-${esc(s.id)}" aria-hidden="true"><i></i></span>
                        <span class="cx-theme-name">${esc(s.label)}</span>
                        <small>${esc(s.desc)}</small>
                    </button>`).join('')}
            </div>`;
        const glassOn = getPref('transparent') === true;
        const level = Math.round(getPref('glassLevel') * 100);
        return `
            ${group('Your devices', '<div class="cx-devices" data-devices></div>', 'Your data (tasks, notes, study, timer…) reaches every device in a second or two. How it looks — everything on this page, the background and the HUD — is set on each device on its own.')}
            ${group('Theme', row('Theme', 'All dark, all terminal. Glass is made for the transparent window.', themes, { stack: true }))}
            ${group('Cards and menus', `
                ${row('Made of', 'What cards, menus and the dock are made of, over the moving background.', surfaces, { stack: true })}
                ${surface === 'solid' ? '' : row('How clear', 'Clearer shows more of the background; towards 0% the text is easier to read.', `<span class="cx-inline"><input type="range" min="0" max="100" step="5" value="${clear}" data-clear class="cx-range" aria-label="How clear the glass is"><span class="cx-range-val" data-clear-val>${clear}%</span></span>`)}
                ${row('Corners', 'Of cards, buttons and menus.', seg('corners', [{ value: 'square', label: 'Square' }, { value: 'soft', label: 'Soft' }, { value: 'round', label: 'Round' }], getPref('corners')))}
            `)}
            ${menusGroup()}
            ${isTauri() ? group('Transparency', `
                ${row('Transparent window', 'Glass: the desktop shows through, blurred. Switch it any time with T or the Glass button.', toggle('cx-glass', glassOn))}
                ${row('Blur what is behind', 'On: Windows blurs the desktop under the glass (easier to read). Off: it shows sharp through the tint.', toggle('cx-glass-blur', getPref('glassBlur') !== false))}
                ${row('How much tint stays', 'Low = more glass, high = easier to read on a busy desktop.', `<span class="cx-inline"><input type="range" min="10" max="90" step="5" value="${level}" data-glass-level class="cx-range"><span class="cx-range-val" data-glass-val>${level}%</span></span>`)}
            `, 'Off, the window is fully opaque.') : ''}
            ${group('Colours', `
                ${row('Accent colour', 'Primary buttons, active tabs, the line that marks now, live study windows.', swatches)}
                ${row('Course and task colours', 'Quiet: a small mark next to the name. Full: coloured blocks on the timelines. None: black and white.', seg('colours', [{ value: 'quiet', label: 'Quiet' }, { value: 'full', label: 'Full' }, { value: 'mono', label: 'None' }], getPref('colours')))}
                ${row('Night red filter', 'Turns everything red to protect your eyes in the dark. Shortcut: R.', toggle('cx-red', red))}
            `)}
            ${group('Text and layout', `
                ${row('Font', 'Used across the whole app, on this device.', fonts)}
                ${isPhone() ? '' : row('Content width', 'Centred keeps lines readable on a wide screen; full width uses all of it.', seg('width', [{ value: 'centered', label: 'Centred' }, { value: 'full', label: 'Full width' }], getPref('width')))}
                ${row('Density', 'Compact fits more rows on screen.', seg('density', [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }], getPref('density')))}
            `)}
        `;
    }

    // Where the menu is and what the dock holds
    function menusGroup() {
        const phone = isPhone();
        const docked = phone || getPref('nav') === 'dock';
        const others = (typeof visibleSections === 'function' ? visibleSections() : []).filter(k => k !== 'today');
        const own = getPref('dock').filter(k => others.includes(k));
        const auto = !own.length;
        const now = typeof dockSections === 'function' ? dockSections().slots : [];
        const most = phone ? 3 : 4;
        const picks = others.map(k => {
            const on = (auto ? now : own).includes(k);
            const full = !auto && !on && own.length >= most;
            return `<button type="button" class="cx-pick ${on ? 'active' : ''}" data-dock-pick="${esc(k)}" aria-pressed="${on}" ${full ? 'disabled' : ''}>${esc((NAV_SECTIONS[k] || {}).label || k)}</button>`;
        }).join('');
        return group('Menus', `
            ${phone ? '' : row('Where the menu is', 'On the left, or a glass dock at the bottom like on the phone.', seg('nav', [{ value: 'side', label: 'Left' }, { value: 'dock', label: 'Dock' }], getPref('nav')))}
            ${docked ? row('What the dock holds', auto
                ? (phone ? 'The three sections you use most, next to Today. Tap to choose them yourself.' : 'Every section. Choose some and the others go under More.')
                : `The sections you chose (up to ${most}), next to Today. The others are under More.`,
                `<div class="cx-picks">${picks}</div>${auto ? '' : button('Follow what I use', 'data-act="dock-auto"', 'is-quiet')}`, { stack: true }) : ''}
        `);
    }

    function sectionToday() {
        const cards = getPref('todayCards');
        const defs = (typeof TODAY_CARD_DEFS !== 'undefined' ? TODAY_CARD_DEFS : []);
        const list = cards.map((c, i) => {
            const d = defs.find(x => x.key === c.key) || { label: c.key, desc: '' };
            return `
                <div class="cx-order-row ${c.on ? '' : 'is-off'}" data-card="${esc(c.key)}">
                    ${toggle(`cx-card-${c.key}`, c.on, `data-card-on="${esc(c.key)}"`)}
                    <div class="cx-row-text">
                        <div class="cx-row-name">${esc(d.label)}</div>
                        <div class="cx-row-desc">${esc(d.desc)}</div>
                    </div>
                    ${isPhone() || d.col === 'top' ? '' : `<select class="cx-select" data-card-col="${esc(c.key)}" aria-label="Column of ${esc(d.label)}"><option value="main" ${c.col === 'main' ? 'selected' : ''}>Wide column</option><option value="side" ${c.col === 'side' ? 'selected' : ''}>Side column</option></select>`}
                    <div class="cx-order-move">
                        <button type="button" data-card-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(d.label)} up">↑</button>
                        <button type="button" data-card-move="1" ${i === cards.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(d.label)} down">↓</button>
                    </div>
                </div>`;
        }).join('');
        return `
            ${group('Top of Today', `
                ${row('Big clock', 'The time, large, above what to do now.', toggle('cx-today-clock', getPref('todayClock'), 'data-pref-toggle="todayClock"'))}
                ${row('The day as a strip', 'One line from morning to evening: what is planned, what is free, where you are.', toggle('cx-today-strip', getPref('todayStrip'), 'data-pref-toggle="todayStrip"'))}
            `, 'On this device.')}
            ${group('Cards on Today', `<div class="cx-order">${list}</div>`, 'Order and columns, the same on every device; the phone has one column. You can also move them on the page itself: Arrange this page, at the bottom of Today (or press E).')}
            <div class="cx-actions">${button('Arrange on the page', 'data-act="arrange-today"', 'is-quiet')} ${button('Reset to default', 'data-act="reset-cards"', 'is-quiet')}</div>
        `;
    }

    function sectionStudy() {
        const S = window.CortexStudy;
        const L = S && S.learnedSummary ? S.learnedSummary() : null;
        const places = (typeof referenceLayers !== 'undefined' ? referenceLayers : []);
        const learned = [];
        if (L && L.favourite) learned.push(`You pick ${esc(L.favourite.label)} most often (${L.favourite.count} of ${L.picks}).`);
        if (L && L.pace) learned.push(`You stay on a session about ${L.pace.len} min (last ${L.pace.n} sessions).`);
        const anything = L && (L.picks || L.splits);
        const V = window.CortexFocusView;
        return `
            ${V ? group('Focus mode', `
                <div class="cx-fx-list" role="radiogroup" aria-label="What moves while you focus">${V.ANIMS.map(a => `<button type="button" role="radio" aria-checked="${a.id === V.anim()}" class="cx-fx-demo ${a.id === V.anim() ? 'active' : ''}" data-focus-anim="${a.id}">${V.animHtml(a.id)}<strong>${esc(a.label)}</strong><small>${esc(a.desc)}</small></button>`).join('')}</div>
                ${row('Show the time in full screen', 'Off: only the animation. A tap (or Enter) shows the time left for 3 seconds.', toggle('cx-focus-time', getPref('focusShowTime'), 'data-focus-pref="focusShowTime"'))}
                ${row('Show the time on Today', 'Off: the card has a small version of the animation, and neither the strip under the header nor the bars of your tasks move while you study. A tap on the animation shows the time for 3 seconds.', toggle('cx-focus-time-home', getPref('focusShowTimeHome'), 'data-focus-pref="focusShowTimeHome"'))}
                ${row('Moving background in full screen', 'The vector field or the lattice (Settings → Background) behind the animation, also when it is off in the rest of the app.', toggle('cx-focus-bd', getPref('focusBackdrop') !== false, 'data-focus-pref="focusBackdrop"'))}
            `, 'No sounds: when a session or a break ends, a ring of light crosses the screen.') : ''}
            ${group('Study windows', `
                ${row('How sessions are planned', 'Press “Study window” and drag on the timeline: the window starts empty. Tick what to study there and give each task its time (15 minutes at a time); if your tasks need more than fits, you choose how much of each goes in. Breaks come on top: 30, 45 or 60-minute sessions with breaks of 5, 10 or 15 minutes, 20 about every two hours.', '')}
                ${row('What Cortex has learned', learned.length ? learned.join(' ') : 'Nothing yet: it learns from the session lengths you pick and how long your focus sessions really last.', anything ? button('Forget', 'data-act="forget-study"', 'is-quiet') : '')}
            `, 'Each task is Theory (studio), Practice (esercizi) or Review (Anki); each kind has its own light colour on every exam.')}
            ${group('Places and schedules', `
                ${row('Places', places.length ? esc(places.map(p => p.title).join(' · ')) : 'Libraries, home, the train: places with opening hours or timetables (ghost layers).', button('Manage places', 'data-act="places"'))}
                ${row('Tasks and routines', 'Subjects, habits, routines and medicines.', button('Open', 'data-act="tasks"'))}
            `)}
            ${group('Reminders', `
                ${row('Reminders', 'A study window starts in 5 minutes (and when it starts), a session is done, a break is over. Inside Cortex always; as a notification when you are in another window.', toggle('cx-notify', getPref('notify') !== false))}
                ${notifyRow()}
            `, 'Set on each device. They come while Cortex is open (on the phone: open or in the background for a short while).')}
        `;
    }

    // Browser notifications need a yes from you; the desktop app has Windows' own
    function notifyRow() {
        const R = window.CortexReminders;
        if (!R) return '';
        const st = R.state();
        if (isTauri()) return row('Windows notifications', 'They appear in the corner and in the notification centre.', button('Send a test', 'data-act="notify-test"', 'is-quiet'));
        if (st === 'unsupported') return row('Notifications', 'This browser cannot show them: reminders stay inside Cortex.', '');
        if (st === 'denied') return row('Notifications', 'Blocked for this site in the browser settings: allow them there, then come back.', '');
        if (st === 'granted') return row('Notifications', 'Allowed on this device.', button('Send a test', 'data-act="notify-test"', 'is-quiet'));
        return row('Notifications', 'Let the browser show reminders when Cortex is in the background.', button('Allow', 'data-act="notify-allow"', 'is-primary'));
    }

    function sectionHud() {
        const cards = getPref('hudCards');
        const defs = (typeof HUD_CARD_DEFS !== 'undefined' ? HUD_CARD_DEFS : []);
        const compact = getPref('hudCompact') === true;
        const list = cards.map((c, i) => {
            const d = defs.find(x => x.key === c.key) || { label: c.key, desc: '' };
            return `
                <div class="cx-order-row ${c.on && !compact ? '' : 'is-off'}" data-hud-card="${esc(c.key)}">
                    ${toggle(`cx-hud-${c.key}`, c.on, `data-hud-on="${esc(c.key)}"`)}
                    <div class="cx-row-text">
                        <div class="cx-row-name">${esc(d.label)}</div>
                        <div class="cx-row-desc">${esc(d.desc)}</div>
                    </div>
                    <div class="cx-order-move">
                        <button type="button" data-hud-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(d.label)} up">↑</button>
                        <button type="button" data-hud-move="1" ${i === cards.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(d.label)} down">↓</button>
                    </div>
                </div>`;
        }).join('');
        return `
            ${group('HUD', `
                ${row('What it is', 'A small window that stays on top of the others (press H in the desktop app). On top: search and commands, like the command bar. Below: the cards you choose here.', '')}
                ${row('Compact', 'Only the timer (or what comes next) and the search box: the smallest window.', toggle('cx-hud-compact', compact))}
            `)}
            ${isTauri() && window.CortexDesktop ? group('Shortcuts from any app', CortexDesktop.shortcuts().map(s =>
                row(`<kbd class="cx-kbd">${esc(s.keys)}</kbd>`, esc(s.label) + (s.status === 'taken' ? ' <span class="study-warn">Another program already uses it.</span>' : ''), '')).join(''),
                'They work even when Cortex is minimised or behind other windows.') : ''}
            ${group('Cards in the HUD', `<div class="cx-order">${list}</div>`, compact ? 'Compact is on: only the timer shows. Switch it off to use these cards.' : 'The same cards as Today, in this order. The window fits them: one column, or two when they would not fit.')}
            <div class="cx-actions">${button('Reset to default', 'data-act="reset-hud"', 'is-quiet')}</div>
        `;
    }

    // The moving background: on/off, then its settings (js/modules/backdrop.js)
    function sectionBackground() {
        const B = window.CortexBackdrop;
        if (!B) return '';
        const c = B.get();
        const fmt = (it, v) => it.pct ? `${Math.round(v * 100)}%` : (it.step < 1 ? (+v).toFixed(it.step < 0.01 ? 3 : 2) : String(v)) + (it.unit || '');
        const control = (it) => {
            const v = c[it.k];
            if (it.t === 'select') return `<select class="cx-select" data-bd="${it.k}">${it.o.map(o => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(B.label ? B.label(o) : o)}</option>`).join('')}</select>`;
            if (it.t === 'check') return toggle(`cx-bd-${it.k}`, v, `data-bd="${it.k}"`);
            if (it.t === 'color') return `<input type="color" class="cx-color" value="${esc(v)}" data-bd="${it.k}">`;
            if (it.t === 'text') return `<input type="text" class="cx-input is-wide" value="${esc(v)}" data-bd="${it.k}" spellcheck="false">`;
            return `<span class="cx-inline"><input type="range" class="cx-range" min="${it.min}" max="${it.max}" step="${it.step}" value="${esc(v)}" data-bd="${it.k}"><span class="cx-range-val" data-bd-val="${it.k}">${esc(fmt(it, v))}</span></span>`;
        };
        const groups = [];
        let cur = null;
        B.SCHEMA.forEach(it => {
            if (it.sec) { cur = { title: it.sec, rows: [] }; groups.push(cur); return; }
            if (it.show && !it.show(c)) return;
            let desc = it.d || '';
            if ((it.k === 'field' || it.k === 'latFn') && B.equation(c[it.k])) desc = `<code>${esc(B.equation(c[it.k]))}</code>`;
            if ((it.k === 'fy' || it.k === 'latF') && B.error()) desc = `<span class="study-warn">${esc(B.error())}</span>`;
            cur.rows.push(row(esc(it.l), desc, control(it), { stack: it.t === 'text' }));
        });
        return `
            ${group('Background', row('Moving background', 'A vector field, or a function moving on a lattice, behind the whole app. Your cards turn into veils so it shows through. It stops when the window is hidden.', toggle('cx-bd-on', c.on, 'data-bd="on"')), c.on ? 'Set on this device only.' : 'Off: nothing runs. Set on this device only.')}
            ${c.on ? groups.filter(g => g.rows.length).map(g => group(esc(g.title), g.rows.join(''))).join('') : ''}
            ${c.on ? `<div class="cx-actions">${button('Reset the background', 'data-act="reset-backdrop"', 'is-quiet')}</div>` : ''}
        `;
    }

    // What you use: counted on this device only (js/core/usage.js)
    function usageGroup() {
        if (!window.CortexUsage) return '';
        const sum = CortexUsage.summary();
        const mods = [{ key: 'today', label: 'Today' }, { key: 'tasks', label: 'Tasks' }, { key: 'review', label: 'Weekly review' }].concat(OPTIONAL_MODULES)
            .filter(m => isModuleEnabled(m.key)).map(m => ({ label: m.label, opens: (sum[m.key] || {}).opens || 0, minutes: (sum[m.key] || {}).minutes || 0 }))
            .sort((a, b) => b.opens - a.opens || b.minutes - a.minutes);
        const top = Math.max(1, ...mods.map(m => m.opens));
        const time = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m}m`);
        const bars = mods.some(m => m.opens) ? `<div class="cx-usage" role="list">${mods.map(m => `
            <div class="cx-usage-row ${m.opens ? '' : 'is-zero'}" role="listitem">
                <span class="cx-usage-name">${esc(m.label)}</span>
                <span class="cx-usage-bar" aria-hidden="true"><i style="width:${m.opens / top * 100}%"></i></span>
                <span class="cx-usage-n">${m.opens ? `${m.opens}× · ${time(m.minutes)}` : 'not opened'}</span>
            </div>`).join('')}</div>` : '<div class="cx-empty">Nothing counted yet. It starts now, as you use Cortex.</div>';
        return group('What you use', `
            ${row('Adapt to what I use', 'The menu shows what you usually open at this time of day, sections you have not opened for three weeks fold under Less used, and the dock on the phone keeps the ones you use most. The order of the sections never changes.', toggle('cx-adapt', getPref('adapt')))}
            ${bars}
            ${row('Start counting again', 'Forgets these numbers and puts everything back.', button('Forget', 'data-act="forget-usage"', 'is-quiet'))}
        `, 'The last four weeks on this device. The numbers never leave it.');
    }

    function sectionModules() {
        if (typeof OPTIONAL_MODULES === 'undefined') return '';
        const bySection = {};
        OPTIONAL_MODULES.forEach(m => { (bySection[m.section] = bySection[m.section] || []).push(m); });
        return usageGroup() + Object.entries(bySection).map(([sec, mods]) => group(esc((NAV_SECTIONS[sec] || {}).label || sec),
            mods.map(m => row(esc(m.label), esc(m.desc), toggle(`cx-mod-${m.key}`, isModuleEnabled(m.key), `data-mod="${m.key}"`))).join('')
        )).join('') + `<p class="cx-group-note">Today is always on. Switching a module off hides it everywhere; your data stays and comes back when you switch it on.</p>`;
    }

    function sectionAccount() {
        const A = window.CortexAccount;
        const signed = A && A.isSignedIn();
        const status = typeof cloudSyncStatus !== 'undefined' ? cloudSyncStatus : 'idle';
        const last = typeof lastSyncOkMs !== 'undefined' && lastSyncOkMs && typeof formatAgo === 'function' ? formatAgo(lastSyncOkMs) : 'not yet';
        const gistOn = typeof cloudGithubToken !== 'undefined' && cloudGithubToken;
        return `
            ${group('Account', signed
                ? `${row('Signed in', esc(A.userEmail()), button('Manage account', 'data-act="account"'))}
                   ${row('Sync', `Status: ${esc(status)} · last sync ${esc(last)}`, button('Sync now', 'data-act="sync"'))}
                   ${row('Saved conflicts', 'When two devices changed the same thing, the newest wins and the other is kept here.', button('Show', 'data-act="conflicts"'))}`
                : row('Not signed in', 'Sign in with your email to keep Cortex in sync on your laptop, phone and desktop app. No password.', button('Sign in', 'data-act="account"', 'is-primary')))}
            ${signed ? group('Your devices', '<div class="cx-devices" data-devices></div>', 'Data syncs on all of them; how each one looks is its own (Appearance).') : ''}
            ${group('Calendars', row('Apple Calendar and others', esc(window.CortexApple && CortexApple.state().on
                ? `Apple Calendar: on${CortexApple.state().lastSync ? '' : ' (first sync pending)'}${CortexApple.state().lastError ? ' · ' + CortexApple.state().lastError : ''}`
                : 'Everything timed in Cortex on your iPhone and Watch with its alerts, and changes made there back in Cortex. Google and Outlook by address.'), button('Open', 'data-act="calendars"')))}
            <details class="cx-details" ${gistOn ? 'open' : ''}>
                <summary>Advanced: sync through a private GitHub Gist</summary>
                <div class="cx-group-body">
                    ${row('Status', '', '<span class="cx-status" id="cloud-sync-settings-status">Not set up</span>')}
                    ${row('GitHub token', 'A token with the “gist” scope.', `<span class="cx-inline"><input type="password" id="cloud-gist-token-inp" class="cx-input" placeholder="ghp_…" onchange="saveCloudSyncCredentialsFromUI()" autocomplete="off">${button('Show', `onclick="const i=document.getElementById('cloud-gist-token-inp'); i.type=i.type==='password'?'text':'password';"`, 'is-quiet')}</span>`, { stack: true })}
                    ${row('Gist id', 'Paste an existing one or create a new private Gist.', `<span class="cx-inline"><input type="text" id="cloud-gist-id-inp" class="cx-input" placeholder="Gist id" onchange="saveCloudSyncCredentialsFromUI()">${button('Create new', 'onclick="createNewSecretGistForCortex()"', 'is-quiet')}</span>`, { stack: true })}
                    ${row('Link a phone', 'Copies a one-time setup link. It contains your token: do not share it.', `<span class="cx-inline">${button('Sync now', 'onclick="syncNow(true)"', 'is-quiet')}${button('Copy link', 'onclick="copyMagicMobileSetupUrl()"', 'is-quiet')}<button type="button" class="cx-btn is-quiet" id="cloud-sync-conflicts-btn" onclick="closeSettingsPage(); showSyncConflictsModal()">Conflicts</button></span>`)}
                </div>
            </details>
        `;
    }

    // Alarm, Reminders and Notes through Apple Shortcuts (js/core/iphone-bridge.js)
    function sectionIPhone() {
        return window.CortexIPhone ? CortexIPhone.sectionHtml({ row, group, button }) : group('iPhone', row('Not available', 'Reload Cortex.', ''));
    }

    function sectionData() {
        return `
            ${group('Backup', `
                ${row('Export everything', 'One JSON file with all your data. Keep it somewhere safe.', button('Export', 'onclick="exportData()"'))}
                ${row('Restore from a backup', 'Replaces the data on this device with the file. The app reloads.', `<label class="cx-btn">Choose file<input type="file" accept=".json" hidden onchange="importData(event)"></label>`)}
            `)}
            ${typeof exportNotesMarkdown === 'function' || typeof window.exportNotesMarkdown === 'function' ? group('Notes', row('Export notes as Markdown', 'A .zip with one folder per notebook, ready for Obsidian or Notion.', button('Export', 'data-act="notes-md"'))) : ''}
            ${group('This device', row('Storage', 'Your data lives on this device (IndexedDB) and, if you sign in, in your account.', '<span class="cx-status" data-storage>—</span>'))}
        `;
    }

    function sectionCommands() {
        return `
            ${group('Your commands', '<div id="settings-aliases-container" class="cx-aliases"></div>', 'One word that runs several commands, separated by “;”. Type the word in the command bar.')}
            ${group('', row('All commands', 'Sentences and exact commands, with examples, in Help.', button('Open Help', 'data-act="help-commands"')))}
            ${group('AI', row('Gemini API key', 'Optional. For sentences the command bar does not understand by itself, and for the summary and the actions of a note. <span id="gemini-key-status" class="cx-status"></span>', `<span class="cx-inline"><input type="password" id="gemini-api-key-input" class="cx-input" placeholder="AIza…" oninput="handleGeminiKeyInput(this.value)" autocomplete="off">${button('Show', `onclick="const i=document.getElementById('gemini-api-key-input'); i.type=i.type==='password'?'text':'password';"`, 'is-quiet')}</span>`, { stack: true }))}
        `;
    }

    function sectionLabs() {
        const L = typeof LAB_MODULES !== 'undefined' ? LAB_MODULES : [];
        const bridge = typeof isLabEnabled === 'function' && isLabEnabled('lab_bridge');
        return `
            ${group('Experiments', L.map(m => row(esc(m.label), esc(m.desc), toggle(`cx-mod-${m.key}`, isLabEnabled(m.key), `data-mod="${m.key}"`))).join(''), 'Personal integrations. Off unless you use them.')}
            ${bridge ? group('Calendar and bank email bridge', `
                ${row('Status', '', '<span class="cx-status" id="bridge-settings-status">Not set up</span>')}
                ${row('Apps Script web app URL', '', '<input type="text" id="bridge-webapp-url-inp" class="cx-input is-wide" placeholder="https://script.google.com/…" onchange="saveExternalBridgeConfigFromUI()">', { stack: true })}
                ${row('Apple iCloud calendar', 'Optional webcal:// link.', '<input type="text" id="bridge-icloud-ics-inp" class="cx-input is-wide" placeholder="webcal://…" onchange="saveExternalBridgeConfigFromUI()">', { stack: true })}
                ${row('Gmail search for bank emails', '', '<input type="text" id="bridge-bank-query-inp" class="cx-input is-wide" placeholder="from:bank subject:payment" onchange="saveExternalBridgeConfigFromUI()">', { stack: true })}
                ${row('Run now', '', `<span class="cx-inline">${button('Sync calendars', 'onclick="syncExternalCalendarsNow(true)"', 'is-quiet')}${button('Scan bank emails', 'onclick="scanBankEmailsNow(true)"', 'is-quiet')}</span>`)}
            `) : ''}
        `;
    }

    // The Windows app keeps up with the site by itself (js/core/updates.js)
    function updateRow() {
        const u = isTauri() && window.CortexUpdates ? CortexUpdates.state() : null;
        if (!u || !u.info) return '';
        const when = new Date(u.info.builtAt * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const say = u.ready ? 'A newer one is ready.' : u.checking ? 'Looking for a newer one…' : u.error === 'offline' ? 'Offline: it looks again later.'
            : u.error ? 'The site did not answer: it looks again later.' : u.last ? 'Up to date.' : '';
        return row('Version', `${when} · program ${esc(u.info.program)}. ${say}`,
            u.ready ? button('Reload', 'data-act="update-reload"') : button('Check now', `data-act="update-check" ${u.checking ? 'disabled' : ''}`, 'is-quiet'))
            + (u.program ? row('New program', `Version ${esc(u.program.version)}: an installer, your data stays.`, `<a class="cx-btn" href="${esc(u.program.url)}" target="_blank" rel="noopener">Download</a>`) : '');
    }
    document.addEventListener('cortex:update', () => { if (current === 'about' && document.getElementById('cx-settings')) render(); });

    function sectionAbout() {
        return `
            ${group('Cortex', `
                ${updateRow()}
                ${row('Feedback', 'Something broken or missing? Tell me.', button('Send feedback', 'data-act="feedback"'))}
                ${row('Privacy', 'What is stored and where.', '<a class="cx-btn is-quiet" href="https://donatomartinelli.github.io/cortex/privacy/" target="_blank" rel="noopener">Read</a>')}
            `)}
        `;
    }

    const RENDER = {
        general: sectionGeneral, appearance: sectionAppearance, today: sectionToday, study: sectionStudy, hud: sectionHud, background: sectionBackground,
        modules: sectionModules, account: sectionAccount, iphone: sectionIPhone, data: sectionData, commands: sectionCommands,
        labs: sectionLabs, about: sectionAbout
    };

    // ------------------------------------------------------------------
    // Page
    // ------------------------------------------------------------------
    function open(tab) {
        if (typeof closeModals === 'function') closeModals();
        if (typeof closeMoreSheet === 'function') closeMoreSheet();
        current = LEGACY_TABS[tab] || (RENDER[tab] ? tab : current || 'general');
        phoneDetail = Boolean(tab);
        let page = document.getElementById('cx-settings');
        if (!page) {
            page = document.createElement('div');
            page.id = 'cx-settings';
            page.className = 'cx-settings-overlay';
            page.setAttribute('role', 'dialog');
            page.setAttribute('aria-modal', 'true');
            page.setAttribute('aria-label', 'Settings');
            (document.getElementById('modals-root') || document.body).appendChild(page);
            bindPage(page);
            page.classList.add('cx-opening');
            setTimeout(() => page.classList.remove('cx-opening'), 300);
        }
        render();
        page.querySelector('.cx-nav-item.active, .cx-close')?.focus();
    }
    function close() {
        const page = document.getElementById('cx-settings');
        if (page && window.CortexMotion) CortexMotion.leave(page, () => page.remove());
        else if (page) page.remove();
        if (typeof renderTodayModule === 'function') renderTodayModule();
    }

    function render() {
        const page = document.getElementById('cx-settings');
        if (!page) return;
        const labsOn = typeof isLabEnabled === 'function' && isLabEnabled('lab_bridge');
        const nav = SECTIONS.map(s => `<button type="button" class="cx-nav-item ${s.key === current ? 'active' : ''}" data-sec="${s.key}" ${s.key === current ? 'aria-current="page"' : ''}>${esc(s.label)}${s.lab && !labsOn ? '<span class="cx-nav-hint">off</span>' : ''}<span class="cx-nav-chev" aria-hidden="true">›</span></button>`).join('');
        const scroller = page.querySelector('.cx-main');
        const keepScroll = scroller && page.dataset.current === current ? scroller.scrollTop : 0;
        // another section: its content fades in (a toggle in the same section redraws still)
        if (page.dataset.current && page.dataset.current !== current) {
            page.classList.add('cx-switching');
            clearTimeout(page._switchT);
            page._switchT = setTimeout(() => page.classList.remove('cx-switching'), 220);
        }
        page.dataset.current = current;
        // Background: the page steps aside so you see the field while you change it
        page.classList.toggle('is-peek', current === 'background');
        page.classList.toggle('is-detail', phoneDetail);
        const title = (SECTIONS.find(s => s.key === current) || {}).label || 'Settings';
        const refocus = focusKey(page);
        page.innerHTML = `
            <div class="cx-settings">
                <header class="cx-head">
                    <button type="button" class="cx-back" data-back aria-label="Back to settings">‹</button>
                    <h2 class="cx-title"><span class="cx-title-root">Settings</span><span class="cx-title-sec">${esc(title)}</span></h2>
                    <button type="button" class="cx-close" data-close aria-label="Close settings">×</button>
                </header>
                <div class="cx-body">
                    <nav class="cx-nav" aria-label="Settings sections">${nav}</nav>
                    <main class="cx-main">
                        <h2 class="cx-main-title">${esc(title)}</h2>
                        ${RENDER[current]()}
                    </main>
                </div>
            </div>`;
        if (keepScroll) page.querySelector('.cx-main').scrollTop = keepScroll;
        // the control you just used keeps the keyboard focus (the page is redrawn after every change)
        if (refocus) { try { page.querySelector(refocus)?.focus({ preventScroll: true }); } catch (e) { /* selector gone */ } }
        afterRender(page);
    }

    // A selector that finds the focused control again after the page is redrawn
    function focusKey(page) {
        const f = document.activeElement;
        if (!f || f === page || !page.contains(f)) return '';
        if (f.id) return '#' + CSS.escape(f.id);
        const attrs = ['data-sec', 'data-value', 'data-focus-anim', 'data-pref-select', 'data-bd', 'data-theme-pick', 'data-accent', 'data-hud-on', 'data-card-on',
            'data-mod', 'data-act', 'data-glass-level', 'data-surface-pick', 'data-dock-pick', 'data-card-col', 'data-card-move', 'data-hud-move', 'data-dev-rename'];
        const own = attrs.filter(a => f.hasAttribute(a)).map(a => `[${a}="${CSS.escape(f.getAttribute(a))}"]`).join('');
        if (!own) return '';
        const seg = f.closest('[data-seg]');
        const row = f.closest('[data-card], [data-hud-card]');
        const scope = seg ? `[data-seg="${CSS.escape(seg.dataset.seg)}"] ` : row ? `[${row.hasAttribute('data-card') ? 'data-card' : 'data-hud-card'}="${CSS.escape(row.dataset.card || row.dataset.hudCard)}"] ` : '';
        return scope + f.tagName.toLowerCase() + own;
    }

    // Fill in the controls owned by other files
    function afterRender(page) {
        if (window.CortexFocusView) CortexFocusView.mount(page);
        try {
            if (current === 'commands') {
                if (typeof renderCustomAliasesSettingsUI === 'function') renderCustomAliasesSettingsUI();
                if (typeof updateGeminiKeyStatusUI === 'function') updateGeminiKeyStatusUI();
            }
            if (current === 'account' && typeof updateCloudSyncSettingsUI === 'function') updateCloudSyncSettingsUI();
            const devBox = page.querySelector('[data-devices]');
            if (devBox && window.CortexDevices) CortexDevices.fill(devBox);
            if (current === 'labs' && typeof updateExternalBridgeSettingsUI === 'function') updateExternalBridgeSettingsUI();
            if (current === 'data' && navigator.storage && navigator.storage.estimate) {
                navigator.storage.estimate().then(e => {
                    const el = page.querySelector('[data-storage]');
                    if (el && e && e.usage !== undefined) el.textContent = `${(e.usage / 1048576).toFixed(1)} MB used`;
                }).catch(() => {});
            }
        } catch (e) { console.error('[settings]', e); }
    }

    function bindPage(page) {
        page.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.stopPropagation(); if (isPhone() && phoneDetail) { phoneDetail = false; render(); } else close(); }
        });
        page.addEventListener('click', (e) => {
            const t = e.target;
            if (t === page || t.closest('[data-close]')) { close(); return; }
            if (t.closest('[data-back]')) { phoneDetail = false; render(); return; }
            const navBtn = t.closest('.cx-nav-item[data-sec]');
            if (navBtn) { current = navBtn.dataset.sec; phoneDetail = true; render(); page.querySelector('.cx-main').scrollTop = 0; return; }

            const fx = t.closest('[data-focus-anim]');
            if (fx) { setPref('focusAnim', fx.dataset.focusAnim); if (window.CortexFocusView) CortexFocusView.sync(); render(); return; }
            const segBtn = t.closest('[data-seg] [data-value]');
            if (segBtn) {
                const name = segBtn.closest('[data-seg]').dataset.seg;
                const v = segBtn.dataset.value;
                if (name === 'font') { if (typeof applyFontChoice === 'function') applyFontChoice(v); }
                else setPref(name, v);
                render();
                return;
            }
            const th = t.closest('[data-theme-pick]');
            if (th) { if (typeof setTheme === 'function') setTheme(th.dataset.themePick); render(); return; }
            const sf = t.closest('[data-surface-pick]');
            if (sf) { setPref('surface', sf.dataset.surfacePick, { rerender: false }); render(); return; }
            const dk = t.closest('[data-dock-pick]');
            if (dk) {
                const k = dk.dataset.dockPick;
                const had = getPref('dock').length ? getPref('dock') : (isPhone() && typeof dockSections === 'function' ? dockSections().slots : []);
                // kept in the order of the sections, whatever the order you tap them in
                const next = had.includes(k) ? had.filter(x => x !== k) : had.concat(k).slice(-(isPhone() ? 3 : 4));
                setPref('dock', visibleSections().filter(x => next.includes(x)), { rerender: false });
                if (typeof renderNavChrome === 'function') renderNavChrome();
                render();
                return;
            }
            const sw = t.closest('[data-accent]');
            if (sw) { setPref('accent', sw.dataset.accent); render(); return; }

            const mv = t.closest('[data-card-move]');
            if (mv) {
                const key = mv.closest('[data-card]').dataset.card;
                const cards = getPref('todayCards').map(c => Object.assign({}, c));
                const i = cards.findIndex(c => c.key === key), j = i + parseInt(mv.dataset.cardMove, 10);
                if (j >= 0 && j < cards.length) { [cards[i], cards[j]] = [cards[j], cards[i]]; setPref('todayCards', cards); render(); }
                return;
            }
            const hm = t.closest('[data-hud-move]');
            if (hm) {
                const key = hm.closest('[data-hud-card]').dataset.hudCard;
                const cards = getPref('hudCards').map(c => Object.assign({}, c));
                const i = cards.findIndex(c => c.key === key), j = i + parseInt(hm.dataset.hudMove, 10);
                if (j >= 0 && j < cards.length) { [cards[i], cards[j]] = [cards[j], cards[i]]; setPref('hudCards', cards); render(); }
                return;
            }
            const vo = t.closest('[data-view-open]');
            if (vo) { close(); if (typeof applyWorkspacePreset === 'function') applyWorkspacePreset(vo.dataset.viewOpen); return; }
            const vd = t.closest('[data-view-del]');
            if (vd) { if (typeof deleteWorkspacePreset === 'function') deleteWorkspacePreset(vd.dataset.viewDel); render(); return; }

            const act = t.closest('[data-act]');
            if (!act) return;
            const a = act.dataset.act;
            if (a === 'edit-layout') { close(); if (typeof toggleLayoutEditMode === 'function') toggleLayoutEditMode(true); }
            else if (a === 'save-view') {
                const inp = page.querySelector('#cx-view-name');
                if (inp && inp.value.trim() && typeof saveCurrentWorkspacePreset === 'function') { saveCurrentWorkspacePreset('cx-view-name'); render(); }
                else inp?.focus();
            }
            else if (a === 'shortcuts' || a === 'help-commands') { close(); if (typeof openShortcutsHelp === 'function') openShortcutsHelp(a === 'help-commands' ? 'commands' : null); }
            else if (a === 'arrange-today') { close(); navigateToSection('today', 'today'); if (window.CortexToday) CortexToday.arrange(true); }
            else if (a === 'dock-auto') { setPref('dock', [], { rerender: false }); if (typeof renderNavChrome === 'function') renderNavChrome(); render(); }
            else if (a === 'reset-cards') { setPref('todayCards', TODAY_CARD_DEFS.map(c => ({ key: c.key, on: true }))); render(); }
            else if (a === 'reset-backdrop') { setPref('backdrop', Object.assign({}, CortexBackdrop.DEFAULTS, { on: true }), { rerender: false }); CortexBackdrop.apply(); render(); }
            else if (a === 'reset-hud') { setPref('hudCards', HUD_CARD_DEFS.map(c => ({ key: c.key, on: c.def }))); setPref('hudCompact', false); render(); }
            else if (a === 'update-check') CortexUpdates.check();
            else if (a === 'update-reload') CortexUpdates.reload();
            else if (a === 'forget-usage') { if (window.CortexUsage) CortexUsage.reset(); render(); }
            else if (a === 'forget-study') { if (window.CortexStudy) CortexStudy.forgetLearned(); render(); }
            else if (a === 'places') { close(); if (typeof openTasksSettingsModal === 'function') openTasksSettingsModal('tcfg-ghosts'); }
            else if (a === 'tasks') { close(); if (typeof openTasksSettingsModal === 'function') openTasksSettingsModal(); }
            else if (a === 'account') { close(); if (typeof openAccountPanel === 'function') openAccountPanel(); }
            else if (a === 'sync') { if (typeof triggerManualCloudSync === 'function') triggerManualCloudSync(); setTimeout(render, 1500); }
            else if (a === 'conflicts') { close(); if (typeof showSyncConflictsModal === 'function') showSyncConflictsModal(); }
            else if (a === 'calendars') { close(); if (typeof openCalendarConnect === 'function') openCalendarConnect(); }
            else if (a === 'notes-md') { (window.exportNotesMarkdown || (typeof exportNotesMarkdown === 'function' ? exportNotesMarkdown : null))?.(); }
            else if (a === 'feedback') { close(); if (typeof openFeedback === 'function') openFeedback(); }
            else if (a === 'notify-allow') { if (window.CortexReminders) CortexReminders.allow().then(render); }
            else if (a === 'notify-test') { if (window.CortexReminders) CortexReminders.test(); }
            else if (a.startsWith('iphone-') && window.CortexIPhone) { CortexIPhone.act(a, act, page, render); }
        });
        page.addEventListener('change', (e) => {
            const t = e.target;
            if (t.matches('[data-pref-select]')) { setPref(t.dataset.prefSelect, t.value); render(); return; }
            if (t.matches('[data-pref-num]')) { setPref(t.dataset.prefNum, Math.max(0, parseInt(t.value, 10) || 0)); return; }
            if (t.matches('[data-accent-custom]')) { setPref('accent', t.value); render(); return; }
            if (t.id === 'cx-red') { if (typeof toggleRedMode === 'function') toggleRedMode(t.checked); return; }
            if (t.matches('[data-focus-pref]')) { setPref(t.dataset.focusPref, t.checked); if (window.CortexFocusView) CortexFocusView.sync(); return; }
            if (t.matches('[data-pref-toggle]')) { setPref(t.dataset.prefToggle, t.checked); return; }
            if (t.matches('[data-card-col]')) {
                setPref('todayCards', getPref('todayCards').map(c => c.key === t.dataset.cardCol ? Object.assign({}, c, { col: t.value }) : c));
                render(); return;
            }
            if (t.matches('[data-clear]')) { setPref('glassClear', parseInt(t.value, 10) / 100, { rerender: false }); return; }
            if (t.id === 'cx-adapt') { setPref('adapt', t.checked, { rerender: false }); if (typeof renderNavChrome === 'function') renderNavChrome(); return; }
            if (t.id === 'cx-notify') { setPref('notify', t.checked, { rerender: false }); return; }
            if (t.id === 'cx-glass') { if (typeof toggleTransparent === 'function') toggleTransparent(t.checked); return; }
            if (t.id === 'cx-glass-blur') { setPref('glassBlur', t.checked, { rerender: false }); return; }
            if (t.matches('input[type="range"][data-bd]') && window.CortexBackdrop) {
                // live while dragging; saved on release (change)
                CortexBackdrop.set(t.dataset.bd, parseFloat(t.value), { save: false });
                const it = CortexBackdrop.SCHEMA.find(x => x.k === t.dataset.bd);
                const out = page.querySelector(`[data-bd-val="${t.dataset.bd}"]`);
                if (out && it) out.textContent = it.pct ? `${Math.round(t.value * 100)}%` : (it.step < 1 ? (+t.value).toFixed(it.step < 0.01 ? 3 : 2) : t.value) + (it.unit || '');
                return;
            }
            if (t.matches('[data-glass-level]')) { setPref('glassLevel', parseInt(t.value, 10) / 100, { rerender: false }); return; }
            if (t.matches('[data-bd]') && window.CortexBackdrop) {
                const k = t.dataset.bd;
                const v = t.type === 'checkbox' ? t.checked : t.type === 'range' ? parseFloat(t.value) : t.value;
                CortexBackdrop.set(k, v);
                // rows that depend on this one (custom field, colours, cursor) show or hide
                if (t.type !== 'range') render();
                return;
            }
            if (t.id === 'cx-hud-compact') { setPref('hudCompact', t.checked); render(); return; }
            if (t.matches('[data-hud-on]')) {
                const cards = getPref('hudCards').map(c => c.key === t.dataset.hudOn ? Object.assign({}, c, { on: t.checked }) : c);
                setPref('hudCards', cards); render(); return;
            }
            if (t.matches('[data-card-on]')) {
                const cards = getPref('todayCards').map(c => c.key === t.dataset.cardOn ? Object.assign({}, c, { on: t.checked }) : c);
                setPref('todayCards', cards); render(); return;
            }
            if (t.matches('[data-mod]')) {
                if (typeof setModuleEnabled === 'function') setModuleEnabled(t.dataset.mod, t.checked);
                render(); return;
            }
        });
        page.addEventListener('input', (e) => {
            const t = e.target;
            if (t.matches('input[type="range"][data-bd]') && window.CortexBackdrop) {
                // live while dragging; saved on release (change)
                CortexBackdrop.set(t.dataset.bd, parseFloat(t.value), { save: false });
                const it = CortexBackdrop.SCHEMA.find(x => x.k === t.dataset.bd);
                const out = page.querySelector(`[data-bd-val="${t.dataset.bd}"]`);
                if (out && it) out.textContent = it.pct ? `${Math.round(t.value * 100)}%` : (it.step < 1 ? (+t.value).toFixed(it.step < 0.01 ? 3 : 2) : t.value) + (it.unit || '');
                return;
            }
            if (t.matches('[data-clear]')) {
                const v = page.querySelector('[data-clear-val]');
                if (v) v.textContent = `${t.value}%`;
                document.documentElement.style.setProperty('--clear', String(parseInt(t.value, 10) / 100));
                return;
            }
            if (t.matches('[data-glass-level]')) {
                const v = page.querySelector('[data-glass-val]');
                if (v) v.textContent = `${t.value}%`;
                // live preview while dragging, when transparency is on
                if (getPref('transparent')) document.documentElement.style.setProperty('--bg-opacity', String(parseInt(t.value, 10) / 100));
            }
        });
    }

    // Old entry points
    window.openSettingsModal = function (tab) { open(tab); };
    window.openSettingsPage = open;
    window.closeSettingsPage = close;
    window.renderSettingsPage = render;
})();
