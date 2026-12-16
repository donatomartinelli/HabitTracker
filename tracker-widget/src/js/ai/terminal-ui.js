// --- js/ai/terminal-ui.js ---
// THE COMMAND BAR, its frame: opening and closing it, the queue of commands waiting to run, the AI fallback.
// What it lists and the keys you press in it are in js/ai/palette.js, which loads after this file and
// provides updateLivePreviewAndSuggestions() and hideSuggestionsAndPreview().
//
// It has no place of its own on the page: it is the last button of the dock. Pressed (or Ctrl+K) the button
// stretches into the field and the answers rise above it; closing, everything goes back into the button.

let toastTimeout;
let isStagingActive = false;
let isAskBarExpanded = false;
let stagedCommands = [];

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

const askBar = () => document.getElementById('ask-bar-container');
let barMoves = [];          // the animations of the bar that are running

// The shape of the dock's button, seen from inside the bar: where the bar starts and ends
function buttonInsideBar(bar) {
    const p = bar.getBoundingClientRect();
    const btn = document.querySelector('#mobile-bottom-nav [data-cmd]');
    let b = btn && btn.getBoundingClientRect();
    if (!b || !b.width) b = { left: p.left + p.width / 2 - 24, right: p.left + p.width / 2 + 24, top: p.bottom - 54, bottom: p.bottom - 6, width: 48, height: 48 };
    const px = (n) => `${Math.max(0, Math.round(n))}px`;
    return {
        clip: `inset(${px(b.top - p.top)} ${px(p.right - b.right)} ${px(p.bottom - b.bottom)} ${px(b.left - p.left)} round ${px(b.height / 2)})`,
        half: `inset(${px((b.top - p.top) * 0.5)} 0px 0px 0px round 24px)`,
        x: b.left + b.width / 2
    };
}
const barStill = (bar) => !bar || !bar.animate || (window.CortexMotion && CortexMotion.reduced());

function growBar() {
    const bar = askBar();
    if (barStill(bar)) return;
    const from = buttonInsideBar(bar), r = parseFloat(getComputedStyle(bar).borderTopLeftRadius) || 0;
    const lead = bar.querySelector('.ask-lead'), at = lead.getBoundingClientRect();
    const out = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
    barMoves = [
        // the last step lets the shadow out, which the clip would cut
        bar.animate([
            { clipPath: from.clip },
            { clipPath: from.half, offset: 0.42 },
            { clipPath: `inset(0px 0px 0px 0px round ${r}px)`, offset: 0.84 },
            { clipPath: `inset(-90px -90px -90px -90px round ${r + 90}px)` }
        ], { duration: 380, easing: out }),
        lead.animate([{ transform: `translateX(${from.x - at.left - at.width / 2}px)` }, { transform: 'none' }], { duration: 320, easing: out }),
        ...[...bar.querySelectorAll('.ask-bar-input, .ask-keys, .ask-run, .ask-close')].map(el => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 110, fill: 'backwards' })),
        ...[...bar.children].slice(1).map(el => el.animate([{ opacity: 0, transform: 'translateY(22px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 70, easing: out, fill: 'backwards' }))
    ];
}

function shrinkBar(done) {
    const bar = askBar();
    barMoves.forEach(a => a.cancel());
    barMoves = [];
    if (barStill(bar)) { done(); return; }
    const to = buttonInsideBar(bar), r = parseFloat(getComputedStyle(bar).borderTopLeftRadius) || 0;
    const a = bar.animate([
        { clipPath: `inset(0px 0px 0px 0px round ${r}px)`, opacity: 1 },
        { clipPath: to.half, opacity: 1, offset: 0.5 },
        { clipPath: to.clip, opacity: 0.2 }
    ], { duration: 230, easing: 'cubic-bezier(0.5, 0, 0.7, 0.4)' });
    barMoves = [a];
    // a window that is not being painted never gets to the end of an animation: the clock does
    let over = false;
    const end = () => { if (!over) { over = true; done(); } };
    a.onfinish = end;
    a.oncancel = end;
    setTimeout(end, 320);
}

// The phone's keyboard covers the bottom of the page: the bar stands on top of it
function liftBar() {
    const bar = askBar(), vv = window.visualViewport;
    if (!bar || !vv) return;
    const covered = isAskBarExpanded ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    bar.style.bottom = covered > 80 ? `${Math.round(covered + 8)}px` : '';
    bar.style.maxHeight = covered > 80 ? `${Math.round(vv.height - 24)}px` : '';
}
if (window.visualViewport) ['resize', 'scroll'].forEach(ev => window.visualViewport.addEventListener(ev, () => { if (isAskBarExpanded) liftBar(); }));

function openTerminal() {
    const bar = askBar(), input = document.getElementById('terminal-input');
    if (!bar || !input) return;
    if (typeof setHudTemporaryExpansion === 'function') setHudTemporaryExpansion(true);
    const closed = !isAskBarExpanded;
    isAskBarExpanded = true;
    barMoves.forEach(a => a.cancel());
    barMoves = [];
    bar.classList.remove('closing');
    bar.classList.add('expanded');
    document.getElementById('terminalOverlay')?.classList.add('show');
    input.disabled = false;
    input.placeholder = document.body.classList.contains('mobile-view-mode') ? 'Type or search…' : 'Type a command, a sentence, or search…';
    input.focus({ preventScroll: true });
    updateLivePreviewAndSuggestions();
    if (closed) growBar();          // measured while the dock is still where it is
    document.body.classList.add('terminal-open');
    liftBar();
}

function closeTerminal() {
    const bar = askBar(), input = document.getElementById('terminal-input');
    const wasOpen = isAskBarExpanded;
    isAskBarExpanded = false;
    document.body.classList.remove('terminal-open');
    document.getElementById('terminalOverlay')?.classList.remove('show');
    if (input) { input.disabled = false; input.blur(); }
    const empty = () => {
        if (isAskBarExpanded) return;       // opened again meanwhile
        bar?.classList.remove('expanded', 'closing');
        if (input) input.value = '';
        cancelStaging();
        hideSuggestionsAndPreview();
        const answer = document.getElementById('terminal-ai-answer');
        if (answer) { answer.style.display = 'none'; answer.innerHTML = ''; }
        liftBar();
    };
    if (wasOpen && bar) { bar.classList.add('closing'); shrinkBar(empty); } else empty();

    if (typeof setHudTemporaryExpansion === 'function') {
        const anyModalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');
        if (!anyModalOpen) setHudTemporaryExpansion(false);
    }
}

// The Run button of the phone does what Enter does
function runTerminalInput() {
    document.getElementById('terminal-input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}

// ? and "help" open the Help page (js/core/help.js)
function openShortcutsHelp(chapterId, query) {
    closeTerminal();
    if (window.CortexHelp) window.CortexHelp.open(chapterId, query);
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
    if (!CortexKeys.appKeys()) return;     // the dock and the widgets on the desktop have no command bar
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