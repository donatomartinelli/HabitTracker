// --- js/ai/gemini-agent.js ---
// 1. Pipeline Automatica USB Sony (VOICE/A/ -> SonyArchive -> Trascrizione Verbatim in "Registrazioni")
// 2. Generazione Summary Strutturato per Prompt + Estrazione Azioni DSL

let cachedGeminiModel = 'models/gemini-2.5-flash';
let isSonySyncInProgress = false;
let sonyArchiveDir = cortexStore.getItem('tracker_sony_archive_dir') || 'C:\\Users\\donat\\Desktop\\Progetti\\SonyArchive';

const ACTIVE_GEMINI_MODELS = [
    'models/gemini-2.5-flash',
    'models/gemini-2.5-flash-lite',
    'models/gemini-flash-latest'
];

function sleepMs(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function getAvailableGeminiKeys() {
    const keys = [];
    const kAudio = (typeof geminiAudioApiKey !== 'undefined' ? geminiAudioApiKey : '').trim();
    const kMain = (typeof geminiApiKey !== 'undefined' ? geminiApiKey : '').trim();
    if (kAudio) keys.push(kAudio);
    if (kMain && !keys.includes(kMain)) keys.push(kMain);
    return keys;
}

function handleGeminiKeyInput(val) {
    saveGeminiKey(val);
    updateGeminiKeyStatusUI();
    updateGeminiAudioKeyStatusUI();
}

function updateGeminiKeyStatusUI() {
    const inp = document.getElementById('gemini-api-key-input');
    const status = document.getElementById('gemini-key-status');
    if (inp && inp.value !== geminiApiKey) inp.value = geminiApiKey;
    if (status) {
        status.textContent = geminiApiKey ? 'Key saved' : 'No key yet';
        status.style.color = geminiApiKey ? 'var(--accent-green)' : 'var(--accent-red)';
    }
}

function handleGeminiAudioKeyInput(val) {
    saveGeminiAudioKey(val);
    updateGeminiAudioKeyStatusUI();
}

function updateGeminiAudioKeyStatusUI() {
    const inp = document.getElementById('gemini-audio-key-input');
    const status = document.getElementById('gemini-audio-key-status');
    const countEl = document.getElementById('processed-audio-count');

    if (inp && inp.value !== geminiAudioApiKey) inp.value = geminiAudioApiKey;
    if (status) {
        if (geminiAudioApiKey) {
            status.textContent = 'Separate key in use';
            status.style.color = 'var(--accent-green)';
        } else if (geminiApiKey) {
            status.textContent = 'Using the main key';
            status.style.color = 'var(--accent-gold)';
        } else {
            status.textContent = 'No key yet';
            status.style.color = 'var(--accent-red)';
        }
    }
    if (countEl) {
        countEl.textContent = `${processedAudioFiles.length} audio files transcribed (Archive: ${sonyArchiveDir})`;
    }
}

function resetProcessedAudioHistory() {
    processedAudioFiles = [];
    saveData();
    updateGeminiAudioKeyStatusUI();
    if (typeof showToast === 'function') {
        showToast('[AUDIO PIPELINE] History cleared.');
    }
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function getAudioMimeType(filename, fileType = '') {
    if (fileType && fileType.startsWith('audio/')) return fileType;
    const ext = (filename || '').split('.').pop().toLowerCase();
    const map = { 'mp3': 'audio/mp3', 'wav': 'audio/wav', 'm4a': 'audio/mp4', 'aac': 'audio/aac', 'ogg': 'audio/ogg', 'flac': 'audio/flac', 'webm': 'audio/webm' };
    return map[ext] || 'audio/mp3';
}

async function fetchActiveModelsFromGoogle(apiKey) {
    try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
        if (!res.ok) return [];
        const data = await res.json();
        return (data.models || [])
            .filter(m =>
                m.name &&
                m.name.includes('flash') &&
                !m.name.includes('2.0') &&
                !m.name.includes('1.5') &&
                !m.name.includes('tts') &&
                !m.name.includes('image') &&
                Array.isArray(m.supportedGenerationMethods) &&
                m.supportedGenerationMethods.includes('generateContent')
            )
            .map(m => m.name);
    } catch (e) {
        return [];
    }
}

async function callGeminiWithFallback(userParts, baseGenConfig = { temperature: 0.0 }) {
    const apiKeys = getAvailableGeminiKeys();
    if (apiKeys.length === 0) {
        throw new Error('No Gemini API Key configured');
    }

    if (cachedGeminiModel && (cachedGeminiModel.includes('2.0') || cachedGeminiModel.includes('1.5'))) {
        cachedGeminiModel = 'models/gemini-2.5-flash';
    }

    let candidateModels = cachedGeminiModel
        ? [cachedGeminiModel, ...ACTIVE_GEMINI_MODELS.filter(m => m !== cachedGeminiModel)]
        : [...ACTIVE_GEMINI_MODELS];

    let primaryError = '';
    // A model that never answers must not leave the caller waiting forever (a Siri note stuck on
    // "finding actions…"): give up on it and try the next. Audio needs far longer than text.
    const withAudio = userParts.some(p => p && (p.inlineData || p.inline_data || p.fileData || p.file_data));
    const timeoutMs = withAudio ? 10 * 60e3 : 45e3;
    const timeoutSignal = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined);

    for (const apiKey of apiKeys) {
        for (let attempt = 0; attempt < 2; attempt++) {
            for (const modelPath of candidateModels) {
                const normalizedPath = modelPath.startsWith('models/') ? modelPath : `models/${modelPath}`;
                const url = `https://generativelanguage.googleapis.com/v1beta/${normalizedPath}:generateContent?key=${encodeURIComponent(apiKey)}`;

                const genConfig = { ...baseGenConfig };

                try {
                    const res = await fetch(url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            contents: [{ parts: userParts }],
                            generationConfig: genConfig
                        }),
                        signal: timeoutSignal()
                    });

                    if (res.ok) {
                        cachedGeminiModel = normalizedPath;
                        const data = await res.json();
                        return (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
                    } else {
                        const errJson = await res.json().catch(() => ({}));
                        const errMsg = errJson.error?.message || `HTTP ${res.status}`;
                        const lowerErr = errMsg.toLowerCase();

                        if (!lowerErr.includes('no longer available') && !lowerErr.includes('not found')) {
                            primaryError = `[${normalizedPath.replace('models/', '')}] ${errMsg}`;
                        } else if (!primaryError) {
                            primaryError = errMsg;
                        }

                        if (res.status === 400 && lowerErr.includes('api key')) {
                            attempt = 2;
                            break;
                        }

                        if (res.status === 404 || lowerErr.includes('no longer available')) {
                            const discovered = await fetchActiveModelsFromGoogle(apiKey);
                            if (discovered.length > 0) {
                                discovered.forEach(dm => {
                                    if (!candidateModels.includes(dm)) candidateModels.push(dm);
                                });
                            }
                            continue;
                        }

                        if (res.status === 429 || lowerErr.includes('quota') || lowerErr.includes('exhausted')) {
                            await sleepMs(1500);
                            continue;
                        }
                    }
                } catch (netErr) {
                    const timedOut = netErr && (netErr.name === 'TimeoutError' || netErr.name === 'AbortError');
                    if (!primaryError) primaryError = timedOut ? `[${normalizedPath.replace('models/', '')}] no answer in ${Math.round(timeoutMs / 1000)}s` : (netErr.message || 'Network error');
                }
            }

            if (attempt === 0 && primaryError.toLowerCase().includes('quota')) {
                const statusEl = document.getElementById('sony-pipeline-status');
                if (statusEl) statusEl.textContent = '[RATE LIMIT PAUSE 5S - RETRYING...]';
                await sleepMs(5000);
            } else {
                break;
            }
        }
    }

    throw new Error(primaryError || 'All Gemini models failed');
}

// 1. PROMPT POTENZIATO TRASCRIZIONE VERBATIM (PULIZIA ESITAZIONI + FORMATTAZIONE MATEMATICA/TECNICA FEDELE)
async function transcribeBase64AudioWithGemini(b64Data, filename, fileType) {
    const mimeType = getAudioMimeType(filename, fileType);

    const promptText = `Sei un trascrittore stenografico di precisione assoluta. Trascrivi questa registrazione audio in italiano PAROLA PER PAROLA (verbatim).

REGOLE RIGOROSE:
1. FEDELTÀ TOTALE AL CONTENUTO: Scrivi esattamente tutte le frasi e i vocaboli pronunciati nell'ordine esatto. NON riassumere, NON parafrasare, NON omettere dettagli, numeri, formule o nomi propri.
2. PULIZIA DISFLUENZE VOCALI: Rimuovi esclusivamente i riempitivi involontari ("ehm", "uhm", "eh", "mmh", "cioè" ripetuto a vuoto) e i balbettii immediati sulla stessa parola (es. "che che" -> "che", "del del" -> "del").
3. STRUTTURA E PUNTEGGIATURA INTELLIGENTE:
   - Inserisci punteggiatura accurata e dividi in capoversi quando cambia il micro-argomento.
   - Se chi parla elenca chiaramente una sequenza di punti o compiti, vai a capo usando "- ".
   - Se vengono menzionate date o scadenze (es. "domani", "lunedì"), mantienile fedelmente.
4. OUTPUT PURO: Restituisci SOLO il testo trascritto, senza alcuna introduzione, titolo o commento.`;

    return callGeminiWithFallback([
        { text: promptText },
        { inlineData: { mimeType, data: b64Data } }
    ], { temperature: 0.0 });
}

// Salva il blob registrato dal microfono in SonyArchive (se Tauri FS/Rust è disponibile) e lo trascrive subito
async function transcribeAndArchiveMicAudioBlob(audioBlob) {
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    const fileName = `MIC_${stamp}.webm`;

    const b64 = await blobToBase64(audioBlob);

    // Salva copia fisica del file audio se il comando Tauri FS è disponibile
    try {
        if (window.__TAURI__ && window.__TAURI__.fs && window.__TAURI__.fs.writeFile) {
            const arrayBuf = await audioBlob.arrayBuffer();
            await window.__TAURI__.fs.writeFile(`${sonyArchiveDir}\\${fileName}`, new Uint8Array(arrayBuf));
        }
    } catch (e) {}

    const text = await transcribeBase64AudioWithGemini(b64, fileName, audioBlob.type || 'audio/webm');
    return { text, fileName, dateStr: formatDate(now) };
}

// 2. PROMPT POTENZIATO SUMMARY & PROMPT-READY REWRITE (ARCHITETTURA LOGICA E SPECIFICHE)
async function summarizeAndStructureNoteWithGemini(rawNoteText) {
    const keys = getAvailableGeminiKeys();
    if (keys.length === 0) {
        if (typeof showToast === 'function') showToast('[ERROR] Add a Gemini API Key in Settings first!');
        if (typeof openSettingsModal === 'function') openSettingsModal('tab-ai');
        return null;
    }

    const promptText = `Agisci come un System Architect ed Editor Tecnico. Riscrivi, riorganizza e struttura il seguente appunto (spesso derivato da un flusso di coscienza vocale o da più note grezze) in italiano.

OBIETTIVI DI RISTRUTTURAZIONE:
1. MASSIMA DENSITÀ E CHIAREZZA: Elimina ogni ridondanza, frase colloquiale, incertezza espositiva o ripetizione, ma conserva il 100% dei requisiti tecnici, delle idee, dei vincoli, dei numeri e delle decisioni contenute nel testo.
2. GERARCHIA PRONTA PER PROMPT:
   - Se il testo descrive modifiche software, idee di progetto o problemi tecnici, organizza l'output in blocchi logici chiari usando elenchi puntati ("- ") precisi e azionabili, così che il testo risultante possa essere copiato e incollato direttamente come prompt per un LLM o come documento di specifica.
   - Se il testo è teorico/accademico o concettuale, strutturalo in tesi principale, punti chiave e implicazioni operative.
3. TAG CONCETTUALI: In fondo alla nota ristrutturata, aggiungi una riga con 2-4 hashtag tematici (es. #architettura #ui #matematica) utili per collegare la nota nel grafo concettuale.
4. OUTPUT PURO: Restituisci SOLO il testo rielaborato, senza preamboli né frasi di cortesia.

Testo grezzo da strutturare:
"""
${rawNoteText}
"""`;

    return callGeminiWithFallback([{ text: promptText }], { temperature: 0.15 });
}

// 3. PROMPT POTENZIATO ACTION EXTRACTOR (CON CONTESTO DATABASE REALE)
async function extractActionsFromNoteWithGemini(noteBodyText) {
    const keys = getAvailableGeminiKeys();
    if (keys.length === 0) {
        if (typeof showToast === 'function') showToast('[ERROR] Add a Gemini API Key in Settings first!');
        if (typeof openSettingsModal === 'function') openSettingsModal('tab-ai');
        return null;
    }

    const activeTodayTasks = (typeof templates !== 'undefined' ? templates : [])
        .filter(t => typeof isTaskActiveOnDate === 'function' && isTaskActiveOnDate(t, selectedDateStr))
        .map(t => `${t.title} [${t.category}]`)
        .join(', ');
    const vaultsList = (typeof mVaults !== 'undefined' ? mVaults : []).map(v => v.name).join(', ');
    const moneyCatsList = (typeof mCategories !== 'undefined' ? mCategories : []).join(', ');
    const uniCoursesList = (typeof uniData !== 'undefined' && Array.isArray(uniData.remainingExams))
        ? uniData.remainingExams.map(c => `${c.name} (${c.cfu} CFU)`).join(', ')
        : '';

    const promptText = `Analyze the following personal note(s) (in Italian) and extract every concrete action, expense, income, event, exam appeal, purchase idea, or task into valid Cortex DSL commands.

Context:
- Today's date: ${todayStr} | Tomorrow: ${tomorrowStr} | Selected Date: ${selectedDateStr}
- Existing Money Vaults: ${vaultsList || 'None'}
- Existing Money Categories: ${moneyCatsList || 'Generale'}
- Active Tasks Today: ${activeTodayTasks || 'None'}
- University Courses: ${uniCoursesList || 'None'}

Notes text:
"""
${noteBodyText}
"""

Available DSL commands (use exact syntax):
- "todo [text]" -> Single-day To-Do item for today
- "task [title] [@oggi | @domani | @YYYY-MM-DD]" -> Scheduled flexible task on a date
- "done [task title]" -> If the note states an active task was completed
- "event [@oggi | @domani | @YYYY-MM-DD] [optional HH:MM-HH:MM or HH:MM 60m] [optional #red|#green|#blue|#gold|#purple] [title]" -> Calendar/Planner event
- "wish [item] [optional price]" -> Something to buy in the future
- "out [amount] #[VaultOrCategory] [desc]" -> Expense already made
- "in [amount] [desc]" -> Income received
- "weight [kg] [optional note]" -> Body weight log
- "appello [ExamName] [YYYY-MM-DD] [HH:MM]" -> University exam appeal
- "tassa [amount] [YYYY-MM-DD] [Title]" -> University tax deadline

Return ONLY a valid JSON object:
{ "commands": ["cmd 1", "cmd 2"] }`;

    let rawJson = await callGeminiWithFallback(
        [{ text: promptText }],
        { responseMimeType: "application/json", temperature: 0.1 }
    );
    rawJson = (rawJson || '{}').replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed.commands) ? parsed.commands : [];
}

async function transcribeSingleAudioWithGemini(file) {
    const b64 = await blobToBase64(file);
    return transcribeBase64AudioWithGemini(b64, file.name, file.type);
}


// ============================================================================
// PIPELINE SONY USB (VOICE/A/ -> SonyArchive)
// ============================================================================

async function checkAndSyncSonyUsbVoiceA(isManualClick = false) {
    if (isSonySyncInProgress) return false;
    if (!window.__TAURI__ || !window.__TAURI__.core || typeof window.__TAURI__.core.invoke !== 'function') {
        if (isManualClick) {
            document.getElementById('sony-folder-input')?.click();
        }
        return false;
    }

    const keys = getAvailableGeminiKeys();
    if (keys.length === 0) {
        if (isManualClick) {
            if (typeof showToast === 'function') showToast('[ERROR] Add a Gemini API Key in Settings first!');
            if (typeof openSettingsModal === 'function') openSettingsModal('tab-ai');
        }
        return false;
    }

    try {
        const pendingFiles = await window.__TAURI__.core.invoke('poll_and_move_sony_audio', {
            customArchiveDir: sonyArchiveDir,
            processedSignatures: processedAudioFiles,
            includePendingArchive: isManualClick
        });

        if (!Array.isArray(pendingFiles) || pendingFiles.length === 0) {
            if (isManualClick && typeof showToast === 'function') {
                showToast('[SONY SYNC] No pending audio files in VOICE/A/ or SonyArchive.');
            }
            return false;
        }

        isSonySyncInProgress = true;
        const statusEl = document.getElementById('sony-pipeline-status');
        let successCount = 0;

        const targetCat = 'Registrazioni';
        if (!noteCategories.includes(targetCat)) {
            noteCategories.push(targetCat);
        }

        // I file sono già stati spostati in SonyArchive sul PC: puoi staccare subito il registratore
        if (typeof showToast === 'function') {
            showToast(`[SONY USB] Trasferimento completato (${pendingFiles.length} file) — Puoi staccare il registratore!`);
        }

        for (let i = 0; i < pendingFiles.length; i++) {
            const item = pendingFiles[i];
            const progressMsg = `[TRANSCRIBING ${i + 1}/${pendingFiles.length}: ${item.name}...]`;
            if (statusEl) statusEl.textContent = progressMsg;

            try {
                const transcribedText = await transcribeBase64AudioWithGemini(item.base64_data, item.name, '');
                if (transcribedText) {
                    const fileDate = formatDate(new Date(item.last_modified_ms || Date.now()));
                    const entryBlock = `=== [${fileDate} // ${item.name}] ===\n${transcribedText}`;
                    notesContent[targetCat] = (!notesContent[targetCat] || notesContent[targetCat].trim() === '')
                        ? entryBlock
                        : `${notesContent[targetCat]}\n\n${entryBlock}`;

                    const sigFull = `${item.name}_${item.size}_${item.last_modified_ms}`;
                    const sigNameSize = `${item.name}_${item.size}`;
                    if (!processedAudioFiles.includes(sigFull)) processedAudioFiles.push(sigFull);
                    if (!processedAudioFiles.includes(sigNameSize)) processedAudioFiles.push(sigNameSize);

                    saveData();
                    successCount++;
                    // and the actions in it, to review in Today → Voice (js/modules/voice.js)
                    if (window.CortexVoice) CortexVoice.fromTranscript(transcribedText, { src: 'recorder', name: item.name, at: new Date(item.last_modified_ms || Date.now()).toISOString() });

                    if (typeof openRegistrazioniInBrowseMode === 'function') {
                        openRegistrazioniInBrowseMode();
                    }
                }
            } catch (err) {
                if (typeof showToast === 'function') showToast(`[ERROR ${item.name}] ${err.message}`);
                if ((err.message || '').toLowerCase().includes('quota')) {
                    break;
                }
            }

            if (i < pendingFiles.length - 1) {
                await sleepMs(2500);
            }
        }

        if (statusEl) statusEl.textContent = '';
        isSonySyncInProgress = false;
        updateGeminiAudioKeyStatusUI();

        if (successCount > 0) {
            if (typeof openRegistrazioniInBrowseMode === 'function') openRegistrazioniInBrowseMode();
            if (typeof showToast === 'function') {
                showToast(`[SONY PIPELINE COMPLETE] Transcribed ${successCount}/${pendingFiles.length} files into "Registrazioni"!`);
            }
        }
        return true;
    } catch (e) {
        isSonySyncInProgress = false;
        if (isManualClick && typeof showToast === 'function') {
            showToast(`[SONY ERROR] ${e.message || e}`);
        }
        return false;
    }
}

function triggerSonyUsbOrFolderSync() {
    checkAndSyncSonyUsbVoiceA(true);
}

async function handleSonyAudioSelection(event) {
    const rawFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (rawFiles.length === 0) return;

    const keys = getAvailableGeminiKeys();
    if (keys.length === 0) {
        if (typeof showToast === 'function') showToast('[ERROR] Add a Gemini API Key in Settings first!');
        if (typeof openSettingsModal === 'function') openSettingsModal('tab-ai');
        return;
    }

    const validExts = ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'webm'];
    const audioFiles = rawFiles.filter(f => {
        const ext = f.name.split('.').pop().toLowerCase();
        return validExts.includes(ext) || (f.type && f.type.startsWith('audio/'));
    }).sort((a, b) => a.lastModified - b.lastModified);

    const newFiles = audioFiles.filter(f =>
        !processedAudioFiles.includes(`${f.name}_${f.size}_${f.lastModified}`) &&
        !processedAudioFiles.includes(`${f.name}_${f.size}`)
    );

    if (newFiles.length === 0) {
        if (typeof showToast === 'function') showToast(`[AUDIO PIPELINE] All ${audioFiles.length} files already transcribed!`);
        if (typeof openRegistrazioniInBrowseMode === 'function') openRegistrazioniInBrowseMode();
        return;
    }

    isSonySyncInProgress = true;
    const statusEl = document.getElementById('sony-pipeline-status');
    let successCount = 0;

    const targetCat = 'Registrazioni';
    if (!noteCategories.includes(targetCat)) noteCategories.push(targetCat);

    for (let i = 0; i < newFiles.length; i++) {
        const file = newFiles[i];
        const progressMsg = `[TRANSCRIBING ${i + 1}/${newFiles.length}: ${file.name}...]`;
        if (statusEl) statusEl.textContent = progressMsg;

        try {
            const transcribedText = await transcribeSingleAudioWithGemini(file);
            if (transcribedText) {
                const fileDate = formatDate(new Date(file.lastModified || Date.now()));
                const entryBlock = `=== [${fileDate} // ${file.name}] ===\n${transcribedText}`;
                notesContent[targetCat] = (!notesContent[targetCat] || notesContent[targetCat].trim() === '')
                    ? entryBlock
                    : `${notesContent[targetCat]}\n\n${entryBlock}`;

                processedAudioFiles.push(`${file.name}_${file.size}_${file.lastModified}`);
                processedAudioFiles.push(`${file.name}_${file.size}`);
                saveData();
                successCount++;
                if (window.CortexVoice) CortexVoice.fromTranscript(transcribedText, { src: 'recorder', name: file.name, at: new Date(file.lastModified || Date.now()).toISOString() });
            }
        } catch (err) {
            if (typeof showToast === 'function') showToast(`[ERROR ${file.name}] ${err.message}`);
            if ((err.message || '').toLowerCase().includes('quota')) break;
        }

        if (i < newFiles.length - 1) await sleepMs(2500);
    }

    if (statusEl) statusEl.textContent = '';
    isSonySyncInProgress = false;
    updateGeminiAudioKeyStatusUI();

    if (successCount > 0) {
        if (typeof openRegistrazioniInBrowseMode === 'function') openRegistrazioniInBrowseMode();
        if (typeof showToast === 'function') showToast(`[SONY PIPELINE] Transcribed ${successCount}/${newFiles.length} files!`);
    }
}

// 1A1 + 1B1: Traduce un comando in linguaggio naturale non riconosciuto dal DSL in una lista di comandi DSL per la Staging Area
async function translateNaturalLanguageToDslWithGemini(userNaturalText) {
    const keys = getAvailableGeminiKeys();
    if (keys.length === 0) {
        if (typeof showToast === 'function') showToast('[ERROR] Configure Gemini API Key in Settings first!');
        if (typeof openSettingsModal === 'function') openSettingsModal('tab-ai');
        return null;
    }

    const activeTodayTasks = (typeof templates !== 'undefined' ? templates : [])
        .filter(t => typeof isTaskActiveOnDate === 'function' && isTaskActiveOnDate(t, selectedDateStr))
        .map(t => `${t.title} [${t.category}]`)
        .join(', ');

    const vaultsList = (typeof mVaults !== 'undefined' ? mVaults : []).map(v => v.name).join(', ');
    const moneyCatsList = (typeof mCategories !== 'undefined' ? mCategories : []).join(', ');
    const noteCatsList = (typeof noteCategories !== 'undefined' ? noteCategories : []).join(', ');
    const uniCoursesList = (typeof uniData !== 'undefined' && Array.isArray(uniData.remainingExams))
        ? uniData.remainingExams.map(c => `${c.name} (${c.cfu} CFU)`).join(', ')
        : '';

    const promptText = `Convert the following natural language user request (in Italian or English) into one or more valid Cortex DSL commands.
Context:
- Today is ${todayStr}, Tomorrow is ${tomorrowStr}, Selected Date is ${selectedDateStr}.
- Active Tasks today: ${activeTodayTasks || 'None'}
- Money Vaults: ${vaultsList || 'None'}
- Money Expense Categories: ${moneyCatsList || 'Generale'}
- Note Categories: ${noteCatsList || 'General'}
- University Courses: ${uniCoursesList || 'None'}

User Input:
"""
${userNaturalText}
"""

Valid Cortex DSL Commands:
- "todo [text]" -> Quick To-Do for today
- "task [title] [@oggi | @domani | @YYYY-MM-DD]" -> Flexible task on a date
- "done [task title]" -> Check off an active task
- "focus [minutes optional] [task title]" -> Start focus timer on a task
- "event [@oggi | @domani | @YYYY-MM-DD] [optional HH:MM-HH:MM or HH:MM 90m] [optional #red|#green|#blue|#gold|#purple|#white] [title]" -> Calendar & Planner event
- "out [amount] #[VaultOrCategory] [description]" -> Log expense
- "in [amount] [description]" -> Log income
- "wish [item] [optional price]" -> Add purchase idea
- "note [Category]: [text]" -> Save a note
- "weight [kg] [optional note]" -> Log body weight
- "appello [ExamName] [YYYY-MM-DD] [HH:MM]" -> Schedule university exam appeal
- "esame [ExamName] [Grade 18-30L] [CFU]" -> Record passed exam
- "tassa [amount] [YYYY-MM-DD] [Title]" -> Add university tax deadline

Return ONLY a valid JSON object:
{ "commands": ["dsl command 1", "dsl command 2"] }`;

    let rawJson = await callGeminiWithFallback(
        [{ text: promptText }],
        { responseMimeType: "application/json", temperature: 0.1 }
    );
    rawJson = (rawJson || '{}').replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed.commands) ? parsed.commands : [];
}

window.addEventListener('DOMContentLoaded', () => {
    updateGeminiKeyStatusUI();
    updateGeminiAudioKeyStatusUI();

    setInterval(() => {
        // Personal integration: runs only when the "Voice recorder import" lab is on
        if (typeof isLabEnabled === 'function' && !isLabEnabled('lab_sony')) return;
        checkAndSyncSonyUsbVoiceA(false);
    }, 4000);
});