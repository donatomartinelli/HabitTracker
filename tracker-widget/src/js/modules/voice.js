// --- js/modules/voice.js ---
// VOICE: talk, and Cortex turns what you said into things to add.
//
//   1. Record: the ● button in the header (phone or computer), Alt+Shift+R on the computer, the
//      Voice tab in Today, a file from your phone's recorder app, or the Sony recorder plugged into
//      the computer (js/ai/gemini-agent.js).
//   2. Gemini transcribes it with your key; the transcript also goes to Notes → "Registrazioni".
//   3. Gemini reads the transcript and proposes actions as Cortex commands (js/core/dsl.js): tasks
//      with their date, events, expenses, notes, exam dates…
//   4. Nothing goes in by itself: the proposals wait in Today (card on top) and in Today → Voice,
//      each with Add / Edit / Skip. A notification says when they are ready, on every device.
//
// Synced: voiceInbox (js/core/state.js). The audio itself stays on the device that recorded it, only
// until it has been transcribed (IndexedDB, so a failed transcription can be retried).

(function () {
    'use strict';

    const MAX_ITEMS = 80;
    const MAX_MINUTES = 60;
    const SEEN_KEY = 'cortex_voice_seen';
    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
    const say = (m) => { if (typeof showToast === 'function') showToast(m); };
    const pad = (n) => String(n).padStart(2, '0');
    const fmtDur = (s) => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
    const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const deviceKind = () => (window.__TAURI__ ? 'computer' : /android|iphone|ipad|mobile/i.test(navigator.userAgent) ? 'phone' : 'computer');

    let rec = null;            // { recorder, stream, chunks, started, timer, wake }
    let openTranscripts = new Set();
    let editing = null;        // 'itemId:actionId'
    let showDone = false;
    const working = new Set(); // items this device is processing now

    const inbox = () => (typeof voiceInbox !== 'undefined' && Array.isArray(voiceInbox) ? voiceInbox : []);
    function save() {
        if (typeof voiceInbox === 'undefined') return;
        voiceInbox = inbox().slice(-MAX_ITEMS);
        if (typeof persistKeysMap === 'function') persistKeysMap({ 'cortex_voice_inbox': voiceInbox });
        if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
    }
    function patch(id, fields) {
        voiceInbox = inbox().map(it => (it.id === id ? Object.assign({}, it, fields) : it));
        save();
        repaint();
    }
    const find = (id) => inbox().find(it => it.id === id);
    const hasKey = () => typeof getAvailableGeminiKeys === 'function' && getAvailableGeminiKeys().length > 0;

    // ------------------------------------------------------------------ audio kept until transcribed (this device only)
    const idb = (() => {
        let dbp = null;
        const open = () => dbp || (dbp = new Promise((res, rej) => {
            const r = indexedDB.open('cortex-voice', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('audio');
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        }));
        const tx = async (mode, fn) => {
            const db = await open();
            return new Promise((res, rej) => {
                const t = db.transaction('audio', mode);
                const out = fn(t.objectStore('audio'));
                t.oncomplete = () => res(out && out.result);
                t.onerror = () => rej(t.error);
            });
        };
        return {
            put: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => {}),
            get: (k) => tx('readonly', s => s.get(k)).catch(() => null),
            del: (k) => tx('readwrite', s => s.delete(k)).catch(() => {})
        };
    })();

    // ------------------------------------------------------------------ recording
    function pickMime() {
        const want = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];
        if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
        return want.find(t => MediaRecorder.isTypeSupported(t)) || '';
    }

    async function start() {
        if (rec) return;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
            say('[VOICE] This browser cannot record. Pick an audio file instead (Today → Voice).');
            return;
        }
        if (!hasKey()) {
            say('[VOICE] Add your Gemini key first (Settings → AI): it is what transcribes your voice.');
            if (typeof openSettingsModal === 'function') openSettingsModal('tab-ai');
            return;
        }
        let stream;
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
        catch (e) { say('[VOICE] No access to the microphone: allow it for Cortex and try again.'); return; }
        const mime = pickMime();
        const recorder = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 32000 }, mime ? { mimeType: mime } : {}));
        const chunks = [];
        recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onstop = () => finish(recorder, chunks);
        recorder.start(1000);
        rec = { recorder, stream, chunks, started: Date.now(), timer: setInterval(tick, 500), wake: null };
        // keep the phone screen on while it records (a locked phone can stop the recording)
        try { if (navigator.wakeLock) rec.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* not available */ }
        if (window.sysAudio && sysAudio.playClick) try { sysAudio.playClick(); } catch (e) { /* silent */ }
        tick();
        repaint();
    }

    function stop() { if (rec && rec.recorder.state !== 'inactive') rec.recorder.stop(); }
    function toggle() { if (rec) stop(); else start(); }

    function tick() {
        const secs = rec ? (Date.now() - rec.started) / 1000 : 0;
        document.querySelectorAll('[data-voice-rec]').forEach(b => {
            b.classList.toggle('is-rec', Boolean(rec));
            const label = b.querySelector('[data-voice-label]');
            if (label) label.textContent = rec ? `■ ${fmtDur(secs)}` : (b.dataset.voiceRec === 'big' ? '● Record' : '●');
            b.title = rec ? 'Stop and turn it into proposals' : 'Record a voice note (Alt+Shift+R on the computer)';
        });
        if (rec && secs > MAX_MINUTES * 60) { stop(); say(`[VOICE] Stopped at ${MAX_MINUTES} minutes.`); }
    }

    async function finish(recorder, chunks) {
        const r = rec;
        rec = null;
        if (r) {
            clearInterval(r.timer);
            r.stream.getTracks().forEach(t => t.stop());
            try { if (r.wake) await r.wake.release(); } catch (e) { /* gone */ }
        }
        tick();
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const secs = r ? Math.round((Date.now() - r.started) / 1000) : 0;
        if (!blob.size || secs < 1) { repaint(); return; }
        const now = new Date();
        const ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
        const name = `VOICE_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.${ext}`;
        addAudio(blob, { name, src: deviceKind(), dur: secs, at: now.toISOString() });
    }

    // A recording or a file: kept locally, then transcribed and read
    async function addAudio(blob, meta) {
        const item = { id: newId('vn_'), at: meta.at || new Date().toISOString(), src: meta.src || deviceKind(), name: meta.name || 'audio', dur: meta.dur || 0, status: 'transcribing', actions: [] };
        voiceInbox = inbox().concat([item]);
        save();
        await idb.put(item.id, blob);
        repaint();
        say('[VOICE] Got it: transcribing…');
        processAudio(item.id, blob);
    }

    async function processAudio(id, blob) {
        if (working.has(id)) return;
        working.add(id);
        try {
            patch(id, { status: 'transcribing', error: '', by: myDevice() });
            if (!blob) blob = await idb.get(id);
            if (!blob) throw new Error('The audio is no longer on this device.');
            const b64 = await blobToBase64(blob);
            const item = find(id) || {};
            const text = await transcribeBase64AudioWithGemini(b64, item.name || 'audio.webm', blob.type || 'audio/webm');
            if (!text || !text.trim()) throw new Error('Nothing was understood in the recording.');
            saveTranscriptNote(text, item);
            patch(id, { text: text.trim(), status: 'thinking' });
            await idb.del(id);
            working.delete(id);
            await think(id);
        } catch (e) {
            patch(id, { status: 'error', error: explain(e) });
            say('[VOICE] ' + explain(e));
        } finally { working.delete(id); }
    }

    // Already transcribed elsewhere (the Sony recorder pipeline): only read it for actions
    async function fromTranscript(text, meta) {
        if (!text || !text.trim()) return;
        meta = meta || {};
        const item = { id: newId('vn_'), at: meta.at || new Date().toISOString(), src: meta.src || 'recorder', name: meta.name || 'recording', dur: meta.dur || 0, status: 'thinking', text: text.trim(), actions: [] };
        voiceInbox = inbox().concat([item]);
        save();
        repaint();
        await think(item.id);
    }

    function explain(e) {
        const m = String((e && e.message) || e || '');
        if (/no gemini api key/i.test(m)) return 'Add your Gemini key in Settings → AI.';
        if (/quota|exhausted|429|rate/i.test(m)) return 'Gemini has hit its limit for now: press Retry in a few minutes.';
        if (/network|failed to fetch/i.test(m)) return 'No connection: press Retry when you are online.';
        return m.slice(0, 160);
    }
    const myDevice = () => (window.CortexDevices ? CortexDevices.deviceId() : '');

    function saveTranscriptNote(text, item) {
        if (typeof notesContent === 'undefined' || typeof noteCategories === 'undefined') return;
        const cat = 'Registrazioni';
        if (!noteCategories.includes(cat)) noteCategories.push(cat);
        const block = `=== [${(item.at || '').slice(0, 10) || todayStr} // ${item.name || 'voice'}] ===\n${text.trim()}`;
        notesContent[cat] = notesContent[cat] && notesContent[cat].trim() ? `${notesContent[cat]}\n\n${block}` : block;
        if (typeof saveData === 'function') saveData();
    }

    // ------------------------------------------------------------------ reading the transcript for actions
    const WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
    function dateContext() {
        const out = [];
        const base = typeof parseLocalDate === 'function' ? parseLocalDate(todayStr) : new Date();
        for (let i = 0; i < 14; i++) {
            const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
            out.push(`${WEEKDAYS[d.getDay()]} ${typeof formatDate === 'function' ? formatDate(d) : d.toISOString().slice(0, 10)}${i === 0 ? ' (oggi)' : i === 1 ? ' (domani)' : ''}`);
        }
        return out.join('; ');
    }

    async function extractActions(text) {
        const list = (v) => (Array.isArray(v) ? v : []).filter(Boolean);
        const tasks = list(typeof templates !== 'undefined' ? templates : []).filter(t => typeof isTaskActiveOnDate === 'function' && isTaskActiveOnDate(t, todayStr)).map(t => t.title).slice(0, 30).join(', ');
        const exams = (typeof uniData !== 'undefined' && Array.isArray(uniData.remainingExams)) ? uniData.remainingExams.map(c => c.name).join(', ') : '';
        const prompt = `Sei l'assistente di Cortex, l'app con cui organizzo studio, giornata, soldi e note. Questa è la trascrizione di una mia nota vocale (italiano). Proponi le azioni concrete da inserire in Cortex.

CONTESTO
- Calendario dei prossimi giorni: ${dateContext()}
- Compiti già attivi oggi: ${tasks || 'nessuno'}
- Categorie di spesa: ${list(typeof mCategories !== 'undefined' ? mCategories : []).join(', ') || 'Generale'}
- Esami ancora da dare: ${exams || 'nessuno'}
- Categorie di note: ${list(typeof noteCategories !== 'undefined' ? noteCategories : []).join(', ') || 'General'}

COMANDI CORTEX (sintassi esatta)
- "task [titolo] @YYYY-MM-DD" → una cosa da fare in un giorno preciso (usa @oggi o @domani se è oggi/domani)
- "todo [testo]" → una cosa da fare oggi, senza orario
- "event @YYYY-MM-DD [HH:MM-HH:MM o HH:MM 60m] [titolo]" → un appuntamento con orario
- "done [titolo di un compito attivo]" → se dico di aver finito un compito già attivo
- "out [importo] #[Categoria] [descrizione]" → una spesa già fatta (categoria con spazi: _ al posto degli spazi, es. #Ristoranti_e_bar)
- "in [importo] [descrizione]" → un'entrata già ricevuta
- "wish [cosa] [prezzo opzionale]" → una cosa che vorrei comprare
- "note [Categoria]: [testo]" → un'idea, un appunto o un'informazione da tenere (usa una categoria esistente se adatta, altrimenti "Idee")
- "weight [kg]" → il mio peso
- "appello [Esame] [YYYY-MM-DD] [HH:MM]" → una data d'esame
- "tassa [importo] [YYYY-MM-DD] [Titolo]" → una scadenza di tasse universitarie

REGOLE
- Solo quello che dico esplicitamente o che è chiaramente un impegno/intenzione mia; non inventare nulla.
- Le date relative ("venerdì", "tra due giorni", "la settimana prossima") diventano YYYY-MM-DD dal calendario sopra.
- Titoli brevi e chiari in italiano, come li scriverei io.
- Una cosa = un comando. Niente doppioni. Se non c'è niente da fare, "actions" è vuoto.
- "quote": le parole della trascrizione da cui viene l'azione (massimo 15 parole).
- "title": un titolo di 2-6 parole per la registrazione.

TRASCRIZIONE
"""
${text}
"""

Rispondi SOLO con JSON: {"title": "...", "actions": [{"cmd": "...", "quote": "..."}]}`;
        let raw = await callGeminiWithFallback([{ text: prompt }], { responseMimeType: 'application/json', temperature: 0.1 });
        raw = String(raw || '{}').replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        let parsed = {};
        try { parsed = JSON.parse(raw); } catch (e) { parsed = {}; }
        const actions = (Array.isArray(parsed.actions) ? parsed.actions : [])
            .map(a => (typeof a === 'string' ? { cmd: a } : a))
            .filter(a => a && typeof a.cmd === 'string' && a.cmd.trim())
            .map(a => ({ id: newId('va_'), cmd: a.cmd.trim(), quote: String(a.quote || '').slice(0, 160), st: 'new' }))
            .filter(a => typeof isValidDslCommand !== 'function' || isValidDslCommand(a.cmd));
        return { title: String(parsed.title || '').slice(0, 60), actions };
    }

    async function think(id) {
        const item = find(id);
        if (!item || !item.text) return;
        working.add(id);
        try {
            patch(id, { status: 'thinking', error: '' });
            const res = await extractActions(item.text);
            patch(id, { status: 'ready', title: res.title || '', actions: res.actions, readyAt: new Date().toISOString() });
            markSeen(id);
            announce(find(id), true);
        } catch (e) {
            patch(id, { status: 'error', error: explain(e) });
            say('[VOICE] ' + explain(e));
        } finally { working.delete(id); }
    }

    // Said to Siri on the iPhone ("Aggiungi a Cortex", supabase/functions/apple): already text, it waits
    // here as 'queued' until a device reads it — with Gemini like a voice note, or offline with the
    // command-bar parser (js/core/nl-parser.js); if neither understands it, it becomes a to-do.
    function processQueued() {
        inbox().filter(it => it.status === 'queued' && it.text && !working.has(it.id)).forEach(it => {
            if (hasKey()) { patch(it.id, { by: myDevice() }); think(it.id); }
            else readLocally(it.id);
        });
    }
    function readLocally(id) {
        const it = find(id);
        if (!it) return;
        let res = [];
        try {
            res = window.CortexNL ? CortexNL.interpret(it.text, {
                today: todayStr,
                noteCategories: typeof noteCategories !== 'undefined' ? noteCategories : [],
                learning: typeof nlLearning !== 'undefined' ? nlLearning : null
            }) : [];
        } catch (e) { res = []; }
        const best = (res || []).find(r => r && r.cmd && (typeof isValidDslCommand !== 'function' || isValidDslCommand(r.cmd)));
        const cmd = best ? best.cmd : `todo ${it.text}`;
        patch(id, {
            status: 'ready', title: it.text.slice(0, 48), readyAt: new Date().toISOString(),
            actions: [{ id: newId('va_'), cmd, quote: it.text.slice(0, 160), st: 'new' }]
        });
        markSeen(id);
        announce(find(id), true);
    }

    // ------------------------------------------------------------------ proposals
    function addAction(itemId, actionId, cmdOverride) {
        const item = find(itemId);
        if (!item) return;
        const a = (item.actions || []).find(x => x.id === actionId);
        if (!a) return;
        const cmd = (cmdOverride || a.cmd || '').trim();
        let ok = false;
        try { ok = typeof executeTerminalCommand === 'function' && executeTerminalCommand(cmd) !== false; } catch (e) { ok = false; }
        if (!ok) { say('[VOICE] Cortex did not understand that one: edit it and try again.'); return; }
        setAction(itemId, actionId, { st: 'added', cmd });
    }
    function setAction(itemId, actionId, fields) {
        voiceInbox = inbox().map(it => it.id !== itemId ? it : Object.assign({}, it, {
            actions: (it.actions || []).map(a => (a.id === actionId ? Object.assign({}, a, fields) : a))
        }));
        save();
        repaint();
    }
    function addAll(itemId) {
        const item = find(itemId);
        if (!item) return;
        (item.actions || []).filter(a => a.st === 'new').forEach(a => addAction(itemId, a.id));
    }
    function remove(itemId) {
        voiceInbox = inbox().filter(it => it.id !== itemId);
        idb.del(itemId);
        save();
        repaint();
    }
    async function retry(itemId) {
        const item = find(itemId);
        if (!item) return;
        if (item.text) { think(itemId); return; }
        const blob = await idb.get(itemId);
        if (!blob) { say('[VOICE] The audio was recorded on another device: retry from there.'); return; }
        processAudio(itemId, blob);
    }

    function pendingCount() {
        return inbox().reduce((n, it) => n + (it.status === 'ready' ? (it.actions || []).filter(a => a.st === 'new').length : 0), 0);
    }

    // ------------------------------------------------------------------ telling you
    function seen() { try { return new Set(JSON.parse(cortexStore.getItem(SEEN_KEY) || '[]')); } catch (e) { return new Set(); } }
    function markSeen(id) { const s = seen(); s.add(id); cortexStore.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200))); }

    function announce(item, here) {
        if (!item) return;
        const n = (item.actions || []).filter(a => a.st === 'new').length;
        const title = n ? `${n} proposal${n === 1 ? '' : 's'} from your voice note` : 'Voice note transcribed';
        const body = n ? (item.title || 'Open Today to add them') : `${item.title || 'Nothing to add'}: saved in Notes → Registrazioni`;
        say(`[VOICE] ${title}${n ? ': Today → Voice' : ''}`);
        const away = document.visibilityState !== 'visible' || !document.hasFocus();
        if ((away || !here) && n && window.CortexReminders && CortexReminders.notify) CortexReminders.notify(title, body, 'voice-' + item.id);
    }

    // proposals made on another device arrive with sync: say it here too (once)
    document.addEventListener('cortex:synced', () => {
        processQueued();
        const s = seen();
        inbox().forEach(it => {
            if (it.status === 'ready' && !s.has(it.id) && (it.actions || []).some(a => a.st === 'new')) {
                markSeen(it.id);
                if (Date.now() - Date.parse(it.readyAt || it.at) < 6 * 3600e3) announce(it, false);
            } else if (it.status === 'ready') markSeen(it.id);
        });
        repaint();
    });

    // a transcription that started on a device that then closed: let you retry it
    function sweepStale() {
        let changed = false;
        voiceInbox = inbox().map(it => {
            if ((it.status === 'transcribing' || it.status === 'thinking') && !working.has(it.id) && Date.now() - Date.parse(it.at) > 20 * 60e3 && it.by === myDevice()) {
                changed = true;
                return Object.assign({}, it, { status: 'error', error: 'Interrupted: press Retry.' });
            }
            return it;
        });
        if (changed) save();
    }

    // ------------------------------------------------------------------ drawing
    function repaint() {
        tick();
        if (document.getElementById('module-voice')) renderVoiceModule();
        const t = document.querySelector('#module-today [data-voice-card]');
        if (t && typeof renderTodayModule === 'function') renderTodayModule();
        else if (!t && pendingCount() && document.getElementById('module-today')?.offsetParent && typeof renderTodayModule === 'function') renderTodayModule();
        document.querySelectorAll('[data-voice-count]').forEach(el => { const n = pendingCount(); el.textContent = n ? String(n) : ''; el.hidden = !n; });
    }

    function actionRow(it, a, compact) {
        const key = `${it.id}:${a.id}`;
        const preview = typeof getCommandPreview === 'function' ? getCommandPreview(a.cmd) : a.cmd;
        if (editing === key) {
            return `<div class="vx-action is-edit" data-item="${esc(it.id)}" data-action="${esc(a.id)}">
                <input type="text" class="form-control form-control-sm" data-vx-input value="${esc(a.cmd)}" spellcheck="false">
                <div class="vx-preview" data-vx-preview>${esc(preview)}</div>
                <div class="vx-btns"><button type="button" class="btn btn-sm btn-primary" data-vx="save">Add</button><button type="button" class="btn btn-sm" data-vx="cancel">Cancel</button></div>
            </div>`;
        }
        const done = a.st !== 'new';
        const h = humanize(a.cmd);
        return `<div class="vx-action ${done ? 'is-' + a.st : ''}" data-item="${esc(it.id)}" data-action="${esc(a.id)}" title="${esc(a.cmd)}">
            <div class="vx-what"><span class="vx-kind">${esc(h.kind)}</span><span class="vx-cmd">${esc(h.text)}</span>${a.quote && !compact ? `<span class="vx-quote">“${esc(a.quote)}”</span>` : ''}</div>
            <div class="vx-btns">${done ? `<span class="vx-state">${a.st === 'added' ? '✓ added' : 'skipped'}</span>` : `
                <button type="button" class="btn btn-sm btn-primary" data-vx="add" title="Add it to Cortex">Add</button>
                <button type="button" class="icon-btn" data-vx="edit" title="Edit before adding">✎</button>
                <button type="button" class="icon-btn" data-vx="skip" title="Skip">×</button>`}</div>
        </div>`;
    }

    // A proposal in plain words: { kind, text } from the command ("task X @2026-12-02" → Task · X · Wed 2 Dec)
    function niceDay(tok) {
        const t = String(tok || '').replace(/^@/, '').toLowerCase();
        if (!t || t === 'oggi' || t === 'today' || t === todayStr) return 'today';
        if (t === 'domani' || t === 'tomorrow' || (typeof tomorrowStr !== 'undefined' && t === tomorrowStr)) return 'tomorrow';
        if (/^\d{4}-\d{2}-\d{2}$/.test(t) && typeof parseLocalDate === 'function') return parseLocalDate(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
        return t;
    }
    const euro = (n) => '€' + (Math.round(parseFloat(String(n).replace(',', '.')) * 100) / 100).toFixed(2);
    function humanize(cmd) {
        const c = String(cmd || '').trim();
        const [w0] = c.split(/\s+/);
        const rest = c.slice(w0.length).trim();
        const w = w0.toLowerCase();
        let m;
        if (w === 'task') {
            m = rest.match(/^(.*?)\s*(@\S+)?$/);
            return { kind: 'Task', text: `${m[1]}${m[2] ? ' · ' + niceDay(m[2]) : ''}` };
        }
        if (w === 'todo') return { kind: 'To-do today', text: rest };
        if (w === 'done') return { kind: 'Mark as done', text: rest };
        if (w === 'event') {
            m = rest.match(/^(@\S+)?\s*(\d{1,2}[:.]\d{2}(?:\s*-\s*\d{1,2}[:.]\d{2})?(?:\s+\d+\s*(?:m|min|h))?)?\s*(#\S+)?\s*(.*)$/i);
            const when = [m[1] ? niceDay(m[1]) : 'today', m[2] ? m[2].replace(/\s+/g, ' ') : ''].filter(Boolean).join(' ');
            return { kind: 'Event', text: `${m[4] || 'Event'} · ${when}` };
        }
        if (w === 'out') {
            m = rest.match(/^(\d+(?:[.,]\d+)?)\s*(?:#(\S+))?\s*(.*)$/);
            if (m) { const cat = m[2] ? m[2].replace(/_/g, ' ') : ''; return { kind: 'Expense', text: `${euro(m[1])} · ${m[3] || cat}${cat ? ' (' + cat + ')' : ''}` }; }
        }
        if (w === 'in') {
            m = rest.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
            if (m) return { kind: 'Income', text: `${euro(m[1])} · ${m[2] || 'income'}` };
        }
        if (w === 'wish') {
            m = rest.match(/^(.*?)\s+(\d+(?:[.,]\d+)?)$/);
            return { kind: 'Wishlist', text: m ? `${m[1]} (${euro(m[2])})` : rest };
        }
        if (w === 'note') {
            m = rest.match(/^([^:]+):\s*(.*)$/);
            return m ? { kind: `Note · ${m[1].trim()}`, text: m[2] } : { kind: 'Note', text: rest };
        }
        if (w === 'weight') return { kind: 'Weight', text: rest.replace(/^(\d+(?:[.,]\d+)?)/, '$1 kg') };
        if (w === 'appello') {
            m = rest.match(/^(.*?)\s+(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?$/);
            if (m) return { kind: 'Exam date', text: `${m[1]} · ${niceDay(m[2])}${m[3] ? ' ' + m[3] : ''}` };
        }
        if (w === 'tassa') {
            m = rest.match(/^(\d+(?:[.,]\d+)?)\s+(\d{4}-\d{2}-\d{2})\s+(.*)$/);
            if (m) return { kind: 'University fee', text: `${m[3]} · ${euro(m[1])} by ${niceDay(m[2])}` };
        }
        return { kind: 'Command', text: typeof getCommandPreview === 'function' ? getCommandPreview(c) : c };
    }

    const SRC = { phone: 'Phone', computer: 'Computer', recorder: 'Recorder', file: 'File', siri: 'Siri' };
    function itemHead(it) {
        const d = new Date(it.at);
        const when = `${(it.at || '').slice(0, 10) === todayStr ? 'Today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        const status = it.status === 'queued' ? '<span class="vx-busy">from the iPhone, reading it…</span>'
            : it.status === 'transcribing' ? '<span class="vx-busy">transcribing…</span>'
            : it.status === 'thinking' ? '<span class="vx-busy">finding actions…</span>'
            : it.status === 'error' ? `<span class="u-red">${esc(it.error || 'failed')}</span>` : '';
        return `<div class="vx-head">
            <span class="vx-title">${esc(it.title || (it.status === 'ready' ? 'Voice note' : 'New recording'))}</span>
            <span class="vx-meta">${esc(when)} · ${esc(SRC[it.src] || it.src || '')}${it.dur ? ' · ' + fmtDur(it.dur) : ''} ${status}</span>
        </div>`;
    }

    function itemHtml(it) {
        const fresh = (it.actions || []).filter(a => a.st === 'new');
        const open = openTranscripts.has(it.id);
        return `<div class="vx-item ${it.status === 'error' ? 'is-error' : ''}" data-item="${esc(it.id)}">
            ${itemHead(it)}
            ${it.status === 'ready' && !(it.actions || []).length ? '<div class="vx-none">No actions in this one: the transcript is in Notes → Registrazioni.</div>' : ''}
            <div class="vx-actions">${(it.actions || []).map(a => actionRow(it, a, false)).join('')}</div>
            <div class="vx-foot">
                ${fresh.length > 1 ? `<button type="button" class="btn btn-sm" data-vx="all">Add all ${fresh.length}</button>` : ''}
                ${it.status === 'error' ? '<button type="button" class="btn btn-sm btn-primary" data-vx="retry">Retry</button>' : ''}
                ${it.text ? `<button type="button" class="ghost-btn" data-vx="text">${open ? 'Hide transcript' : 'Transcript'}</button>` : ''}
                <button type="button" class="ghost-btn" data-vx="remove" title="Remove from the list (the transcript stays in Notes)">Remove</button>
            </div>
            ${open && it.text ? `<div class="vx-text">${esc(it.text)}</div>` : ''}
        </div>`;
    }

    function recordBar() {
        return `<div class="vx-rec">
            <button type="button" class="vx-rec-btn ${rec ? 'is-rec' : ''}" data-voice-rec="big"><span data-voice-label>${rec ? '■' : '● Record'}</span></button>
            <label class="btn btn-sm vx-file" title="An audio file, e.g. from your phone's recorder app">Audio file<input type="file" accept="audio/*" data-vx-file hidden></label>
            <span class="vx-rec-hint">${hasKey() ? 'Say what you have to do, buy, remember: Cortex proposes, you choose.' : 'First add your Gemini key in Settings → AI.'}</span>
        </div>`;
    }

    function renderVoiceModule() {
        const root = document.getElementById('module-voice');
        if (!root) return;
        const items = inbox().slice().reverse();
        const active = items.filter(it => it.status !== 'ready' || (it.actions || []).some(a => a.st === 'new'));
        const done = items.filter(it => !active.includes(it));
        const focus = document.activeElement && document.activeElement.matches('[data-vx-input]') ? document.activeElement.closest('[data-action]')?.dataset.action : null;
        root.innerHTML = `
            <div class="vx-pane u-scroll-y">
                <div class="mx-head"><span class="section-label">Voice</span><span class="mx-head-meta">${pendingCount() ? `${pendingCount()} to review` : ''}</span></div>
                ${recordBar()}
                ${active.length ? active.map(itemHtml).join('') : `<div class="vx-empty">${items.length ? 'All reviewed.' : 'Nothing yet. Press ● (also in the bar at the top, or Alt+Shift+R on the computer), talk, press ■: the proposals appear here and in Today.'}</div>`}
                ${done.length ? `<button type="button" class="ghost-btn vx-done-toggle" data-vx="done">${showDone ? '▾' : '▸'} Reviewed (${done.length})</button>${showDone ? done.map(itemHtml).join('') : ''}` : ''}
            </div>`;
        bind(root);
        if (focus) { const inp = root.querySelector(`[data-action="${focus}"] [data-vx-input]`); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }
    }

    // Today: a card on top while there is something to review
    function todayCardHtml() {
        const pend = [];
        inbox().slice().reverse().forEach(it => { if (it.status === 'ready') (it.actions || []).forEach(a => { if (a.st === 'new') pend.push({ it, a }); }); });
        const busy = inbox().filter(it => it.status === 'transcribing' || it.status === 'thinking').length;
        if (!pend.length && !busy && !rec) return '';
        return `<div class="today-card vx-today" data-voice-card>
            <div class="today-section-head"><span>FROM YOUR VOICE</span><button type="button" class="ghost-btn" data-nav="today" data-tab="voice">All ${pend.length ? '(' + pend.length + ')' : ''} →</button></div>
            ${rec ? '<div class="vx-busy">● recording…</div>' : ''}
            ${busy ? `<div class="vx-busy">${busy} recording${busy === 1 ? '' : 's'} being read…</div>` : ''}
            <div class="vx-actions">${pend.slice(0, 4).map(p => actionRow(p.it, p.a, true)).join('')}</div>
        </div>`;
    }

    function bind(root) {
        root.querySelectorAll('[data-voice-rec]').forEach(b => { b.onclick = toggle; });
        const file = root.querySelector('[data-vx-file]');
        if (file) file.onchange = () => {
            const f = file.files && file.files[0];
            file.value = '';
            if (!f) return;
            if (!hasKey()) { say('[VOICE] Add your Gemini key first (Settings → AI).'); return; }
            if (f.size > 19 * 1024 * 1024) { say('[VOICE] That file is over 19 MB: record shorter notes.'); return; }
            addAudio(f, { name: f.name, src: 'file', at: new Date(f.lastModified || Date.now()).toISOString() });
        };
        root.querySelectorAll('[data-vx]').forEach(b => {
            const act = b.dataset.vx;
            const row = b.closest('[data-action]');
            const item = b.closest('[data-item]');
            const itemId = row ? row.dataset.item : item ? item.dataset.item : null;
            b.onclick = (e) => {
                e.stopPropagation();
                if (act === 'add') addAction(itemId, row.dataset.action);
                else if (act === 'skip') setAction(itemId, row.dataset.action, { st: 'skipped' });
                else if (act === 'edit') { editing = `${itemId}:${row.dataset.action}`; repaint(); setTimeout(() => document.querySelector(`[data-action="${row.dataset.action}"] [data-vx-input]`)?.focus(), 0); }
                else if (act === 'cancel') { editing = null; repaint(); }
                else if (act === 'save') { const v = row.querySelector('[data-vx-input]').value; editing = null; addAction(itemId, row.dataset.action, v); }
                else if (act === 'all') addAll(itemId);
                else if (act === 'retry') retry(itemId);
                else if (act === 'remove') remove(itemId);
                else if (act === 'text') { if (openTranscripts.has(itemId)) openTranscripts.delete(itemId); else openTranscripts.add(itemId); repaint(); }
                else if (act === 'done') { showDone = !showDone; repaint(); }
            };
        });
        root.querySelectorAll('[data-vx-input]').forEach(inp => {
            const row = inp.closest('[data-action]');
            const prev = row.querySelector('[data-vx-preview]');
            inp.oninput = () => { if (prev && typeof getCommandPreview === 'function') prev.textContent = getCommandPreview(inp.value); };
            inp.onkeydown = (e) => {
                if (e.key === 'Enter') { e.preventDefault(); editing = null; addAction(row.dataset.item, row.dataset.action, inp.value); }
                else if (e.key === 'Escape') { editing = null; repaint(); }
            };
        });
    }

    window.renderVoiceModule = renderVoiceModule;
    window.CortexVoice = {
        start, stop, toggle, recording: () => Boolean(rec),
        addAudio, fromTranscript, pendingCount, todayCardHtml, processQueued,
        bindToday: (root) => { const card = root.querySelector('[data-voice-card]'); if (card) bind(card); },
        _extract: extractActions,
        _humanize: humanize
    };

    if (typeof dashboardModules !== 'undefined') {
        dashboardModules.voice = { name: 'Voice', id: 'module-voice', minW: () => 300, minH: () => 220, render: renderVoiceModule };
        if (typeof ALL_MODULE_KEYS !== 'undefined' && !ALL_MODULE_KEYS.includes('voice')) ALL_MODULE_KEYS.push('voice');
        if (typeof MACRO_SUBMODULES_MAP !== 'undefined') MACRO_SUBMODULES_MAP.voice = ['voice'];
    }

    window.addEventListener('DOMContentLoaded', () => {
        sweepStale();
        tick();
        setTimeout(processQueued, 3000);
        // the ones that failed on this device while Cortex was closed (no connection, Gemini limit) wait for Retry
        setInterval(sweepStale, 5 * 60e3);
    });
})();
