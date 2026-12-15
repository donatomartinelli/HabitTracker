// --- js/core/prefs.js ---
// PERSONAL PREFERENCES (Settings → Appearance / Today / Focus & study)
//
// One object, saved under 'cortex_prefs' and synced with the account like the rest of the data.
//   dayStart / dayEnd   → where every timeline starts and ends (was fixed at 06:30–24:00)
//   width / density     → content centred or full width; compact or comfortable rows
//   surface / glassClear → what the cards are made of: liquid glass, frosted glass or solid; how clear the glass is
//   corners / colours   → square, soft or round; course colours as small marks, as full blocks, or none
//   dock                → which sections the dock holds (empty: it follows what you use)
//   hidden              → the modules switched off on this device: { gym: false, notes: true } (js/core/navigator.js)
//   todayStrip          → the strip of the day at the top of Today
//   todayCards          → the cards of Today: which ones, where and how big (js/core/cards.js)
//   studyLenPicks / studySplitMemo → what study windows learn from your choices (session length, split)
//   backdrop            → the moving background, on/off and its settings (js/modules/backdrop.js)
//   theme               → terminal (black) or glass
//   transparent / glassLevel / glassBlur → desktop app: glass window on/off (T), how much tint it keeps,
//                         and whether Windows blurs what is behind (acrylic) or it shows sharp
//   hudCards / hudCompact → what the desktop HUD (H) shows, in which order; compact = timer and search only
//   deskLook            → the widgets and the dock on the Windows desktop: like Cortex (follow), or their own
//                         glass, clearness and corners (js/core/widgets.js, Settings → Desktop)
//
// Three parts:
//   LOOK_KEYS     how Cortex looks here: theme, font, cards, dock, background… The phone, the tablet and the
//                 computer each have their own, and all three are in the synced data (looks.phone, looks.tablet,
//                 looks.computer): that is how the computer can change the other two (js/core/device-view.js)
//   MACHINE_KEYS  what only means something on this machine: glass window, HUD, reminders. Never synced
//   the rest      day hours, start screen, study memory…: the same everywhere
// In memory they are one flat object (getPref / setPref). 'cortex_prefs_device' keeps the first two here too.
// Loaded right after state.js, before the modules that draw timelines.

const PREFS_KEY = 'cortex_prefs';
const DEVICE_PREFS_KEY = 'cortex_prefs_device';
const MACHINE_KEYS = ['transparent', 'glassLevel', 'glassBlur', 'notify', 'hudCards', 'hudCompact'];
const LOOK_KEYS = ['theme', 'font', 'width', 'density', 'backdrop', 'planMeals', 'planTrips', 'adapt', 'surface', 'glassClear', 'corners', 'colours', 'dock', 'todayStrip', 'todayCards', 'hidden'];
const DEVICE_PREF_KEYS = [...MACHINE_KEYS, ...LOOK_KEYS];
const LOOK_KINDS = ['phone', 'tablet', 'computer'];
const MY_KIND = window.CortexDevices ? CortexDevices.kind() : 'computer';
// What a device hides until you say otherwise: on the phone Notes is written on the computer (asked on 2026-12-15)
const defaultHiddenOf = (kind) => (kind === 'phone' ? { notes: true } : {});
const pickPrefs = (obj, keys) => { const o = {}; keys.forEach(k => { if (obj && obj[k] !== undefined) o[k] = obj[k]; }); return o; };
const omitPrefs = (obj, keys) => { const o = Object.assign({}, obj || {}); keys.forEach(k => delete o[k]); return o; };

// x, w = where the card starts and how wide it is, on a grid of 12 columns (js/core/cards.js).
// On the phone there is one column, in this order. Any view of Cortex can be a card too: 'mod:' + its key.
const TODAY_CARD_DEFS = [
    { key: 'now',      label: 'What to do now',  desc: 'The time you have, what fits in it, and the running timer. Always at the top', top: true },
    { key: 'tasks',    label: 'Tasks',           desc: 'Everything active today', x: 0, w: 7 },
    { key: 'timeline', label: 'The day',         desc: 'The day hour by hour, with what fits in the gaps', x: 7, w: 5 },
    { key: 'study',    label: 'Study windows',   desc: 'Where and when you study today, with the session plan', x: 0, w: 7 },
    { key: 'coming',   label: 'Coming up',       desc: 'Gym, exams and bills that are close', x: 7, w: 5 },
    { key: 'week',     label: 'Week priorities', desc: 'The three things you picked for this week', x: 0, w: 7 },
    { key: 'meals',    label: 'Meals',           desc: 'What to eat and when, with calories eaten', x: 7, w: 5 },
    { key: 'routines', label: 'Routines',        desc: 'Collapsible routine checklists', x: 0, w: 7 },
    { key: 'stats',    label: 'Numbers',         desc: 'Streak, focus hours and free money', x: 7, w: 5 }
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

// Two looks, both dark
const THEMES = [
    { id: 'terminal', label: 'Terminal', bg: '#000000', fg: '#ffffff', dim: '#777777' },
    { id: 'glass',    label: 'Glass',    bg: '#0b0e14', fg: '#f3f6fb', dim: '#8590a3', glass: true }
];

// What the cards are made of (css/skin.css)
const SURFACES = [
    { id: 'liquid',  label: 'Liquid glass', desc: 'Clear, with a bright rim that bends what is behind it' },
    { id: 'frosted', label: 'Frosted',      desc: 'Softer: blurs what is behind it' },
    { id: 'solid',   label: 'Solid',        desc: 'Nothing shows through' }
];

// A card as it comes: where it sits, how wide it is. A view of another section gets a fixed height (it scrolls inside)
function newCard(key) {
    const d = TODAY_CARD_DEFS.find(c => c.key === key);
    if (d && d.top) return { key, on: true };
    return d ? { key, on: true, x: d.x, w: d.w, h: 0 } : { key, on: true, x: 0, w: 7, h: 400 };
}
// One entry for each card. Two devices with different versions used to merge their lists into one with
// every card twice: the entry that knows its place wins, the others go.
function oncePerKey(list, ok) {
    const all = (Array.isArray(list) ? list : []).filter(c => c && typeof c.key === 'string' && ok(c));
    const worth = (c) => (Number.isFinite(c.x) ? 2 : c.col ? 1 : 0);
    const best = new Map();
    all.forEach(c => { if (!best.has(c.key) || worth(c) > worth(best.get(c.key))) best.set(c.key, c); });
    return all.filter(c => best.get(c.key) === c);
}

const PREFS_DEFAULTS = {
    startScreen: 'last',        // 'last' | a section key (today, plan, notes, ...)
    dayStart: '06:30',
    dayEnd: '24:00',
    width: 'centered',          // 'centered' | 'full'
    density: 'comfortable',     // 'comfortable' | 'compact'
    surface: 'liquid',          // 'liquid' | 'frosted' | 'solid' — per device, like the five below
    glassClear: 0.5,            // how clear the glass is (0 – 1)
    corners: 'soft',            // 'square' | 'soft' | 'round'
    colours: 'quiet',           // course and task colours: 'quiet' (small marks) | 'full' (blocks) | 'mono'
    dock: [],                   // the sections in the dock, in order; empty = the ones you use most
    todayStrip: true,
    todayCards: TODAY_CARD_DEFS.map(c => newCard(c.key)),
    studyLenPicks: {},          // session length (30/45/60) → how many times you picked it (js/modules/study.js)
    studySplitMemo: {},         // set of tasks → how you split the time last time
    planMeals: true,            // Plan → Day: the column of the meals beside the timeline — per device
    planTrips: true,            // Plan → Day: the trains and buses in their column beside the timeline — per device
    ghostKinds: ['study', 'transport', 'other'],   // the order of the kinds of places and timetables
    hidden: defaultHiddenOf(MY_KIND),   // modules switched off on this device
    notify: true,               // reminders (study window soon, session done, break over): js/core/reminders.js — per device
    hudCards: HUD_CARD_DEFS.map(c => ({ key: c.key, on: c.def })),
    hudCompact: false,
    theme: 'terminal',
    font: 'vt323',              // 'vt323' | 'jetbrains' | 'space' | 'classic'
    looks: {},                  // { phone, tablet, computer }: the LOOK_KEYS of each
    transparent: false,         // desktop app: glass window
    glassLevel: 0.35,           // how much of the theme's tint stays when transparent (0.1 – 0.9)
    glassBlur: true,            // true = Windows acrylic blurs what is behind; false = it shows sharp through the tint
    adapt: true,                // the dock follows what you use (js/core/usage.js) — per device
    deskLook: { follow: true, surface: 'liquid', glassClear: 0.5, corners: 'soft' },   // the desktop widgets (Windows)
    backdrop: { on: false }     // the moving background (js/modules/backdrop.js fills in the rest)
};

// Where every timeline starts/ends, in decimal hours. planner.js and tasks.js read it.
var CORTEX_DAY = { start: 6.5, end: 24 };

const plainObj = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));

let cortexPrefs = (function () {
    const read = (key) => { try { return JSON.parse(cortexStore.getItem(key) || 'null'); } catch (e) { return null; } };
    const synced = read(PREFS_KEY) || {};
    const looks = plainObj(synced.looks) ? synced.looks : {};
    // what this device kept for itself until now; the cards of Today used to be the same everywhere
    const here = window.CortexGuest ? {} : read(DEVICE_PREFS_KEY);
    const device = plainObj(here) ? here : pickPrefs(synced, DEVICE_PREF_KEYS);
    if (device.todayCards === undefined) device.todayCards = synced.todayCards;
    if (device.font === undefined && !window.CortexGuest) { try { device.font = localStorage.getItem('cortex_font') || undefined; } catch (e) { /* the default one */ } }
    return normalizePrefs(Object.assign({}, PREFS_DEFAULTS, omitPrefs(synced, DEVICE_PREF_KEYS), pickPrefs(device, DEVICE_PREF_KEYS), pickPrefs(looks[MY_KIND], LOOK_KEYS)));
})();

// The dock: sections in order, at most four. Health became Gym and Food (December 2026)
function splitHealth(list) {
    if (!Array.isArray(list)) return [];
    return list.flatMap(k => (k === 'health' ? ['gym', 'food'] : [k]))
        .filter((k, i, a) => typeof k === 'string' && k !== 'today' && a.indexOf(k) === i).slice(0, 4);
}
function plainHidden(v) {
    const out = {};
    if (plainObj(v)) Object.entries(v).forEach(([k, on]) => { if (/^[a-z_]+$/.test(k) && typeof on === 'boolean') out[k] = on; });
    return out;
}

function normalizePrefs(p) {
    const out = Object.assign({}, PREFS_DEFAULTS, p || {});
    // Today cards: keep the saved order, add cards that did not exist when it was saved
    const known = new Set(TODAY_CARD_DEFS.map(c => c.key));
    const list = oncePerKey(out.todayCards, c => known.has(c.key) || /^mod:[a-z_]+$/.test(c.key));
    TODAY_CARD_DEFS.forEach((def, i) => {
        if (!list.some(c => c.key === def.key)) {
            // new card: insert it after the card that precedes it in the default order
            const prevKey = i > 0 ? TODAY_CARD_DEFS[i - 1].key : null;
            const at = prevKey ? list.findIndex(c => c.key === prevKey) + 1 : 0;
            list.splice(Math.max(0, at), 0, newCard(def.key));
        }
    });
    out.todayCards = list.map(c => {
        const def = newCard(c.key);
        if (def.x === undefined) return { key: c.key, on: c.on !== false };      // the top has no place of its own
        // before the grid there were two columns
        const was = c.col === 'main' ? { x: 0, w: 7 } : c.col === 'side' ? { x: 7, w: 5 } : def;
        const num = (v, lo, hi, other) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : other);
        const w = num(c.w, 3, 12, was.w);
        return { key: c.key, on: c.on !== false, x: num(c.x, 0, 12 - w, Math.min(was.x, 12 - w)), w, h: c.h ? num(c.h, 120, 1600, def.h) : def.h };
    });
    // HUD cards: same idea (new cards come in switched off unless they are on by default)
    const hudKnown = new Set(HUD_CARD_DEFS.map(c => c.key));
    const hud = oncePerKey(out.hudCards, c => hudKnown.has(c.key));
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
    if (!['centered', 'full'].includes(out.width)) out.width = PREFS_DEFAULTS.width;
    if (!['comfortable', 'compact'].includes(out.density)) out.density = PREFS_DEFAULTS.density;
    const oneOf = (key, list) => { if (!list.includes(out[key])) out[key] = PREFS_DEFAULTS[key]; };
    oneOf('surface', SURFACES.map(s => s.id));
    oneOf('corners', ['square', 'soft', 'round']);
    oneOf('colours', ['quiet', 'full', 'mono']);
    const gc = Number(out.glassClear);
    out.glassClear = Number.isFinite(gc) ? Math.max(0, Math.min(1, Math.round(gc * 100) / 100)) : PREFS_DEFAULTS.glassClear;
    const dl = plainObj(out.deskLook) ? out.deskLook : {};
    out.deskLook = {
        follow: dl.follow !== false,
        surface: SURFACES.some(x => x.id === dl.surface) ? dl.surface : 'liquid',
        glassClear: typeof dl.glassClear === 'number' && Number.isFinite(dl.glassClear) ? Math.max(0, Math.min(1, Math.round(dl.glassClear * 100) / 100)) : 0.5,
        corners: ['square', 'soft', 'round'].includes(dl.corners) ? dl.corners : 'soft'
    };
    out.dock = splitHealth(out.dock);
    if (out.startScreen === 'health') out.startScreen = 'gym';
    out.hidden = plainHidden(out.hidden);
    out.todayStrip = out.todayStrip !== false;
    const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.assign({}, v) : {});
    out.planMeals = out.planMeals !== false;
    out.adapt = out.adapt !== false;
    out.planTrips = out.planTrips !== false;
    delete out.planGhosts;          // the ghost layer chips of Plan → Day are gone (December 2026)
    const kinds = ['study', 'transport', 'other'];
    const picked = Array.isArray(out.ghostKinds) ? out.ghostKinds.filter((k, i, a) => kinds.includes(k) && a.indexOf(k) === i) : [];
    out.ghostKinds = [...picked, ...kinds.filter(k => !picked.includes(k))];
    out.studyLenPicks = plain(out.studyLenPicks);
    out.studySplitMemo = plain(out.studySplitMemo);
    out.backdrop = plain(out.backdrop);
    if (!['vt323', 'jetbrains', 'space', 'classic'].includes(out.font)) out.font = PREFS_DEFAULTS.font;
    const looks = plain(out.looks);
    out.looks = {};
    LOOK_KINDS.forEach(k => {
        if (!plainObj(looks[k])) return;
        const look = pickPrefs(looks[k], LOOK_KEYS);
        if (look.dock !== undefined) look.dock = splitHealth(look.dock);
        if (look.hidden !== undefined) look.hidden = plainHidden(look.hidden);
        out.looks[k] = look;
    });
    // settings that are gone: fixed study rhythms, the accent colour, the side menu, the focus animations, the big clock
    ['studyRhythm', 'studyOrder', 'studyCustomWork', 'studyCustomBreak', 'studyStylePicks', 'studyLenShift',
        'accent', 'nav', 'focusAnim', 'focusShowTime', 'focusShowTimeHome', 'focusBackdrop', 'todayClock', 'fieldInFocus'].forEach(k => delete out[k]);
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

// What goes into the synced data: everything but this machine's own, with the looks of all three
const syncedPrefs = () => omitPrefs(cortexPrefs, DEVICE_PREF_KEYS);
const isDevicePref = (key) => DEVICE_PREF_KEYS.includes(key);

function storePrefs() {
    const synced = JSON.stringify(syncedPrefs());
    const changed = synced !== cortexStore.getItem(PREFS_KEY);
    cortexStore.setItem(PREFS_KEY, synced);
    cortexStore.setItem(DEVICE_PREFS_KEY, JSON.stringify(pickPrefs(cortexPrefs, DEVICE_PREF_KEYS)));
    return changed;
}

function savePrefs() {
    const was = cortexPrefs.looks[MY_KIND] || {}, now = pickPrefs(cortexPrefs, LOOK_KEYS);
    cortexPrefs.looks = Object.assign({}, cortexPrefs.looks, { [MY_KIND]: JSON.parse(JSON.stringify(now)) });
    const changed = storePrefs();
    // the phone or the tablet shown on the computer: it hands over what you changed, the computer saves it
    if (window.CortexGuest) {
        const patch = {};
        LOOK_KEYS.forEach(k => { if (JSON.stringify(now[k]) !== JSON.stringify(was[k] !== undefined ? was[k] : guestStart[k])) patch[k] = now[k]; });
        if (Object.keys(patch).length) CortexGuest.saveLook(JSON.parse(JSON.stringify(patch)));
        return;
    }
    if (changed && typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
}
const guestStart = window.CortexGuest ? JSON.parse(JSON.stringify(pickPrefs(cortexPrefs, LOOK_KEYS))) : null;

// The computer changes how the phone or the tablet looks. Only what you touched is written: the rest
// stays as that device has it, also when it has not told its own look yet
function saveLookOf(kind, patch) {
    if (!LOOK_KINDS.includes(kind) || kind === MY_KIND) return;
    const looks = cortexPrefs.looks;
    cortexPrefs.looks = Object.assign({}, looks, { [kind]: Object.assign({}, looks[kind], pickPrefs(patch, LOOK_KEYS)) });
    if (storePrefs() && typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
}

// Called by cloud sync when another device changed the preferences
function applySyncedPrefs(obj) {
    if (!plainObj(obj)) return;
    const looks = plainObj(obj.looks) ? obj.looks : cortexPrefs.looks;
    const before = cortexPrefs;
    cortexPrefs = normalizePrefs(Object.assign({}, cortexPrefs, omitPrefs(obj, DEVICE_PREF_KEYS), { looks }, pickPrefs(looks[MY_KIND], LOOK_KEYS)));
    storePrefs();
    applyPrefs({ rerender: true });
    if (window.CortexBackdrop && JSON.stringify(before.backdrop) !== JSON.stringify(cortexPrefs.backdrop)) CortexBackdrop.apply();
}
// After a sync: the others get to know how this one looks (once, and when a new setting appears)
document.addEventListener('cortex:synced', () => {
    const mine = cortexPrefs.looks[MY_KIND];
    if (!mine || LOOK_KEYS.some(k => mine[k] === undefined)) savePrefs();
});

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

// Glass also turns the transparent window on (desktop app)
function setTheme(id) {
    const t = THEMES.find(x => x.id === id);
    if (!t) return;
    cortexPrefs.theme = t.id;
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
    const font = getPref('font');
    if (font !== 'vt323') root.dataset.font = font; else delete root.dataset.font;
    if (!window.CortexGuest) { try { localStorage.setItem('cortex_font', font); } catch (e) { /* index.html reads it before the first paint */ } }
    root.dataset.width = getPref('width');
    root.dataset.density = getPref('density');
    // a widget or the dock on the desktop may have a look of its own (Settings → Desktop)
    const desk = window.CortexWidget && getPref('deskLook');
    const own = (key) => (desk && desk.follow === false ? desk[key] : getPref(key));
    root.dataset.surface = own('surface');
    root.toggleAttribute('data-frost', own('surface') === 'frosted');
    root.dataset.corners = own('corners');
    root.dataset.colours = getPref('colours');
    root.style.setProperty('--clear', String(own('glassClear')));
    if (window.CortexGlass) CortexGlass.refresh();
    applyDayHours();
    if (opts.rerender) {
        ['afterModulesChanged', 'renderWeeklyPlanner', 'renderDayPlannerModule', 'renderHudPod'].forEach(fn => {
            try { if (typeof window[fn] === 'function') window[fn](); } catch (e) { console.error('[prefs]', fn, e); }
        });
    }
}

window.getPref = getPref;
window.setPref = setPref;
window.applySyncedPrefs = applySyncedPrefs;
window.getCortexPrefs = syncedPrefs;          // what goes into the cloud
window.saveLookOf = saveLookOf;
window.isDevicePref = isDevicePref;
window.defaultHiddenOf = defaultHiddenOf;
window.toggleTransparent = toggleTransparent;
window.setTheme = setTheme;

applyPrefs();
// the header buttons exist only once the page is built
window.addEventListener('DOMContentLoaded', () => applyPrefs());
