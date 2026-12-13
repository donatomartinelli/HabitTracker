// --- js/modules/money.js ---
// MONEY: your real balance and every movement (isybank through js/core/bank.js), piggy banks, where
// the money goes, subscriptions and the wishlist. Each pane can be a tab or a tile:
//   m_summary    balance, free to spend, this month, the bank connection
//   m_tx         every movement: search, filter, change the category (Money learns the merchant)
//   m_analytics  where the money went this month: categories and budgets, pace, top merchants
//   m_vaults     piggy banks: goals with automatic saving (each month, % of income, round-ups)
//   m_chart      the balance day by day
//   m_bills      subscriptions spotted in your movements + bills you add by hand
//   m_incubator  wishlist: things you are thinking of buying
// Pure logic (descriptions, categories, duplicates, subscriptions, sums): js/modules/money-engine.js.
// Without a bank connected everything still works by hand, as before.

let mTxLimit = parseInt(cortexStore.getItem('m_tx_limit'), 10) || 60;
let mTxCategoryFilter = 'ALL';
let mTxQuery = '';
let mTxMonth = 'ALL';
let editingTxId = null;
let mOpenTxId = null;
let activeCatPopoverTxId = null;
let mSpendMonth = null;            // month shown in Spending (YYYY-MM)
let mChartDays = parseInt(cortexStore.getItem('m_chart_days'), 10) || 90;
let mEditingBudget = null;
let mShowCatManager = false;

// Wishlist categories (like Tasks)
let mWishCategories = safeJsonParse(cortexStore.getItem('m_wish_cats'), ['General', 'Vestiti', 'Office Supplies', 'Tech']);
let editingWishId = null;
let buyingInlineWishId = null;

const ME = () => window.MoneyEngine;

document.addEventListener('mousedown', (e) => {
    if (activeCatPopoverTxId && !e.target.closest('.mx-cat-wrap')) {
        activeCatPopoverTxId = null;
        renderMoneyAtomTransactions();
    }
});
document.addEventListener('cortex:bank', () => {
    renderMoneyAtomSummary();
    const modal = document.getElementById('mBankModal');
    if (modal && modal.style.display !== 'none') renderBankPanel();
});

function saveMoneyUiPrefs() {
    const map = { 'm_tx_limit': String(mTxLimit), 'm_wish_cats': mWishCategories, 'm_chart_days': String(mChartDays) };
    if (typeof persistKeysMap === 'function') persistKeysMap(map);
    else Object.entries(map).forEach(([k, v]) => cortexStore.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
}

function migrateWishlistCategories() {
    if (!Array.isArray(mWishCategories) || mWishCategories.length === 0) mWishCategories = ['General', 'Vestiti', 'Office Supplies', 'Tech'];
    let changed = false;
    (mWishlist || []).forEach(w => {
        if (!w.category || !w.category.trim()) { w.category = mWishCategories[0] || 'General'; changed = true; }
        else if (!mWishCategories.includes(w.category)) { mWishCategories.push(w.category); changed = true; }
    });
    if (changed) { saveMoneyData(); saveMoneyUiPrefs(); }
}

function getSavedOrDefaultMoneySubtree() {
    return typeof getMacroDefaultSubtree === 'function' ? getMacroDefaultSubtree('money') : makePaneNode('m_summary');
}

// ============================================================================
// SMALL HELPERS
// ============================================================================

function eur(n, withSign) {
    const v = roundCurrency(n);
    const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v < 0 ? '−' : (withSign && v > 0 ? '+' : '')) + '€' + s;
}
function eur0(n) {
    const v = Math.round(Number(n) || 0);
    return (v < 0 ? '−' : '') + '€' + Math.abs(v).toLocaleString('en-US');
}
const MX_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function monthLabel(ym, short) {
    const [y, m] = ym.split('-').map(Number);
    const name = MX_MONTHS[m - 1] || '';
    return short ? name.slice(0, 3) : `${name} ${y}`;
}
function shiftMonth(ym, n) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function niceDate(ds) {
    if (!ds) return '';
    if (ds === todayStr) return 'Today';
    const ME_ = ME();
    if (ME_ && ME_.addDays(todayStr, -1) === ds) return 'Yesterday';
    const d = parseLocalDate(ds);
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    const sameYear = ds.slice(0, 4) === todayStr.slice(0, 4);
    return `${wd} ${d.getDate()} ${MX_MONTHS[d.getMonth()].slice(0, 3)}${sameYear ? '' : ' ' + d.getFullYear()}`;
}
function catColor(name) {
    let h = 0;
    const s = String(name || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return `hsl(${h % 360} 48% 60%)`;
}
function bankLinked() { return typeof mBank !== 'undefined' && mBank && mBank.status === 'linked'; }
function bankEverConnected() { return typeof mBank !== 'undefined' && mBank && (mBank.status === 'linked' || mBank.status === 'expired'); }
function engineCtx() {
    const accounts = (mBank && mBank.accounts) || [];
    return { categories: mCategories.slice(), rules: mCatRules || [], ownIbans: accounts.map(a => a.iban).filter(Boolean), created: [] };
}
function sortMoneyTransactionsInPlace() {
    mTransactions.sort((a, b) => {
        const c = (b.date || '').localeCompare(a.date || '');
        if (c !== 0) return c;
        if (Boolean(a.pending) !== Boolean(b.pending)) return a.pending ? -1 : 1;
        const ta = parseInt((a.id || '').split('_')[1], 10) || 0;
        const tb = parseInt((b.id || '').split('_')[1], 10) || 0;
        return tb - ta;
    });
}
function txCategory(t) { return t.category || t.cat || (t.type === 'in' ? 'Entrata' : 'Generale'); }

// ============================================================================
// PIGGY BANKS: automatic saving
// ============================================================================

function piggyLog(v, amount, why) {
    v.log = (Array.isArray(v.log) ? v.log : []).concat([{ d: todayStr, a: roundCurrency(amount), w: why }]).slice(-40);
}
function piggySince(v) {
    if (v.since) return v.since;
    const ts = parseInt(String(v.id || '').split('_')[1], 10);
    return ts ? formatDate(new Date(ts)) : todayStr;
}

function buildCycleDateStr(year, monthIndex0, renewalDay) {
    const maxDays = new Date(year, monthIndex0 + 1, 0).getDate();
    return formatDate(new Date(year, monthIndex0, Math.max(1, Math.min(maxDays, parseInt(renewalDay, 10) || 1))));
}
function getLatestCycleStartOnOrBeforeToday(renewalDay) {
    const now = getNow();
    const rDay = Math.max(1, Math.min(31, parseInt(renewalDay, 10) || 1));
    if (now.getDate() >= rDay) return buildCycleDateStr(now.getFullYear(), now.getMonth(), rDay);
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return buildCycleDateStr(prev.getFullYear(), prev.getMonth(), rDay);
}
function getNextCycleDateStr(lastCycleDateStr, renewalDay) {
    const parts = (lastCycleDateStr || todayStr).split('-').map(Number);
    const next = new Date(parts[0], parts[1], 1);
    return buildCycleDateStr(next.getFullYear(), next.getMonth(), renewalDay);
}

// "Every month on day X put €Y aside" (deterministic: two devices doing it at once agree)
function processVaultMonthlyRules() {
    let changed = false;
    mVaults.forEach(v => {
        if (v.ruleType !== 'monthly_fixed' || !(parseFloat(v.ruleValue) > 0)) return;
        const rDay = Math.max(1, Math.min(31, parseInt(v.renewalDay, 10) || 1));
        if (!v.lastCycleDate) { v.lastCycleDate = getLatestCycleStartOnOrBeforeToday(rDay); changed = true; }
        let next = getNextCycleDateStr(v.lastCycleDate, rDay);
        let guard = 0;
        while (next <= todayStr && guard++ < 36) {
            if (v.target > 0 && v.balance >= v.target) { v.lastCycleDate = next; next = getNextCycleDateStr(next, rDay); changed = true; continue; }
            const amt = roundCurrency(v.ruleValue);
            v.balance = roundCurrency((parseFloat(v.balance) || 0) + amt);
            v.lastCycleDate = next;
            piggyLog(v, amt, 'Monthly');
            next = getNextCycleDateStr(next, rDay);
            changed = true;
        }
    });
    if (changed) saveMoneyData();
}

// "% of every income": incomes you type in (bank incomes go through moneyAfterBankImport)
function applyIncomeVaultRules(incomeAmount) {
    const inc = roundCurrency(incomeAmount);
    if (inc <= 0) return 0;
    let total = 0;
    mVaults.forEach(v => {
        if (v.ruleType !== 'percent_in' || !(parseFloat(v.ruleValue) > 0)) return;
        const cut = roundCurrency(inc * Math.min(100, Math.max(0, parseFloat(v.ruleValue))) / 100);
        if (cut <= 0) return;
        v.balance = roundCurrency((parseFloat(v.balance) || 0) + cut);
        piggyLog(v, cut, `${v.ruleValue}% of income`);
        total = roundCurrency(total + cut);
    });
    if (total > 0) saveMoneyData();
    return total;
}

// New booked movements from the bank: % of incomes and round-ups of card payments
function moneyAfterBankImport(added) {
    if (!Array.isArray(added) || !added.length || !mVaults.length) return 0;
    const ROUND_SKIP = /bonifico|prelievo|giroconto/i;
    let total = 0;
    added.forEach(t => {
        if (t.pig || t.transfer) return;
        let got = 0;
        mVaults.forEach(v => {
            if (t.date < piggySince(v)) return;
            if (t.type === 'in' && txCategory(t) === 'Entrata' && v.ruleType === 'percent_in' && parseFloat(v.ruleValue) > 0) {
                const cut = roundCurrency(t.amount * Math.min(100, parseFloat(v.ruleValue)) / 100);
                if (cut > 0) { v.balance = roundCurrency((parseFloat(v.balance) || 0) + cut); piggyLog(v, cut, `${v.ruleValue}% of ${t.desc}`); got += cut; }
            }
            if (t.type === 'out' && parseFloat(v.roundUp) > 0 && !ROUND_SKIP.test(t.desc || '')) {
                const extra = ME().roundUp(t.amount, parseFloat(v.roundUp));
                if (extra > 0) { v.balance = roundCurrency((parseFloat(v.balance) || 0) + extra); piggyLog(v, extra, `Round-up · ${t.desc}`); got += extra; }
            }
        });
        if (got > 0) { t.pig = roundCurrency(got); total = roundCurrency(total + got); }
    });
    return total;
}

// Without a bank: bills you added become expenses on their day (with a bank, the bank sends the real one)
function processRecurringPayments() {
    if (bankLinked()) return;
    const today = getNow();
    today.setHours(0, 0, 0, 0);
    let changed = false;
    mRecurring.forEach(rec => {
        const lastProc = rec.lastProcessed ? parseLocalDate(rec.lastProcessed) : parseLocalDate(rec.startDate);
        const startD = parseLocalDate(rec.startDate);
        const endD = rec.endDate ? parseLocalDate(rec.endDate) : parseLocalDate('2099-12-31');
        if (today < startD || today > endD) return;
        const check = new Date(lastProc);
        check.setDate(check.getDate() + 1);
        while (check <= today) {
            if (check.getDate() === parseInt(rec.dayOfMonth, 10)) {
                const amt = roundCurrency(rec.amount);
                mBalance = roundCurrency(mBalance - amt);
                mTransactions.push({ id: 'mt_' + Date.now() + '_' + Math.floor(Math.random() * 10000), date: formatDate(check), desc: rec.title, category: rec.category || 'Abbonamenti', amount: amt, type: 'out', auto: true });
                rec.lastProcessed = formatDate(check);
                changed = true;
            }
            check.setDate(check.getDate() + 1);
        }
    });
    if (changed) saveMoneyData();
}

// ============================================================================
// EXPENSES, INCOMES, EDITS (also used by the command bar, the mail scan and University)
// ============================================================================

function findMatchingVaultForExpense(category) {
    const c = (category || '').trim().toLowerCase();
    return mVaults.find(v => v.name.trim().toLowerCase() === c) || null;
}

function recordExpenseWithVaultCheck({ amount, category, desc, dateStr = todayStr, emailId = null, vaultId = null }) {
    const amt = roundCurrency(amount);
    if (amt <= 0) return null;
    let finalCat = (category || 'Generale').trim();
    // paid with the money of a piggy bank (chosen in the form, or a category named like it)
    const matchedVault = (vaultId && mVaults.find(v => v.id === vaultId)) || findMatchingVaultForExpense(finalCat);
    let newVaultBalance = null;
    if (matchedVault) {
        matchedVault.balance = roundCurrency((parseFloat(matchedVault.balance) || 0) - amt);
        piggyLog(matchedVault, -amt, desc || finalCat);
        newVaultBalance = matchedVault.balance;
        if (finalCat.toLowerCase() === matchedVault.name.toLowerCase()) finalCat = 'Generale';
    }
    if (!mCategories.includes(finalCat) && finalCat !== 'Entrata') mCategories.push(finalCat);
    mBalance = roundCurrency(mBalance - amt);
    const tx = {
        id: 'mt_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        type: 'out', amount: amt, category: finalCat,
        desc: (desc || finalCat).trim(), date: dateStr
    };
    if (matchedVault) { tx.vaultId = matchedVault.id; tx.vaultName = matchedVault.name; }
    if (emailId) tx.emailId = emailId;
    mTransactions.push(tx);
    saveMoneyData();
    renderMoneyAllActivePanes();
    return { tx, matchedVault, newVaultBalance };
}

function recordIncome({ amount, category = 'Entrata', desc = 'Income', dateStr = todayStr }) {
    const amt = roundCurrency(amount);
    if (amt <= 0) return 0;
    mBalance = roundCurrency(mBalance + amt);
    const saved = applyIncomeVaultRules(amt);
    mTransactions.push({ id: 'mt_' + Date.now(), type: 'in', amount: amt, category: category || 'Entrata', desc: desc || 'Income', date: dateStr });
    saveMoneyData();
    renderMoneyAllActivePanes();
    return saved;
}

// Change a movement's category. For bank movements Money learns it: same merchant → same category
function setTxCategory(txId, newCat) {
    const t = mTransactions.find(x => x.id === txId);
    const cat = (newCat || '').trim();
    if (!t || !cat) return;
    if (!mCategories.includes(cat) && cat !== 'Entrata') mCategories.push(cat);
    t.category = cat;
    t.userCat = true;
    let extra = 0;
    if (t.source === 'bank' && ME()) {
        const key = ME().merchantKey(t.desc);
        if (key) {
            mCatRules = (mCatRules || []).filter(r => !((r.kind || 'merchant') === 'merchant' && ME().merchantKey(r.match) === key));
            mCatRules.push({ id: 'cr_' + Date.now(), match: key, category: cat, kind: 'merchant' });
            const res = ME().recategorize(mTransactions, engineCtx(), key);
            mTransactions = res.list;
            extra = res.changed;
        }
    }
    activeCatPopoverTxId = null;
    saveMoneyData();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') {
        showToast(t.source === 'bank'
            ? `[MONEY] ${t.desc} → ${cat}${extra ? ` (and ${extra} more)` : ''}. Next time too.`
            : `[MONEY] ${t.desc} → ${cat}`);
    }
}

function updateTransactionDetails(txId, { newDate, newCategory, newDesc, newAmount, newNote }) {
    const t = mTransactions.find(x => x.id === txId);
    if (!t) return false;
    if (t.source === 'bank') {
        // the bank decides amount and date; you can rename it and add a note
        const d = (newDesc || '').trim();
        if (d && d !== t.desc) { t.desc = d; t.userDesc = true; }
        if (newNote !== undefined) { const n = newNote.trim(); if (n) t.note = n; else delete t.note; }
        editingTxId = null;
        if (newCategory && newCategory !== t.category) { setTxCategory(t.id, newCategory); return true; }
        saveMoneyData();
        renderMoneyAllActivePanes();
        return true;
    }
    const oldAmt = roundCurrency(t.amount);
    const amt = roundCurrency(newAmount);
    if (amt <= 0) return false;
    mBalance = roundCurrency(mBalance + (t.type === 'in' ? -oldAmt : oldAmt));
    if (t.type === 'out' && t.vaultId) {
        const v = mVaults.find(x => x.id === t.vaultId);
        if (v) v.balance = roundCurrency((parseFloat(v.balance) || 0) + oldAmt - amt);
    }
    t.date = newDate || t.date || todayStr;
    t.desc = (newDesc || '').trim() || t.desc;
    t.amount = amt;
    if (newNote !== undefined) { const n = newNote.trim(); if (n) t.note = n; else delete t.note; }
    const cat = (newCategory || '').trim() || (t.type === 'in' ? 'Entrata' : 'Generale');
    t.category = cat;
    if (!mCategories.includes(cat) && cat !== 'Entrata') mCategories.push(cat);
    mBalance = roundCurrency(mBalance + (t.type === 'in' ? amt : -amt));
    editingTxId = null;
    saveMoneyData();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast(`[MONEY] Updated "${t.desc}" (${eur(amt)} · ${t.category})`);
    return true;
}

function toggleTxTransfer(txId) {
    const t = mTransactions.find(x => x.id === txId);
    if (!t) return;
    if (t.transfer) delete t.transfer; else t.transfer = true;
    saveMoneyData();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast(t.transfer ? `[MONEY] "${t.desc}" no longer counts as spending or income` : `[MONEY] "${t.desc}" counts again`);
}

function deleteTransaction(id) {
    const t = mTransactions.find(x => x.id === id);
    if (!t) return;
    if (t.source === 'bank') { toggleTxTransfer(id); return; }
    mBalance = roundCurrency(mBalance + (t.type === 'in' ? -parseFloat(t.amount) : parseFloat(t.amount)));
    if (t.type === 'out' && t.vaultId) {
        const v = mVaults.find(x => x.id === t.vaultId);
        if (v) v.balance = roundCurrency((parseFloat(v.balance) || 0) + parseFloat(t.amount));
    }
    mTransactions = mTransactions.filter(x => x.id !== id);
    if (mOpenTxId === id) mOpenTxId = null;
    saveMoneyData();
    renderMoneyAllActivePanes();
}

// ============================================================================
// NUMBERS
// ============================================================================

function moneyUpcomingBills() {
    const E = ME();
    const ym = todayStr.slice(0, 7);
    const now = getNow();
    const endOfMonth = formatDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    const out = [];
    mRecurring.forEach(r => {
        if (r.endDate && r.endDate < todayStr) return;
        const due = buildCycleDateStr(now.getFullYear(), now.getMonth(), r.dayOfMonth);
        if (due < todayStr) return;
        const paid = (r.lastProcessed && r.lastProcessed.startsWith(ym)) || mTransactions.some(t =>
            t.type === 'out' && t.date && t.date.startsWith(ym) && Math.abs(roundCurrency(t.amount) - roundCurrency(r.amount)) <= Math.max(1, r.amount * 0.1)
            && ME().merchantKey(t.desc).includes(ME().merchantKey(r.title).split(' ')[0] || '~'));
        if (!paid) out.push({ name: r.title, amount: roundCurrency(r.amount), due, kind: 'bill' });
    });
    if (E) {
        const ignored = (mBank && mBank.ignoredSubs) || [];
        E.detectRecurring(mTransactions, todayStr, ignored).forEach(s => {
            if (s.cadence !== 'monthly' || s.next > endOfMonth || s.next < todayStr || s.last.startsWith(ym)) return;
            if (out.some(b => E.merchantKey(b.name) === s.key)) return;
            out.push({ name: s.name, amount: s.typical, due: s.next, kind: 'sub' });
        });
    }
    return out.sort((a, b) => a.due.localeCompare(b.due));
}

function getMoneyAllocationMetrics() {
    const E = ME();
    const ym = todayStr.slice(0, 7);
    const s = E ? E.monthSummary(mTransactions, ym) : { in: 0, out: 0, net: 0, byCat: [], daily: [], cumulative: [], days: 30 };
    const prev = E ? E.monthSummary(mTransactions, shiftMonth(ym, -1)) : { out: 0 };
    const avg = E ? E.averageMonths(mTransactions, ym, 3) : { out: 0, months: 0, byCat: {} };
    const vaulted = roundCurrency(mVaults.reduce((a, v) => a + Math.max(0, parseFloat(v.balance) || 0), 0));
    const overbudgetDebt = roundCurrency(mVaults.reduce((a, v) => a + Math.max(0, -(parseFloat(v.balance) || 0)), 0));
    const bills = moneyUpcomingBills();
    const pendingBills = roundCurrency(bills.reduce((a, b) => a + b.amount, 0));
    const day = Math.max(1, getNow().getDate());
    const avgDailySpend = roundCurrency(s.out / day);
    const forecast = roundCurrency(s.out + avgDailySpend * Math.max(0, s.days - day));
    const catStatsMap = {};
    s.byCat.forEach(c => { catStatsMap[c.cat] = { monthOut: c.out, allTimeOut: c.out, countMonth: c.count, countAll: c.count }; });
    return {
        total: roundCurrency(mBalance), vaulted, overbudgetDebt, pendingBills, bills,
        spendable: roundCurrency(mBalance - vaulted - pendingBills),
        monthIn: s.in, monthOut: s.out, monthNet: s.net, prevMonthOut: prev.out,
        allTimeOut: roundCurrency(mTransactions.filter(t => E && E.isSpend(t)).reduce((a, t) => a + roundCurrency(t.amount), 0)),
        avgDailySpend, forecast, typicalOut: avg.out, typicalMonths: avg.months, typicalByCat: avg.byCat,
        summary: s, catStatsMap
    };
}

// ============================================================================
// RENDER ALL
// ============================================================================

function renderMoneyDashboard() { renderMoneyAllActivePanes(); }

function renderMoneyAllActivePanes() {
    processVaultMonthlyRules();
    migrateWishlistCategories();
    sortMoneyTransactionsInPlace();
    const metrics = getMoneyAllocationMetrics();
    renderMoneyAtomSummary(metrics);
    renderMoneyAtomVaults(metrics);
    renderMoneyAtomChart();
    renderMoneyAtomTransactions();
    renderMoneyAtomBills();
    renderMoneyAtomAnalytics(metrics);
    renderMoneyAtomIncubator();
}

// ============================================================================
// PANE: SUMMARY (#module-m-summary)
// ============================================================================

function bankStripHtml() {
    const B = window.CortexBank;
    const s = (typeof mBank !== 'undefined' && mBank) || {};
    const busy = B ? B.busy() : '';
    if (busy) return `<div class="mx-bank is-busy"><span class="mx-bank-dot"></span><span class="mx-bank-text cx-waiting" aria-busy="true">${escapeHtml(busy)}</span></div>`;
    if (s.status === 'linked') {
        const when = s.lastSync ? (s.lastSync.slice(0, 10) === todayStr ? 'today ' + s.lastSync.slice(11, 16) : niceDate(s.lastSync.slice(0, 10))) : 'not yet';
        const left = B ? B.daysLeft() : null;
        const warn = left !== null && left <= 10;
        const err = s.lastError && (!s.lastSync || (s.lastErrorAt && s.lastErrorAt > s.lastSync));
        return `<div class="mx-bank ${err ? 'is-warn' : 'is-on'}">
            <span class="mx-bank-dot"></span>
            <span class="mx-bank-text"><strong>${escapeHtml((s.bank && s.bank.name) || 'Bank')}</strong> · updated ${escapeHtml(when)}${warn ? ` · <span class="u-red">access ends in ${left} day${left === 1 ? '' : 's'}</span>` : ''}${err ? ` · <span class="u-red">${escapeHtml(s.lastError)}</span>` : ''}</span>
            <span class="mx-bank-actions">
                ${warn ? '<button type="button" class="btn btn-sm btn-primary" data-bank="renew">Renew</button>' : ''}
                <button type="button" class="ghost-btn" data-bank="sync" title="Read the latest movements from the bank">↻ Update</button>
                <button type="button" class="ghost-btn" data-bank="panel">Bank</button>
            </span>
        </div>`;
    }
    if (s.status === 'expired') {
        return `<div class="mx-bank is-warn"><span class="mx-bank-dot"></span>
            <span class="mx-bank-text"><strong>Bank access expired.</strong> Approve again in the isybank app to keep the movements coming.</span>
            <span class="mx-bank-actions"><button type="button" class="btn btn-sm btn-primary" data-bank="renew">Connect again</button></span></div>`;
    }
    return `<div class="mx-bank is-off"><span class="mx-bank-dot"></span>
        <span class="mx-bank-text"><strong>isybank</strong> Your real balance and movements.</span>
        <span class="mx-bank-actions"><button type="button" class="btn btn-sm btn-primary" data-bank="panel">Connect</button></span></div>`;
}

function bindBankButtons(root) {
    root.querySelectorAll('[data-bank]').forEach(b => {
        b.onclick = () => {
            const a = b.dataset.bank;
            if (a === 'panel') openBankPanel();
            else if (a === 'sync') { if (window.CortexBank) CortexBank.requestSync(); }
            else if (a === 'renew') {
                if (window.CortexBank && CortexBank.desktop && CortexBank.hasKey()) CortexBank.connect().catch(e => { if (e.kind !== 'cancel' && typeof showToast === 'function') showToast('[BANK] ' + CortexBank.explain(e)); });
                else openBankPanel();
            }
        };
    });
}

function renderMoneyAtomSummary(precomputed = null) {
    const root = document.getElementById('module-m-summary');
    if (!root) return;
    const m = precomputed || getMoneyAllocationMetrics();
    const linked = bankEverConnected();
    const s = mBank || {};
    const booked = linked && Array.isArray(s.accounts) ? s.accounts.reduce((a, x) => a + (Number(x.booked) || 0), 0) : null;
    const balSub = linked
        ? (booked !== null && Math.abs(booked - m.total) >= 0.01 ? `available · accounted ${eur(booked)}` : 'available in the bank')
        : (mTransactions.length ? 'from what you logged' : 'add what you have with + Income');
    const ym = todayStr.slice(0, 7);
    let vs = '';
    if (m.typicalMonths > 0 && m.typicalOut > 0) {
        const day = getNow().getDate();
        const expected = m.typicalOut * day / m.summary.days;
        const diff = expected > 0 ? Math.round((m.monthOut - expected) / expected * 100) : 0;
        vs = Math.abs(diff) < 8 ? 'about as usual so far' : diff > 0 ? `<span class="u-red">${diff}% more than usual so far</span>` : `<span class="u-green">${-diff}% less than usual so far</span>`;
    } else vs = `${eur(m.avgDailySpend)} a day`;
    const freeParts = [];
    if (m.vaulted > 0) freeParts.push(`piggy banks ${eur0(m.vaulted)}`);
    if (m.pendingBills > 0) freeParts.push(`bills to come ${eur0(m.pendingBills)}`);

    root.innerHTML = `
        <div class="mx-pane u-scroll-y">
            ${bankStripHtml()}
            <div class="mx-hero">
                <div class="mx-kpi is-main">
                    <span class="mx-label">Balance</span>
                    <strong class="mx-big">${eur(m.total)}</strong>
                    <small>${balSub}</small>
                </div>
                <div class="mx-kpi">
                    <span class="mx-label">Free to spend</span>
                    <strong class="mx-big ${m.spendable < 0 ? 'neg' : ''}">${eur(m.spendable)}</strong>
                    <small>${freeParts.length ? 'after ' + freeParts.join(' and ') : 'nothing set aside'}</small>
                </div>
                <div class="mx-kpi" data-goto="m_analytics" title="Where it went">
                    <span class="mx-label">Spent in ${monthLabel(ym, true)}</span>
                    <strong class="mx-big">${eur(m.monthOut)}</strong>
                    <small>${vs}</small>
                </div>
                <div class="mx-kpi">
                    <span class="mx-label">Came in</span>
                    <strong class="mx-big pos">${eur(m.monthIn)}</strong>
                    <small>net ${eur(m.monthNet, true)} this month</small>
                </div>
            </div>
            <div class="mx-actions">
                <button type="button" class="btn btn-sm" data-act="out">− Expense</button>
                <button type="button" class="btn btn-sm" data-act="in">+ Income</button>
                <button type="button" class="btn btn-sm" data-act="pig">+ Piggy bank</button>
                <span class="mx-forecast">${m.monthOut > 0 ? `At this pace: about ${eur0(m.forecast)} spent by the ${m.summary.days}${m.summary.days === 31 ? 'st' : 'th'}` : ''}</span>
            </div>
        </div>`;
    bindBankButtons(root);
    root.querySelector('[data-act="out"]').onclick = () => openTransactionModal('out');
    root.querySelector('[data-act="in"]').onclick = () => openTransactionModal('in');
    root.querySelector('[data-act="pig"]').onclick = () => openVaultModal();
    root.querySelector('[data-goto]')?.addEventListener('click', () => { if (typeof navigateToSub === 'function') navigateToSub('m_analytics'); });
}

// ============================================================================
// PANE: TRANSACTIONS (#module-m-tx)
// ============================================================================

function filteredTransactions() {
    const q = mTxQuery.trim().toLowerCase();
    return (mTransactions || []).filter(t => {
        if (!t) return false;
        if (mTxCategoryFilter !== 'ALL' && txCategory(t).toLowerCase() !== mTxCategoryFilter.toLowerCase()) return false;
        if (mTxMonth !== 'ALL' && !(t.date || '').startsWith(mTxMonth)) return false;
        if (q) {
            const hay = [t.desc, t.note, t.raw, t.party, txCategory(t), String(t.amount)].join(' ').toLowerCase();
            if (!q.split(/\s+/).every(w => hay.includes(w))) return false;
        }
        return true;
    });
}

function renderMoneyAtomTransactions() {
    const root = document.getElementById('module-m-tx');
    if (!root) return;
    (mTransactions || []).forEach(tx => { if (!tx.category && tx.cat) tx.category = tx.cat; if (!tx.desc && tx.title) tx.desc = tx.title; });
    const months = Array.from(new Set(mTransactions.map(t => (t.date || '').slice(0, 7)).filter(Boolean))).sort().reverse();
    const cats = Array.from(new Set(['Entrata', ...mCategories, ...mTransactions.map(txCategory)])).sort((a, b) => a.localeCompare(b));
    const list = filteredTransactions();
    const visible = list.slice(0, mTxLimit || list.length);
    const total = list.reduce((a, t) => a + (t.transfer ? 0 : (t.type === 'in' ? 1 : -1) * roundCurrency(t.amount)), 0);
    const hadFocus = document.activeElement && document.activeElement.id === 'mx-tx-search';
    const caret = hadFocus ? document.activeElement.selectionStart : null;

    root.innerHTML = `
        <div class="mx-pane">
            <div class="mx-head">
                <span class="section-label">Transactions</span>
                <span class="mx-head-meta">${list.length}${mTxMonth !== 'ALL' || mTxCategoryFilter !== 'ALL' || mTxQuery.trim() ? ` · ${eur(total, true)}` : ''}</span>
                <span class="mx-head-actions">
                    ${bankLinked() ? '<button type="button" class="ghost-btn" data-bank="sync" title="Read the latest movements from the bank">↻</button>' : ''}
                    ${typeof scanBankEmailsNow === 'function' && typeof bridgeWebAppUrl !== 'undefined' && bridgeWebAppUrl ? '<button type="button" class="ghost-btn" data-scan title="Read bank e-mails (Google Apps Script bridge)">Mail</button>' : ''}
                    <button type="button" class="ghost-btn" data-add title="Add an expense by hand">${cxIcon('add', 16)}</button>
                </span>
            </div>
            <div class="mx-filters">
                <input type="search" id="mx-tx-search" class="form-control form-control-sm" placeholder="Search: merchant, note, amount…" value="${escapeHtml(mTxQuery)}">
                <select class="form-control form-control-sm" data-f="month">
                    <option value="ALL">All months</option>
                    ${months.map(mo => `<option value="${mo}" ${mo === mTxMonth ? 'selected' : ''}>${monthLabel(mo)}</option>`).join('')}
                </select>
                <select class="form-control form-control-sm" data-f="cat">
                    <option value="ALL">All categories</option>
                    ${cats.map(c => `<option value="${escapeHtml(c)}" ${c.toLowerCase() === mTxCategoryFilter.toLowerCase() ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
                </select>
            </div>
            <div class="mx-tx-list u-scroll-y" id="mx-tx-list"></div>
        </div>`;

    bindBankButtons(root);
    root.querySelector('[data-add]').onclick = () => openTransactionModal('out');
    root.querySelector('[data-scan]')?.addEventListener('click', () => scanBankEmailsNow(true));
    const search = root.querySelector('#mx-tx-search');
    search.oninput = () => { mTxQuery = search.value; mTxLimit = Math.max(mTxLimit, 60); renderMoneyAtomTransactions(); };
    if (hadFocus) { search.focus(); try { search.setSelectionRange(caret, caret); } catch (e) { /* search inputs */ } }
    root.querySelector('[data-f="month"]').onchange = (e) => { mTxMonth = e.target.value; renderMoneyAtomTransactions(); };
    root.querySelector('[data-f="cat"]').onchange = (e) => { mTxCategoryFilter = e.target.value; renderMoneyAtomTransactions(); };

    const cont = root.querySelector('#mx-tx-list');
    if (!visible.length) {
        cont.innerHTML = mTransactions.length
            ? '<div class="empty-state">Nothing matches.</div>'
            : `<div class="mx-empty">${bankEverConnected() ? 'No movements yet: they arrive at the next update.' : 'No movements yet. Connect isybank (Summary) or add one with +.'}</div>`;
        return;
    }
    let day = null, dayEl = null;
    visible.forEach(t => {
        if (t.date !== day) {
            day = t.date;
            const dayTotal = list.filter(x => x.date === day && !x.transfer).reduce((a, x) => a + (x.type === 'in' ? 1 : -1) * roundCurrency(x.amount), 0);
            dayEl = document.createElement('div');
            dayEl.className = 'mx-day';
            dayEl.innerHTML = `<div class="mx-day-head"><span>${escapeHtml(niceDate(day))}</span><span class="u-tnum">${eur(dayTotal, true)}</span></div>`;
            cont.appendChild(dayEl);
        }
        dayEl.appendChild(buildTransactionRowDom(t));
    });
    if (list.length > visible.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'ghost-btn mx-more';
        more.textContent = `Show ${Math.min(100, list.length - visible.length)} more (${list.length - visible.length} left)`;
        more.onclick = () => { mTxLimit = visible.length + 100; saveMoneyUiPrefs(); renderMoneyAtomTransactions(); };
        cont.appendChild(more);
    }
}

function categoryOptions(t) {
    const isOut = t.type === 'out';
    return Array.from(new Set([...(isOut ? [] : ['Entrata']), ...mCategories, txCategory(t)]));
}

function buildTransactionRowDom(t) {
    const isOut = t.type === 'out';
    const cat = txCategory(t);
    const row = document.createElement('div');
    row.className = `mx-tx ${isOut ? 'out' : 'in'}${t.pending ? ' is-pending' : ''}${t.transfer ? ' is-transfer' : ''}${mOpenTxId === t.id ? ' is-open' : ''}`;

    if (editingTxId === t.id) {
        const bank = t.source === 'bank';
        row.classList.add('is-editing');
        row.innerHTML = `
            <div class="mx-edit">
                <div class="mx-edit-grid">
                    <input type="date" class="form-control form-control-sm" data-e="date" value="${escapeHtml(t.date || todayStr)}" ${bank ? 'disabled' : ''}>
                    <input type="text" class="form-control form-control-sm" data-e="desc" value="${escapeHtml(t.desc)}" placeholder="Description">
                    <input type="number" step="0.01" class="form-control form-control-sm no-spinners" data-e="amt" value="${roundCurrency(t.amount).toFixed(2)}" ${bank ? 'disabled' : ''}>
                    <select class="form-control form-control-sm" data-e="cat">${categoryOptions(t).map(c => `<option value="${escapeHtml(c)}" ${c === cat ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}</select>
                </div>
                <input type="text" class="form-control form-control-sm" data-e="note" value="${escapeHtml(t.note || '')}" placeholder="Note (optional)">
                <div class="mx-edit-actions">
                    ${bank ? '<span class="u-dim u-fs-2xs">Amount and date come from the bank.</span>' : ''}
                    <button type="button" class="btn btn-sm" data-e="cancel">Cancel</button>
                    <button type="button" class="btn btn-sm btn-primary" data-e="save">Save</button>
                </div>
            </div>`;
        const commit = () => updateTransactionDetails(t.id, {
            newDate: row.querySelector('[data-e="date"]').value,
            newDesc: row.querySelector('[data-e="desc"]').value,
            newAmount: row.querySelector('[data-e="amt"]').value,
            newCategory: row.querySelector('[data-e="cat"]').value,
            newNote: row.querySelector('[data-e="note"]').value
        });
        row.querySelector('[data-e="save"]').onclick = commit;
        row.querySelector('[data-e="cancel"]').onclick = () => { editingTxId = null; renderMoneyAtomTransactions(); };
        row.querySelectorAll('input, select').forEach(inp => {
            inp.onkeydown = (e) => {
                if (e.key === 'Enter') { e.preventDefault(); commit(); }
                else if (e.key === 'Escape') { e.preventDefault(); editingTxId = null; renderMoneyAtomTransactions(); }
            };
        });
        setTimeout(() => row.querySelector('[data-e="desc"]')?.focus(), 10);
        return row;
    }

    const sub = [];
    if (t.pending) sub.push('<span class="mx-tag">pending</span>');
    if (t.transfer) sub.push('<span class="mx-tag">not counted</span>');
    if (t.vaultName) sub.push(`<span class="mx-tag">from ${escapeHtml(t.vaultName)}</span>`);
    if (t.pig) sub.push(`<span class="mx-tag">+${eur(t.pig)} saved</span>`);
    if (t.note) sub.push(`<span class="mx-note">${escapeHtml(t.note)}</span>`);

    row.innerHTML = `
        <div class="mx-tx-main">
            <span class="mx-dot" style="background:${catColor(cat)}"></span>
            <div class="mx-tx-text">
                <div class="mx-tx-title">${escapeHtml(t.desc || '—')}</div>
                <div class="mx-tx-sub">
                    <span class="mx-cat-wrap"><button type="button" class="mx-cat" title="Change category">${escapeHtml(cat)}</button></span>
                    ${sub.join('')}
                </div>
            </div>
            <div class="mx-amt ${isOut ? 'neg' : 'pos'}">${isOut ? '−' : '+'}${eur(t.amount).replace('−', '')}</div>
        </div>`;

    if (mOpenTxId === t.id) {
        const det = document.createElement('div');
        det.className = 'mx-tx-detail';
        const acct = t.acct && mBank && Array.isArray(mBank.accounts) ? mBank.accounts.find(a => a.uid === t.acct) : null;
        const src = t.source === 'bank' ? `${escapeHtml((mBank.bank && mBank.bank.name) || 'Bank')}${acct ? ' · ' + escapeHtml(acct.name) : ''}` : t.emailId ? 'From a bank e-mail' : t.auto ? 'Bill added by hand' : 'Added by hand';
        det.innerHTML = `
            ${t.raw ? `<div class="mx-raw">${escapeHtml(t.raw)}</div>` : ''}
            <div class="mx-detail-meta">${src} · ${escapeHtml(t.date)}${t.party ? ' · ' + escapeHtml(t.party) : ''}</div>
            <div class="mx-detail-actions">
                <button type="button" class="btn btn-sm" data-d="edit">Edit</button>
                <button type="button" class="btn btn-sm" data-d="transfer" title="Money moved between your accounts, a refund, a loan to a friend…">${t.transfer ? 'Count it again' : "Don't count it"}</button>
                ${t.source === 'bank' ? '' : '<button type="button" class="btn btn-sm btn-danger" data-d="del">Delete</button>'}
            </div>`;
        det.querySelector('[data-d="edit"]').onclick = (e) => { e.stopPropagation(); editingTxId = t.id; renderMoneyAtomTransactions(); };
        det.querySelector('[data-d="transfer"]').onclick = (e) => { e.stopPropagation(); toggleTxTransfer(t.id); };
        det.querySelector('[data-d="del"]')?.addEventListener('click', (e) => { e.stopPropagation(); deleteTransaction(t.id); });
        row.appendChild(det);
    }

    row.onclick = (e) => {
        if (e.target.closest('.mx-cat-wrap') || e.target.closest('.mx-tx-detail')) return;
        mOpenTxId = mOpenTxId === t.id ? null : t.id;
        renderMoneyAtomTransactions();
    };
    row.ondblclick = (e) => { if (e.target.closest('.mx-cat-wrap')) return; editingTxId = t.id; renderMoneyAtomTransactions(); };

    const wrap = row.querySelector('.mx-cat-wrap');
    wrap.querySelector('.mx-cat').onclick = (e) => {
        e.stopPropagation();
        activeCatPopoverTxId = activeCatPopoverTxId === t.id ? null : t.id;
        renderMoneyAtomTransactions();
    };
    if (activeCatPopoverTxId === t.id) {
        const pop = document.createElement('div');
        pop.className = 'mx-cat-pop';
        pop.onclick = (e) => e.stopPropagation();
        pop.innerHTML = `
            ${t.source === 'bank' ? `<div class="mx-pop-hint">Money will use it for every "${escapeHtml(t.desc)}"</div>` : ''}
            <div class="mx-pop-list">${categoryOptions(t).map(c => `<button type="button" class="mx-pop-item ${c === cat ? 'active' : ''}" data-c="${escapeHtml(c)}"><span class="mx-dot" style="background:${catColor(c)}"></span>${escapeHtml(c)}</button>`).join('')}</div>
            <div class="mx-pop-add"><input type="text" class="form-control form-control-sm" placeholder="+ New category (Enter)"></div>`;
        pop.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => setTxCategory(t.id, b.dataset.c); });
        const inp = pop.querySelector('input');
        inp.onkeydown = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (inp.value.trim()) setTxCategory(t.id, inp.value.trim()); }
            else if (e.key === 'Escape') { activeCatPopoverTxId = null; renderMoneyAtomTransactions(); }
        };
        wrap.appendChild(pop);
    }
    return row;
}

// ============================================================================
// PANE: SPENDING (#module-m-analytics)
// ============================================================================

function renderMoneyAtomAnalytics(precomputed = null) {
    const root = document.getElementById('module-m-analytics');
    if (!root) return;
    const E = ME();
    if (!E) return;
    if (!mSpendMonth) mSpendMonth = todayStr.slice(0, 7);
    const ym = mSpendMonth;
    const isNow = ym === todayStr.slice(0, 7);
    const s = E.monthSummary(mTransactions, ym);
    const avg = E.averageMonths(mTransactions, ym, 3);
    const prevS = E.monthSummary(mTransactions, shiftMonth(ym, -1));
    const daysGone = isNow ? getNow().getDate() : s.days;
    const expectedSoFar = avg.months ? avg.out * daysGone / s.days : 0;

    // categories: this month, with budgets and the usual amount
    const budgets = mBudgets || {};
    const catNames = new Set(s.byCat.map(c => c.cat));
    Object.keys(budgets).forEach(c => { if (budgets[c] > 0) catNames.add(c); });
    const rows = [...catNames].map(c => {
        const cs = s.byCat.find(x => x.cat === c) || { cat: c, out: 0, count: 0 };
        return { cat: c, out: cs.out, count: cs.count, budget: Number(budgets[c]) || 0, usual: avg.byCat[c] || 0 };
    }).sort((a, b) => b.out - a.out || b.budget - a.budget);
    const maxOut = Math.max(1, ...rows.map(r => Math.max(r.out, r.budget)));

    // a few plain sentences about the month
    const notes = [];
    if (avg.months && s.out > 0) {
        rows.filter(r => r.usual >= 15).forEach(r => {
            const exp = isNow ? r.usual * daysGone / s.days : r.usual;
            if (exp > 0 && r.out > exp * 1.4 && r.out - exp >= 15) notes.push(`<strong>${escapeHtml(r.cat)}</strong>: ${eur0(r.out)}, usually ${eur0(exp)} by now`);
        });
    }
    rows.filter(r => r.budget > 0 && r.out > r.budget).forEach(r => notes.push(`<strong>${escapeHtml(r.cat)}</strong> is ${eur0(r.out - r.budget)} over its budget`));
    const biggest = mTransactions.filter(t => E.isSpend(t) && (t.date || '').startsWith(ym)).sort((a, b) => b.amount - a.amount)[0];
    if (biggest && biggest.amount >= 30) notes.push(`Biggest: ${escapeHtml(biggest.desc)} ${eur0(biggest.amount)} (${escapeHtml(niceDate(biggest.date))})`);
    const subs = E.detectRecurring(mTransactions, todayStr, (mBank && mBank.ignoredSubs) || []);
    if (subs.length) notes.push(`${subs.length} subscription${subs.length === 1 ? '' : 's'}: ${eur0(subs.reduce((a, x) => a + x.monthly, 0))} a month`);

    const vsUsual = avg.months && s.out > 0
        ? (() => { const d = expectedSoFar > 0 ? Math.round((s.out - expectedSoFar) / expectedSoFar * 100) : 0; return Math.abs(d) < 8 ? 'as usual' : d > 0 ? `<span class="u-red">+${d}% vs usual</span>` : `<span class="u-green">${d}% vs usual</span>`; })()
        : (prevS.out ? `${monthLabel(shiftMonth(ym, -1), true)}: ${eur0(prevS.out)}` : '');

    root.innerHTML = `
        <div class="mx-pane u-scroll-y">
            <div class="mx-head">
                <span class="section-label">Spending</span>
                <span class="mx-month-nav">
                    <button type="button" class="ghost-btn" data-m="-1" title="Previous month">${cxIcon('left', 16)}</button>
                    <span class="mx-month">${monthLabel(ym)}</span>
                    <button type="button" class="ghost-btn" data-m="1" ${isNow ? 'disabled' : ''} title="Next month">${cxIcon('right', 16)}</button>
                </span>
            </div>
            <div class="mx-kpis">
                <div class="mx-kpi"><span class="mx-label">Spent</span><strong>${eur(s.out)}</strong><small>${vsUsual}</small></div>
                <div class="mx-kpi"><span class="mx-label">Came in</span><strong class="pos">${eur(s.in)}</strong><small>net ${eur(s.net, true)}</small></div>
                <div class="mx-kpi"><span class="mx-label">${isNow ? 'A day so far' : 'A day'}</span><strong>${eur(s.out / Math.max(1, daysGone))}</strong><small>${s.count} payments</small></div>
            </div>
            ${s.out > 0 || avg.months ? paceChartSvg(s, avg, isNow ? daysGone : s.days) : ''}
            ${notes.length ? `<ul class="mx-notes">${notes.slice(0, 4).map(n => `<li>${n}</li>`).join('')}</ul>` : ''}
            <div class="mx-sub-head"><span class="mx-label">By category</span><span class="u-dim u-fs-2xs">click a limit to set a monthly budget</span></div>
            <div class="mx-cats">
                ${rows.length ? rows.map(r => {
                    const pct = r.budget > 0 ? Math.round(r.out / r.budget * 100) : 0;
                    const over = r.budget > 0 && r.out > r.budget;
                    const w = Math.max(r.out > 0 ? 2 : 0, Math.round(r.out / maxOut * 100));
                    const bw = r.budget > 0 ? Math.round(r.budget / maxOut * 100) : 0;
                    return `<div class="mx-cat-row" data-cat="${escapeHtml(r.cat)}">
                        <div class="mx-cat-name" title="Show these movements"><span class="mx-dot" style="background:${catColor(r.cat)}"></span>${escapeHtml(r.cat)}<small>${r.count}</small></div>
                        <div class="mx-bar"><div class="mx-bar-fill ${over ? 'over' : ''}" style="width:${w}%;background:${over ? 'var(--accent-red)' : catColor(r.cat)}"></div>${bw ? `<div class="mx-bar-budget" style="left:${bw}%"></div>` : ''}</div>
                        <div class="mx-cat-amt u-tnum">${eur(r.out)}</div>
                        <div class="mx-cat-budget">${mEditingBudget === r.cat
                            ? `<input type="number" min="0" step="5" class="form-control form-control-sm no-spinners" value="${r.budget || ''}" placeholder="€/month">`
                            : `<button type="button" class="ghost-btn ${over ? 'u-red' : ''}" data-budget>${r.budget > 0 ? `${pct}% of ${eur0(r.budget)}` : 'set limit'}</button>`}</div>
                    </div>`;
                }).join('') : '<div class="mx-empty">No spending in this month.</div>'}
            </div>
            ${s.byMerchant.length ? `
            <div class="mx-sub-head"><span class="mx-label">Where</span></div>
            <div class="mx-merchants">${s.byMerchant.slice(0, 6).map(mm => `<div class="mx-merchant"><span>${escapeHtml(mm.name)}</span><small>${mm.count}×</small><strong class="u-tnum">${eur(mm.out)}</strong></div>`).join('')}</div>` : ''}
            <div class="mx-sub-head"><button type="button" class="ghost-btn" data-catman>${mShowCatManager ? '▾' : '▸'} Categories and rules</button></div>
            ${mShowCatManager ? categoryManagerHtml() : ''}
        </div>`;

    root.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
        mSpendMonth = shiftMonth(ym, parseInt(b.dataset.m, 10));
        if (mSpendMonth > todayStr.slice(0, 7)) mSpendMonth = todayStr.slice(0, 7);
        renderMoneyAtomAnalytics();
    });
    root.querySelectorAll('.mx-cat-row').forEach(row => {
        const cat = row.dataset.cat;
        row.querySelector('.mx-cat-name').onclick = () => {
            mTxCategoryFilter = cat; mTxMonth = ym;
            renderMoneyAtomTransactions();
            if (!document.getElementById('module-m-tx')?.offsetParent && typeof navigateToSub === 'function') navigateToSub('m_tx');
        };
        row.querySelector('[data-budget]')?.addEventListener('click', () => { mEditingBudget = cat; renderMoneyAtomAnalytics(); });
        const inp = row.querySelector('.mx-cat-budget input');
        if (inp) {
            setTimeout(() => inp.focus(), 10);
            let closed = false;
            const done = (save) => {
                if (closed) return;
                closed = true;
                if (save) {
                    const v = roundCurrency(inp.value);
                    mBudgets = Object.assign({}, mBudgets);
                    if (v > 0) mBudgets[cat] = v; else delete mBudgets[cat];
                    saveMoneyData();
                }
                mEditingBudget = null;
                renderMoneyAtomAnalytics();
            };
            inp.onkeydown = (e) => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); };
            inp.onblur = () => done(true);
        }
    });
    root.querySelector('[data-catman]').onclick = () => { mShowCatManager = !mShowCatManager; renderMoneyAtomAnalytics(); };
    if (mShowCatManager) bindCategoryManager(root);
}

// Cumulative spending this month vs a usual month
function paceChartSvg(s, avg, daysShown) {
    const W = 300, H = 70;
    const typical = avg.months ? avg.out : 0;
    const max = Math.max(1, s.cumulative[s.cumulative.length - 1] || 0, typical);
    const x = (d) => (d / s.days) * W;
    const y = (v) => H - (v / max) * (H - 6) - 2;
    const pts = s.cumulative.slice(0, daysShown).map((v, i) => `${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`);
    const line = pts.length ? `M0,${y(0)} L${pts.join(' L')}` : '';
    const area = pts.length ? `${line} L${x(daysShown).toFixed(1)},${H} L0,${H} Z` : '';
    const now = s.cumulative[daysShown - 1] || 0;
    return `<div class="mx-pace" title="Spent so far this month${typical ? ', dashed: a usual month' : ''}">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
            ${typical ? `<line x1="0" y1="${y(0)}" x2="${W}" y2="${y(typical)}" class="mx-pace-usual"/>` : ''}
            <path d="${area}" class="mx-pace-area"/>
            <path d="${line}" class="mx-pace-line"/>
        </svg>
        <div class="mx-pace-legend"><span>1</span><span>${typical ? `usual month ${eur0(typical)}` : ''}</span><span>${eur0(now)} · day ${daysShown}</span></div>
    </div>`;
}

function categoryManagerHtml() {
    const rules = (mCatRules || []).slice().sort((a, b) => a.category.localeCompare(b.category));
    return `<div class="mx-catman">
        <div class="mx-catman-add"><input type="text" class="form-control form-control-sm" data-newcat placeholder="+ New category (Enter)"></div>
        <div class="mx-chips">${mCategories.map(c => `<span class="mx-chip"><span class="mx-dot" style="background:${catColor(c)}"></span>${escapeHtml(c)}<button type="button" class="icon-btn" data-ren="${escapeHtml(c)}" title="Rename">${cxIcon('edit', 14)}</button><button type="button" class="icon-btn delete" data-del="${escapeHtml(c)}" title="Delete">${cxIcon('close', 14)}</button></span>`).join('')}</div>
        ${rules.length ? `<div class="mx-label" style="margin-top:var(--space-2)">What Money learned</div>
        <div class="mx-rules">${rules.map(r => `<div class="mx-rule"><span>${escapeHtml(r.match)}</span><span class="u-dim">→</span><span>${escapeHtml(r.category)}</span><button type="button" class="icon-btn delete" data-rule="${escapeHtml(r.id)}" title="Forget">${cxIcon('close', 14)}</button></div>`).join('')}</div>` : ''}
    </div>`;
}
function bindCategoryManager(root) {
    const inp = root.querySelector('[data-newcat]');
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomExpenseCategory(inp.value); } };
    root.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => {
        const n = prompt(`Rename "${b.dataset.ren}" to:`, b.dataset.ren);
        if (n) renameExpenseCategoryEverywhere(b.dataset.ren, n);
    });
    root.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deleteExpenseCategory(b.dataset.del));
    root.querySelectorAll('[data-rule]').forEach(b => b.onclick = () => {
        mCatRules = (mCatRules || []).filter(r => r.id !== b.dataset.rule);
        saveMoneyData();
        renderMoneyAtomAnalytics();
    });
}

function addCustomExpenseCategory(catName) {
    const clean = (catName || '').trim();
    if (!clean || mCategories.some(c => c.toLowerCase() === clean.toLowerCase())) return;
    mCategories.push(clean);
    saveMoneyData();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast(`[CATEGORIES] Created "${clean}"`);
}

function renameExpenseCategoryEverywhere(oldName, newNameRaw) {
    const cleanNew = (newNameRaw || '').trim();
    if (!cleanNew || cleanNew === oldName) return;
    const idx = mCategories.indexOf(oldName);
    if (idx !== -1) { if (mCategories.includes(cleanNew)) mCategories.splice(idx, 1); else mCategories[idx] = cleanNew; }
    else if (!mCategories.includes(cleanNew)) mCategories.push(cleanNew);
    mTransactions.forEach(t => { if ((t.category || '').toLowerCase() === oldName.toLowerCase()) t.category = cleanNew; });
    (mCatRules || []).forEach(r => { if (r.category === oldName) r.category = cleanNew; });
    if (mBudgets && mBudgets[oldName] !== undefined) { mBudgets = Object.assign({}, mBudgets, { [cleanNew]: mBudgets[oldName] }); delete mBudgets[oldName]; }
    if (mTxCategoryFilter === oldName) mTxCategoryFilter = cleanNew;
    saveMoneyData();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast(`[CATEGORIES] "${oldName}" → "${cleanNew}"`);
}

function deleteExpenseCategory(catName) {
    if (catName === 'Generale' || catName === 'Entrata') {
        if (typeof showToast === 'function') showToast(`[MONEY] "${catName}" is needed by Cortex`);
        return;
    }
    mCategories = mCategories.filter(c => c !== catName);
    mTransactions.forEach(t => { if (t.category === catName) { t.category = 'Generale'; delete t.userCat; } });
    mCatRules = (mCatRules || []).filter(r => r.category !== catName);
    if (mBudgets && mBudgets[catName] !== undefined) { mBudgets = Object.assign({}, mBudgets); delete mBudgets[catName]; }
    if (mTxCategoryFilter === catName) mTxCategoryFilter = 'ALL';
    saveMoneyData();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast(`[CATEGORIES] Deleted "${catName}"`);
}

// ============================================================================
// PANE: PIGGY BANKS (#module-m-vaults)
// ============================================================================

function piggyPlan(v) {
    const goal = roundCurrency(v.target);
    const saved = roundCurrency(v.balance);
    if (!(goal > 0)) return '';
    if (saved >= goal) return '<span class="u-green">Goal reached</span>';
    const left = goal - saved;
    if (v.deadline) {
        const now = getNow();
        const d = parseLocalDate(v.deadline);
        const months = Math.max(0, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth() + (d.getDate() >= now.getDate() ? 0 : -1));
        if (v.deadline < todayStr) return `<span class="u-red">${eur0(left)} short of the goal</span>`;
        return months >= 1 ? `${eur0(left / months)}/month to reach it by ${niceDate(v.deadline)}` : `${eur0(left)} to go by ${niceDate(v.deadline)}`;
    }
    if (v.ruleType === 'monthly_fixed' && v.ruleValue > 0) {
        const months = Math.ceil(left / v.ruleValue);
        const d = new Date(getNow().getFullYear(), getNow().getMonth() + months, 1);
        return `at this rate: ${MX_MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
    }
    return `${eur0(left)} to go`;
}
function piggyRuleText(v) {
    const parts = [];
    if (v.ruleType === 'monthly_fixed' && v.ruleValue > 0) parts.push(`${eur0(v.ruleValue)} every month on the ${parseInt(v.renewalDay, 10) || 1}`);
    if (v.ruleType === 'percent_in' && v.ruleValue > 0) parts.push(`${v.ruleValue}% of every income`);
    if (parseFloat(v.roundUp) > 0) parts.push(`round-ups to €${v.roundUp}`);
    return parts.join(' · ');
}

function renderMoneyAtomVaults(precomputed = null) {
    const root = document.getElementById('module-m-vaults');
    if (!root) return;
    const m = precomputed || getMoneyAllocationMetrics();
    root.innerHTML = `
        <div class="mx-pane u-scroll-y">
            <div class="mx-head">
                <span class="section-label">Piggy banks</span>
                <span class="mx-head-meta">${eur(m.vaulted)} set aside</span>
                <span class="mx-head-actions"><button type="button" class="ghost-btn" data-new>+ New</button></span>
            </div>
            <div class="mx-pigs" id="m-vaults-container"></div>
        </div>`;
    root.querySelector('[data-new]').onclick = () => openVaultModal();
    renderVaultsSection(root.querySelector('#m-vaults-container'));
}

function renderVaultsSection(targetContainer = null) {
    const cont = targetContainer || document.getElementById('m-vaults-container');
    if (!cont) return;
    cont.innerHTML = '';
    if (!mVaults.length) {
        cont.innerHTML = `<div class="mx-empty">A piggy bank keeps money aside for something: a trip, a laptop, the next university fee. It stays in your account but is no longer "free to spend". It can fill itself every month, with a share of every income, or with the change of every card payment.<br><button type="button" class="btn btn-sm btn-primary" data-first>+ First piggy bank</button></div>`;
        cont.querySelector('[data-first]').onclick = () => openVaultModal();
        return;
    }
    mVaults.forEach(v => {
        const saved = roundCurrency(v.balance);
        const goal = roundCurrency(v.target);
        const pct = goal > 0 ? Math.max(0, Math.min(100, Math.round(saved / goal * 100))) : 0;
        const card = document.createElement('div');
        card.className = `mx-pig${saved < 0 ? ' is-neg' : ''}${goal > 0 && saved >= goal ? ' is-done' : ''}`;
        const rule = piggyRuleText(v);
        const last = Array.isArray(v.log) && v.log.length ? v.log[v.log.length - 1] : null;
        card.innerHTML = `
            <div class="mx-pig-top">
                <span class="mx-pig-name">${escapeHtml(v.icon || '')} ${escapeHtml(v.name)}</span>
                <span class="mx-pig-amt u-tnum"><strong>${eur(saved)}</strong>${goal > 0 ? `<small> / ${eur0(goal)}</small>` : ''}</span>
            </div>
            ${goal > 0 ? `<div class="mx-pig-track"><div class="mx-pig-fill" style="width:${pct}%"></div></div>` : ''}
            <div class="mx-pig-meta">${[goal > 0 ? `${pct}%` : '', piggyPlan(v)].filter(Boolean).join(' · ')}</div>
            ${rule ? `<div class="mx-pig-rule">Auto: ${escapeHtml(rule)}</div>` : ''}
            ${last ? `<div class="mx-pig-last">Last: ${last.a >= 0 ? '+' : ''}${eur(last.a)} · ${escapeHtml(last.w || '')} · ${escapeHtml(niceDate(last.d))}</div>` : ''}
            <div class="mx-pig-actions">
                <button type="button" class="btn btn-sm" data-a="in">+ Add</button>
                <button type="button" class="btn btn-sm" data-a="out">− Take out</button>
                <button type="button" class="icon-btn" data-a="edit" title="Edit">${cxIcon('edit', 14)}</button>
                <button type="button" class="icon-btn delete" data-a="del" title="Delete">${cxIcon('close', 14)}</button>
            </div>`;
        card.querySelector('[data-a="in"]').onclick = () => openVaultTransferModal(v.id, 'in');
        card.querySelector('[data-a="out"]').onclick = () => openVaultTransferModal(v.id, 'out');
        card.querySelector('[data-a="edit"]').onclick = () => openVaultModal(v.id);
        card.querySelector('[data-a="del"]').onclick = () => deleteVault(v.id);
        cont.appendChild(card);
    });
}

// ============================================================================
// PANE: BALANCE CHART (#module-m-chart)
// ============================================================================

let mChartPoints = [];

function renderMoneyAtomChart() {
    const root = document.getElementById('module-m-chart');
    if (!root) return;
    root.innerHTML = `
        <div class="mx-pane">
            <div class="mx-head">
                <span class="section-label">Balance</span>
                <span class="mx-head-meta" id="mx-chart-info"></span>
                <span class="mx-head-actions">${[30, 90, 365].map(d => `<button type="button" class="ghost-btn ${mChartDays === d ? 'is-on' : ''}" data-days="${d}">${d === 365 ? '1y' : d + 'd'}</button>`).join('')}</span>
            </div>
            <div class="mx-chart" id="mx-chart"></div>
        </div>`;
    root.querySelectorAll('[data-days]').forEach(b => b.onclick = () => { mChartDays = parseInt(b.dataset.days, 10); saveMoneyUiPrefs(); renderMoneyAtomChart(); });
    setTimeout(drawSteppedChart, 0);
}

// (name kept: the workspace calls it after a resize)
function drawSteppedChart() {
    const box = document.getElementById('mx-chart');
    const info = document.getElementById('mx-chart-info');
    const E = ME();
    if (!box || !E) return;
    const linked = bankEverConnected();
    const txs = linked ? mTransactions.filter(t => t.source === 'bank') : mTransactions;
    const end = linked && mBank.accounts ? mBank.accounts.reduce((a, x) => a + (Number(x.booked !== undefined ? x.booked : x.available) || 0), 0) : mBalance;
    let from = E.addDays(todayStr, -mChartDays);
    const first = txs.map(t => t.date).filter(Boolean).sort()[0];
    if (first && first > from) from = E.addDays(first, -1);
    const pts = E.balanceSeries(txs, end, from, todayStr);
    mChartPoints = pts;
    const W = Math.max(200, box.clientWidth || 400), H = Math.max(80, box.clientHeight || 150);
    if (pts.length < 2) { box.innerHTML = '<div class="mx-empty">The balance history appears after a few movements.</div>'; if (info) info.textContent = ''; return; }
    const vals = pts.map(p => p.balance);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.08 || 10;
    const y = (v) => H - 18 - ((v - (lo - pad)) / ((hi + pad) - (lo - pad))) * (H - 30);
    const x = (i) => (i / (pts.length - 1)) * W;
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
    const zeroY = lo < 0 && hi > 0 ? y(0) : null;
    box.innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="none">
            <path d="${line} L${W},${H - 18} L0,${H - 18} Z" class="mx-chart-area"/>
            <path d="${line}" class="mx-chart-line" vector-effect="non-scaling-stroke"/>
            ${zeroY !== null ? `<line x1="0" x2="${W}" y1="${zeroY}" y2="${zeroY}" class="mx-chart-zero"/>` : ''}
            <line class="mx-chart-cursor" x1="0" x2="0" y1="0" y2="${H - 18}" style="display:none"/>
        </svg>
        <div class="mx-chart-axis"><span>${escapeHtml(niceDate(pts[0].date))}</span><span>max ${eur0(hi)} · min ${eur0(lo)}</span><span>today ${eur0(pts[pts.length - 1].balance)}</span></div>`;
    const cursor = box.querySelector('.mx-chart-cursor');
    const show = (p) => { if (info) info.textContent = p ? `${niceDate(p.date)}: ${eur(p.balance)}` : ''; };
    box.onmousemove = (e) => {
        const r = box.getBoundingClientRect();
        const i = Math.max(0, Math.min(pts.length - 1, Math.round((e.clientX - r.left) / r.width * (pts.length - 1))));
        const cx = x(i);
        cursor.setAttribute('x1', cx); cursor.setAttribute('x2', cx); cursor.style.display = '';
        show(pts[i]);
    };
    box.onmouseleave = () => { cursor.style.display = 'none'; show(null); };
}

// ============================================================================
// PANE: SUBSCRIPTIONS & BILLS (#module-m-bills)
// ============================================================================

function renderMoneyAtomBills() {
    const root = document.getElementById('module-m-bills');
    if (!root) return;
    const E = ME();
    const ignored = (mBank && mBank.ignoredSubs) || [];
    const subs = E ? E.detectRecurring(mTransactions, todayStr, ignored) : [];
    const monthly = roundCurrency(subs.reduce((a, s) => a + s.monthly, 0) + mRecurring.reduce((a, r) => a + (parseFloat(r.amount) || 0), 0));
    root.innerHTML = `
        <div class="mx-pane u-scroll-y">
            <div class="mx-head">
                <span class="section-label">Subscriptions &amp; bills</span>
                <span class="mx-head-meta">${eur0(monthly)}/month · ${eur0(monthly * 12)}/year</span>
                <span class="mx-head-actions"><button type="button" class="ghost-btn" data-add title="Add a bill by hand">${cxIcon('add', 16)}</button></span>
            </div>
            <div class="mx-bills">
                ${subs.length ? `<div class="mx-label">Spotted in your movements</div>` : ''}
                ${subs.map(s => `<div class="mx-bill">
                    <span class="mx-dot" style="background:${catColor(s.category)}"></span>
                    <div class="mx-bill-text"><div>${escapeHtml(s.name)}</div><small>${s.cadence === 'monthly' ? 'monthly' : s.cadence === 'weekly' ? 'weekly' : 'yearly'} · next ~${escapeHtml(niceDate(s.next))} · ${s.count} payments</small></div>
                    <strong class="u-tnum">${eur(s.typical)}</strong>
                    <button type="button" class="icon-btn" data-ignore="${escapeHtml(s.key)}" title="Not a subscription">${cxIcon('close', 14)}</button>
                </div>`).join('')}
                ${mRecurring.length ? `<div class="mx-label">Added by you</div>` : ''}
                ${mRecurring.map(r => `<div class="mx-bill">
                    <span class="mx-dot" style="background:var(--text-dim)"></span>
                    <div class="mx-bill-text"><div>${escapeHtml(r.title)}</div><small>every month on the ${escapeHtml(String(r.dayOfMonth))}${r.endDate ? ' · until ' + escapeHtml(niceDate(r.endDate)) : ''}</small></div>
                    <strong class="u-tnum">${eur(r.amount)}</strong>
                    <button type="button" class="icon-btn delete" data-del="${escapeHtml(r.id)}" title="Delete">${cxIcon('close', 14)}</button>
                </div>`).join('')}
                ${!subs.length && !mRecurring.length ? `<div class="mx-empty">${bankEverConnected() ? 'No regular payments spotted yet: they show up after two months of the same charge.' : 'Subscriptions are spotted automatically once the bank is connected. You can also add a bill with +.'}</div>` : ''}
            </div>
        </div>`;
    root.querySelector('[data-add]').onclick = () => openRecurringModal();
    root.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deleteRecurring(b.dataset.del));
    root.querySelectorAll('[data-ignore]').forEach(b => b.onclick = () => {
        mBank = Object.assign({}, mBank, { ignoredSubs: Array.from(new Set(ignored.concat([b.dataset.ignore]))) });
        saveMoneyData();
        renderMoneyAllActivePanes();
    });
}

// For Today's "coming up": subscriptions spotted in the bank movements (js/modules/links.js)
function moneySpottedSubscriptions(limitDate) {
    const E = ME();
    if (!E) return [];
    return E.detectRecurring(mTransactions, todayStr, (mBank && mBank.ignoredSubs) || [])
        .filter(s => s.next >= todayStr && s.next <= limitDate)
        .map(s => ({ title: s.name, amount: s.typical, due: s.next }));
}

// ============================================================================
// PANE: WISHLIST (#module-m-incubator)
// ============================================================================

function renderMoneyAtomIncubator() {
    const root = document.getElementById('module-m-incubator');
    if (!root) return;
    migrateWishlistCategories();
    const totalEstimated = roundCurrency(mWishlist.reduce((acc, w) => acc + (parseFloat(w.cost) > 0 ? parseFloat(w.cost) : 0), 0));
    root.innerHTML = `
        <div class="module-body-padded u-grow u-flex u-col u-gap-3 u-scroll-y">
            <div class="mx-head">
                <span class="section-label">Wishlist</span>
                <span class="mx-head-meta">${eur0(totalEstimated)} in total</span>
                <span class="mx-head-actions"><input type="text" id="m-new-wish-cat-inp" class="form-control form-control-sm" style="width:170px;" placeholder="+ New list (Enter)"></span>
            </div>
            <div id="m-incubator-masonry" class="daily-columns-wrap u-ai-start"></div>
        </div>`;
    const newCatInp = root.querySelector('#m-new-wish-cat-inp');
    newCatInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addWishCategory(newCatInp.value); } };
    const masonry = root.querySelector('#m-incubator-masonry');
    const colL = document.createElement('div');
    const colR = document.createElement('div');
    [colL, colR].forEach(c => { c.style.cssText = 'flex:1; min-width:0; display:flex; flex-direction:column; gap:var(--space-4);'; });
    mWishCategories.forEach((catName, cIdx) => {
        const items = mWishlist.filter(w => (w.category || 'General') === catName);
        const sum = roundCurrency(items.reduce((acc, w) => acc + (parseFloat(w.cost) > 0 ? parseFloat(w.cost) : 0), 0));
        const group = document.createElement('div');
        group.className = 'category-group';
        group.style.marginBottom = '0';
        const head = document.createElement('div');
        head.className = 'category-header-wrap';
        head.innerHTML = `
            <div class="category-title">${escapeHtml(catName)}</div>
            <div class="u-flex u-ai-center u-gap-2">
                <span class="u-fs-2xs u-dim u-tnum">${sum > 0 ? eur(sum) : ''}</span>
                <div class="action-btns"><button type="button" class="icon-btn delete" title="Delete list">${cxIcon('close', 14)}</button></div>
            </div>`;
        head.querySelector('.delete').onclick = () => deleteWishCategory(catName);
        group.appendChild(head);
        const listEl = document.createElement('div');
        listEl.style.cssText = 'display:flex; flex-direction:column;';
        if (!items.length) listEl.innerHTML = '<div class="empty-state u-py-1">Empty</div>';
        else items.forEach(w => listEl.appendChild(buildWishItemRowDom(w)));
        group.appendChild(listEl);
        const quick = document.createElement('div');
        quick.className = 'quick-add-task';
        quick.style.paddingBottom = '2px';
        quick.innerHTML = `<span>+</span><input type="text" placeholder="Add to ${escapeHtml(catName)} (e.g. 'Headphones 80')">`;
        const q = quick.querySelector('input');
        q.onkeydown = (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const parsed = parseQuickWishInput(q.value);
            if (!parsed) return;
            mWishlist.push({ id: 'mw_' + Date.now() + '_' + Math.floor(Math.random() * 1000), category: catName, title: parsed.title, cost: parsed.cost, order: mWishlist.length });
            saveMoneyData();
            renderMoneyAtomIncubator();
        };
        group.appendChild(quick);
        (cIdx % 2 === 0 ? colL : colR).appendChild(group);
    });
    masonry.appendChild(colL);
    masonry.appendChild(colR);
}

function addWishCategory(catNameRaw) {
    const clean = (catNameRaw || '').trim();
    if (!clean || mWishCategories.includes(clean)) return;
    mWishCategories.push(clean);
    saveMoneyUiPrefs();
    renderMoneyAtomIncubator();
}
function deleteWishCategory(catName) {
    mWishCategories = mWishCategories.filter(c => c !== catName);
    mWishlist = mWishlist.filter(w => w.category !== catName);
    saveMoneyData();
    saveMoneyUiPrefs();
    renderMoneyAtomIncubator();
}
function parseQuickWishInput(rawStr) {
    const str = (rawStr || '').trim();
    if (!str) return null;
    const m = str.match(/^(.*?)\s+(\d+(?:[.,]\d+)?)\s*€?$/);
    if (m && m[1].trim()) return { title: m[1].trim(), cost: roundCurrency(m[2].replace(',', '.')) };
    return { title: str, cost: '' };
}

function buildWishItemRowDom(w) {
    const row = document.createElement('div');
    row.className = 'task-item';
    const hasCost = w.cost !== '' && w.cost !== null && parseFloat(w.cost) > 0;
    const costVal = hasCost ? roundCurrency(w.cost) : '';
    if (editingWishId === w.id) {
        row.style.cssText = 'flex-direction:column; align-items:stretch; gap:var(--space-2); padding:var(--space-2); background:var(--bg-sec); border:1px solid var(--text-main);';
        row.innerHTML = `
            <div class="u-grid u-gap-2" style="grid-template-columns:1fr 80px 110px;">
                <input type="text" class="form-control form-control-sm edit-w-title" value="${escapeHtml(w.title)}" placeholder="Item name...">
                <input type="number" step="0.01" class="form-control form-control-sm no-spinners edit-w-cost" value="${costVal}" placeholder="€ Price">
                <select class="form-control form-control-sm edit-w-cat">${mWishCategories.map(c => `<option value="${escapeHtml(c)}" ${w.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}</select>
            </div>
            <div class="u-flex u-jc-end u-gap-2">
                <button type="button" class="btn btn-sm btn-w-cancel">Cancel</button>
                <button type="button" class="btn btn-primary btn-sm btn-w-save">Save</button>
            </div>`;
        const commit = () => {
            const title = row.querySelector('.edit-w-title').value.trim();
            const price = row.querySelector('.edit-w-cost').value;
            if (title) w.title = title;
            w.cost = (price !== '' && parseFloat(price) > 0) ? roundCurrency(price) : '';
            w.category = row.querySelector('.edit-w-cat').value || w.category || 'General';
            editingWishId = null;
            saveMoneyData();
            renderMoneyAtomIncubator();
        };
        row.querySelector('.btn-w-save').onclick = commit;
        row.querySelector('.btn-w-cancel').onclick = () => { editingWishId = null; renderMoneyAtomIncubator(); };
        row.querySelectorAll('input').forEach(inp => {
            inp.onkeydown = (e) => {
                if (e.key === 'Enter') { e.preventDefault(); commit(); }
                else if (e.key === 'Escape') { e.preventDefault(); editingWishId = null; renderMoneyAtomIncubator(); }
            };
        });
        setTimeout(() => row.querySelector('.edit-w-title')?.focus(), 10);
        return row;
    }
    if (buyingInlineWishId === w.id) {
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:var(--space-2); padding:var(--space-2); background:var(--bg-sec); border:1px solid var(--accent-green);';
        row.innerHTML = `
            <span class="u-fs-xs u-main u-clip u-nowrap" style="text-overflow:ellipsis;">Bought <strong>${escapeHtml(w.title)}</strong> for</span>
            <div class="u-flex u-gap-1 u-ai-center">
                <input type="number" step="0.01" class="form-control form-control-sm no-spinners inline-buy-price" style="width:75px;" placeholder="€" value="${costVal}">
                <button type="button" class="btn btn-primary btn-sm btn-confirm-buy">✓</button>
                <button type="button" class="btn btn-sm btn-cancel-buy" aria-label="Remove">${cxIcon('close', 14)}</button>
            </div>`;
        const price = row.querySelector('.inline-buy-price');
        const confirm = () => { const p = roundCurrency(price.value); if (p <= 0) { price.focus(); return; } buyingInlineWishId = null; executeWishPurchase(w.id, p); };
        row.querySelector('.btn-confirm-buy').onclick = confirm;
        row.querySelector('.btn-cancel-buy').onclick = () => { buyingInlineWishId = null; renderMoneyAtomIncubator(); };
        price.onkeydown = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); confirm(); }
            else if (e.key === 'Escape') { e.preventDefault(); buyingInlineWishId = null; renderMoneyAtomIncubator(); }
        };
        setTimeout(() => price.focus(), 10);
        return row;
    }
    let afford = '';
    if (hasCost) {
        try {
            const free = getMoneyAllocationMetrics().spendable;
            afford = costVal <= free ? '<span class="u-green u-fs-2xs" title="Less than what is free to spend">✓</span>' : `<span class="u-dim u-fs-2xs" title="Free to spend: ${eur(free)}">−${eur0(costVal - free)}</span>`;
        } catch (e) { afford = ''; }
    }
    row.title = 'Double-click to edit';
    row.ondblclick = () => { editingWishId = w.id; renderMoneyAtomIncubator(); };
    row.innerHTML = `
        <div class="task-left"><div class="task-title">${escapeHtml(w.title)}</div></div>
        <div class="u-flex u-ai-center u-gap-2">
            ${afford}
            <span class="wish-price-badge" style="font-size:var(--font-xs); color:${hasCost ? 'var(--text-main)' : 'var(--text-dim)'}; font-weight:${hasCost ? 'bold' : 'normal'}; font-variant-numeric:tabular-nums; cursor:pointer;" title="Set the price">${hasCost ? eur(costVal) : '+ €'}</span>
            <div class="m-row-hover-tools">
                <button type="button" class="icon-btn btn-wish-buy u-green" title="Bought it: log the expense">✓</button>
                <button type="button" class="icon-btn btn-wish-edit" title="Edit">${cxIcon('edit', 14)}</button>
                <button type="button" class="icon-btn delete btn-wish-del" title="Delete">${cxIcon('close', 14)}</button>
            </div>
        </div>`;
    row.querySelector('.wish-price-badge').onclick = (e) => { e.stopPropagation(); editingWishId = w.id; renderMoneyAtomIncubator(); };
    row.querySelector('.btn-wish-edit').onclick = (e) => { e.stopPropagation(); editingWishId = w.id; renderMoneyAtomIncubator(); };
    row.querySelector('.btn-wish-buy').onclick = (e) => { e.stopPropagation(); purchaseIdea(w.id); };
    row.querySelector('.btn-wish-del').onclick = (e) => { e.stopPropagation(); deleteWish(w.id); };
    return row;
}

function executeWishPurchase(id, finalCost) {
    const w = mWishlist.find(x => x.id === id);
    if (!w) return;
    const cat = w.category && w.category !== 'General' && mCategories.includes(w.category) ? w.category : 'Shopping';
    recordExpenseWithVaultCheck({ amount: finalCost, category: cat, desc: w.title, dateStr: todayStr });
    deleteWish(id);
    if (typeof showToast === 'function') showToast(`[BOUGHT] ${w.title} (${eur(finalCost)})${bankLinked() ? ': it will match the bank movement' : ''}`);
}
function purchaseIdea(id) {
    const w = mWishlist.find(x => x.id === id);
    if (!w) return;
    const cost = roundCurrency(w.cost);
    if (cost > 0) executeWishPurchase(id, cost);
    else { buyingInlineWishId = id; renderMoneyAtomIncubator(); }
}

// ============================================================================
// THE BANK PANEL (connect, status, accounts)
// ============================================================================

let mBankKeyError = '';
let mBankShowPaste = false;

function openBankPanel() {
    let modal = document.getElementById('mBankModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'mBankModal';
        modal.className = 'modal-overlay';
        modal.onclick = (e) => { if (e.target === modal) closeModals(); };
        modal.innerHTML = '<div class="modal-content mx-bank-modal"></div>';
        document.body.appendChild(modal);
    }
    if (typeof closeModals === 'function') closeModals();
    modal.style.display = 'flex';
    if (window.CortexBank && CortexBank.desktop && !CortexBank.hasKey()) CortexBank.loadKey();
    renderBankPanel();
}

function renderBankPanel() {
    const modal = document.getElementById('mBankModal');
    if (!modal) return;
    const box = modal.querySelector('.modal-content');
    const B = window.CortexBank;
    const s = mBank || {};
    const busy = B ? B.busy() : '';
    const desktop = Boolean(B && B.desktop);
    const hasKey = Boolean(B && B.hasKey());
    const linked = s.status === 'linked';
    const copy = (txt) => { try { navigator.clipboard.writeText(txt); if (typeof showToast === 'function') showToast('[COPIED] ' + txt); } catch (e) { /* no clipboard */ } };

    let body = '';
    if (linked || s.status === 'expired') {
        const left = B ? B.daysLeft() : null;
        body = `
            <div class="mx-bp-status ${linked ? 'is-on' : 'is-warn'}">
                <div><strong>${escapeHtml((s.bank && s.bank.name) || 'Bank')}</strong> ${linked ? 'connected' : '· access expired'}</div>
                <small>${s.lastSync ? 'Updated ' + escapeHtml(niceDate(s.lastSync.slice(0, 10))) + ' ' + escapeHtml(s.lastSync.slice(11, 16)) : 'Not updated yet'}${left !== null && linked ? ` · access for ${left} more day${left === 1 ? '' : 's'} (until ${escapeHtml(niceDate(s.validUntil.slice(0, 10)))})` : ''}${s.historyFrom ? ` · movements since ${escapeHtml(niceDate(s.historyFrom))}` : ''}</small>
                ${s.lastError ? `<small class="u-red">${escapeHtml(s.lastError)}</small>` : ''}
            </div>
            <div class="mx-bp-accounts">${(s.accounts || []).map(a => `<div class="mx-bp-acct"><div><strong>${escapeHtml(a.name)}</strong><small>${a.iban ? escapeHtml(a.iban.replace(/^(.{4}).*(.{4})$/, '$1 ···· $2')) : ''}</small></div><div class="u-tnum"><strong>${a.available !== undefined ? eur(a.available) : '—'}</strong>${a.booked !== undefined && a.booked !== a.available ? `<small>accounted ${eur(a.booked)}</small>` : ''}</div></div>`).join('')}</div>
            <div class="mx-bp-actions">
                ${busy ? `<span class="mx-bp-busy cx-waiting" aria-busy="true">${escapeHtml(busy)}</span>` : `
                <button type="button" class="btn btn-sm btn-primary" data-bp="sync">↻ Update now</button>
                ${desktop && hasKey ? `<button type="button" class="btn btn-sm" data-bp="connect">${linked ? 'Renew access' : 'Connect again'}</button>` : ''}
                ${desktop && hasKey ? '<button type="button" class="btn btn-sm" data-bp="full">Re-read all history</button>' : ''}
                <button type="button" class="btn btn-sm btn-danger" data-bp="disconnect">Disconnect</button>`}
            </div>
            <p class="mx-bp-note">${desktop ? (hasKey ? 'This computer is the bridge: it reads the bank every 8 hours while Cortex is open, and when you press Update (here or on the phone). Banks allow about 4 automatic reads a day.' : 'The key is on another computer: updates come from there.') : `Updates come from Cortex on your computer${B && B.bridgeOnline() ? ' (open now: Update asks it)' : ' (closed now: they arrive when you open it)'}.`}</p>`;
    } else if (!desktop) {
        body = `
            <p>The bank is connected once, from <strong>Cortex on your computer</strong> (the desktop app): it keeps the key and reads the movements; this device receives everything through sync.</p>
            <p class="mx-bp-note">Open Cortex on the computer → Money → Connect.</p>`;
    } else {
        body = `
            <ol class="mx-steps">
                <li class="${hasKey ? 'is-done' : ''}">
                    <div class="mx-step-title">${hasKey ? '✓ ' : ''}Your free Enable Banking app <small>(once, about 3 minutes)</small></div>
                    ${hasKey ? `<div class="mx-bp-note">Key found: app ${escapeHtml(B.appId().slice(0, 8))}… · <button type="button" class="ghost-btn" data-bp="forget">use another</button></div>` : `
                    <div class="mx-step-body">
                        <p>Enable Banking is the licensed service that reads your isybank account for Cortex (read only: it cannot move money). It is free for your own accounts.</p>
                        <ol>
                            <li><a href="${B.controlPanel}" target="_blank" rel="noopener">Open the Enable Banking Control Panel ↗</a> and sign in with your e-mail (they send you a link).</li>
                            <li>Register a new application: environment <strong>Production</strong>, name <strong>Cortex</strong>, redirect URL:
                                <span class="mx-copy"><code>${escapeHtml(B.redirect)}</code><button type="button" class="ghost-btn" data-bp="copy">Copy</button></span>
                                Leave the key option as it is: the browser saves a <code>.pem</code> file in Downloads.</li>
                            <li>Press <strong>Activate by linking accounts</strong>, pick <strong>isybank</strong> and approve in the isybank app.</li>
                        </ol>
                        <div class="mx-bp-actions"><button type="button" class="btn btn-sm btn-primary" data-bp="findkey">Done: find the key</button><button type="button" class="ghost-btn" data-bp="paste">paste it instead</button></div>
                        ${mBankKeyError ? `<div class="u-red u-fs-xs">${escapeHtml(mBankKeyError)}</div>` : ''}
                        ${mBankShowPaste ? `<div class="mx-paste">
                            <input type="text" class="form-control form-control-sm" data-bp-id placeholder="Application ID (aaaaaaaa-bbbb-…)">
                            <textarea class="form-control form-control-sm" data-bp-pem rows="4" placeholder="-----BEGIN PRIVATE KEY-----"></textarea>
                            <button type="button" class="btn btn-sm" data-bp="savepaste">Save key</button>
                        </div>` : ''}
                    </div>`}
                </li>
                <li class="${hasKey ? '' : 'is-locked'}">
                    <div class="mx-step-title">Connect isybank</div>
                    <div class="mx-step-body">
                        <p>A window opens on the isybank sign-in: approve in the isybank app (twice: isybank asks a second time for the history older than 90 days). Access lasts 180 days, then Cortex asks you to renew it.</p>
                        <div class="mx-bp-actions">${busy ? `<span class="mx-bp-busy cx-waiting" aria-busy="true">${escapeHtml(busy)}</span>` : `<button type="button" class="btn btn-sm btn-primary" data-bp="connect" ${hasKey ? '' : 'disabled'}>Connect isybank</button>`}</div>
                        ${s.lastError ? `<div class="u-red u-fs-xs">${escapeHtml(s.lastError)}</div>` : ''}
                    </div>
                </li>
            </ol>`;
    }

    box.innerHTML = `
        <div class="mx-bp-head"><h2>Bank</h2><button type="button" class="icon-btn" data-bp="close" title="Close">${cxIcon('close', 14)}</button></div>
        ${body}
        <p class="mx-bp-foot">Read only, through PSD2: Cortex sees balances and movements and can never make payments. Your bank password is typed only on isybank's own page.</p>`;

    const on = (k, fn) => box.querySelectorAll(`[data-bp="${k}"]`).forEach(b => { b.onclick = fn; });
    on('close', () => closeModals());
    on('copy', () => copy(B.redirect));
    on('paste', () => { mBankShowPaste = !mBankShowPaste; renderBankPanel(); });
    on('forget', async () => { await B.forgetKey(); renderBankPanel(); });
    on('findkey', async () => {
        mBankKeyError = '';
        try {
            const k = await B.importKey();
            if (!k) mBankKeyError = 'No key in Downloads yet: it is a file named like the application ID, ending in .pem. Register the application first (step 2 above).';
        } catch (e) { mBankKeyError = String(e && e.message || e); }
        renderBankPanel();
    });
    on('savepaste', async () => {
        mBankKeyError = '';
        try { await B.importKey({ appId: box.querySelector('[data-bp-id]').value, pem: box.querySelector('[data-bp-pem]').value }); mBankShowPaste = false; }
        catch (e) { mBankKeyError = String(e && e.message || e); }
        renderBankPanel();
    });
    on('connect', () => { B.connect().catch(e => { if (e.kind !== 'cancel' && typeof showToast === 'function') showToast('[BANK] ' + B.explain(e)); renderBankPanel(); }); renderBankPanel(); });
    on('sync', () => B.requestSync());
    on('full', () => B.sync({ full: true, reason: 'manual' }));
    on('disconnect', async () => {
        if (!confirm('Disconnect the bank? The movements already in Cortex stay; new ones stop arriving.')) return;
        await B.disconnect();
        renderBankPanel();
    });
}

// ============================================================================
// FORMS (markup in js/modules/modals.js)
// ============================================================================

function populateTransactionModalCategorySelect(selectedCat = 'Generale', type = 'out') {
    const sel = document.getElementById('m-trans-cat');
    if (!sel) return;
    const cats = type === 'in' ? Array.from(new Set(['Entrata', ...mCategories])) : mCategories.slice();
    sel.innerHTML = cats.map(c => `<option value="${escapeHtml(c)}" ${c.toLowerCase() === (selectedCat || '').toLowerCase() ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')
        + '<option value="__NEW__">+ New category…</option>';
    const from = document.getElementById('m-trans-from');
    const fromGroup = document.getElementById('m-trans-from-group');
    if (from && fromGroup) {
        fromGroup.style.display = type === 'out' && mVaults.length ? '' : 'none';
        from.innerHTML = '<option value="">Account (normal)</option>' + mVaults.map(v => `<option value="${escapeHtml(v.id)}">Piggy bank: ${escapeHtml(v.name)} (${eur(v.balance)})</option>`).join('');
    }
}

function handleModalCatSelectChange(selectEl) {
    if (selectEl.value !== '__NEW__') return;
    const type = document.getElementById('m-trans-type')?.value || 'out';
    const entered = prompt('New category name:');
    if (entered && entered.trim()) {
        const clean = entered.trim();
        if (!mCategories.includes(clean)) { mCategories.push(clean); saveMoneyData(); }
        populateTransactionModalCategorySelect(clean, type);
    } else populateTransactionModalCategorySelect(type === 'in' ? 'Entrata' : 'Generale', type);
}

function openTransactionModal(type, prefillCategory = null) {
    document.getElementById('mTransactionForm').reset();
    document.getElementById('m-trans-type').value = type;
    document.getElementById('m-trans-title').innerText = type === 'in' ? 'Add income' : 'Add expense';
    document.getElementById('m-trans-date').value = todayStr;
    const hint = document.getElementById('m-trans-hint');
    if (hint) hint.textContent = bankLinked() ? 'Paid by card or transfer? When the bank sends the same movement, Cortex keeps one (with your category and note).' : '';
    const vault = prefillCategory && mVaults.find(v => v.name === prefillCategory);
    populateTransactionModalCategorySelect(vault ? 'Generale' : (prefillCategory || (type === 'in' ? 'Entrata' : 'Generale')), type);
    if (vault) document.getElementById('m-trans-from').value = vault.id;
    closeModals();
    document.getElementById('mTransactionModal').style.display = 'flex';
    setTimeout(() => document.getElementById('m-trans-amount')?.focus(), 20);
}

function openRecurringModal() {
    document.getElementById('mRecurringForm').reset();
    document.getElementById('m-rec-start').value = todayStr;
    closeModals();
    document.getElementById('mRecurringModal').style.display = 'flex';
}

function openWishlistModal() {
    document.getElementById('mWishlistForm').reset();
    closeModals();
    document.getElementById('mWishlistModal').style.display = 'flex';
}

function toggleVaultRuleInput() {
    const ruleType = document.getElementById('m-vault-rule-type')?.value;
    const group = document.getElementById('m-vault-rule-val-group');
    const label = document.getElementById('m-vault-rule-val-label');
    const dayGroup = document.getElementById('m-vault-renewal-day-group');
    if (group && label) {
        group.style.display = ruleType === 'none' ? 'none' : 'flex';
        label.textContent = ruleType === 'percent_in' ? 'Share of every income (%)' : 'Amount each month (€)';
        if (dayGroup) dayGroup.style.display = ruleType === 'monthly_fixed' ? '' : 'none';
    }
    updateVaultPlanHint();
}

function updateVaultPlanHint() {
    const el = document.getElementById('m-vault-plan');
    if (!el) return;
    const goal = roundCurrency(document.getElementById('m-vault-target')?.value);
    const saved = roundCurrency(document.getElementById('m-vault-balance')?.value);
    const deadline = document.getElementById('m-vault-deadline')?.value;
    el.textContent = goal > 0 ? piggyPlan({ target: goal, balance: saved, deadline, ruleType: document.getElementById('m-vault-rule-type')?.value, ruleValue: roundCurrency(document.getElementById('m-vault-rule-val')?.value) }).replace(/<[^>]+>/g, '') : '';
}

function openVaultModal(vaultId = null) {
    const form = document.getElementById('mVaultForm');
    if (!form) return;
    form.reset();
    const v = vaultId ? mVaults.find(x => x.id === vaultId) : null;
    if (vaultId && !v) return;
    document.getElementById('m-vault-title').textContent = v ? `Edit "${v.name}"` : 'New piggy bank';
    document.getElementById('m-vault-id').value = v ? v.id : '';
    document.getElementById('m-vault-name').value = v ? v.name : '';
    document.getElementById('m-vault-balance').value = v ? (v.balance || 0) : 0;
    document.getElementById('m-vault-target').value = v ? (v.target || '') : '';
    document.getElementById('m-vault-deadline').value = v ? (v.deadline || '') : '';
    document.getElementById('m-vault-rule-type').value = v ? (v.ruleType || 'none') : 'monthly_fixed';
    document.getElementById('m-vault-rule-val').value = v ? (v.ruleValue || '') : 20;
    document.getElementById('m-vault-renewal-day').value = v ? (v.renewalDay || 1) : 1;
    document.getElementById('m-vault-roundup').value = v ? String(v.roundUp || 0) : '0';
    toggleVaultRuleInput();
    closeModals();
    document.getElementById('mVaultModal').style.display = 'flex';
    setTimeout(() => document.getElementById('m-vault-name')?.focus(), 20);
}

function openVaultTransferModal(vaultId, dir) {
    const v = mVaults.find(x => x.id === vaultId);
    if (!v) return;
    document.getElementById('mVaultTransferForm').reset();
    document.getElementById('m-vtrans-id').value = v.id;
    document.getElementById('m-vtrans-dir').value = dir;
    document.getElementById('m-vtrans-title').textContent = dir === 'in' ? `Put money in "${v.name}"` : `Take money out of "${v.name}"`;
    const hint = document.getElementById('m-vtrans-hint');
    if (hint) hint.textContent = dir === 'in' ? 'It stays in your account, marked as set aside.' : `Saved: ${eur(v.balance)}. It goes back to "free to spend".`;
    closeModals();
    document.getElementById('mVaultTransferModal').style.display = 'flex';
    setTimeout(() => document.getElementById('m-vtrans-amount')?.focus(), 20);
}

function deleteVault(vaultId) {
    const v = mVaults.find(x => x.id === vaultId);
    if (!v) return;
    if (roundCurrency(v.balance) > 0 && !confirm(`Delete "${v.name}"? Its ${eur(v.balance)} go back to free to spend.`)) return;
    mVaults = mVaults.filter(x => x.id !== vaultId);
    saveMoneyData();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast('[PIGGY BANK] Deleted');
}

function deleteRecurring(id) {
    mRecurring = mRecurring.filter(x => x.id !== id);
    saveMoneyData();
    renderMoneyAllActivePanes();
}

function deleteWish(id) {
    mWishlist = mWishlist.filter(x => x.id !== id);
    saveMoneyData();
    renderMoneyAllActivePanes();
}

document.getElementById('mTransactionForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const type = document.getElementById('m-trans-type').value;
    const amount = roundCurrency(document.getElementById('m-trans-amount').value);
    const rawCat = (document.getElementById('m-trans-cat').value || '').trim();
    const desc = document.getElementById('m-trans-desc').value.trim();
    const dateStr = document.getElementById('m-trans-date').value || todayStr;
    if (amount <= 0) return;
    if (type === 'out') {
        const vaultId = document.getElementById('m-trans-from')?.value || null;
        const res = recordExpenseWithVaultCheck({ amount, category: rawCat === '__NEW__' ? 'Generale' : (rawCat || 'Generale'), desc, dateStr, vaultId });
        closeModals();
        if (res && res.matchedVault && typeof showToast === 'function') showToast(`[PIGGY BANK] ${res.matchedVault.name}: ${eur(res.newVaultBalance)} left`);
        return;
    }
    const saved = recordIncome({ amount, category: rawCat && rawCat !== '__NEW__' ? rawCat : 'Entrata', desc: desc || 'Income', dateStr });
    closeModals();
    if (saved > 0 && typeof showToast === 'function') showToast(`[PIGGY BANKS] ${eur(saved)} set aside automatically`);
});

document.getElementById('mVaultForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('m-vault-id').value;
    const name = document.getElementById('m-vault-name').value.trim();
    if (!name) return;
    const balance = roundCurrency(document.getElementById('m-vault-balance').value);
    const target = roundCurrency(document.getElementById('m-vault-target').value) || 0;
    const deadline = document.getElementById('m-vault-deadline').value || '';
    const ruleType = document.getElementById('m-vault-rule-type').value;
    const ruleValue = ruleType === 'none' ? 0 : roundCurrency(document.getElementById('m-vault-rule-val').value);
    const renewalDay = Math.max(1, Math.min(31, parseInt(document.getElementById('m-vault-renewal-day').value, 10) || 1));
    const roundUp = parseFloat(document.getElementById('m-vault-roundup').value) || 0;
    if (id) {
        const v = mVaults.find(x => x.id === id);
        if (v) {
            const rulesChanged = v.ruleType !== ruleType || v.ruleValue !== ruleValue || (v.roundUp || 0) !== roundUp;
            if (roundCurrency(v.balance) !== balance) piggyLog(v, balance - roundCurrency(v.balance), 'Set by hand');
            Object.assign(v, { name, balance, target, deadline, ruleType, ruleValue, renewalDay, roundUp });
            if (rulesChanged) v.since = todayStr;
            if (ruleType === 'monthly_fixed' && (!v.lastCycleDate || rulesChanged)) v.lastCycleDate = getLatestCycleStartOnOrBeforeToday(renewalDay);
        }
    } else {
        const v = { id: 'mv_' + Date.now(), name, balance, target, deadline, ruleType, ruleValue, renewalDay, roundUp, since: todayStr, lastCycleDate: getLatestCycleStartOnOrBeforeToday(renewalDay), log: [] };
        if (balance) piggyLog(v, balance, 'Start');
        mVaults.push(v);
    }
    saveMoneyData();
    closeModals();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast(`[PIGGY BANK] Saved "${name}"`);
});

document.getElementById('mVaultTransferForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = mVaults.find(x => x.id === document.getElementById('m-vtrans-id').value);
    const dir = document.getElementById('m-vtrans-dir').value;
    const amt = roundCurrency(document.getElementById('m-vtrans-amount').value);
    if (!v || amt <= 0) return;
    v.balance = roundCurrency((parseFloat(v.balance) || 0) + (dir === 'in' ? amt : -amt));
    piggyLog(v, dir === 'in' ? amt : -amt, dir === 'in' ? 'Added' : 'Taken out');
    saveMoneyData();
    closeModals();
    renderMoneyAllActivePanes();
    if (typeof showToast === 'function') showToast(`[PIGGY BANK] ${v.name}: ${eur(v.balance)}`);
});

document.getElementById('mRecurringForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    mRecurring.push({
        id: 'mr_' + Date.now(),
        title: document.getElementById('m-rec-title').value.trim(),
        amount: roundCurrency(document.getElementById('m-rec-amount').value),
        dayOfMonth: document.getElementById('m-rec-day').value,
        startDate: document.getElementById('m-rec-start').value,
        endDate: document.getElementById('m-rec-end').value || null,
        lastProcessed: null
    });
    saveMoneyData();
    closeModals();
    renderMoneyAllActivePanes();
});

document.getElementById('mWishlistForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const rawCost = document.getElementById('m-wish-cost').value;
    mWishlist.push({ id: 'mw_' + Date.now(), category: mWishCategories[0] || 'General', title: document.getElementById('m-wish-title').value.trim(), cost: rawCost ? roundCurrency(rawCost) : '', order: mWishlist.length });
    saveMoneyData();
    closeModals();
    renderMoneyAllActivePanes();
});

['m-vault-target', 'm-vault-balance', 'm-vault-deadline', 'm-vault-rule-val'].forEach(id => document.getElementById(id)?.addEventListener('input', updateVaultPlanHint));

window.addEventListener('DOMContentLoaded', () => {
    processRecurringPayments();
    processVaultMonthlyRules();
    renderMoneyAllActivePanes();
});
