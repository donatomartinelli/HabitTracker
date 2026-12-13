// --- js/core/prefs.js ---
// PERSONAL PREFERENCES (Settings → Appearance / Today / Focus & study)
//
// One object, saved under 'cortex_prefs' and synced with the account like the rest of the data.
//   dayStart / dayEnd   → where every timeline starts and ends (was fixed at 06:30–24:00)
//   accent              → colour of primary buttons, active tabs, the "now" line
//   width / density     → content centred or full width; compact or comfortable rows
//   surface / glassClear → what the cards are made of: liquid glass, frosted glass or solid; how clear the glass is
//   corners / colours   → square, soft or round; course colours as small marks, as full blocks, or none
//   nav / dock          → on a computer: menu on the side or a dock at the bottom; what the dock holds
//   todayClock / todayStrip → the big clock and the strip of the day at the top of Today
//   todayCards          → which cards Today shows, in which order
//   studyLenPicks / studySplitMemo → what study windows learn from your choices (session length, split)
//   backdrop            → the moving background, on/off and its settings (js/modules/backdrop.js)
//   theme               → the colours (terminal, amber, phosphor, ice, graphite, glass)
//   transparent / glassLevel / glassBlur → desktop app: glass window on/off (T), how much tint it keeps,
//                         and whether Windows blurs what is behind (acrylic) or it shows sharp
//   hudCards / hudCompact → what the desktop HUD (H) shows, in which order; compact = timer and search only
//
// Two halves: DEVICE_PREF_KEYS (how this device looks: theme, colours, layout, background, glass, HUD)
// stay on this device ('cortex_prefs_device', never synced), so the phone, the tablet and the computer
// can each look their own way. The rest (day hours, Today cards, study memory…) syncs with your data.
// Loaded right after state.js, before the modules that draw timelines.

const PREFS_KEY = 'cortex_prefs';
const DEVICE_PREFS_KEY = 'cortex_prefs_device';
const DEVICE_PREF_KEYS = ['theme', 'accent', 'width', 'density', 'transparent', 'glassLevel', 'glassBlur', 'backdrop', 'hudCards', 'hudCompact', 'notify', 'planMeals', 'planGhosts', 'adapt', 'surface', 'glassClear', 'corners', 'colours', 'nav', 'dock', 'todayClock', 'todayStrip'];
const pickPrefs = (obj, keys) => { const o = {}; keys.forEach(k => { if (obj && obj[k] !== undefined) o[k] = obj[k]; }); return o; };
const omitPrefs = (obj, keys) => { const o = Object.assign({}, obj || {}); keys.forEach(k => delete o[k]); return o; };

// col = the column it sits in on a wide screen (on the phone there is one, in this order)
const TODAY_CARD_DEFS = [
    { key: 'now',      label: 'What to do now',  desc: 'The time you have, what fits in it, and the running timer. Always at the top', col: 'top' },
    { key: 'tasks',    label: 'Tasks',           desc: 'Everything active today', col: 'main' },
    { key: 'timeline', label: 'The day',         desc: 'The day hour by hour, with what fits in the gaps', col: 'side' },
    { key: 'study',    label: 'Study windows',   desc: 'Where and when you study today, with the session plan', col: 'main' },
    { key: 'coming',   label: 'Coming up',       desc: 'Gym, exams and bills that are close', col: 'side' },
    { key: 'week',     label: 'Week priorities', desc: 'The three things you picked for this week', col: 'main' },
    { key: 'meals',    label: 'Meals',           desc: 'What to eat and when, with calories eaten', col: 'side' },
    { key: 'routines', label: 'Routines',        desc: 'Collapsible routine checklists', col: 'main' },
    { key: 'stats',    label: 'Numbers',         desc: 'Streak, focus hours and free money', col: 'side' }
];

// What the HUD (the small always-on-top window, H) can show: the same cards as Today
const HUD_CARD_DEFS = [
    { key: 'now',      label: 'Timer / up next', desc: 'The running timer, or what comes next', def: true },
    { key: 'timeline', label: 'Timeline',        desc: 'The next hours: sessions and events', def: true },
    { key: 'study',    label: 'Study windows',   desc: 'Where and when you study today, with how far you are', def: false },
    { key: 'tasks',    label: 'Tasks',           desc: 'Everything active today, with its progress', def: true },
    { key: 'meals',    label: 'Meals',           desc: 'Eaten or not, one meal at a time', def: false },
    { key: 'routines', label: 'Routines',        desc: 'Routine checklists', def: false },
    { key: 'exam',     label: 'Next exam',       desc: 'Days left to the next exam and how much you studied for it', def: true }
];

// Themes: all dark, all terminal. accent = the accent colour the theme comes with
const THEMES = [
    { id: 'terminal', label: 'Terminal', bg: '#000000', fg: '#ffffff', dim: '#777777', accent: '#ffffff' },
    { id: 'amber',    label: 'Amber',    bg: '#0b0700', fg: '#ffb347', dim: '#8f6626', accent: '#ffb347' },
    { id: 'phosphor', label: 'Phosphor', bg: '#000a03', fg: '#7dffa3', dim: '#2f8a4c', accent: '#7dffa3' },
    { id: 'ice',      label: 'Ice',      bg: '#060d16', fg: '#dcecff', dim: '#5f7f9e', accent: '#6ec1ff' },
    { id: 'graphite', label: 'Graphite', bg: '#17181b', fg: '#e4e4e6', dim: '#7d7f87', accent: '#c9a24e' },
    { id: 'glass',    label: 'Glass',    bg: '#0b0e14', fg: '#f3f6fb', dim: '#8590a3', accent: '#ffffff', glass: true }
];

const ACCENT_PRESETS = [
    { id: 'white',  label: 'White',  color: '#ffffff' },
    { id: 'gold',   label: 'Gold',   color: '#c9a24e' },
    { id: 'green',  label: 'Green',  color: '#7fae84' },
    { id: 'blue',   label: 'Blue',   color: '#7a9fd6' },
    { id: 'violet', label: 'Violet', color: '#a58be0' },
    { id: 'red',    label: 'Coral',  color: '#e07a6a' }
];

// What the cards are made of (css/skin.css)
const SURFACES = [
    { id: 'liquid',  label: 'Liquid glass', desc: 'Clear, with a bright rim that bends what is behind it' },
    { id: 'frosted', label: 'Frosted',      desc: 'Softer: blurs what is behind it' },
    { id: 'solid',   label: 'Solid',        desc: 'Nothing shows through' }
];

const PREFS_DEFAULTS = {
    startScreen: 'last',        // 'last' | a section key (today, plan, notes, ...)
    dayStart: '06:30',
    dayEnd: '24:00',
    accent: '#ffffff',
    width: 'centered',          // 'centered' | 'full'
    density: 'comfortable',     // 'comfortable' | 'compact'
    surface: 'liquid',          // 'liquid' | 'frosted' | 'solid' — per device, like the six below
    glassClear: 0.5,            // how clear the glass is (0 – 1)
    corners: 'soft',            // 'square' | 'soft' | 'round'
    colours: 'quiet',           // course and task colours: 'quiet' (small marks) | 'full' (blocks) | 'mono'
    nav: 'side',                // on a computer: 'side' (menu on the left) | 'dock' (floating, at the bottom)
    dock: [],                   // the sections in the dock, in order; empty = the ones you use most
    todayClock: true,
    todayStrip: true,
    todayCards: TODAY_CARD_DEFS.map(c => ({ key: c.key, on: true, col: c.col })),
    studyLenPicks: {},          // session length (30/45/60) → how many times you picked it (js/modules/study.js)
    studySplitMemo: {},         // set of tasks → how you split the time last time
    focusAnim: 'breath',        // focus mode: what moves instead of the countdown: breath | field | waves | orbit (js/modules/focus-view.js)
    focusShowTime: false,       // focus mode in full screen: the countdown always there (false: a tap shows it for 3 s)
    focusShowTimeHome: false,   // the same for Today's card and the strip under the header
    focusBackdrop: true,        // focus mode in full screen: the moving background behind the animation
    planMeals: true,            // Plan → Day: the column of the meals beside the timeline — per device
    planGhosts: null,           // Plan → Day: the ghost layer chips, open or folded (null: folded on the phone) — per device
    ghostKinds: ['study', 'transport', 'other'],   // the order of the kinds of ghost layers
    notify: true,               // reminders (study window soon, session done, break over): js/core/reminders.js — per device
    hudCards: HUD_CARD_DEFS.map(c => ({ key: c.key, on: c.def })),
    hudCompact: false,
    theme: 'terminal',
    transparent: false,         // desktop app: glass window
    glassLevel: 0.35,           // how much of the theme's tint stays when transparent (0.1 – 0.9)
    glassBlur: true,            // true = Windows acrylic blurs what is behind; false = it shows sharp through the tint
    adapt: true,                // the rail and the phone's bar follow what you use (js/core/usage.js) — per device
    backdrop: { on: false }     // the moving background (js/modules/backdrop.js fills in the rest)
};

// Where every timeline starts/ends, in decimal hours. planner.js and tasks.js read it.
var CORTEX_DAY = { start: 6.5, end: 24 };

let cortexPrefs = (function () {
    const read = (key) => { try { return JSON.parse(cortexStore.getItem(key) || 'null'); } catch (e) { return null; } };
    const synced = read(PREFS_KEY) || {};
    let device = read(DEVICE_PREFS_KEY);
    if (!device || typeof device !== 'object') {
        // first start with per-device looks: keep what this device showed until now
        device = pickPrefs(synced, DEVICE_PREF_KEYS);
        // the old default tint looked opaque: the new glass starts lighter (a level you picked stays)
        if (device.glassLevel === 0.55) delete device.glassLevel;
        cortexStore.setItem(DEVICE_PREFS_KEY, JSON.stringify(device));
    }
    return normalizePrefs(Object.assign({}, PREFS_DEFAULTS, omitPrefs(synced, DEVICE_PREF_KEYS), device));
})();

function normalizePrefs(p) {
    const out = Object.assign({}, PREFS_DEFAULTS, p || {});
    // Today cards: keep the saved order, add cards that did not exist when it was saved
    const known = new Set(TODAY_CARD_DEFS.map(c => c.key));
    const list = Array.isArray(out.todayCards) ? out.todayCards.filter(c => c && known.has(c.key)) : [];
    TODAY_CARD_DEFS.forEach((def, i) => {
        if (!list.some(c => c.key === def.key)) {
            // new card: insert it after the card that precedes it in the default order
            const prevKey = i > 0 ? TODAY_CARD_DEFS[i - 1].key : null;
            const at = prevKey ? list.findIndex(c => c.key === prevKey) + 1 : 0;
            list.splice(Math.max(0, at), 0, { key: def.key, on: true });
        }
    });
    out.todayCards = list.map(c => {
        const own = TODAY_CARD_DEFS.find(d => d.key === c.key).col;
        return { key: c.key, on: c.on !== false, col: own === 'top' ? 'top' : ['main', 'side'].includes(c.col) ? c.col : own };
    });
    // HUD cards: same idea (new cards come in switched off unless they are on by default)
    const hudKnown = new Set(HUD_CARD_DEFS.map(c => c.key));
    const hud = Array.isArray(out.hudCards) ? out.hudCards.filter(c => c && hudKnown.has(c.key)) : [];
    HUD_CARD_DEFS.forEach(def => { if (!hud.some(c => c.key === def.key)) hud.push({ key: def.key, on: def.def }); });
    out.hudCards = hud.map(c => ({ key: c.key, on: c.on !== false }));
    out.hudCompact = out.hudCompact === true;
    out.notify = out.notify !== false;
    if (!THEMES.some(t => t.id === out.theme)) out.theme = PREFS_DEFAULTS.theme;
    out.transparent = out.transparent === true;
    const gl = Number(out.glassLevel);
    out.glassLevel = Number.isFinite(gl) ? Math.max(0.1, Math.min(0.9, Math.round(gl * 100) / 100)) : PREFS_DEFAULTS.glassLevel;
    out.glassBlur = out.glassBlur !== false;
    delete out.glassStyle;          // a test build had 'clear' / 'frosted' here
    if (!/^#[0-9a-f]{6}$/i.test(String(out.accent || ''))) out.accent = PREFS_DEFAULTS.accent;
    if (!['centered', 'full'].includes(out.width)) out.width = PREFS_DEFAULTS.width;
    if (!['comfortable', 'compact'].includes(out.density)) out.density = PREFS_DEFAULTS.density;
    const oneOf = (key, list) => { if (!list.includes(out[key])) out[key] = PREFS_DEFAULTS[key]; };
    oneOf('surface', SURFACES.map(s => s.id));
    oneOf('corners', ['square', 'soft', 'round']);
    oneOf('colours', ['quiet', 'full', 'mono']);
    oneOf('nav', ['side', 'dock']);
    const gc = Number(out.glassClear);
    out.glassClear = Number.isFinite(gc) ? Math.max(0, Math.min(1, Math.round(gc * 100) / 100)) : PREFS_DEFAULTS.glassClear;
    out.dock = Array.isArray(out.dock) ? out.dock.filter((k, i, a) => typeof k === 'string' && k !== 'today' && a.indexOf(k) === i).slice(0, 4) : [];
    out.todayClock = out.todayClock !== false;
    out.todayStrip = out.todayStrip !== false;
    const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.assign({}, v) : {});
    if (!['breath', 'field', 'waves', 'orbit'].includes(out.focusAnim)) out.focusAnim = PREFS_DEFAULTS.focusAnim;
    out.focusShowTime = out.focusShowTime === true;
    out.focusShowTimeHome = out.focusShowTimeHome === true;
    out.focusBackdrop = out.focusBackdrop !== false;
    out.planMeals = out.planMeals !== false;
    out.adapt = out.adapt !== false;
    out.planGhosts = typeof out.planGhosts === 'boolean' ? out.planGhosts : null;
    const kinds = ['study', 'transport', 'other'];
    const picked = Array.isArray(out.ghostKinds) ? out.ghostKinds.filter((k, i, a) => kinds.includes(k) && a.indexOf(k) === i) : [];
    out.ghostKinds = [...picked, ...kinds.filter(k => !picked.includes(k))];
    out.studyLenPicks = plain(out.studyLenPicks);
    out.studySplitMemo = plain(out.studySplitMemo);
    out.backdrop = plain(out.backdrop);
    // old study settings (fixed rhythms, plan styles) are gone: sessions follow the length you pick in each window
    ['studyRhythm', 'studyOrder', 'studyCustomWork', 'studyCustomBreak', 'studyStylePicks', 'studyLenShift'].forEach(k => delete out[k]);
    return out;
}

function getPref(key) {
    return cortexPrefs[key] !== undefined ? cortexPrefs[key] : PREFS_DEFAULTS[key];
}

function setPref(key, value, opts = {}) {
    cortexPrefs[key] = value;
    cortexPrefs = normalizePrefs(cortexPrefs);
    savePrefs();
    applyPrefs({ rerender: opts.rerender !== false });
}

// The synced half (what other devices get) and this device's half
const syncedPrefs = () => omitPrefs(cortexPrefs, DEVICE_PREF_KEYS);
const isDevicePref = (key) => DEVICE_PREF_KEYS.includes(key);

function savePrefs() {
    const synced = JSON.stringify(syncedPrefs());
    const changedForOthers = synced !== cortexStore.getItem(PREFS_KEY);
    cortexStore.setItem(PREFS_KEY, synced);
    cortexStore.setItem(DEVICE_PREFS_KEY, JSON.stringify(pickPrefs(cortexPrefs, DEVICE_PREF_KEYS)));
    // a new theme or background on this device is nobody else's business: no sync for it
    if (changedForOthers && typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
}

// Called by cloud sync when another device changed the preferences: only the synced half applies here
function applySyncedPrefs(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    cortexPrefs = normalizePrefs(Object.assign({}, cortexPrefs, omitPrefs(obj, DEVICE_PREF_KEYS)));
    cortexStore.setItem(PREFS_KEY, JSON.stringify(syncedPrefs()));
    applyPrefs({ rerender: true });
}

function hhmmToDec(str, fallback) {
    if (str === '24:00') return 24;
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || ''));
    if (!m) return fallback;
    const v = parseInt(m[1], 10) + parseInt(m[2], 10) / 60;
    return v >= 0 && v <= 24 ? v : fallback;
}
function decToHHMM(dec) {
    if (dec >= 24) return '24:00';
    const h = Math.floor(dec);
    const m = Math.round((dec - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// The five day phases keep their boundaries; the first starts at dayStart, the last ends at dayEnd
const DAY_PHASES_BASE = (typeof DAY_PHASES !== 'undefined') ? DAY_PHASES.map(p => Object.assign({}, p)) : [];

function applyDayHours() {
    let start = hhmmToDec(getPref('dayStart'), 6.5);
    let end = hhmmToDec(getPref('dayEnd'), 24);
    if (end - start < 4) { start = 6.5; end = 24; }
    CORTEX_DAY.start = start;
    CORTEX_DAY.end = end;
    if (typeof DAY_PHASES === 'undefined' || !DAY_PHASES_BASE.length) return;
    const next = [];
    DAY_PHASES_BASE.forEach((ph, idx) => {
        const s = idx === 0 ? start : Math.max(ph.startDec, start);
        const e = idx === DAY_PHASES_BASE.length - 1 ? end : Math.min(ph.endDec, end);
        if (e - s > 0.01) next.push(Object.assign({}, ph, { startDec: s, endDec: e, start: decToHHMM(s), end: decToHHMM(e) }));
    });
    DAY_PHASES.length = 0;
    next.forEach(p => DAY_PHASES.push(p));
}

function inkFor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return lum > 0.55 ? '#000000' : '#ffffff';
}

const isDesktopApp = () => Boolean(window.__TAURI__);
// Transparent only means something in the desktop app (a web page has nothing behind it)
function isTransparentOn() { return isDesktopApp() && getPref('transparent') === true; }

// What Windows draws behind the glass window: its acrylic (the desktop blurred, also while you work
// in another window), or nothing (the desktop shows sharp through the app's tint). The older 'blur'
// effect is not used: on Windows 11 24H2+ it paints a flat grey, which is what looked opaque.
// The window is told it is dark, so acrylic never turns milky white under a dark theme.
let lastWindowEffect = null;
async function applyWindowEffect(on, blur) {
    const key = on ? (blur ? 'acrylic' : 'clear') : 'off';
    if (!isDesktopApp() || lastWindowEffect === key) return;
    lastWindowEffect = key;
    try {
        const w = window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow ? window.__TAURI__.window.getCurrentWindow() : null;
        if (!w) return;
        if (typeof w.clearEffects === 'function') await w.clearEffects().catch(() => {});
        if (!on || !blur || typeof w.setEffects !== 'function') return;
        if (typeof w.setTheme === 'function') await w.setTheme('dark').catch(() => {});
        await w.setEffects({ effects: ['acrylic'] });
    } catch (e) { console.warn('[prefs] glass effect', e); }
}

// T (or the Glass button): normal ↔ transparent, at the level fixed in Settings
function toggleTransparent(force = null) {
    if (!isDesktopApp()) { if (typeof showToast === 'function') showToast('Transparency is for the desktop app'); return; }
    const next = force === null ? !getPref('transparent') : Boolean(force);
    setPref('transparent', next, { rerender: false });
}

// Picking a theme brings its accent colour (you can change it after); Glass also turns transparency on
function setTheme(id) {
    const t = THEMES.find(x => x.id === id);
    if (!t) return;
    cortexPrefs.theme = t.id;
    cortexPrefs.accent = t.accent;
    if (t.glass && isDesktopApp()) cortexPrefs.transparent = true;
    cortexPrefs = normalizePrefs(cortexPrefs);
    savePrefs();
    applyPrefs({ rerender: true });
}

function applyPrefs(opts = {}) {
    const root = document.documentElement;
    const theme = getPref('theme');
    if (theme && theme !== 'terminal') root.dataset.theme = theme; else delete root.dataset.theme;
    const glass = isTransparentOn();
    if (glass) root.dataset.transparent = '1'; else delete root.dataset.transparent;
    root.style.setProperty('--bg-opacity', glass ? String(getPref('glassLevel')) : '1');
    applyWindowEffect(glass, getPref('glassBlur') !== false);
    if (window.CortexBackdrop) CortexBackdrop.themeChanged();
    document.querySelectorAll('[data-glass-toggle]').forEach(b => {
        b.hidden = !isDesktopApp();
        b.classList.toggle('is-on', glass);
        b.setAttribute('aria-pressed', String(glass));
        b.title = glass ? 'Transparent: on (T)' : 'Transparent: off (T)';
    });
    const accent = getPref('accent');
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-ink', inkFor(accent));
    root.dataset.width = getPref('width');
    root.dataset.density = getPref('density');
    root.dataset.surface = getPref('surface');
    root.toggleAttribute('data-frost', getPref('surface') === 'frosted');
    root.dataset.corners = getPref('corners');
    root.dataset.colours = getPref('colours');
    root.dataset.nav = getPref('nav');
    root.style.setProperty('--clear', String(getPref('glassClear')));
    if (window.CortexGlass) CortexGlass.refresh();
    applyDayHours();
    if (opts.rerender) {
        ['renderNavChrome', 'renderWeeklyPlanner', 'renderDayPlannerModule', 'renderTodayModule', 'renderHudPod'].forEach(fn => {
            try { if (typeof window[fn] === 'function') window[fn](); } catch (e) { console.error('[prefs]', fn, e); }
        });
    }
}

window.getPref = getPref;
window.setPref = setPref;
window.applySyncedPrefs = applySyncedPrefs;
window.getCortexPrefs = syncedPrefs;          // what goes into the cloud: never this device's looks
window.isDevicePref = isDevicePref;
window.toggleTransparent = toggleTransparent;
window.setTheme = setTheme;

applyPrefs();
// the header buttons exist only once the page is built
window.addEventListener('DOMContentLoaded', () => applyPrefs());
