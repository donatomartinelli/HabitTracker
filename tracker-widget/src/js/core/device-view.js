// --- js/core/device-view.js ---
// THE PHONE AND THE TABLET, CHANGED FROM THE COMPUTER (Settings → Devices → Edit, or the Arrange tray)
//
// You see the device in a frame, at the size of its own screen, with your data: it is Cortex itself,
// opened as a guest (js/core/boot.js): a copy in memory that signs in nowhere and saves nothing.
// Its cards are loose, as with Arrange; next to it are its dock, look and background.
// What you change of how it looks comes back here (js/core/prefs.js → saveLookOf, and for the tablet
// the panes of its pages), is synced like everything else, and the device shows it a moment later.

(function () {
    'use strict';

    const SIZES = { phone: [390, 844], tablet: [820, 1180] };
    // not for a guest: who you are, the sync, the machine, where you were, the running timer (it would ring twice)
    const PRIVATE = /^(cortex_(auth|gist|sync|live|bank|bridge|apple|claude|icloud|nav|mobile|force|prefs_device|device)|tracker_focus_session)/;
    const copy = (v) => JSON.parse(JSON.stringify(v));

    let root = null, frame = null, kind = '', noteTimer = 0;

    const signedIn = () => Boolean(window.CortexAccount && CortexAccount.isSignedIn());
    const name = () => CortexDevices.nameOf(kind);
    function say(text, stay = false) {
        const n = root && root.querySelector('.dv-note');
        if (!n) return;
        n.textContent = text;
        clearTimeout(noteTimer);
        if (!stay) noteTimer = setTimeout(() => { n.textContent = ''; }, 2500);
    }
    const saved = () => (signedIn() ? say('Saved') : say(`Saved here. Sign in to send it to the ${name().toLowerCase()}`, true));

    // What the Cortex in the frame asks for as it starts (js/core/boot.js)
    function guest(el) {
        if (!frame || el !== frame) return null;
        const of = kind, mine = () => frame === el;
        return {
            kind: of,
            dock: ((CortexDevices.get(of) || {}).dock || []).slice(),
            data: () => Object.fromEntries(Object.entries(cortexStore.dump()).filter(([k]) => !PRIVATE.test(k))),
            saveLook: (patch) => { saveLookOf(of, copy(patch)); if (mine()) saved(); },
            saveTree(key, tree) {
                if (!key.startsWith(`${of}/`)) return;
                if (tree) macroDefaultTrees[key] = copy(tree); else delete macroDefaultTrees[key];
                saveMacroDefaultTrees();
                if (typeof markLocalChangeForCloud === 'function') markLocalChangeForCloud();
                if (mine()) saved();
            },
            arranging: (on) => { if (mine()) root.querySelector('[data-dv-move]').setAttribute('aria-pressed', String(on)); },
            ready: () => { if (mine()) ready(); }
        };
    }

    function ready() {
        const win = frame.contentWindow;
        root.querySelector('.dv-device').classList.remove('is-loading');
        win.navigateToSection('today', 'today');
        win.CortexArrange.start();
        CortexSettings.lookOf(root.querySelector('.dv-look'), { win, kind });
        win.document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !win.CortexArrange.on() && !win.document.querySelector('[role="dialog"]')) close(); });
    }

    // As big as it fits, never bigger than it is
    function fit() {
        if (!root || !frame) return;
        const stage = root.querySelector('.dv-stage'), known = CortexDevices.get(kind) || {};
        const [w, h] = known.w && known.h ? [known.w, known.h] : SIZES[kind];
        const s = Math.min(1, (stage.clientWidth - 48) / w, (stage.clientHeight - 48) / h);
        const box = root.querySelector('.dv-device');
        box.style.width = `${Math.round(w * s)}px`;
        box.style.height = `${Math.round(h * s)}px`;
        frame.style.width = `${w}px`;
        frame.style.height = `${h}px`;
        frame.style.transform = `scale(${s})`;
    }

    function show(which) {
        kind = which;
        root.setAttribute('aria-label', `Edit the ${name().toLowerCase()}`);
        root.querySelectorAll('[data-dv-kind]').forEach(b => {
            const on = b.dataset.dvKind === kind;
            b.classList.toggle('active', on);
            b.setAttribute('aria-checked', String(on));
        });
        const box = root.querySelector('.dv-device');
        box.className = `dv-device is-${kind} is-loading`;
        box.replaceChildren();
        root.querySelector('.dv-look').replaceChildren();
        frame = document.createElement('iframe');
        frame.title = `Cortex on the ${name().toLowerCase()}`;
        frame.src = new URL(`index.html?as=${kind}`, location.href.split(/[?#]/)[0]).href;
        fit();
        box.appendChild(frame);
        const known = getPref('looks')[kind];
        say(known ? '' : `Open Cortex on the ${name().toLowerCase()} once to see its own look here`, true);
    }

    function open(which = 'phone') {
        if (!SIZES[which] || window.CortexGuest) return;
        if (CortexDevices.kind() !== 'computer') { if (typeof showToast === 'function') showToast('From the computer: Settings → Devices → Edit'); return; }
        if (window.CortexArrange) CortexArrange.stop();
        if (typeof closeMoreSheet === 'function') closeMoreSheet();
        if (document.getElementById('cx-settings') && typeof closeSettingsPage === 'function') closeSettingsPage();
        if (!root) {
            root = document.createElement('div');
            root.className = 'dv';
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-modal', 'true');
            root.innerHTML = `
                <header class="dv-head">
                    <div class="cx-seg" role="radiogroup" aria-label="Device">
                        ${Object.keys(SIZES).map(k => `<button type="button" role="radio" data-dv-kind="${k}">${cxIcon(k, 16)}${CortexDevices.nameOf(k)}</button>`).join('')}
                    </div>
                    <button type="button" class="cx-btn dv-move" data-dv-move aria-pressed="true">${cxIcon('arrange', 16)}Move the cards</button>
                    <span class="dv-note" role="status"></span>
                    <button type="button" class="cx-btn is-primary" data-dv-close>Done</button>
                </header>
                <div class="dv-stage"><div class="dv-device"></div></div>
                <aside class="dv-look" aria-label="How it looks"></aside>`;
            root.addEventListener('click', (e) => {
                const k = e.target.closest('[data-dv-kind]');
                if (k && k.dataset.dvKind !== kind) show(k.dataset.dvKind);
                else if (e.target.closest('[data-dv-close]')) close();
                else if (e.target.closest('[data-dv-move]') && frame.contentWindow.CortexArrange) frame.contentWindow.CortexArrange.toggle();
            });
            root.addEventListener('keydown', (e) => {
                e.stopPropagation();                    // the keys of the page underneath sleep
                if (e.key === 'Escape') close();
            });
            document.body.appendChild(root);
            window.addEventListener('resize', fit);
        }
        show(which);
        root.querySelector('[data-dv-kind].active').focus({ preventScroll: true });
    }

    function close() {
        if (!root) return;
        const gone = root;
        root = frame = null;
        window.removeEventListener('resize', fit);
        if (window.CortexMotion) CortexMotion.leave(gone, () => gone.remove()); else gone.remove();
    }

    window.CortexDeviceView = { open, close, guest, isOpen: () => Boolean(root) };
})();
