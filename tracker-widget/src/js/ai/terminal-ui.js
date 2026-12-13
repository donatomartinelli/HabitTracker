// --- js/ai/terminal-ui.js ---
// Controller Command Palette DSL + Automatic AI Natural Language Fallback + Pulsanti Touch Rapidi Mobile

let toastTimeout;
let commandHistory = [];
let historyIndex = -1;

let isStagingActive = false;
let isAskBarExpanded = false;
let stagedCommands = [];

let activeSuggestions = [];
let selectedSuggestionIdx = 0;

function showToast(msg) {
    const toast = document.getElementById('terminal-toast');
    if (!toast) return;
    // "[SAVED] Task" reads as "Saved · Task"
    const tagged = /^\[([^\]]{2,40})\]\s*(.*)$/s.exec(String(msg || ''));
    const tag = tagged && tagged[1] === tagged[1].toUpperCase() ? tagged[1].charAt(0) + tagged[1].slice(1).toLowerCase() : tagged && tagged[1];
    toast.textContent = tagged ? (tagged[2] ? `${tag} · ${tagged[2]}` : tag) : msg;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => { toast.classList.remove('show'); }, 3200);
}

function openTerminal() {
    if (typeof setHudTemporaryExpansion === 'function') setHudTemporaryExpansion(true);
    isAskBarExpanded = true;
    document.body.classList.add('terminal-open');

    const container = document.getElementById('ask-bar-container');
    const backdrop = document.getElementById('terminalOverlay');
    const input = document.getElementById('terminal-input');

    if (container) container.classList.add('expanded');
    if (backdrop) backdrop.classList.add('show');

    if (input) {
        input.disabled = false;
        input.focus();
        requestAnimationFrame(() => {
            input.focus();
            updateLivePreviewAndSuggestions();
        });
    }
    historyIndex = commandHistory.length;
}

function closeTerminal() {
    cancelStaging();
    hideSuggestionsAndPreview();

    isAskBarExpanded = false;
    document.body.classList.remove('terminal-open');

    const container = document.getElementById('ask-bar-container');
    const backdrop = document.getElementById('terminalOverlay');
    const input = document.getElementById('terminal-input');
    const answerBox = document.getElementById('terminal-ai-answer');

    if (container) container.classList.remove('expanded');
    if (backdrop) backdrop.classList.remove('show');
    if (input) {
        input.disabled = false;
        input.value = '';
        input.blur();
    }
    if (answerBox) {
        answerBox.style.display = 'none';
        answerBox.innerHTML = '';
    }

    if (typeof setHudTemporaryExpansion === 'function') {
        const anyModalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');
        if (!anyModalOpen) setHudTemporaryExpansion(false);
    }
}

function triggerMobileTerminalTab() {
    if (activeSuggestions.length > 0) {
        applySuggestionAtIndex(selectedSuggestionIdx);
    }
}

function triggerMobileTerminalStage() {
    const termInput = document.getElementById('terminal-input');
    if (!termInput) return;
    const rawVal = termInput.value.trim();
    if (!rawVal) return;

    const matchedAliasMacro = (typeof customAliases !== 'undefined' && customAliases[rawVal.toLowerCase()])
        ? customAliases[rawVal.toLowerCase()]
        : null;

    if (matchedAliasMacro) {
        const aliasParts = matchedAliasMacro.split(';').map(s => s.trim()).filter(Boolean);
        pushCommandsToStaging(aliasParts);
    } else {
        const parts = rawVal.split(';').map(s => s.trim()).filter(Boolean);
        pushCommandsToStaging(parts);
    }
    termInput.value = '';
    hideSuggestionsAndPreview();
    termInput.focus();
}

function triggerMobileTerminalRun() {
    const termInput = document.getElementById('terminal-input');
    if (!termInput) return;
    const enterEv = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    termInput.dispatchEvent(enterEv);
}

// ? and "help" open the Help page (js/core/help.js)
function openShortcutsHelp(chapterId, query) {
    closeTerminal();
    if (window.CortexHelp) window.CortexHelp.open(chapterId, query);
}

function hideSuggestionsAndPreview() {
    const prevEl = document.getElementById('terminal-live-preview');
    const suggEl = document.getElementById('terminal-suggestions');
    if (prevEl) prevEl.style.display = 'none';
    if (suggEl) {
        suggEl.style.display = 'none';
        suggEl.innerHTML = '';
    }
    activeSuggestions = [];
    selectedSuggestionIdx = 0;
}

function updateLivePreviewAndSuggestions() {
    const input = document.getElementById('terminal-input');
    const prevEl = document.getElementById('terminal-live-preview');
    const suggEl = document.getElementById('terminal-suggestions');
    if (!input || !prevEl || !suggEl) return;

    const rawVal = input.value;
    const trimmed = rawVal.trim();

    if (!isAskBarExpanded || !trimmed) {
        hideSuggestionsAndPreview();
        return;
    }

    const isDsl = typeof isValidDslCommand === 'function' && isValidDslCommand(trimmed);
    const previewStr = typeof getCommandPreview === 'function' ? getCommandPreview(trimmed) : trimmed;

    prevEl.style.display = 'flex';
    prevEl.innerHTML = `
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:${isDsl ? 'var(--text-muted)' : 'var(--accent-gold)'};">${escapeHtml(previewStr)}</span>
        <span class="u-dim u-fs-2xs u-noshrink">${isDsl ? 'Enter runs it · Shift+Enter keeps it for later' : 'Enter asks the AI'}</span>
    `;

    activeSuggestions = typeof getContextualSuggestions === 'function' ? getContextualSuggestions(rawVal) : [];
    if (activeSuggestions.length === 0) {
        suggEl.style.display = 'none';
        suggEl.innerHTML = '';
        selectedSuggestionIdx = 0;
        return;
    }

    if (selectedSuggestionIdx >= activeSuggestions.length) {
        selectedSuggestionIdx = 0;
    }

    suggEl.style.display = 'flex';
    suggEl.innerHTML = '';

    activeSuggestions.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = `suggestion-item ${idx === selectedSuggestionIdx ? 'active' : ''}`;
        row.innerHTML = `
            <span class="suggestion-cmd">${escapeHtml(item.display)}</span>
            <span class="suggestion-desc">${escapeHtml(item.desc)}</span>
        `;
        const selectHandler = (e) => {
            e.preventDefault();
            e.stopPropagation();
            applySuggestionAtIndex(idx);
        };
        row.onmousedown = selectHandler;
        row.onclick = selectHandler;
        suggEl.appendChild(row);
    });
}

function applySuggestionAtIndex(idx) {
    if (idx < 0 || idx >= activeSuggestions.length) return;
    const item = activeSuggestions[idx];
    const input = document.getElementById('terminal-input');
    if (!input || !item) return;

    input.value = item.fillValue;
    input.focus();
    selectedSuggestionIdx = 0;
    updateLivePreviewAndSuggestions();
}

function pushCommandsToStaging(cmdsArray) {
    const stagingBox = document.getElementById('terminal-staging');
    if (!stagingBox) return;

    const cleanNew = (cmdsArray || []).map(c => c.trim()).filter(Boolean);
    if (cleanNew.length === 0) return;

    isStagingActive = true;
    stagedCommands.push(...cleanNew);

    stagingBox.style.display = 'flex';
    renderStagingCommandList();
}

function renderStagingCommandList() {
    const listEl = document.getElementById('staging-cmd-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (stagedCommands.length === 0) {
        cancelStaging();
        return;
    }

    stagedCommands.forEach((cmdStr, idx) => {
        const item = document.createElement('div');
        item.className = 'staging-cmd-item';

        const row = document.createElement('div');
        row.className = 'staging-cmd-row';

        const numSpan = document.createElement('span');
        numSpan.style.cssText = 'font-size:var(--font-xs); color:var(--text-dim); font-weight:bold;';
        numSpan.textContent = `${idx + 1}`;

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'staging-cmd-input';
        inp.value = cmdStr;

        const previewDiv = document.createElement('div');
        previewDiv.className = 'staging-cmd-preview';
        previewDiv.textContent = typeof getCommandPreview === 'function' ? getCommandPreview(cmdStr) : cmdStr;

        inp.oninput = () => {
            stagedCommands[idx] = inp.value.trim();
            if (typeof getCommandPreview === 'function') {
                previewDiv.textContent = getCommandPreview(stagedCommands[idx]);
            }
        };

        inp.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                confirmStagingCommands();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cancelStaging();
            }
        };

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'icon-btn delete';
        delBtn.textContent = '×';
        delBtn.onclick = () => {
            stagedCommands.splice(idx, 1);
            renderStagingCommandList();
        };

        row.appendChild(numSpan);
        row.appendChild(inp);
        row.appendChild(delBtn);
        item.appendChild(row);
        item.appendChild(previewDiv);
        listEl.appendChild(item);
    });
}

function cancelStaging() {
    isStagingActive = false;
    stagedCommands = [];
    const stagingBox = document.getElementById('terminal-staging');
    if (stagingBox) stagingBox.style.display = 'none';
}

function confirmStagingCommands() {
    if (!isStagingActive) return;

    const validCmds = stagedCommands.map(c => c.trim()).filter(Boolean);
    if (validCmds.length === 0) {
        cancelStaging();
        return;
    }

    let executedCount = 0;
    let shouldKeepBarOpen = false;
    let openedModal = false;
    const modalCommands = ['?', 'help', 'aiuto', 'guida', 'ledger', 'stats', 'food', 'macros', 'vault', 'settings', 'cfg'];

    validCmds.forEach(cmd => {
        const firstWord = cmd.split(/\s+/)[0].toLowerCase();
        if (modalCommands.includes(firstWord)) openedModal = true;
        if (typeof isInspectionOnlyCommand === 'function' && isInspectionOnlyCommand(cmd)) {
            shouldKeepBarOpen = true;
        }
        if (typeof executeTerminalCommand === 'function' && executeTerminalCommand(cmd)) executedCount++;
    });

    const answerBox = document.getElementById('terminal-ai-answer');
    const hasInspectionCardOpen = shouldKeepBarOpen || (answerBox && answerBox.style.display === 'block');
    const anyModalNowOpen = openedModal || Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');

    cancelStaging();
    if (!hasInspectionCardOpen && !anyModalNowOpen) {
        closeTerminal();
    }

    if (executedCount > 0) {
        showToast(`[EXECUTED] ${executedCount} command(s) completed`);
    }
}

async function handleNaturalLanguageAiFallback(rawText, termInput) {
    if (typeof translateNaturalLanguageToDslWithGemini !== 'function') return;

    const prevEl = document.getElementById('terminal-live-preview');
    if (prevEl) {
        prevEl.style.display = 'flex';
        prevEl.innerHTML = `<span class="u-gold u-bold">Reading "${escapeHtml(rawText)}"</span>`;
    }
    if (termInput) termInput.disabled = true;

    try {
        const asking = translateNaturalLanguageToDslWithGemini(rawText);
        const commands = await (window.CortexMotion ? CortexMotion.pending(document.getElementById('ask-bar-container'), asking) : asking);
        if (termInput) {
            termInput.disabled = false;
            termInput.value = '';
            termInput.focus();
        }
        hideSuggestionsAndPreview();

        if (Array.isArray(commands) && commands.length > 0) {
            pushCommandsToStaging(commands);
            showToast(`[AI] ${commands.length} ready: press Enter to confirm`);
        } else {
            showToast(`[AI] Could not extract actionable commands from input`);
        }
    } catch (err) {
        if (termInput) {
            termInput.disabled = false;
            termInput.focus();
        }
        hideSuggestionsAndPreview();
        showToast(`[AI ERROR] ${err.message}`);
    }
}

window.addEventListener('DOMContentLoaded', () => {
    const termInput = document.getElementById('terminal-input');

    if (termInput) {
        termInput.addEventListener('focus', () => {
            if (!isAskBarExpanded) openTerminal();
        });

        termInput.addEventListener('input', () => {
            const answerBox = document.getElementById('terminal-ai-answer');
            if (answerBox && answerBox.style.display === 'block' && termInput.value.trim() !== '') {
                answerBox.style.display = 'none';
            }
            selectedSuggestionIdx = 0;
            updateLivePreviewAndSuggestions();
        });

        termInput.addEventListener('keydown', async (e) => {
            if (e.key === 'Tab') {
                if (activeSuggestions.length > 0) {
                    e.preventDefault();
                    applySuggestionAtIndex(selectedSuggestionIdx);
                }
                return;
            }

            if (e.key === 'ArrowDown') {
                if (activeSuggestions.length > 0) {
                    e.preventDefault();
                    selectedSuggestionIdx = (selectedSuggestionIdx + 1) % activeSuggestions.length;
                    updateLivePreviewAndSuggestions();
                    return;
                }
                if (historyIndex < commandHistory.length - 1) {
                    e.preventDefault();
                    historyIndex++;
                    termInput.value = commandHistory[historyIndex];
                    updateLivePreviewAndSuggestions();
                } else {
                    historyIndex = commandHistory.length;
                    termInput.value = '';
                    updateLivePreviewAndSuggestions();
                }
                return;
            }

            if (e.key === 'ArrowUp' && e.shiftKey) {
                e.preventDefault();
                const currentRaw = termInput.value;
                const parts = currentRaw.split('+');
                const lastToken = parts[parts.length - 1].trim();

                let resolvedMod = null;
                if (activeSuggestions.length > 0 && activeSuggestions[selectedSuggestionIdx] && activeSuggestions[selectedSuggestionIdx].moduleKey) {
                    resolvedMod = activeSuggestions[selectedSuggestionIdx].moduleKey;
                } else if (typeof resolveModuleKeyFromText === 'function') {
                    resolvedMod = resolveModuleKeyFromText(lastToken);
                }

                if (resolvedMod) {
                    const prevMods = parts.slice(0, -1).map(s => s.trim()).filter(Boolean);
                    if (!prevMods.includes(resolvedMod)) prevMods.push(resolvedMod);
                    termInput.value = prevMods.join(' + ') + ' + ';
                    selectedSuggestionIdx = 0;
                    updateLivePreviewAndSuggestions();
                }
                return;
            }

            if (e.key === 'ArrowUp') {
                if (activeSuggestions.length > 0) {
                    e.preventDefault();
                    selectedSuggestionIdx = (selectedSuggestionIdx - 1 + activeSuggestions.length) % activeSuggestions.length;
                    updateLivePreviewAndSuggestions();
                    return;
                }
                if (commandHistory.length > 0 && historyIndex > 0) {
                    e.preventDefault();
                    historyIndex--;
                    termInput.value = commandHistory[historyIndex];
                    updateLivePreviewAndSuggestions();
                }
                return;
            }

            if (e.key === 'Escape') {
                e.preventDefault();
                if (isStagingActive) {
                    cancelStaging();
                    return;
                }
                closeTerminal();
                return;
            }

            if (e.key === 'Enter') {
                e.preventDefault();
                let rawVal = termInput.value.trim();

                // INTEGRAZIONE DIRETTA AUTOCOMPLETAMENTO E ESECUZIONE
                // Se c'è un suggerimento valido e l'utente preme invio, lo accetta e lo esegue immediatamente.
                if (activeSuggestions && activeSuggestions.length > 0 && selectedSuggestionIdx >= 0) {
                    const item = activeSuggestions[selectedSuggestionIdx];
                    if (item && item.fillValue) {
                        const fill = item.fillValue.trim();
                        if (rawVal.toLowerCase() !== fill.toLowerCase()) {
                            rawVal = fill; 
                            termInput.value = rawVal; // Aggiorna visivamente il campo un istante prima dell'esecuzione
                        }
                    }
                }

                if (!rawVal) {
                    if (isStagingActive) confirmStagingCommands();
                    return;
                }

                commandHistory.push(rawVal);
                historyIndex = commandHistory.length;

                const matchedAliasMacro = (typeof customAliases !== 'undefined' && customAliases[rawVal.toLowerCase()])
                    ? customAliases[rawVal.toLowerCase()]
                    : null;

                if (e.shiftKey && matchedAliasMacro) {
                    const aliasParts = matchedAliasMacro.split(';').map(s => s.trim()).filter(Boolean);
                    pushCommandsToStaging(aliasParts);
                    termInput.value = '';
                    hideSuggestionsAndPreview();
                    return;
                }

                if (e.shiftKey || rawVal.includes(';')) {
                    const parts = rawVal.split(';').map(s => s.trim()).filter(Boolean);
                    pushCommandsToStaging(parts);
                    termInput.value = '';
                    hideSuggestionsAndPreview();
                    return;
                }

                const isDirectDsl = typeof isValidDslCommand === 'function' && isValidDslCommand(rawVal);

                if (!isDirectDsl) {
                    await handleNaturalLanguageAiFallback(rawVal, termInput);
                    return;
                }

                if (isStagingActive) {
                    pushCommandsToStaging([rawVal]);
                    termInput.value = '';
                    hideSuggestionsAndPreview();
                    confirmStagingCommands();
                    return;
                }

                const isInspection = typeof isInspectionOnlyCommand === 'function' && isInspectionOnlyCommand(rawVal);
                const firstWord = rawVal.split(/\s+/)[0].toLowerCase();
                const modalCommands = ['?', 'help', 'aiuto', 'guida', 'ledger', 'stats', 'food', 'macros', 'vault', 'settings', 'cfg'];

                const ok = typeof executeTerminalCommand === 'function' ? executeTerminalCommand(rawVal) : false;
                
                const answerBox = document.getElementById('terminal-ai-answer');
                const hasInspectionCardOpen = isInspection || (answerBox && answerBox.style.display === 'block');
                const anyModalNowOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');

                if (ok) {
                    if (hasInspectionCardOpen) {
                        termInput.select();
                        hideSuggestionsAndPreview();
                    } else if (!modalCommands.includes(firstWord) && !anyModalNowOpen) {
                        closeTerminal();
                    } else if (anyModalNowOpen) {
                        isAskBarExpanded = false;
                        const container = document.getElementById('ask-bar-container');
                        const backdrop = document.getElementById('terminalOverlay');
                        if (container) container.classList.remove('expanded');
                        if (backdrop) backdrop.classList.remove('show');
                        termInput.value = '';
                        termInput.blur();
                        hideSuggestionsAndPreview();
                    }
                }
            }
        });
    }

    // --- FIX DEFINITIVO CONTROLLI FINESTRA TAURI (Supporto universale V1 e V2) ---
    const btnMinimize = document.getElementById('btn-minimize-app');
    if (btnMinimize) {
        btnMinimize.onclick = () => {
            try {
                if (window.__TAURI__) {
                    if (window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow) {
                        window.__TAURI__.window.getCurrentWindow().minimize();
                    } else if (window.__TAURI__.window && window.__TAURI__.window.appWindow) {
                        window.__TAURI__.window.appWindow.minimize();
                    }
                }
            } catch(e) {}
        };
    }

    const btnClose = document.getElementById('btn-close-app');
    if (btnClose) {
        btnClose.onclick = () => {
            try {
                if (window.__TAURI__) {
                    if (window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow) {
                        window.__TAURI__.window.getCurrentWindow().close();
                    } else if (window.__TAURI__.window && window.__TAURI__.window.appWindow) {
                        window.__TAURI__.window.appWindow.close();
                    }
                } else {
                    window.close();
                }
            } catch(e) {}
        };
    }
});

document.addEventListener('keydown', (e) => {
    if (isStagingActive && document.activeElement && !document.activeElement.classList.contains('staging-cmd-input')) {
        const termInput = document.getElementById('terminal-input');
        if (document.activeElement !== termInput) {
            if (e.key === 'Enter') { e.preventDefault(); confirmStagingCommands(); return; }
        }
    }

    if ((e.ctrlKey && e.code === 'Space') || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        if (isAskBarExpanded) closeTerminal();
        else openTerminal();
        return;
    }

    if (e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (typeof saveData === 'function') saveData(); 
        if (typeof saveMoneyData === 'function') saveMoneyData(); 
        if (typeof saveHealthData === 'function') saveHealthData(); 
        if (typeof saveWorkspaceState === 'function') saveWorkspaceState();
        showToast('[SYSTEM] All data saved');
        return;
    }

    if (e.key === 'Escape') {
        if (isAskBarExpanded) {
            if (isStagingActive) cancelStaging();
            closeTerminal();
            return;
        }
        if (typeof closeModals === 'function') closeModals();
        document.querySelectorAll('.dropdown-content.show').forEach(d => d.classList.remove('show'));
        return;
    }

    // typing (or a field that just vanished under your fingers): keys are text, not shortcuts
    if (CortexKeys.isTyping(e)) return;

    const anyModalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');
    const pomoOverlay = document.getElementById('pomodoroOverlay');
    const fullPomoOpen = pomoOverlay && pomoOverlay.style.display === 'flex';
    if (anyModalOpen || fullPomoOpen || e.ctrlKey || e.altKey || e.metaKey) return;

    switch (e.key) {
        case ',':
            e.preventDefault();
            if (typeof openSettingsModal === 'function') openSettingsModal();
            break;
        case 'r':
        case 'R':
            e.preventDefault();
            if (typeof toggleRedMode === 'function') toggleRedMode();
            break;
        case 'ArrowLeft':
            e.preventDefault(); 
            if (typeof shiftSelectedDate === 'function') shiftSelectedDate(-1); 
            if (typeof selectedDateStr !== 'undefined') showToast(`Date: ${selectedDateStr}`); 
            break;
        case 'ArrowRight':
            e.preventDefault(); 
            if (typeof shiftSelectedDate === 'function') shiftSelectedDate(1); 
            if (typeof selectedDateStr !== 'undefined') showToast(`Date: ${selectedDateStr}`); 
            break;
        case 't':
        case 'T':
            e.preventDefault(); 
            if (typeof jumpToDate === 'function' && typeof todayStr !== 'undefined') jumpToDate(todayStr); 
            if (typeof todayStr !== 'undefined') showToast(`Today: ${todayStr}`); 
            break;
        case 'p':
        case 'P':
            e.preventDefault(); 
            if (typeof openPlanTomorrowModal === 'function') openPlanTomorrowModal(); 
            break;
        case 's':
        case 'S':
            e.preventDefault();
            if (typeof activeSlots !== 'undefined' && activeSlots.length >= 2) {
                const temp = activeSlots[0];
                activeSlots[0] = activeSlots[1];
                activeSlots[1] = temp;
                if (typeof renderQuadrantLayout === 'function') renderQuadrantLayout();
                showToast('Swapped quadrants');
            }
            break;
        case '?':
            e.preventDefault(); 
            if (typeof openShortcutsHelp === 'function') openShortcutsHelp(); 
            break;
    }
});