// --- src/sw.js ---
// Service Worker v11 (the offline copy for the phone / PWA)
// - Off on the Windows app (Tauri) and on localhost (see cloud-sync.js)
// - OPENS AT ONCE from the copy on the device, never waiting for the network.
// - Keeps up with ONE small request: on opening it reads version.json (what the site is made of,
//   file by file with its sha256, scripts/stage.mjs) and downloads only the files that changed,
//   all of them before any is used: the next opening has the new version, whole. Before v11 every
//   opening downloaded and rewrote the ~100 files again (stale-while-revalidate).
// - Without a version.json (an old site, a test server) it falls back to stale-while-revalidate.
// - First visit / a file not saved yet: network, then saved.
//
// IMPORTANT: when you add a JS/CSS file to the app, add it here too and raise CACHE_NAME.

const CACHE_NAME = 'cortex-os-cache-v56';

const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './assets/icon-180.png',
    './assets/icon-512.png',
    './css/fonts.css',
    './fonts/jetbrains-mono-latin-480c06.woff2',
    './fonts/jetbrains-mono-latin-ext-ba1653.woff2',
    './fonts/space-mono-latin-0319ea.woff2',
    './fonts/space-mono-latin-e04b1d.woff2',
    './fonts/space-mono-latin-ext-1badec.woff2',
    './fonts/space-mono-latin-ext-3c18ea.woff2',
    './fonts/vt323-latin-bf1924.woff2',
    './fonts/vt323-latin-ext-d700ec.woff2',
    './css/base.css',
    './css/layout.css',
    './css/features.css',
    './css/money.css',
    './css/health.css',
    './css/planning.css',
    './css/settings.css',
    './css/focus.css',
    './css/skin.css',
    './css/command.css',
    './css/today.css',
    './css/calendar.css',
    './css/uni.css',
    './css/notes.css',
    './css/arrange.css',
    './js/core/boot.js',
    './js/core/keyguard.js',
    './js/core/icons.js',
    './js/core/state.js',
    './js/core/prefs.js',
    './js/core/glass.js',
    './js/core/motion.js',
    './js/core/notes-store.js',
    './js/core/sync-merge.js',
    './js/core/cloud-sync.js',
    './js/core/cloud-account.js',
    './js/core/devices.js',
    './js/core/realtime.js',
    './js/core/desktop.js',
    './js/core/reminders.js',
    './js/core/bank.js',
    './js/core/apple-caldav.js',
    './js/core/apple-calendar.js',
    './js/core/anki-link.js',
    './js/core/cards.js',
    './js/core/workspace.js',
    './js/core/dsl.js',
    './js/core/nl-parser.js',
    './js/core/search.js',
    './js/core/external-bridge.js',
    './js/core/mobile-touch.js',
    './js/modules/modals.js',
    './js/modules/calendar.js',
    './js/modules/tasks.js',
    './js/modules/notes-md.js',
    './js/modules/notes.js',
    './js/modules/notes-writing.js',
    './js/modules/notes-graph.js',
    './js/modules/notes-ai.js',
    './js/modules/notes-markdown.js',
    './js/modules/calendar-sync.js',
    './js/modules/planner.js',
    './js/modules/focus.js',
    './js/modules/focus-view.js',
    './js/modules/study.js',
    './js/modules/study-draft.js',
    './js/modules/diet.js',
    './js/modules/meals.js',
    './js/modules/day-side.js',
    './js/modules/backdrop-engine.js',
    './js/modules/backdrop.js',
    './js/modules/gym.js',
    './js/modules/money-engine.js',
    './js/modules/money.js',
    './js/modules/uni.js',
    './js/modules/uni-view.js',
    './js/modules/links.js',
    './js/modules/reading.js',
    './js/modules/anki.js',
    './js/modules/anki-review.js',
    './js/modules/next.js',
    './js/modules/today.js',
    './js/modules/review.js',
    './js/core/iphone-bridge.js',
    './js/core/claude-link.js',
    './js/core/usage.js',
    './js/core/navigator.js',
    './js/core/arrange.js',
    './js/core/device-view.js',
    './js/core/settings-page.js',
    './js/core/help.js',
    './js/core/onboarding.js',
    './js/core/updates.js',
    './js/core/widgets.js',
    './desk.html',
    './js/core/desk.js',
    './css/desk.css',
    './js/core/feedback.js',
    './css/shell.css',
    './css/ui.css',
    './js/ai/gemini-agent.js',
    './js/ai/terminal-ui.js',
    './js/ai/palette.js',
    './js/ai/assistant.js',
    './css/ai.css',
    './css/anki.css',
    // Formulas in the notes
    'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css',
    'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js',
    'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            // the version first, the files after: if the site changes in between, the copy is newer
            // than what it says, and the next check only downloads again what changed
            const version = await fetch('./version.json', { cache: 'no-store' }).then((r) => (r.ok ? r : null)).catch(() => null);
            const all = await Promise.allSettled(CORE_ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
            // our files are all there: from now on version.json says what changes (checkForUpdate).
            // The CDN's (KaTeX) can miss: they are fetched again when a formula needs them.
            if (version && all.every((r, i) => r.status === 'fulfilled' || !CORE_ASSETS[i].startsWith('./'))) await cache.put(new URL('./version.json', self.registration.scope).href, version);
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.map((k) => (k !== CACHE_NAME ? caches.delete(k) : undefined)))
        )
    );
    self.clients.claim();
});

function isBypassed(url) {
    return (
        !url.protocol.startsWith('http') ||
        url.hostname.includes('tauri.localhost') ||
        url.hostname.includes('api.github.com') ||
        url.hostname.endsWith('supabase.co') ||
        url.hostname.includes('githubusercontent.com') ||
        url.hostname.includes('googleapis.com') ||
        url.hostname.includes('script.google.com')
    );
}

// Scarica dalla rete e aggiorna la copia salvata
function refresh(req, cacheKey) {
    return fetch(req, { cache: 'no-cache' }).then((resp) => {
        if (resp && resp.ok) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(cacheKey || req, clone));
        }
        return resp;
    });
}

// Copia salvata subito (aggiornata in sottofondo); rete solo se non c'e' ancora
function staleWhileRevalidate(event, req, cacheKey) {
    return caches.match(cacheKey || req).then((cached) => {
        const network = refresh(req, cacheKey).catch(() => null);
        if (cached) {
            event.waitUntil(network);
            return cached;
        }
        return network.then((resp) => resp || new Response('Offline', { status: 503, statusText: 'Offline' }));
    });
}

// The copy on the device, and the network only for what is not there yet
function cacheFirst(req, cacheKey) {
    return caches.match(cacheKey || req).then((cached) => cached || fetch(req).then((resp) => {
        // ours, and KaTeX's files (fonts included) from the CDN: their address carries the version, they never change
        const u = new URL(req.url);
        if (resp && resp.ok && (u.origin === self.location.origin || u.hostname === 'cdn.jsdelivr.net')) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(cacheKey || req, clone));
        }
        return resp;
    }).catch(() => new Response('Offline', { status: 503, statusText: 'Offline' })));
}

// ------------------------------------------------------------------
// Keeping up: version.json says what changed
// ------------------------------------------------------------------
const VERSION_URL = new URL('./version.json', self.registration.scope).href;
const CORE_SET = new Set(CORE_ASSETS.filter((u) => u.startsWith('./')).map((u) => new URL(u, self.registration.scope).href));
let versioned = null;          // is there a version.json in the copy? (null = not looked yet)
let checking = null;
let lastCheck = 0;

function hasVersion() {
    if (versioned !== null) return Promise.resolve(versioned);
    return caches.open(CACHE_NAME).then((c) => c.match(VERSION_URL)).then((r) => (versioned = Boolean(r)));
}

function checkForUpdate() {
    if (checking) return checking;
    if (Date.now() - lastCheck < 60 * 1000) return Promise.resolve();
    lastCheck = Date.now();
    checking = (async () => {
        const cache = await caches.open(CACHE_NAME);
        let resp, fresh;
        try {
            resp = await fetch(VERSION_URL, { cache: 'no-store' });
            if (!resp.ok) return;
            fresh = await resp.clone().json();
        } catch (e) { return; }                         // offline: try again next time
        if (!fresh || typeof fresh.files !== 'object') return;
        const oldResp = await cache.match(VERSION_URL);
        const old = oldResp ? await oldResp.json().catch(() => null) : null;
        if (old && old.builtAt === fresh.builtAt) return;
        const before = (old && old.files) || {};
        const kept = new Set((await cache.keys()).map((r) => r.url));
        // the files the app keeps, that changed (or that we don't have yet)
        const changed = Object.keys(fresh.files)
            .map((path) => ({ path, url: new URL(path, self.registration.scope).href }))
            .filter((f) => (CORE_SET.has(f.url) || kept.has(f.url)) && (fresh.files[f.path] !== before[f.path] || !kept.has(f.url)));
        // all of them first, then all into the copy: never half a new version
        const got = await Promise.all(changed.map((f) => fetch(f.url, { cache: 'reload' }).then((r) => (r.ok ? r : null)).catch(() => null)));
        if (got.some((r) => !r)) return;
        await Promise.all(got.map((r, i) => cache.put(changed[i].url, r)));
        if (changed.some((f) => f.path === 'index.html')) await cache.put(new URL('./', self.registration.scope).href, (await cache.match(new URL('./index.html', self.registration.scope).href)).clone());
        await cache.put(VERSION_URL, resp);
        versioned = true;
        if (old && changed.length) {
            const clients = await self.clients.matchAll({ type: 'window' });
            clients.forEach((c) => c.postMessage({ type: 'cortex:updated', files: changed.length }));
        }
    })().finally(() => { checking = null; });
    return checking;
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (isBypassed(url)) return;
    if (url.href === VERSION_URL) return;           // always from the network (checkForUpdate)

    if (req.mode === 'navigate') {
        // La pagina principale e' sempre index.html (anche con ?v=... o #...)
        event.respondWith(hasVersion().then((v) => (v ? cacheFirst(req, './index.html') : staleWhileRevalidate(event, req, './index.html'))));
        event.waitUntil(checkForUpdate());
        return;
    }
    event.respondWith(hasVersion().then((v) => (v ? cacheFirst(req, null) : staleWhileRevalidate(event, req, null))));
});
