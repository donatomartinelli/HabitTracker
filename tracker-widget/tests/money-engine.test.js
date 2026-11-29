// Tests for the Money engine (bank movements, categories, subscriptions, analysis).
// Run with:  npm test   (from tracker-widget/)
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/js/modules/money-engine.js');
const E = globalThis.MoneyEngine;

const IT = ['Generale', 'Tasse Uni', 'Treno', 'Cinema', 'Cibo', 'Studio', 'Abbonamenti', 'Salute', 'Svago'];
const bank = (o) => Object.assign({
    transaction_amount: { amount: o.amount, currency: 'EUR' },
    credit_debit_indicator: o.cdi || 'DBIT',
    status: o.status || 'BOOK',
    booking_date: o.date,
    remittance_information: o.remit ? [o.remit] : []
}, o.extra || {});

test('descriptions: card payments become the merchant name', () => {
    assert.equal(E.cleanDesc('PAGAMENTO POS 12,50 EUR DEL 25.11.2026 ALLE ORE 13:45 CON CARTA ****1234 PRESSO ESSELUNGA MILANO', '', 'out'), 'Esselunga Milano');
    assert.equal(E.cleanDesc('Pagamento su POS contactless Apple Pay presso MCDONALD S 123456 ITA', '', 'out'), 'Mcdonald S');
    assert.equal(E.cleanDesc('PAYPAL *NETFLIX.COM 35314369001', '', 'out'), 'Netflix.com');
    assert.equal(E.cleanDesc('PRELIEVO BANCOMAT DEL 02/11/2026', '', 'out'), 'Prelievo contanti');
    assert.equal(E.cleanDesc('BONIFICO A VOSTRO FAVORE', 'MARIO ROSSI', 'in'), 'Bonifico da Mario Rossi');
    assert.equal(E.cleanDesc('', 'SPOTIFY AB', 'out'), 'Spotify');
    assert.equal(E.cleanDesc('PAGAMENTO POS PRESSO PIZZERIA DA GINO SRL', '', 'out'), 'Pizzeria Da Gino');
});

test('categories: merchant words, card codes, income, your own rules', () => {
    const ctx = { categories: IT.slice() };
    const cat = (desc, extra = {}) => E.categorize(Object.assign({ type: 'out', desc, raw: desc }, extra), ctx).category;
    assert.equal(cat('Esselunga Milano'), 'Spesa');              // created in Italian
    assert.equal(cat('Trenitalia'), 'Treno');
    assert.equal(cat('Netflix.com'), 'Abbonamenti');
    assert.equal(cat('Uber Eats'), 'Cibo');
    assert.equal(cat('The Space Cinema'), 'Cinema');
    assert.equal(cat('Farmacia Centrale'), 'Salute');
    assert.equal(cat('Unknown Shop', { mcc: '5411' }), 'Spesa');
    assert.equal(cat('Something'), 'Generale');
    assert.equal(E.categorize({ type: 'in', desc: 'Bonifico da Mario' }, ctx).category, 'Entrata');
    assert.deepEqual(ctx.created, ['Spesa']);
    ctx.rules = [{ match: 'esselunga milano', category: 'Cibo' }];
    assert.equal(cat('ESSELUNGA  MILANO'), 'Cibo');
    assert.equal(cat('Esselunga Roma'), 'Spesa');
    // English list → English names
    const en = { categories: ['General', 'Food', 'Transport'] };
    assert.equal(E.categorize({ type: 'out', desc: 'Lidl' }, en).category, 'Groceries');
    assert.equal(E.categorize({ type: 'out', desc: 'Flixbus' }, en).category, 'Transport');
});

test('money between your own accounts is a transfer, not spending', () => {
    const ctx = { categories: IT.slice(), ownIbans: ['IT60X0542811101000000123456'] };
    const r = E.categorize({ type: 'out', desc: 'Bonifico a Me', counterIban: 'IT60 X054 2811 1010 0000 0123 456' }, ctx);
    assert.equal(r.transfer, true);
    const s = E.monthSummary([{ type: 'out', amount: 100, date: '2026-11-03', transfer: true }, { type: 'out', amount: 20, date: '2026-11-04' }], '2026-11');
    assert.equal(s.out, 20);
});

test('the same bank movement fetched twice is kept once; pending ones are replaced', () => {
    const ctx = { acct: 'A1', categories: IT.slice() };
    const b1 = [
        bank({ amount: '12.50', date: '2026-11-25', remit: 'PAGAMENTO POS PRESSO ESSELUNGA' }),
        bank({ amount: '1.20', date: '2026-11-26', remit: 'BAR SPORT' }),
        bank({ amount: '1.20', date: '2026-11-26', remit: 'BAR SPORT' }),           // two identical coffees
        bank({ amount: '9.99', date: '2026-11-28', remit: 'SPOTIFY', status: 'PDNG' })
    ];
    let r = E.mergeBank([], b1, ctx);
    assert.equal(r.list.length, 4);
    assert.equal(r.list.filter(t => t.desc === 'Bar Sport').length, 2);
    // you change the pending one by hand, then it gets booked
    r.list.find(t => t.pending).category = 'Svago';
    r.list.find(t => t.pending).userCat = true;
    const b2 = b1.slice(0, 3).concat([bank({ amount: '9.99', date: '2026-11-29', remit: 'SPOTIFY' })]);
    const r2 = E.mergeBank(r.list, b2, ctx);
    assert.equal(r2.list.length, 4);
    assert.equal(r2.added.length, 1);
    const sp = r2.list.find(t => t.desc === 'Spotify');
    assert.equal(sp.pending, undefined);
    assert.equal(sp.category, 'Svago');
    // a third fetch changes nothing
    const r3 = E.mergeBank(r2.list, b2, ctx);
    assert.equal(r3.added.length, 0);
    assert.equal(r3.updated, 0);
    assert.equal(r3.list.length, 4);
});

test('an expense you logged yourself merges with the bank one', () => {
    const mine = [{ id: 'mt_1', type: 'out', amount: 23.4, date: '2026-11-20', desc: 'Cena con Luca', category: 'Svago' }];
    const r = E.mergeBank(mine, [bank({ amount: '23.40', date: '2026-11-22', remit: 'PAGAMENTO POS PRESSO PIZZERIA DA MARIO' })], { acct: 'A1', categories: IT.slice() });
    assert.equal(r.list.length, 1);
    assert.equal(r.matched, 1);
    assert.equal(r.list[0].source, 'bank');
    assert.equal(r.list[0].category, 'Svago');
    assert.equal(r.list[0].note, 'Cena con Luca');
});

test('subscriptions are spotted from the history', () => {
    const txs = ['2026-08-05', '2026-09-05', '2026-10-06', '2026-11-05'].map((d, i) => ({ id: 's' + i, type: 'out', amount: 11.99, date: d, desc: 'Netflix.com', category: 'Abbonamenti' }))
        .concat([{ id: 'x', type: 'out', amount: 50, date: '2026-11-10', desc: 'Ikea' }]);
    const found = E.detectRecurring(txs, '2026-11-29');
    assert.equal(found.length, 1);
    assert.equal(found[0].cadence, 'monthly');
    assert.equal(found[0].next, '2026-12-05');
    assert.equal(E.detectRecurring(txs, '2026-11-29', ['netflix com']).length, 0);
});

test('balance history walks back from today', () => {
    const s = E.balanceSeries([
        { type: 'out', amount: 10, date: '2026-11-28' },
        { type: 'in', amount: 100, date: '2026-11-29' },
        { type: 'out', amount: 5, date: '2026-11-29', pending: true }
    ], 500, '2026-11-27', '2026-11-29');
    assert.deepEqual(s.map(p => p.balance), [410, 400, 500]);
});

test('round-ups', () => {
    assert.equal(E.roundUp(3.2, 1), 0.8);
    assert.equal(E.roundUp(4, 1), 0);
    assert.equal(E.roundUp(12.3, 5), 2.7);
});

test('month summary and average', () => {
    const txs = [
        { type: 'out', amount: 30, date: '2026-10-02', category: 'Cibo', desc: 'A' },
        { type: 'out', amount: 50, date: '2026-09-02', category: 'Cibo', desc: 'A' },
        { type: 'out', amount: 12, date: '2026-11-02', category: 'Cibo', desc: 'A' },
        { type: 'in', amount: 400, date: '2026-11-01', category: 'Entrata', desc: 'B' }
    ];
    const s = E.monthSummary(txs, '2026-11');
    assert.equal(s.out, 12);
    assert.equal(s.in, 400);
    assert.equal(s.cumulative[29], 12);
    const avg = E.averageMonths(txs, '2026-11', 3);
    assert.equal(avg.months, 2);
    assert.equal(avg.out, 40);
});

test('your own category names are used when they contain the word', () => {
    const mine = ['Generale', 'Cibo', 'Shopping & Online', 'Palestra & Salute', 'Bonifici in uscita', 'Bonifici ricevuti', 'Casa & Istruzione'];
    const ctx = { categories: mine };
    const cat = (desc) => E.categorize({ type: 'out', desc, raw: desc }, ctx).category;
    assert.equal(cat('Zalando'), 'Shopping & Online');
    assert.equal(cat('Farmacia Centrale'), 'Palestra & Salute');
    assert.equal(cat('Bonifico a Mario Rossi'), 'Bonifici in uscita');
    assert.equal(cat('Enel Energia'), 'Casa & Istruzione');
    assert.deepEqual(ctx.created || [], []);
});

test('a movement from the bank e-mails merges without its generic category or raw text', () => {
    const mine = [{ id: 'mt_9', type: 'out', amount: 21.96, date: '2026-11-22', desc: 'ANTHROPIC* CLAUDE SUB, - 22/11', category: 'Generale', emailId: 'm1' }];
    const r = E.mergeBank(mine, [bank({ amount: '21.96', date: '2026-11-23', remit: 'PAGAMENTO POS PRESSO ANTHROPIC* CLAUDE SUB' })], { acct: 'A1', categories: IT.slice() });
    assert.equal(r.list.length, 1);
    assert.equal(r.list[0].category, 'Abbonamenti');
    assert.equal(r.list[0].note, undefined);
});
