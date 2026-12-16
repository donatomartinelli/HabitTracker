// --- js/core/keyguard.js ---
// WHAT YOU TYPE STAYS WHERE YOU TYPE IT
//
// Cortex has single-key shortcuts (E arrange, H HUD, V switcher, N note, T today, P plan…).
// They must never fire while you write. Two things used to break that:
//   1. A field redrawn under your fingers (a sync from the phone, the HUD's minute tick, a time
//      field that re-drew the panel at every digit) loses focus: the next keys went to the page
//      and became shortcuts. "0" even wiped the whole layout, so the window looked closed.
//   2. Time and date fields say "changed" at every digit ("1" → 01:00), and the handlers that
//      redraw threw you out of the field before you could type the second digit.
//
// What this file gives the rest of the app:
//   CortexKeys.isTyping(e)      the key belongs to a field, or you were typing in one a moment ago
//                               (a field that vanished mid-word does not turn your keys into shortcuts)
//   CortexKeys.isWriting()      a text-like field has the focus (where a redraw would lose your place)
//   CortexKeys.afterTyping(key, fn)   run fn once you leave the field (one per key, the last wins)
//   CortexKeys.keepFocus(fn)    run fn (a redraw) and put the cursor back in the same field
//   CortexKeys.appKeys()        the shortcuts of Cortex belong to this window: never in the dock or a widget
//                               on the desktop, where keys are only for writing (N there opened a note);
//                               in a panel of the desktop they are, as in the app
// and, by itself: in time/date fields a typed change waits until you leave the field or press
// Enter; choosing from the browser's picker still applies at once.

(function () {
    'use strict';

    const GRACE_MS = 1500;                     // keys right after a field vanished are still typing
    const STALE_MS = 60000;                    // a redraw never waits more than this…
    const IDLE_MS = 20000;                     // …once the field has been quiet this long
    const DATEISH = /^(date|time|datetime-local|month|week)$/i;
    const NOT_TEXT = /^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i;

    let lastFieldKeyAt = 0;
    const waiting = new Map();                 // key → fn
    let waitingSince = 0;

    function isField(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.isContentEditable) return true;
        const tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    }
    function isTextField(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
        return el.tagName === 'INPUT' && !NOT_TEXT.test(el.type || 'text');
    }
    const now = () => performance.now();

    function isTyping(e) {
        if (e && (e.isComposing || isField(e.target))) return true;
        if (isField(document.activeElement)) return true;
        return now() - lastFieldKeyAt < GRACE_MS;
    }
    function isWriting() { return isTextField(document.activeElement); }

    // Keys on a field, or keys that keep coming right after the field vanished, count as typing
    window.addEventListener('keydown', (e) => {
        if (isField(e.target)) { lastFieldKeyAt = now(); return; }
        const printable = e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
        if (printable && now() - lastFieldKeyAt < GRACE_MS) lastFieldKeyAt = now();
    }, true);

    // ------------------------------------------------------------------ redraws wait for you
    function afterTyping(key, fn) {
        if (!waiting.size) waitingSince = now();
        waiting.set(key, fn);
    }
    function flush() {
        if (!waiting.size) return;
        const fns = [...waiting.values()];
        waiting.clear();
        keepFocus(() => fns.forEach(fn => { try { fn(); } catch (err) { console.error('[keys] redraw', err); } }));
    }
    document.addEventListener('focusout', () => setTimeout(() => { if (!isWriting()) flush(); }, 0), true);
    // A field left focused while you do something else does not freeze the screen forever
    setInterval(() => {
        if (!waiting.size) return;
        if (!isWriting()) { flush(); return; }
        if (now() - waitingSince > STALE_MS && now() - lastFieldKeyAt > IDLE_MS) flush();
    }, 2000);

    // ------------------------------------------------------------------ the cursor survives a redraw
    function fieldSignature(el) {
        const attrs = [];
        for (const a of el.attributes) {
            if (a.name === 'id' || a.name === 'name' || a.name === 'placeholder' || a.name === 'type' || a.name.startsWith('data-') || a.name === 'aria-label') {
                attrs.push(`[${a.name}="${CSS.escape(a.value)}"]`);
            }
        }
        return el.tagName.toLowerCase() + attrs.join('');
    }
    function keepFocus(fn) {
        const el = document.activeElement;
        if (!isTextField(el) || el.isContentEditable) return fn();
        const sig = fieldSignature(el);
        const same = [...document.querySelectorAll(sig)];
        const index = Math.max(0, same.indexOf(el));
        const value = el.value;
        let selStart = null, selEnd = null;
        try { selStart = el.selectionStart; selEnd = el.selectionEnd; } catch (e) { /* time/number fields have no caret */ }
        const result = fn();
        if (el.isConnected && document.activeElement === el) return result;
        const back = el.id ? document.getElementById(el.id) : document.querySelectorAll(sig)[index];
        if (back && isTextField(back)) {
            // what you were writing wins over what the redraw put there
            if (back.value !== value) back.value = value;
            back.focus({ preventScroll: true });
            try { if (selStart !== null) back.setSelectionRange(selStart, selEnd); } catch (e) { /* no caret */ }
        }
        return result;
    }

    // ------------------------------------------------------------------ time and date fields
    const typedAt = new WeakMap();
    const pending = new WeakSet();
    window.addEventListener('keydown', (e) => {
        const t = e.target;
        if (!t || t.tagName !== 'INPUT' || !DATEISH.test(t.type)) return;
        if (e.key === 'Enter' && pending.has(t)) { pending.delete(t); t.dispatchEvent(new Event('change', { bubbles: true })); return; }
        typedAt.set(t, now());
    }, true);
    window.addEventListener('change', (e) => {
        const t = e.target;
        if (!t || t.tagName !== 'INPUT' || !DATEISH.test(t.type) || !e.isTrusted) return;
        // typed (not picked) and still in the field: hold the change until you leave it
        if (document.activeElement === t && now() - (typedAt.get(t) || 0) < 1000) {
            e.stopImmediatePropagation();
            pending.add(t);
        }
    }, true);
    document.addEventListener('focusout', (e) => {
        const t = e.target;
        if (!t || !pending.has(t)) return;
        pending.delete(t);
        t.dispatchEvent(new Event('change', { bubbles: true }));
    }, true);

    // a panel of the desktop is the app (one section of it): its keys are there
    const appKeys = () => !window.CortexWidget || window.CortexWidget === 'panel';

    window.CortexKeys = { isTyping, isWriting, afterTyping, keepFocus, isField, appKeys };
})();
