// --- js/core/settings-page.js ---
// SETTINGS: one full page. Left the sections (on the phone: a list, then the section with a back button),
// right one control per row, with a line of explanation only where the name is not enough.
//
// The controls of Appearance and Background also change the phone and the tablet from the computer:
// js/core/device-view.js shows them next to the device (CortexSettings.lookOf), and they act on it instead.
//
// Older code still calls openSettingsModal('tab-ai' | 'tab-system' | 'tab-workspace'): those names map to sections here.
// Some controls keep the element ids that other files update (cloud sync, Gemini keys, bridge, aliases).

(function () {
    'use strict';

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const SECTIONS = [
        { key: 'general',    label: 'General',        icon: 'sliders' },
        { key: 'devices',    label: 'Devices',        icon: 'phone' },
        { key: 'appearance', label: 'Appearance',     icon: 'look' },
        { key: 'background', label: 'Background',     icon: 'waves' },
        { key: 'study',      label: 'Focus & study',  icon: 'flame' },
        { key: 'modules',    label: 'Modules',        icon: 'modules' },
        { key: 'hud',        label: 'HUD',            icon: 'hud', computer: true },
        { key: 'desktop',    label: 'Desktop',        icon: 'computer', computer: true, app: true },
        { key: 'account',    label: 'Account & sync', icon: 'sync' },
        { key: 'iphone',     label: 'iPhone',         icon: 'bell' },
        { key: 'claude',     label: 'Claude',         icon: 'claude' },
        { key: 'commands',   label: 'Commands',       icon: 'command' },
        { key: 'data',       label: 'Data',           icon: 'data' },
        { key: 'about',      label: 'About',          icon: 'help' }
    ];
    const LEGACY_TABS = { 'tab-workspace': 'general', 'tab-ai': 'commands', 'tab-system': 'data', today: 'appearance', labs: 'modules' };
    // app: only in the Windows app (js/core/widgets.js)
    const sections = () => SECTIONS.filter(x => (!x.computer || !isPhone()) && (!x.app || hasDesktop()));
    const hasDesktop = () => Boolean(window.CortexWidgets && CortexWidgets.available && !window.CortexWidget);

    let current = 'general';
    let phoneDetail = false;

    const isPhone = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const isTauri = () => Boolean(window.__TAURI__);
    const icon = (name, size) => (window.cxIcon ? cxIcon(name, size) : '');

    // Whose look the controls show and change: this device's, or the one in the frame of device-view.js
    let target = null;                                  // null | { win, kind }
    const W = () => (target ? target.win : window);
    const get = (k) => W().getPref(k);
    const set = (k, v, opts) => W().setPref(k, v, opts);
    const onPhone = () => (target ? target.kind === 'phone' : isPhone());
    const using = (t, fn) => { const was = target; target = t; try { return fn(); } finally { target = was; } };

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
        const start = getPref('startScreen');
        const opt = (v, label, now) => `<option value="${esc(v)}" ${v === now ? 'selected' : ''}>${esc(label)}</option>`;
        const views = (typeof workspacePresets !== 'undefined' ? workspacePresets : []);
        const mayArrange = window.CortexArrange && CortexArrange.allowed() && !isPhone();
        return `
            ${group('', `
                ${row('Start screen', '', `<select class="cx-select" data-pref-select="startScreen">${opt('last', 'Where I left off', start)}${visibleSections().map(k => opt(k, NAV_SECTIONS[k].label, start)).join('')}</select>`)}
                ${row('Day', 'Where the timelines start and end.', `<span class="cx-inline"><select class="cx-select" data-pref-select="dayStart" aria-label="Day starts at">${timeOptions(240, 600, 30, getPref('dayStart'))}</select>–<select class="cx-select" data-pref-select="dayEnd" aria-label="Day ends at">${timeOptions(1200, 1440, 30, getPref('dayEnd'))}</select></span>`)}
            `)}
            ${mayArrange ? group('Your pages', `
                ${row('Arrange this page', 'Move, resize and add cards. <kbd class="cx-kbd">E</kbd>', button(`${icon('arrange', 16)}Arrange`, 'data-act="edit-layout"'))}
                ${row('Save it as a view', 'Views are under More.', `<span class="cx-inline"><input type="text" class="cx-input" id="cx-view-name" placeholder="Name" aria-label="Name of the view" maxlength="40">${button('Save', 'data-act="save-view"')}</span>`)}
                ${views.length ? `<div class="cx-list">${views.map(p => `
                    <div class="cx-list-row">
                        <span>${esc(p.name)}</span>
                        <span class="cx-list-actions">
                            ${button('Open', `data-view-open="${esc(p.id)}"`, 'is-quiet')}
                            ${button(icon('trash', 16), `data-view-del="${esc(p.id)}" aria-label="Delete ${esc(p.name)}" title="Delete"`, 'is-quiet is-danger is-icon')}
                        </span>
                    </div>`).join('')}</div>` : ''}`) : ''}
            ${group('', row('Help', 'Everything Cortex does. <kbd class="cx-kbd">?</kbd>', button('Open', 'data-act="shortcuts"')))}
        `;
    }

    // Phone, tablet, computer (js/core/devices.js). The computer changes how the other two look
    function sectionDevices() {
        const A = window.CortexAccount, signed = A && A.isSignedIn();
        return `
            ${group('', '<div class="cx-devices" data-devices></div>', CortexDevices.kind() === 'computer'
                ? 'Edit: you see the phone or the tablet here, and move its cards from the computer.'
                : 'How this one looks is changed from the computer: Settings → Devices → Edit.')}
            ${signed ? '' : group('', row('Not signed in', 'Sign in on each device to share your data.', button('Sign in', 'data-act="account"', 'is-primary')))}
        `;
    }

    // How a device looks: the same controls for this one and for the one shown by device-view.js
    function look() {
        const fonts = seg('font', [
            { value: 'vt323', label: 'Terminal', style: "font-family:'VT323',monospace!important;font-size-adjust:.56" },
            { value: 'jetbrains', label: 'JetBrains', style: "font-family:'JetBrains Mono',monospace!important" },
            { value: 'space', label: 'Space', style: "font-family:'Space Mono',monospace!important" },
            { value: 'classic', label: 'System', style: 'font-family:var(--font-system)!important' }
        ], get('font'));
        const theme = get('theme'), surface = get('surface'), clear = Math.round(get('glassClear') * 100);
        const themes = `
            <div class="cx-themes" role="radiogroup" aria-label="Theme">
                ${THEMES.map(t => `
                    <button type="button" class="cx-theme ${t.id === theme ? 'active' : ''}" data-theme-pick="${esc(t.id)}" role="radio" aria-checked="${t.id === theme}"
                        style="--tb:${t.bg};--tf:${t.fg};--td:${t.dim}">
                        <span class="cx-theme-prev ${t.glass ? 'is-glass' : ''}"><b>12:04</b><i></i><span>study 45m</span></span>
                        <span class="cx-theme-name">${esc(t.label)}</span>
                    </button>`).join('')}
            </div>`;
        const surfaces = `
            <div class="cx-themes cx-surfaces" role="radiogroup" aria-label="What the cards are made of">
                ${SURFACES.map(x => `
                    <button type="button" class="cx-theme ${x.id === surface ? 'active' : ''}" data-surface-pick="${esc(x.id)}" role="radio" aria-checked="${x.id === surface}" title="${esc(x.desc)}">
                        <span class="cx-surface-prev is-${esc(x.id)}" aria-hidden="true"><i></i></span>
                        <span class="cx-theme-name">${esc(x.label)}</span>
                    </button>`).join('')}
            </div>`;
        return `
            ${dockGroup()}
            ${group('Cards and menus', `
                ${row('Theme', '', themes, { stack: true })}
                ${row('Made of', '', surfaces, { stack: true })}
                ${surface === 'solid' ? '' : row('How clear', '', `<span class="cx-inline"><input type="range" min="0" max="100" step="5" value="${clear}" data-clear class="cx-range" aria-label="How clear the glass is"><span class="cx-range-val" data-clear-val>${clear}%</span></span>`)}
                ${row('Corners', '', seg('corners', [{ value: 'square', label: 'Square' }, { value: 'soft', label: 'Soft' }, { value: 'round', label: 'Round' }], get('corners')))}
                ${row('Course colours', '', seg('colours', [{ value: 'quiet', label: 'Marks' }, { value: 'full', label: 'Blocks' }, { value: 'mono', label: 'None' }], get('colours')))}
            `)}
            ${group('Text and layout', `
                ${row('Font', '', fonts)}
                ${onPhone() ? '' : row('Width', '', seg('width', [{ value: 'centered', label: 'Centred' }, { value: 'full', label: 'Full' }], get('width')))}
                ${row('Density', '', seg('density', [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }], get('density')))}
                ${row('The day as a strip', 'The line at the top of Overview.', toggle(target ? 'cx-strip-there' : 'cx-today-strip', get('todayStrip'), 'data-pref-toggle="todayStrip"'))}
            `)}
        `;
    }
    function sectionAppearance() {
        const level = Math.round(getPref('glassLevel') * 100);
        return `
            ${look()}
            ${isTauri() ? group('Window', `
                ${row('Transparent', 'The desktop shows through. <kbd class="cx-kbd">T</kbd>', toggle('cx-glass', getPref('transparent') === true))}
                ${row('Blur what is behind', '', toggle('cx-glass-blur', getPref('glassBlur') !== false))}
                ${row('Tint', 'Low is more glass, high is easier to read.', `<span class="cx-inline"><input type="range" min="10" max="90" step="5" value="${level}" data-glass-level class="cx-range" aria-label="Tint"><span class="cx-range-val" data-glass-val>${level}%</span></span>`)}
            `) : ''}
            <p class="cx-group-note">Only for this ${CortexDevices.nameOf(CortexDevices.kind()).toLowerCase()}.</p>
        `;
    }

    // What the dock holds
    function dockGroup() {
        const others = W().visibleSections().filter(k => k !== 'today');
        const own = get('dock').filter(k => others.includes(k));
        const auto = !own.length;
        const now = W().dockSections().slots;
        const most = onPhone() ? 3 : 4;
        const picks = others.map(k => {
            const on = (auto ? now : own).includes(k);
            const full = !auto && !on && own.length >= most;
            return `<button type="button" class="cx-pick ${on ? 'active' : ''}" data-dock-pick="${esc(k)}" aria-pressed="${on}" ${full ? 'disabled' : ''}>${icon(k, 16)}${esc(NAV_SECTIONS[k].label)}</button>`;
        }).join('');
        return group('Dock', row(auto ? 'The ones you use most' : `Up to ${most}, next to Today`, 'The others are under More.',
            `<div class="cx-picks">${picks}</div>${auto ? '' : button('Follow what I use', 'data-act="dock-auto"', 'is-quiet')}`, { stack: true }));
    }

    function sectionStudy() {
        const S = window.CortexStudy;
        const L = S && S.learnedSummary ? S.learnedSummary() : null;
        const learned = [];
        if (L && L.favourite) learned.push(`You pick ${esc(L.favourite.label)} most often.`);
        if (L && L.pace) learned.push(`You stay on a session about ${L.pace.len} min.`);
        return `
            ${group('', `
                ${row('Reminders', 'A study window starts, a session is done, a break is over.', toggle('cx-notify', getPref('notify') !== false))}
                ${notifyRow()}
            `, 'Only for this device.')}
            ${group('Planning', `
                ${row('Places', 'Libraries, home, the train: with their hours.', button('Open', 'data-act="places"'))}
                ${row('Tasks and routines', '', button('Open', 'data-act="tasks"'))}
                ${L && (L.picks || L.splits) ? row('What Cortex has learned', learned.join(' '), button('Forget', 'data-act="forget-study"', 'is-quiet')) : ''}
            `)}
        `;
    }

    // Browser notifications need a yes from you; the desktop app has Windows' own
    function notifyRow() {
        const R = window.CortexReminders;
        if (!R) return '';
        const st = R.state();
        const test = button('Test', 'data-act="notify-test"', 'is-quiet');
        if (isTauri()) return row('Windows notifications', '', test);
        if (st === 'unsupported') return row('Notifications', 'This browser cannot show them.', '');
        if (st === 'denied') return row('Notifications', 'Blocked in the browser settings of this site.', '');
        if (st === 'granted') return row('Notifications', 'Also when Cortex is in the background.', test);
        return row('Notifications', 'Also when Cortex is in the background.', button('Allow', 'data-act="notify-allow"', 'is-primary'));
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
            ${group('', row('Compact', 'Only the timer and the search box.', toggle('cx-hud-compact', compact)), 'The HUD is the small window that stays on top: H in the desktop app.')}
            ${group('Cards', `<div class="cx-order">${list}</div>`)}
            ${isTauri() && window.CortexDesktop ? group('From any other program', CortexDesktop.shortcuts().map(x =>
                row(`<kbd class="cx-kbd">${esc(x.keys)}</kbd>`, esc(x.label) + (x.status === 'taken' ? ' <span class="study-warn">Another program already uses it.</span>' : ''), '')).join('')) : ''}
            <div class="cx-actions">${button('Reset to default', 'data-act="reset-hud"', 'is-quiet')}</div>
        `;
    }

    // The moving background: on/off, then its settings (js/modules/backdrop.js)
    function sectionBackground() {
        const B = W().CortexBackdrop;
        if (!B) return '';
        const c = B.get();
        const fmt = (it, v) => it.pct ? `${Math.round(v * 100)}%` : (it.step < 1 ? (+v).toFixed(it.step < 0.01 ? 3 : 2) : String(v)) + (it.unit || '');
        const control = (it) => {
            const v = c[it.k];
            if (it.t === 'select') return `<select class="cx-select" data-bd="${it.k}">${it.o.map(o => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(B.label ? B.label(o) : o)}</option>`).join('')}</select>`;
            if (it.t === 'check') return toggle(`cx-bd-${it.k}${target ? '-there' : ''}`, v, `data-bd="${it.k}"`);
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
            ${group(target ? 'Background' : '', row('Moving background', 'Full-screen focus always has it.', toggle(`cx-bd-on${target ? '-there' : ''}`, c.on, 'data-bd="on"')))}
            ${c.on ? groups.filter(g => g.rows.length).map(g => group(esc(g.title), g.rows.join(''))).join('') : ''}
            ${c.on ? `<div class="cx-actions">${button('Reset', 'data-act="reset-backdrop"', 'is-quiet')}</div>` : ''}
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
            ${row('Adapt to what I use', 'The dock keeps what you open most; what you have not opened for three weeks waits under More.', toggle('cx-adapt', getPref('adapt')))}
            ${bars}
            ${row('Start counting again', '', button('Forget', 'data-act="forget-usage"', 'is-quiet'))}
        `, 'Four weeks, on this device only.');
    }

    function sectionModules() {
        if (typeof OPTIONAL_MODULES === 'undefined') return '';
        const bridge = typeof isLabEnabled === 'function' && isLabEnabled('lab_bridge');
        const m = W().modulesHtml ? W().modulesHtml() : { groups: '', many: false };
        return group('', `<div class="modules-group">${m.groups}</div>`) + `<p class="cx-group-note">${m.many ? 'Each device keeps only what you use on it. ' : 'Only on this device. '}Your data stays.</p>` + usageGroup() + `
            ${group('Labs', LAB_MODULES.map(m => row(esc(m.label), esc(m.desc), toggle(`cx-mod-${m.key}`, isLabEnabled(m.key), `data-mod="${m.key}"`))).join(''))}
            ${bridge ? group('Calendar and bank email bridge', `
                ${row('Status', '', '<span class="cx-status" id="bridge-settings-status">Not set up</span>')}
                ${row('Apps Script web app URL', '', '<input type="text" id="bridge-webapp-url-inp" class="cx-input is-wide" placeholder="https://script.google.com/…" onchange="saveExternalBridgeConfigFromUI()">', { stack: true })}
                ${row('Apple iCloud calendar', 'Optional webcal:// link.', '<input type="text" id="bridge-icloud-ics-inp" class="cx-input is-wide" placeholder="webcal://…" onchange="saveExternalBridgeConfigFromUI()">', { stack: true })}
                ${row('Gmail search for bank emails', '', '<input type="text" id="bridge-bank-query-inp" class="cx-input is-wide" placeholder="from:bank subject:payment" onchange="saveExternalBridgeConfigFromUI()">', { stack: true })}
                ${row('Run now', '', `<span class="cx-inline">${button('Sync calendars', 'onclick="syncExternalCalendarsNow(true)"', 'is-quiet')}${button('Scan bank emails', 'onclick="scanBankEmailsNow(true)"', 'is-quiet')}</span>`)}
            `) : ''}`;
    }

    function sectionAccount() {
        const A = window.CortexAccount;
        const signed = A && A.isSignedIn();
        const status = typeof cloudSyncStatus !== 'undefined' ? cloudSyncStatus : 'idle';
        const last = typeof lastSyncOkMs !== 'undefined' && lastSyncOkMs && typeof formatAgo === 'function' ? formatAgo(lastSyncOkMs) : 'not yet';
        const gistOn = typeof cloudGithubToken !== 'undefined' && cloudGithubToken;
        return `
            ${group('', signed
                ? `${row(esc(A.userEmail()), '', button('Manage', 'data-act="account"'))}
                   ${row('Sync', `${esc(status === 'ok' ? 'Up to date' : status)} · ${esc(last)}`, button(`${icon('sync', 16)}Sync now`, 'data-act="sync"'))}
                   ${row('Saved conflicts', 'Two devices changed the same thing: the newest wins, the other is here.', button('Show', 'data-act="conflicts"'))}`
                : row('Not signed in', 'Your email, no password: Cortex on all your devices.', button('Sign in', 'data-act="account"', 'is-primary')))}
            ${group('', row('Calendars', esc(window.CortexApple && CortexApple.state().on
                ? `Apple Calendar is on${CortexApple.state().lastSync ? '' : ' (first sync pending)'}${CortexApple.state().lastError ? ' · ' + CortexApple.state().lastError : ''}`
                : 'Apple, Google, Outlook.'), button('Open', 'data-act="calendars"')))}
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

    // Cortex in the Claude app (js/core/claude-link.js)
    function sectionClaude() {
        return window.CortexClaude ? CortexClaude.sectionHtml({ row, group, button, toggle }) : group('Claude', row('Not available', 'Reload Cortex.', ''));
    }

    function sectionData() {
        return `
            ${group('Backup', `
                ${row('Export everything', 'One file with all your data.', button('Export', 'onclick="exportData()"'))}
                ${row('Restore from a backup', 'Replaces the data on this device.', `<label class="cx-btn">Choose file<input type="file" accept=".json" hidden onchange="importData(event)"></label>`)}
            `)}
            ${typeof exportNotesMarkdown === 'function' || typeof window.exportNotesMarkdown === 'function' ? group('Notes', row('Export notes as Markdown', 'A .zip for Obsidian or Notion.', button('Export', 'data-act="notes-md"'))) : ''}
            ${group('This device', row('Storage', 'On this device and in your account.', '<span class="cx-status" data-storage>—</span>'))}
        `;
    }

    function sectionCommands() {
        return `
            ${group('Your commands', '<div id="settings-aliases-container" class="cx-aliases"></div>', 'One word that runs several commands, separated by “;”.')}
            ${group('', row('All commands', '', button('Open Help', 'data-act="help-commands"')))}
            ${group('AI', row('Gemini API key', 'Optional: for what the command bar does not understand, and for note summaries. <span id="gemini-key-status" class="cx-status"></span>', `<span class="cx-inline"><input type="password" id="gemini-api-key-input" class="cx-input" placeholder="AIza…" oninput="handleGeminiKeyInput(this.value)" autocomplete="off">${button('Show', `onclick="const i=document.getElementById('gemini-api-key-input'); i.type=i.type==='password'?'text':'password';"`, 'is-quiet')}</span>`, { stack: true }))}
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
        general: sectionGeneral, devices: sectionDevices, appearance: sectionAppearance, study: sectionStudy, hud: sectionHud, background: sectionBackground,
        desktop: () => (hasDesktop() ? CortexWidgets.settingsHtml() : ''),
        modules: sectionModules, account: sectionAccount, iphone: sectionIPhone, claude: sectionClaude, data: sectionData, commands: sectionCommands, about: sectionAbout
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
        const nav = sections().map(s => `<button type="button" class="cx-nav-item ${s.key === current ? 'active' : ''}" data-sec="${s.key}" ${s.key === current ? 'aria-current="page"' : ''}>${icon(s.icon)}${esc(s.label)}<span class="cx-nav-chev" aria-hidden="true">${icon('right', 16)}</span></button>`).join('');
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
                    <button type="button" class="cx-back" data-back aria-label="Back to settings">${icon('left')}</button>
                    <h2 class="cx-title"><span class="cx-title-root">Settings</span><span class="cx-title-sec">${esc(title)}</span></h2>
                    <button type="button" class="cx-close" data-close aria-label="Close settings">${icon('close')}</button>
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
        const attrs = ['data-sec', 'data-value', 'data-pref-select', 'data-bd', 'data-theme-pick', 'data-hud-on', 'data-card-on',
            'data-mod', 'data-mod-on', 'data-kind', 'data-act', 'data-glass-level', 'data-surface-pick', 'data-dock-pick', 'data-hud-move', 'data-dev-edit'];
        const own = attrs.filter(a => f.hasAttribute(a)).map(a => `[${a}="${CSS.escape(f.getAttribute(a))}"]`).join('');
        if (!own) return '';
        const seg = f.closest('[data-seg]');
        const row = f.closest('[data-card], [data-hud-card]');
        const scope = seg ? `[data-seg="${CSS.escape(seg.dataset.seg)}"] ` : row ? `[${row.hasAttribute('data-card') ? 'data-card' : 'data-hud-card'}="${CSS.escape(row.dataset.card || row.dataset.hudCard)}"] ` : '';
        return scope + f.tagName.toLowerCase() + own;
    }

    // Fill in the controls owned by other files
    function afterRender(page) {
        try {
            if (current === 'commands') {
                if (typeof renderCustomAliasesSettingsUI === 'function') renderCustomAliasesSettingsUI();
                if (typeof updateGeminiKeyStatusUI === 'function') updateGeminiKeyStatusUI();
            }
            if (current === 'account' && typeof updateCloudSyncSettingsUI === 'function') updateCloudSyncSettingsUI();
            if (current === 'desktop' && hasDesktop()) CortexWidgets.bindSettings(page, render);
            const devBox = page.querySelector('[data-devices]');
            if (devBox && window.CortexDevices) CortexDevices.fill(devBox);
            if (current === 'modules' && typeof updateExternalBridgeSettingsUI === 'function') updateExternalBridgeSettingsUI();
            if (current === 'data' && navigator.storage && navigator.storage.estimate) {
                navigator.storage.estimate().then(e => {
                    const el = page.querySelector('[data-storage]');
                    if (el && e && e.usage !== undefined) el.textContent = `${(e.usage / 1048576).toFixed(1)} MB used`;
                }).catch(() => {});
            }
        } catch (e) { console.error('[settings]', e); }
    }

    // ------------------------------------------------------------------
    // The controls of a look, on this device or on the one in the frame. True: it was one of them
    // ------------------------------------------------------------------
    function lookClick(t) {
        const segBtn = t.closest('[data-seg] [data-value]');
        if (segBtn) { set(segBtn.closest('[data-seg]').dataset.seg, segBtn.dataset.value); return true; }
        const th = t.closest('[data-theme-pick]');
        if (th) { W().setTheme(th.dataset.themePick); return true; }
        const sf = t.closest('[data-surface-pick]');
        if (sf) { set('surface', sf.dataset.surfacePick, { rerender: false }); return true; }
        const dk = t.closest('[data-dock-pick]');
        if (dk) {
            const k = dk.dataset.dockPick;
            const had = get('dock').length ? get('dock') : (onPhone() ? W().dockSections().slots : []);
            // kept in the order of the sections, whatever the order you tap them in
            const next = had.includes(k) ? had.filter(x => x !== k) : had.concat(k).slice(-(onPhone() ? 3 : 4));
            set('dock', visibleSections().filter(x => next.includes(x)), { rerender: false });
            W().renderNavChrome();
            return true;
        }
        const act = t.closest('[data-act]');
        if (act && act.dataset.act === 'dock-auto') { set('dock', [], { rerender: false }); W().renderNavChrome(); return true; }
        if (act && act.dataset.act === 'reset-backdrop') {
            set('backdrop', Object.assign({}, CortexBackdrop.DEFAULTS, { on: true }), { rerender: false });
            W().CortexBackdrop.apply();
            return true;
        }
        return false;
    }
    function lookChange(t, redraw) {
        if (t.matches('[data-pref-toggle]')) { set(t.dataset.prefToggle, t.checked); return true; }
        if (t.matches('[data-clear]')) { set('glassClear', parseInt(t.value, 10) / 100, { rerender: false }); return true; }
        if (t.matches('[data-bd]')) {
            W().CortexBackdrop.set(t.dataset.bd, t.type === 'checkbox' ? t.checked : t.type === 'range' ? parseFloat(t.value) : t.value);
            // rows that depend on this one (custom field, colours, cursor) show or hide
            if (t.type !== 'range') redraw();
            return true;
        }
        return false;
    }
    // While you drag: you see it at once, it is saved when you let go
    function lookInput(t, box) {
        if (t.matches('input[type="range"][data-bd]')) {
            const B = W().CortexBackdrop;
            B.set(t.dataset.bd, parseFloat(t.value), { save: false });
            const it = B.SCHEMA.find(x => x.k === t.dataset.bd);
            const out = box.querySelector(`[data-bd-val="${t.dataset.bd}"]`);
            if (out && it) out.textContent = it.pct ? `${Math.round(t.value * 100)}%` : (it.step < 1 ? (+t.value).toFixed(it.step < 0.01 ? 3 : 2) : t.value) + (it.unit || '');
            return true;
        }
        if (t.matches('[data-clear]')) {
            const v = box.querySelector('[data-clear-val]');
            if (v) v.textContent = `${t.value}%`;
            W().document.documentElement.style.setProperty('--clear', String(parseInt(t.value, 10) / 100));
            return true;
        }
        return false;
    }
    // The look of another device, drawn in `box` and acting on the Cortex in `there` ({ win, kind })
    function lookOf(box, there) {
        const draw = () => using(there, () => {
            const at = box.scrollTop, focus = focusKey(box);
            box.innerHTML = look() + sectionBackground();
            box.scrollTop = at;
            if (focus) box.querySelector(focus)?.focus({ preventScroll: true });
        });
        box.onclick = (e) => { if (using(there, () => lookClick(e.target))) draw(); };
        box.onchange = (e) => using(there, () => lookChange(e.target, draw));
        box.oninput = (e) => using(there, () => lookInput(e.target, box));
        draw();
    }
    window.CortexSettings = { lookOf };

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

            if (lookClick(t)) { render(); return; }
            const mo = t.closest('[data-mod-on]');
            if (mo) { setModuleOn(mo.dataset.modOn, mo.getAttribute('aria-pressed') !== 'true', mo.dataset.kind); render(); return; }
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
            if (a === 'edit-layout') { close(); if (window.CortexArrange) CortexArrange.start(); }
            else if (a === 'save-view') {
                const inp = page.querySelector('#cx-view-name');
                if (inp && inp.value.trim() && typeof saveCurrentWorkspacePreset === 'function') { saveCurrentWorkspacePreset('cx-view-name'); render(); }
                else inp?.focus();
            }
            else if (a === 'shortcuts' || a === 'help-commands') { close(); if (typeof openShortcutsHelp === 'function') openShortcutsHelp(a === 'help-commands' ? 'commands' : null); }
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
            else if (a.startsWith('claude-') && window.CortexClaude) { CortexClaude.act(a, act, page, render); }
        });
        page.addEventListener('change', (e) => {
            const t = e.target;
            if (t.matches('[data-pref-select]')) { setPref(t.dataset.prefSelect, t.value); render(); return; }
            if (t.matches('[data-pref-num]')) { setPref(t.dataset.prefNum, Math.max(0, parseInt(t.value, 10) || 0)); return; }
            if (lookChange(t, render)) return;
            if (t.id === 'cx-adapt') { setPref('adapt', t.checked, { rerender: false }); if (typeof renderNavChrome === 'function') renderNavChrome(); return; }
            if (t.matches('[data-claude-area]')) { CortexClaude.setArea(t.dataset.claudeArea, t.checked); return; }
            if (t.id === 'cx-notify') { setPref('notify', t.checked, { rerender: false }); return; }
            if (t.id === 'cx-glass') { if (typeof toggleTransparent === 'function') toggleTransparent(t.checked); return; }
            if (t.id === 'cx-glass-blur') { setPref('glassBlur', t.checked, { rerender: false }); return; }
            if (t.matches('[data-glass-level]')) { setPref('glassLevel', parseInt(t.value, 10) / 100, { rerender: false }); return; }
            if (t.id === 'cx-hud-compact') { setPref('hudCompact', t.checked); render(); return; }
            if (t.matches('[data-hud-on]')) {
                const cards = getPref('hudCards').map(c => c.key === t.dataset.hudOn ? Object.assign({}, c, { on: t.checked }) : c);
                setPref('hudCards', cards); render(); return;
            }
            if (t.matches('[data-mod]')) {
                if (typeof setModuleEnabled === 'function') setModuleEnabled(t.dataset.mod, t.checked);
                render(); return;
            }
        });
        page.addEventListener('input', (e) => {
            const t = e.target;
            if (lookInput(t, page)) return;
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
