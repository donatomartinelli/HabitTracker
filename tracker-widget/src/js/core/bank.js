// --- js/core/bank.js ---
// YOUR BANK IN CORTEX (isybank, through Enable Banking / PSD2: read-only, no payments).
//
// How it works:
//   - The desktop app is the bridge: it holds the private key of your Enable Banking application (kept by
//     src-tauri/src/lib.rs in Cortex's own folder, never synced) and talks to api.enablebanking.com.
//   - "Connect" opens your bank's sign-in in a separate window; you approve in the isybank app. The bank
//     gives read access for up to 180 days, then you approve again (Cortex reminds you).
//   - Every 8 hours (and when you press Update) the bridge reads balances and movements and merges them
//     into your transactions (js/modules/money-engine.js). The result syncs to your other devices like
//     everything else; pressing Update on the phone asks the computer to do it (Realtime).
//   - Banks allow about four automatic reads a day: more than that may be refused for a few hours.
//
// Synced state: mBank (js/core/state.js). Events: 'cortex:bank' on document whenever something changes.

(function () {
    'use strict';

    const API = 'https://api.enablebanking.com';
    const REDIRECT = 'https://donatomartinelli.github.io/HabitTracker/bank-callback.html';
    const CONTROL_PANEL = 'https://enablebanking.com/cp/applications';
    const BANK_MATCH = /isybank/i;
    const AUTO_EVERY_H = 8;
    const T = window.__TAURI__;
    const desktop = Boolean(T && T.core && typeof T.core.invoke === 'function');

    let keyInfo = null;            // { app_id, pem } on the bridge computer
    let signKey = null, token = '', tokenUntil = 0;
    let busy = '';                 // what is happening now (for the UI)
    let lastRemoteAsk = 0;

    const E = () => window.MoneyEngine;
    const emit = () => document.dispatchEvent(new CustomEvent('cortex:bank'));
    const say = (msg) => { if (typeof showToast === 'function') showToast(msg); };
    const myId = () => (window.CortexDevices ? window.CortexDevices.deviceId() : '');
    const st = () => (typeof mBank !== 'undefined' && mBank) ? mBank : {};
    function setState(patch) {
        mBank = Object.assign({}, st(), patch);
        if (typeof saveMoneyData === 'function') saveMoneyData();
        emit();
    }
    function setBusy(what) { busy = what || ''; emit(); }

    // ------------------------------------------------------------------ signing requests (RS256 JWT)
    const b64url = (bytes) => btoa(String.fromCharCode.apply(null, bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
    function lenBytes(n) { if (n < 0x80) return [n]; const b = []; while (n) { b.unshift(n & 0xff); n >>= 8; } return [0x80 | b.length].concat(b); }
    function pemToPkcs8(pem) {
        const bin = atob(String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
        const der = Array.from(bin, c => c.charCodeAt(0));
        if (!/BEGIN RSA PRIVATE KEY/.test(pem)) return new Uint8Array(der);
        // PKCS#1 (openssl genrsa) → PKCS#8, which is what the browser can import
        const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
        const body = [0x02, 0x01, 0x00].concat(algo, [0x04], lenBytes(der.length), der);
        return new Uint8Array([0x30].concat(lenBytes(body.length), body));
    }
    async function jwt() {
        if (!keyInfo) throw Object.assign(new Error('No key on this computer'), { kind: 'key' });
        const now = Math.floor(Date.now() / 1000);
        if (token && now < tokenUntil - 60) return token;
        if (!signKey) {
            signKey = await crypto.subtle.importKey('pkcs8', pemToPkcs8(keyInfo.pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
        }
        const data = enc({ typ: 'JWT', alg: 'RS256', kid: keyInfo.app_id }) + '.' + enc({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 });
        const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signKey, new TextEncoder().encode(data));
        token = data + '.' + b64url(new Uint8Array(sig));
        tokenUntil = now + 3600;
        return token;
    }

    async function call(method, path, body) {
        let res;
        const send = async () => T.http.fetch(API + path, {
            method,
            headers: Object.assign({ Authorization: 'Bearer ' + await jwt(), Accept: 'application/json' }, body ? { 'Content-Type': 'application/json' } : {}),
            body: body ? JSON.stringify(body) : undefined
        });
        try {
            try { res = await send(); }
            catch (e) {
                if (e && e.kind) throw e;
                // the first request right after the app starts can fail while the network wakes up: once more
                await new Promise(r => setTimeout(r, 1500));
                res = await send();
            }
        } catch (e) {
            if (e && e.kind) throw e;
            throw Object.assign(new Error(String(e && e.message || e)), { kind: 'offline' });
        }
        const text = await res.text();
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { message: text }; }
        if (!res.ok) {
            const msg = [data.message, data.error, typeof data.detail === 'string' ? data.detail : ''].filter(Boolean).join(' · ') || ('HTTP ' + res.status);
            throw Object.assign(new Error(msg), { status: res.status, data, kind: kindOf(res.status, msg, path) });
        }
        return data;
    }
    function kindOf(status, msg, path) {
        if ((status === 401 || status === 403) && /not active|inactive|pending|restricted/i.test(msg) && /application/i.test(msg)) return 'inactive';
        if ((status === 401 || status === 403) && /jwt|token|kid|signature|application|not provided|not exist/i.test(msg)) return 'key';
        if (status === 429 || /too many|rate limit|limit exceeded|exceeded/i.test(msg)) return 'limit';
        if (/expired|revoked|invalid session|session.*(closed|not found)|consent|authori[sz]ation/i.test(msg) || (status === 401 || status === 403) && /^\/(accounts|sessions)/.test(path)) return 'expired';
        if (status >= 500) return 'down';
        return 'other';
    }
    function explain(e) {
        switch (e && e.kind) {
            case 'key': return 'Enable Banking did not accept the key on this computer. Set it up again (Money → Bank → Set up).';
            case 'inactive': return 'Your Enable Banking application is not active yet: in the Control Panel press "Activate by linking accounts" and approve in the isybank app.';
            case 'expired': return 'The bank access has expired or was withdrawn: connect again (it takes a minute in the isybank app).';
            case 'limit': return 'The bank allows only a few updates a day: Cortex will try again later.';
            case 'down': return 'The bank service is not answering right now: Cortex will try again later.';
            case 'offline': return 'No connection to the bank service. Check the internet connection.';
            default: return (e && e.message) || 'Something went wrong with the bank.';
        }
    }

    // ------------------------------------------------------------------ the key (desktop only)
    async function loadKey() {
        if (!desktop) return null;
        try { keyInfo = await T.core.invoke('bank_key_load'); } catch (e) { keyInfo = null; }
        signKey = null; token = '';
        emit();
        return keyInfo;
    }
    // From Downloads (no arguments) or pasted: { appId, pem }
    async function importKey(pasted) {
        if (!desktop) throw new Error('Open Cortex on your computer (desktop app) to set up the bank.');
        const args = pasted && pasted.pem ? { appId: String(pasted.appId || '').trim(), pem: String(pasted.pem) } : {};
        const k = await T.core.invoke('bank_key_import', args);
        if (!k) return null;
        keyInfo = k; signKey = null; token = '';
        // check it now: a wrong key is better found here than at the first update
        try { await call('GET', '/application'); }
        catch (e) {
            if (e.kind === 'key') { await T.core.invoke('bank_key_forget').catch(() => {}); keyInfo = null; signKey = null; token = ''; emit(); throw new Error('Enable Banking does not recognise this key (' + e.message + '). Use the .pem of the application you registered.'); }
            if (e.kind === 'inactive') setState({ lastError: explain(e) });
        }
        setState({ bridge: myId(), appId: k.app_id });
        return k;
    }
    async function forgetKey() {
        if (desktop) await T.core.invoke('bank_key_forget').catch(() => {});
        keyInfo = null; signKey = null; token = '';
        emit();
    }

    // ------------------------------------------------------------------ connecting (bank sign-in window)
    function signInWindow(url) {
        return new Promise((resolve, reject) => {
            const off = [];
            let done = false;
            const finish = (fn, v) => { if (done) return; done = true; off.forEach(f => { try { f(); } catch (e) { /* gone */ } }); fn(v); };
            Promise.all([
                T.event.listen('bank-auth-return', (e) => finish(resolve, String(e.payload || ''))),
                T.event.listen('bank-auth-closed', () => setTimeout(() => finish(reject, Object.assign(new Error('You closed the bank window before finishing.'), { kind: 'cancel' })), 600))
            ]).then(fns => {
                off.push(...fns);
                return T.core.invoke('bank_auth_window', { url, redirect: REDIRECT });
            }).catch(e => finish(reject, e instanceof Error ? e : new Error(String(e))));
        });
    }

    async function findBank() {
        const list = await call('GET', '/aspsps?country=IT&psu_type=personal');
        const banks = (list && list.aspsps) || [];
        return banks.find(b => BANK_MATCH.test(b.name)) || null;
    }

    async function connect() {
        if (!desktop) throw new Error('Connect the bank from Cortex on your computer: the phone gets everything through sync.');
        if (!keyInfo) await loadKey();
        if (!keyInfo) throw new Error('First set up the Enable Banking key (step 1).');
        setBusy('Looking for isybank…');
        try {
            const bank = await findBank();
            if (!bank) throw new Error('isybank is not in the Enable Banking list right now.');
            const maxS = Math.min(Number(bank.maximum_consent_validity) || 180 * 86400, 180 * 86400);
            const validUntil = new Date(Date.now() + maxS * 1000 - 3600e3).toISOString();
            const state = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
            const auth = await call('POST', '/auth', {
                access: { valid_until: validUntil },
                aspsp: { name: bank.name, country: bank.country },
                state, redirect_url: REDIRECT, psu_type: 'personal', language: 'it'
            });
            setBusy('Approve in the bank window (and in the isybank app)…');
            const back = new URL(await signInWindow(auth.url));
            if (back.searchParams.get('error')) throw new Error(back.searchParams.get('error_description') || back.searchParams.get('error'));
            if (back.searchParams.get('state') !== state) throw new Error('The answer from the bank did not match: try again.');
            const code = back.searchParams.get('code');
            if (!code) throw new Error('The bank did not give access.');
            setBusy('Reading your accounts…');
            const sess = await call('POST', '/sessions', { code });
            const old = st().sessionId;
            const accounts = (sess.accounts || []).map(a => ({
                uid: a.uid,
                name: a.name || a.product || (a.cash_account_type === 'CARD' ? 'Card' : 'Account'),
                iban: a.account_id && a.account_id.iban || '',
                currency: a.currency || 'EUR'
            })).filter(a => a.uid);
            if (!accounts.length) throw new Error('The bank shared no accounts. In the Enable Banking Control Panel, link the isybank account to your application, then connect again.');
            setState({
                status: 'linked', bridge: myId(), appId: keyInfo.app_id,
                bank: { name: bank.name, country: bank.country, logo: bank.logo || '' },
                sessionId: sess.session_id, validUntil: (sess.access && sess.access.valid_until) || validUntil,
                accounts, lastError: '', connectedAt: new Date().toISOString(), lastSync: ''
            });
            if (old && old !== sess.session_id) call('DELETE', '/sessions/' + old).catch(() => {});
            setBusy('');
            await sync({ full: true, reason: 'connect' });
            return true;
        } catch (e) {
            setBusy('');
            if (e.kind !== 'cancel') setState({ lastError: explain(e) });
            throw e;
        }
    }

    async function disconnect() {
        const s = st();
        if (desktop && keyInfo && s.sessionId) await call('DELETE', '/sessions/' + s.sessionId).catch(() => {});
        setState({ status: 'off', sessionId: '', validUntil: '', lastError: '' });
        say('[BANK] Disconnected. The movements already imported stay in Cortex.');
    }

    // ------------------------------------------------------------------ reading balances and movements
    const AVAILABLE = ['ITAV', 'CLAV', 'XPCD', 'OPAV', 'FWAV', 'ITBD', 'CLBD', 'OPBD', 'OTHR', 'INFO', 'PRCD', 'VALU'];
    const BOOKED = ['CLBD', 'ITBD', 'OPBD', 'PRCD', 'VALU', 'ITAV', 'CLAV', 'XPCD', 'OTHR', 'INFO'];
    function pick(balances, order) {
        for (const t of order) {
            const b = balances.find(x => x.balance_type === t && x.balance_amount);
            if (b) return { amount: Math.round(parseFloat(b.balance_amount.amount) * 100) / 100, date: b.reference_date || '' };
        }
        const any = balances.find(x => x.balance_amount);
        return any ? { amount: Math.round(parseFloat(any.balance_amount.amount) * 100) / 100, date: any.reference_date || '' } : null;
    }

    async function readAccount(a, full) {
        const bal = await call('GET', `/accounts/${encodeURIComponent(a.uid)}/balances`);
        const balances = (bal && bal.balances) || [];
        const avail = pick(balances, AVAILABLE);
        const booked = pick(balances, BOOKED);
        const s = st();
        let q;
        if (full || !s.lastSync) q = 'strategy=longest';
        else q = 'date_from=' + E().addDays(s.lastSync.slice(0, 10), -10);
        const read = async (query) => {
            const out = [];
            let ck = '', guard = 0;
            do {
                const r = await call('GET', `/accounts/${encodeURIComponent(a.uid)}/transactions?${query}${ck ? '&continuation_key=' + encodeURIComponent(ck) : ''}`);
                (r.transactions || []).forEach(t => out.push(t));
                ck = r.continuation_key || '';
            } while (ck && ++guard < 60);
            return out;
        };
        let txs;
        try { txs = await read(q); }
        catch (e) {
            // a bank that does not like "as far back as possible": the last 89 days always work
            if (q !== 'strategy=longest' || !(e.status === 400 || e.status === 422)) throw e;
            txs = await read('date_from=' + E().addDays(new Date().toISOString().slice(0, 10), -89));
        }
        return { avail, booked, txs };
    }

    async function sync(opts) {
        opts = opts || {};
        const s = st();
        if (busy && opts.reason !== 'connect') return false;
        if (!desktop) { requestSync(); return false; }
        if (!keyInfo) await loadKey();
        if (!keyInfo || s.status !== 'linked' || !s.sessionId) return false;
        if (s.validUntil && Date.parse(s.validUntil) < Date.now()) { setState({ status: 'expired', lastError: explain({ kind: 'expired' }) }); return false; }
        setBusy(opts.full ? 'Reading your whole history…' : 'Updating from the bank…');
        try {
            const accounts = s.accounts || [];
            let list = (typeof mTransactions !== 'undefined' ? mTransactions : []).slice();
            const created = [];
            const added = [];
            let matched = 0;
            const ownIbans = accounts.map(a => a.iban).filter(Boolean);
            const nextAccounts = [];
            for (const a of accounts) {
                const r = await readAccount(a, opts.full);
                const res = E().mergeBank(list, r.txs, {
                    acct: a.uid,
                    categories: (typeof mCategories !== 'undefined' ? mCategories : []).concat(created),
                    rules: typeof mCatRules !== 'undefined' ? mCatRules : [],
                    ownIbans, created
                });
                list = res.list;
                added.push(...res.added);
                matched += res.matched;
                nextAccounts.push(Object.assign({}, a, {
                    available: r.avail ? r.avail.amount : a.available,
                    booked: r.booked ? r.booked.amount : a.booked,
                    balanceDate: (r.avail && r.avail.date) || (r.booked && r.booked.date) || new Date().toISOString().slice(0, 10)
                }));
            }
            window.cortexQuietSave = true;
            try {
                mTransactions = list;
                created.forEach(c => { if (!mCategories.includes(c)) mCategories.push(c); });
                const total = nextAccounts.reduce((acc, a) => acc + (Number(a.available !== undefined ? a.available : a.booked) || 0), 0);
                mBalance = Math.round(total * 100) / 100;
                const dates = list.filter(t => t.source === 'bank').map(t => t.date).sort();
                mBank = Object.assign({}, st(), {
                    accounts: nextAccounts, lastSync: new Date().toISOString(), lastSyncBy: myId(), lastError: '',
                    historyFrom: dates[0] || st().historyFrom || ''
                });
                if (typeof moneyAfterBankImport === 'function') moneyAfterBankImport(added.filter(t => !t.pending));
                saveMoneyData();
            } finally { window.cortexQuietSave = false; }
            setBusy('');
            if (typeof renderMoneyAllActivePanes === 'function') {
                if (window.CortexKeys && CortexKeys.isWriting()) CortexKeys.afterTyping('bank', renderMoneyAllActivePanes);
                else renderMoneyAllActivePanes();
            }
            const fresh = added.filter(t => !t.pending).length;
            if (opts.reason === 'connect') say(`[BANK] Connected: ${fresh} movements imported${matched ? `, ${matched} of yours matched` : ''}.`);
            else if (fresh || opts.reason === 'manual') say(fresh ? `[BANK] ${fresh} new movement${fresh === 1 ? '' : 's'}${matched ? ` (${matched} matched with yours)` : ''}` : '[BANK] Up to date');
            return true;
        } catch (e) {
            setBusy('');
            const patch = { lastError: explain(e), lastErrorAt: new Date().toISOString() };
            if (e.kind === 'expired') patch.status = 'expired';
            setState(patch);
            if (opts.reason !== 'auto') say('[BANK] ' + explain(e));
            console.warn('[bank] sync failed', e);
            return false;
        }
    }

    // On a device that is not the bridge: ask the computer (if it is on) to update
    function requestSync() {
        const s = st();
        if (desktop && keyInfo) return sync({ reason: 'manual' });
        const online = window.CortexRealtime ? window.CortexRealtime.online() : {};
        if (s.bridge && online[s.bridge] && window.CortexRealtime && window.CortexRealtime.broadcast) {
            window.CortexRealtime.broadcast('bank-refresh', { from: myId() });
            say('[BANK] Asked your computer to update from the bank…');
            return true;
        }
        say('[BANK] Updates come from Cortex on your computer: open it there and the movements arrive here too.');
        return false;
    }

    document.addEventListener('cortex:live', (e) => {
        const d = e.detail || {};
        if (d.event !== 'bank-refresh' || !desktop || !keyInfo) return;
        if (Date.now() - lastRemoteAsk < 3 * 60e3) return;
        lastRemoteAsk = Date.now();
        sync({ reason: 'remote' });
    });

    function due() {
        const s = st();
        if (s.status !== 'linked' || !keyInfo) return false;
        if (s.lastErrorAt && Date.now() - Date.parse(s.lastErrorAt) < 60 * 60e3) return false;     // after a refusal: wait an hour
        return !s.lastSync || Date.now() - Date.parse(s.lastSync) > AUTO_EVERY_H * 3600e3;
    }
    async function tick() { if (navigator.onLine !== false && due()) await sync({ reason: 'auto' }); }

    window.CortexBank = {
        desktop,
        redirect: REDIRECT,
        controlPanel: CONTROL_PANEL,
        state: st,
        busy: () => busy,
        hasKey: () => Boolean(keyInfo),
        appId: () => (keyInfo ? keyInfo.app_id : ''),
        isBridge: () => desktop && Boolean(keyInfo),
        bridgeOnline: () => { const s = st(); const on = window.CortexRealtime ? window.CortexRealtime.online() : {}; return Boolean(s.bridge && on[s.bridge]); },
        daysLeft: () => { const s = st(); return s.validUntil ? Math.floor((Date.parse(s.validUntil) - Date.now()) / 86400e3) : null; },
        loadKey, importKey, forgetKey, connect, disconnect, sync, requestSync, explain
    };

    window.addEventListener('DOMContentLoaded', () => {
        if (!desktop) return;
        loadKey().then(() => setTimeout(tick, 20000));
        setInterval(tick, 10 * 60e3);
    });
})();
