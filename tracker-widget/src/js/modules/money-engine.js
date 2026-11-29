// --- js/modules/money-engine.js ---
// MONEY ENGINE: the pure part of Money.
//   - bank movements (Enable Banking / PSD2) → Cortex transactions, without duplicates
//   - readable descriptions ("PAGAMENTO POS 12,50 EUR ... PRESSO ESSELUNGA MILANO" → "Esselunga Milano")
//   - the category, guessed from the merchant, the MCC code and what you taught it
//   - a transaction you typed yourself and the same one arriving from the bank become one
//   - subscriptions spotted from the history, month summaries, balance history
// No DOM and no app globals: the same file runs in Cortex and in node (tests/money-engine.test.js).

(function (root) {
    'use strict';

    const DAY = 86400000;
    const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
    const parseDay = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return Date.UTC(y, (m || 1) - 1, d || 1); };
    const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);
    const addDays = (s, n) => dayStr(parseDay(s) + n * DAY);
    const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / DAY);
    const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

    // cyrb53: a short stable hash for transaction ids
    function hash(str) {
        let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
    }

    // ------------------------------------------------------------------ categories
    // key → its name in Italian / English. The first alias already in your list wins; if none is there,
    // the category is created in the language of your list.
    const CATS = {
        groceries: { it: 'Spesa', en: 'Groceries', alias: ['spesa', 'groceries', 'supermercato', 'supermarket', 'alimentari'] },
        food: { it: 'Cibo', en: 'Food', alias: ['cibo', 'food', 'ristoranti', 'restaurants', 'eating out', 'bar'] },
        train: { it: 'Treno', en: 'Train', alias: ['treno', 'treni', 'train', 'trains'], fallback: 'transport', onlyIfExists: true },
        transport: { it: 'Trasporti', en: 'Transport', alias: ['trasporti', 'transport', 'mezzi', 'auto', 'car'] },
        subs: { it: 'Abbonamenti', en: 'Subscriptions', alias: ['abbonamenti', 'subscriptions', 'abbonamento'] },
        shopping: { it: 'Shopping', en: 'Shopping', alias: ['shopping', 'acquisti', 'vestiti', 'clothes'] },
        health: { it: 'Salute', en: 'Health', alias: ['salute', 'health', 'farmacia'] },
        cinema: { it: 'Cinema', en: 'Cinema', alias: ['cinema'], fallback: 'fun', onlyIfExists: true },
        fun: { it: 'Svago', en: 'Fun', alias: ['svago', 'fun', 'tempo libero', 'leisure', 'divertimento'] },
        study: { it: 'Studio', en: 'Study', alias: ['studio', 'study', 'universita', 'libri', 'books'] },
        uni: { it: 'Tasse Uni', en: 'University fees', alias: ['tasse uni', 'tasse universitarie', 'university fees'], fallback: 'study', onlyIfExists: true },
        home: { it: 'Casa', en: 'Home', alias: ['casa', 'home', 'bollette', 'bills', 'utenze'] },
        cash: { it: 'Contanti', en: 'Cash', alias: ['contanti', 'cash', 'prelievi'] },
        fees: { it: 'Banca e tasse', en: 'Fees & taxes', alias: ['banca e tasse', 'commissioni', 'fees & taxes', 'fees', 'tasse'] },
        transfer: { it: 'Bonifici', en: 'Transfers', alias: ['bonifici', 'transfers', 'trasferimenti'] },
        general: { it: 'Generale', en: 'General', alias: ['generale', 'general', 'altro', 'other'] }
    };
    const INCOME = 'Entrata';           // every income uses this name, as in the rest of Cortex

    // Merchant words → category. Checked in this order (the first that matches wins).
    const KEYWORDS = [
        ['uni', /tass[ae] universitari|contribut[oi] universitari|diritto allo studio|\bdsu\b|universit\w* .*pagopa|pagopa .*universit/],
        ['cash', /prelievo|prelevamento|cash withdrawal|atm withdrawal/],
        ['food', /mcdonald|burger king|\bkfc\b|old wild west|roadhouse|starbucks|autogrill|glovo|deliveroo|just ?eat|uber ?eats|\bbar\b|caff[eè]|ristorant|trattoria|pizzeria|osteria|sushi|\bpoke\b|kebab|gelateri|pasticceri|paninoteca|piadineria|spizzico|rossopomodoro|tim hortons|five guys|domino'?s|wagamama|eataly|panineria|rosticceria|tavola calda|mensa|bistrot|pub\b|birreria|cocktail|lounge/],
        ['subs', /netflix|spotify|disney|prime ?video|amazon prime|apple\.com|itunes|icloud|google (one|storage|play)|youtube|\bdazn\b|now ?tv|\bsky\b|paramount|crunchyroll|audible|kindle unlimited|chatgpt|openai|anthropic|claude\.ai|notion|microsoft|office 365|game ?pass|playstation plus|ps plus|nintendo (switch )?online|\btim\b|vodafone|iliad|wind ?tre|fastweb|ho\.? ?mobile|\bkena\b|very mobile|coopvoce|postemobile|linkem|tiscali|patreon|duolingo|adobe|canva|github|dropbox|proton/],
        ['train', /trenitalia|\bitalo\b|trenord|\bntv\b|frecciarossa|ferrovie|ferrovienord|\btper\b|\bsbb\b|biglietteria/],
        ['groceries', /esselunga|\bconad\b|\bcoop\b|ipercoop|\blidl\b|carrefour|eurospin|\bpenny\b|\baldi\b|\bpam\b|panorama|\biper\b|despar|eurospar|interspar|\bspar\b|\bmd\b|todis|tigros|bennet|\bunes\b|famila|\bcrai\b|\bsigma\b|\bdeco\b|naturasi|il gigante|basko|\bekom\b|tuodi|in'?s mercato|supermercat|alimentari|macelleri|panifici|\bforno\b|ortofrutta|minimarket|market\b|carrefour express/],
        ['cinema', /cinema|\buci\b|the space|multisala|cineworld/],
        ['fun', /teatro|museo|ticketone|ticketmaster|vivaticket|dice\.fm|eventbrite|\bsteam\b|playstation|nintendo|epic games|\bxbox\b|twitch|discoteca|bowling|palestra|\bgym\b|virgin active|mcfit|fit ?active|piscina|\bpadel\b|\btennis\b|calcetto|escape room|luna park|acquario|\bzoo\b/],
        ['health', /farmaci|parafarmaci|sanitari|ospedal|\basl\b|\bats\b|medic[oi]|dentist|ottica|optic|laborator|poliambulator|clinica|centro medico|fisioterap|psicolog|veterinar/],
        ['study', /libreri|feltrinelli|mondadori|giunti|ibs\.it|hoepli|cartoleri|cartolibreri|copisteri|fotocopie|universit|politecnico|ateneo|udemy|coursera/],
        ['home', /\benel\b|\ba2a\b|\biren\b|\bhera\b|edison|sorgenia|\bacea\b|\beon\b|e\.on|engie|plenitude|servizio elettrico|illumia|octopus|affitto|condominio|canone rai|bolletta|\btari\b/],
        ['shopping', /amazon|\bamzn\b|zalando|shein|\btemu\b|aliexpress|\bebay\b|vinted|subito\.it|decathlon|\bikea\b|media ?world|unieuro|euronics|trony|leroy merlin|brico|\bobi\b|h ?& ?m\b|\bzara\b|primark|\bovs\b|bershka|pull ?& ?bear|stradivarius|uniqlo|\bnike\b|adidas|foot ?locker|jd sports|sephora|douglas|\bkiko\b|acqua ?& ?sapone|tigota|caddy'?s|flying tiger|\btedi\b|\bpepco\b|apple store|xiaomi|samsung|tabacch|edicola/],
        ['transport', /\batm\b|\batac\b|\bgtt\b|\bamt\b|\banm\b|\bactv\b|cotral|busitalia|flixbus|itabus|\buber\b|free ?now|\btaxi\b|\bbolt\b|\blime\b|\bdott\b|\btier\b|telepass|autostrad|parchegg|easypark|mycicero|ryanair|easyjet|\bwizz|ita airways|vueling|volotea|\beni\b|enilive|\bq8\b|\bip\b|tamoil|\besso\b|\bshell\b|\bapi\b|\bagip\b|benzin|carburant|sharenow|share now|enjoy|blablacar|metro|bus\b/],
        ['fees', /commission|canone (mensile|conto|carta)|imposta di bollo|\bbollo\b|interessi|spese (tenuta|conto|bonifico)|competenze|\bf24\b|agenzia (delle )?entrate|\bmulta\b|sanzione|pagopa/],
        ['transfer', /bonific|\bsepa\b|giroconto|ricarica (carta|prepagata|conto)|satispay|paypal|postepay|\bhype\b|revolut|\bn26\b|\bwise\b|trasferimento/]
    ];

    // Merchant category codes (ISO 18245) for card payments no word above recognises
    const MCC = [
        ['groceries', [5411, 5422, 5441, 5451, 5462, 5499]],
        ['food', [5811, 5812, 5813, 5814]],
        ['train', [4112]],
        ['transport', [4111, 4121, 4131, 4511, 4722, 4784, 4789, 5172, 5541, 5542, 5983, 7512, 7523]],
        ['subs', [4814, 4816, 4899, 5815, 5816, 5817, 5818]],
        ['health', [5047, 5122, 5912, 8011, 8021, 8031, 8041, 8042, 8043, 8049, 8050, 8062, 8071, 8099, 742]],
        ['cinema', [7832]],
        ['fun', [7922, 7929, 7932, 7933, 7941, 7991, 7992, 7993, 7994, 7996, 7997, 7998, 7999]],
        ['study', [5192, 5942, 5943, 8220, 8241, 8244, 8249, 8299]],
        ['home', [4900]],
        ['shopping', [5045, 5200, 5251, 5310, 5311, 5331, 5399, 5651, 5655, 5661, 5691, 5699, 5712, 5719, 5722, 5732, 5734, 5735, 5941, 5945, 5947, 5964, 5965, 5969, 5977, 5993, 5999]],
        ['cash', [6010, 6011]],
        ['fees', [9211, 9222, 9311, 9399]],
        ['transfer', [4829, 6012, 6051, 6540]]
    ];
    const MCC_MAP = new Map();
    MCC.forEach(([k, codes]) => codes.forEach(c => MCC_MAP.set(c, k)));

    function langOf(categories) {
        const set = new Set((categories || []).map(fold));
        if (set.has('generale') || set.has('cibo') || set.has('svago')) return 'it';
        if (set.has('general') || set.has('food') || set.has('fun')) return 'en';
        return 'it';
    }

    // key → a name in your list (or a new one, returned in created[])
    function resolveCategory(key, categories, created) {
        if (key === 'income') return INCOME;
        const def = CATS[key] || CATS.general;
        const byFold = new Map((categories || []).map(c => [fold(c), c]));
        (created || []).forEach(c => byFold.set(fold(c), c));
        for (const a of def.alias) if (byFold.has(a)) return byFold.get(a);
        if (byFold.has(fold(def.it))) return byFold.get(fold(def.it));
        if (byFold.has(fold(def.en))) return byFold.get(fold(def.en));
        // one of yours that contains the word: "Shopping & Online", "Palestra & Salute", "Bonifici in uscita"
        const words = def.alias.concat([fold(def.it), fold(def.en)]);
        for (const a of words) {
            const re = new RegExp('(^|[^a-z])' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)');
            for (const [f, name] of byFold) if (re.test(f) && !/ricevut|entrat|accredit|rimbors|income|refund/.test(f)) return name;
        }
        if (def.onlyIfExists && def.fallback) return resolveCategory(def.fallback, categories, created);
        const name = langOf(categories) === 'en' ? def.en : def.it;
        if (created && !created.includes(name)) created.push(name);
        return name;
    }

    // ------------------------------------------------------------------ descriptions
    const BANKISH = /^(intesa|isybank|banca|bank|unicredit|poste|nexi|mastercard|visa)\b/i;
    const PROCESSOR = /^(paypal|sumup|sum up|sq|zettle|iz|sp|nexi|satispay|stripe|mollie|adyen)\s*[*_]+\s*/i;
    const NOISE_WORDS = /\b(del|ore|alle|il|data|carta|pos|pagamento|pagam|pag|acquisto|operazione|op|contactless|online|internet|e-?commerce|apple ?pay|google ?pay|samsung ?pay|debit|card|di debito|tramite|con|su|n|nr|num|eur|euro|addebito|transazione|mastercard|visa|maestro|circuito)\b\.?/gi;

    const KEEP_UPPER = new Set(['IP', 'MD', 'DM', 'BP', 'KFC', 'OVS', 'TIM', 'UCI', 'ATM', 'BNL', 'ATAC', 'GTT', 'AMT', 'NTV', 'IBS', 'UPS', 'DHL', 'IKEA', 'H&M', 'TNT', 'BMW', 'ENI', 'API', 'Q8', 'MSC', 'SKY', 'NOW', 'IVA', 'INPS', 'ASL', 'ATS', 'USA', 'UK', 'EU']);
    function titleCase(s) {
        return s.split(' ').map(w => {
            if (!w) return w;
            // IP, MD, H&M, Q8, KFC stay as they are; BAR → Bar, DA → Da
            if (/[A-Z]/.test(w) && (KEEP_UPPER.has(w) || (/^[A-Z0-9&'.]{2,4}$/.test(w) && (/[&\d]/.test(w) || !/[AEIOU]/.test(w))))) return w;
            return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
        }).join(' ');
    }

    function tidy(s) {
        return String(s)
            .replace(/carta\s*(n\.?\s*)?[x*\d ]{4,}/gi, ' ')
            .replace(/[x*]{2,}\s*\d{2,4}/gi, ' ')
            .replace(/\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/g, ' ')
            .replace(/\b\d{1,2}[:.]\d{2}(?::\d{2})?\b/g, ' ')
            .replace(/[-+]?\d[\d.]*,\d{2}\b/g, ' ')
            .replace(/\b\d+\.\d{2}\b/g, ' ')
            .replace(NOISE_WORDS, ' ')
            .replace(/\b[a-z]*\d[a-z\d]{5,}\b/gi, ' ')
            .replace(/\b\d{3,}\b/g, ' ')
            .replace(/[*_#|€]+/g, ' ')
            .replace(/\s{2,}/g, ' ')
            .trim()
            .replace(/^[^A-Za-zÀ-ÿ0-9]+|[^A-Za-zÀ-ÿ0-9)]+$/g, '')
            .replace(/\s+(ita|it|italy|italia|irl|lux|nld|deu|usa|gbr|fra|esp)$/i, '')
            .replace(/[\s,]+(s\.?\s?p\.?\s?a\.?|s\.?\s?r\.?\s?l\.?s?|s\.?n\.?c\.?|s\.?a\.?s\.?|ab|ag|gmbh|ltd|limited|inc|bv|b\.v\.|nv|sa|sarl|plc|llc|europe|eu)\.?$/i, '')
            .trim();
    }

    function cleanDesc(raw, party, type) {
        const s = String(raw || '').replace(/\s+/g, ' ').trim();
        const p = String(party || '').replace(/\s+/g, ' ').trim();
        const low = fold(s);
        if (/prelievo|prelevamento|withdrawal/.test(low)) return 'Prelievo contanti';
        if (/giroconto/.test(low)) return 'Giroconto';
        if (/bonific|\bsepa\b/.test(low) || (!s && p)) {
            let who = p;
            if (!who) {
                const m = s.match(/(?:a favore di|a favore|beneficiario|benef\.?|ordinante|ord\.?|disposto da|\bda\b|\ba\b)\s*:?\s+([A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ' .&-]{2,40})/i);
                who = m ? m[1] : '';
            }
            who = titleCase(tidy(who).replace(/\b(bonifico|sepa|istantaneo|instant|credit|transfer|per|causale|rif)\b.*$/i, '').trim()).slice(0, 36);
            if (/bonific|\bsepa\b/.test(low)) return who ? `Bonifico ${type === 'in' ? 'da' : 'a'} ${who}` : 'Bonifico';
            if (who) return who;
        }
        let m = p && !BANKISH.test(p) ? p : '';
        if (!m) {
            const at = s.match(/(?:presso|c\/o)\s+(.+)$/i);
            m = at ? at[1] : s;
        }
        m = m.replace(PROCESSOR, '');
        m = tidy(m);
        if (!m && s) m = tidy(s.replace(PROCESSOR, ''));
        return titleCase(m).slice(0, 42).trim() || (type === 'in' ? 'Entrata' : 'Movimento');
    }

    // Same merchant, same key: "Esselunga Milano" and "ESSELUNGA  MILANO" → "esselunga milano"
    function merchantKey(desc) {
        return fold(desc).replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
    }

    // ------------------------------------------------------------------ guessing the category
    // ctx: { categories, rules: [{ match, category, kind: 'merchant'|'contains' }], ownIbans, created: [] }
    function categorize(tx, ctx) {
        ctx = ctx || {};
        const created = ctx.created || (ctx.created = []);
        const key = merchantKey(tx.desc);
        const hay = ' ' + fold([tx.desc, tx.party, tx.raw].filter(Boolean).join(' ')) + ' ';
        // 1. what you taught it (longest first: "amazon prime" before "amazon")
        const rules = (ctx.rules || []).filter(r => r && r.match && r.category)
            .slice().sort((a, b) => String(b.match).length - String(a.match).length);
        for (const r of rules) {
            const m = fold(r.match).trim();
            if (!m) continue;
            if ((r.kind || 'merchant') === 'merchant' ? key === merchantKey(m) : hay.includes(m)) {
                return { category: r.category, by: 'rule' };
            }
        }
        // 2. money moving between your own accounts is not spending nor income
        const own = (ctx.ownIbans || []).map(i => String(i).replace(/\s/g, '').toUpperCase()).filter(Boolean);
        const other = String(tx.counterIban || '').replace(/\s/g, '').toUpperCase();
        if ((other && own.includes(other)) || /giroconto|tra (i )?(tuoi|miei) conti|between (your|own) accounts/.test(hay)) {
            return { category: resolveCategory('transfer', ctx.categories, created), transfer: true, by: 'own' };
        }
        if (tx.type === 'in') return { category: INCOME, by: 'income' };
        // 3. merchant words, 4. card category code, 5. general
        for (const [k, re] of KEYWORDS) if (re.test(hay)) return { category: resolveCategory(k, ctx.categories, created), by: 'word' };
        const mcc = parseInt(tx.mcc, 10);
        if (mcc && MCC_MAP.has(mcc)) return { category: resolveCategory(MCC_MAP.get(mcc), ctx.categories, created), by: 'mcc' };
        return { category: resolveCategory('general', ctx.categories, created), by: 'none' };
    }

    // ------------------------------------------------------------------ bank movements → transactions
    // One Enable Banking transaction (GET /accounts/{id}/transactions) → the fields Cortex keeps
    function mapBankTx(t) {
        if (!t || !t.transaction_amount) return null;
        const rawAmt = parseFloat(String(t.transaction_amount.amount).replace(',', '.'));
        if (!isFinite(rawAmt)) return null;
        let type = t.credit_debit_indicator === 'CRDT' ? 'in' : t.credit_debit_indicator === 'DBIT' ? 'out' : (rawAmt < 0 ? 'out' : 'in');
        const party = type === 'out' ? (t.creditor && t.creditor.name) : (t.debtor && t.debtor.name);
        const counter = type === 'out' ? t.creditor_account : t.debtor_account;
        const remit = (Array.isArray(t.remittance_information) ? t.remittance_information : [t.remittance_information]).filter(Boolean).join(' ').trim();
        const btc = t.bank_transaction_code && (t.bank_transaction_code.description || '');
        const raw = [remit, t.note].filter(Boolean).join(' · ').trim() || btc || '';
        const date = String(t.booking_date || t.value_date || t.transaction_date || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        const status = t.status || 'BOOK';
        if (status === 'RJCT' || status === 'CNCL') return null;
        const amount = r2(Math.abs(rawAmt));
        if (amount === 0) return null;
        const out = {
            type, amount, date,
            desc: cleanDesc(raw, party, type),
            raw: raw.slice(0, 300),
            party: party ? String(party).slice(0, 80) : undefined,
            pending: status === 'PDNG' || status === 'HOLD' ? true : undefined,
            mcc: t.merchant_category_code || undefined,
            ref: t.entry_reference || undefined,
            counterIban: counter && counter.iban ? counter.iban : undefined
        };
        if (t.balance_after_transaction && t.balance_after_transaction.amount !== undefined) out.balAfter = r2(t.balance_after_transaction.amount);
        Object.keys(out).forEach(k => out[k] === undefined && delete out[k]);
        return out;
    }

    // Ids that stay the same every time the bank sends the same movement again
    function assignIds(list, acct) {
        const seen = Object.create(null);
        list.forEach(t => {
            const base = t.ref ? 'r|' + t.ref : ['f', t.date, t.type, t.amount.toFixed(2), merchantKey(t.raw || t.desc).slice(0, 80)].join('|');
            const kind = t.pending ? 'p' : 'b';
            const k = kind + base;
            const n = seen[k] = (seen[k] || 0) + 1;
            t.id = (t.pending ? 'bp_' : 'bk_') + hash(acct + '|' + base + '|' + n);
        });
        return list;
    }

    // The closest unused candidate with the same direction and amount, a few days apart
    function closest(cands, tx, before, after, used) {
        let best = null, bestGap = 1e9;
        for (const c of cands) {
            if (used.has(c.id) || c.type !== tx.type) continue;
            if (Math.abs(r2(c.amount) - tx.amount) > 0.009) continue;
            const gap = daysBetween(c.date || tx.date, tx.date);      // bank date - your date
            if (gap < -before || gap > after) continue;
            if (Math.abs(gap) < bestGap) { best = c; bestGap = Math.abs(gap); }
        }
        return best;
    }

    const USER_FIELDS = ['category', 'userCat', 'note', 'vaultId', 'vaultName', 'desc', 'userDesc', 'transfer', 'pig'];

    // Brings one account's movements into your transactions.
    // existing: mTransactions; batch: raw Enable Banking transactions; ctx: { acct, categories, rules, ownIbans }
    // → { list, added: [tx], updated, matched, created: [new category names] }
    function mergeBank(existing, batch, ctx) {
        ctx = Object.assign({ created: [] }, ctx);
        const acct = ctx.acct;
        const mapped = assignIds((batch || []).map(mapBankTx).filter(Boolean), acct);
        const oldPending = new Map();
        const kept = [];
        (existing || []).forEach(t => {
            if (t && t.source === 'bank' && t.acct === acct && t.pending) oldPending.set(t.id, t);
            else if (t) kept.push(t);
        });
        const byId = new Map(kept.map(t => [t.id, t]));
        const manual = kept.filter(t => t.source !== 'bank' && !t.acct);
        const used = new Set();                 // manual entries and old pendings already merged
        const removed = new Set();
        const res = { added: [], updated: 0, matched: 0 };
        const fresh = [];

        for (const m of mapped) {
            const cur = byId.get(m.id);
            if (cur) {
                const next = Object.assign({}, cur, { amount: m.amount, date: m.date, raw: m.raw, party: m.party, mcc: m.mcc, balAfter: m.balAfter });
                if (!cur.userDesc) next.desc = m.desc;
                delete next.pending;
                Object.keys(next).forEach(k => next[k] === undefined && delete next[k]);
                if (JSON.stringify(next) !== JSON.stringify(cur)) { byId.set(m.id, next); res.updated++; }
                continue;
            }
            const tx = Object.assign({ source: 'bank', acct }, m);
            const cat = categorize(tx, ctx);
            tx.category = cat.category;
            if (cat.transfer) tx.transfer = true;
            // the same pending movement as before, or its booked version: keep what you changed on it
            let twin = oldPending.get(m.id);
            if (!twin && !m.pending) {
                const edited = [...oldPending.values()].filter(p => p.userCat || p.note || p.userDesc);
                twin = closest(edited, tx, 2, 7, used);
            }
            if (twin) {
                used.add(twin.id);
                USER_FIELDS.forEach(f => { if (twin[f] !== undefined && (f !== 'desc' || twin.userDesc) && (f !== 'category' || twin.userCat)) tx[f] = twin[f]; });
            }
            // something you logged yourself (or the mail scan did): the bank's version replaces it
            const mine = closest(manual, tx, 4, 7, used);
            if (mine) {
                used.add(mine.id);
                removed.add(mine.id);
                // your category wins, unless it was just the generic one (mail scan, quick entries)
                if (mine.category && !/^(generale|general)$/i.test(mine.category)) { tx.category = mine.category; tx.userCat = true; delete tx.transfer; }
                // what you wrote becomes a note; the text of a bank e-mail or of an automatic bill does not
                const typed = !mine.emailId && !mine.auto && !/^\(auto\)/i.test(mine.desc || '');
                if (typed && mine.desc && merchantKey(mine.desc) !== merchantKey(tx.desc)) tx.note = mine.desc;
                if (mine.vaultId) { tx.vaultId = mine.vaultId; tx.vaultName = mine.vaultName; }
                if (mine.pig) tx.pig = mine.pig;
                res.matched++;
            }
            fresh.push(tx);
            res.added.push(tx);
        }
        const list = kept.filter(t => !removed.has(t.id)).map(t => byId.get(t.id) || t).concat(fresh);
        return { list, added: res.added, updated: res.updated, matched: res.matched, created: ctx.created };
    }

    // Re-guess the category of bank movements you never changed by hand (after you teach a rule)
    function recategorize(list, ctx, onlyKey) {
        let n = 0;
        const out = list.map(t => {
            if (!t || t.source !== 'bank' || t.userCat) return t;
            if (onlyKey && merchantKey(t.desc) !== onlyKey) return t;
            const c = categorize(t, ctx);
            if (c.category === t.category && Boolean(c.transfer) === Boolean(t.transfer)) return t;
            n++;
            const next = Object.assign({}, t, { category: c.category });
            if (c.transfer) next.transfer = true; else delete next.transfer;
            return next;
        });
        return { list: out, changed: n };
    }

    // ------------------------------------------------------------------ analysis
    const isSpend = (t) => t && t.type === 'out' && !t.transfer;
    const isIncome = (t) => t && t.type === 'in' && !t.transfer;

    function monthSummary(txs, ym) {
        const [y, m] = ym.split('-').map(Number);
        const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const daily = new Array(days).fill(0);
        let inc = 0, out = 0, count = 0;
        const byCat = new Map(), byMerchant = new Map();
        (txs || []).forEach(t => {
            if (!t || !t.date || !t.date.startsWith(ym)) return;
            const a = r2(t.amount);
            if (isIncome(t)) { inc += a; return; }
            if (!isSpend(t)) return;
            out += a; count++;
            const d = parseInt(t.date.slice(8, 10), 10);
            if (d >= 1 && d <= days) daily[d - 1] += a;
            const c = t.category || 'Generale';
            const cs = byCat.get(c) || { cat: c, out: 0, count: 0 };
            cs.out += a; cs.count++; byCat.set(c, cs);
            const k = merchantKey(t.desc);
            const ms = byMerchant.get(k) || { name: t.desc, out: 0, count: 0, category: c };
            ms.out += a; ms.count++; byMerchant.set(k, ms);
        });
        let run = 0;
        const cumulative = daily.map(v => (run = r2(run + v)));
        const round = (o) => Object.assign(o, { out: r2(o.out) });
        return {
            month: ym, days, in: r2(inc), out: r2(out), net: r2(inc - out), count,
            daily: daily.map(r2), cumulative,
            byCat: [...byCat.values()].map(round).sort((a, b) => b.out - a.out),
            byMerchant: [...byMerchant.values()].map(round).sort((a, b) => b.out - a.out)
        };
    }

    // Typical month: average spending of the `n` full months before `ym` that have movements
    function averageMonths(txs, ym, n) {
        const [y, m] = ym.split('-').map(Number);
        const sums = [];
        const byCat = new Map();
        for (let i = 1; i <= n; i++) {
            const d = new Date(Date.UTC(y, m - 1 - i, 1));
            const key = d.toISOString().slice(0, 7);
            const s = monthSummary(txs, key);
            if (s.count === 0 && s.in === 0) continue;
            sums.push(s);
            s.byCat.forEach(c => byCat.set(c.cat, (byCat.get(c.cat) || 0) + c.out));
        }
        const k = sums.length || 1;
        return {
            months: sums.length,
            out: r2(sums.reduce((a, s) => a + s.out, 0) / k),
            in: r2(sums.reduce((a, s) => a + s.in, 0) / k),
            byCat: Object.fromEntries([...byCat.entries()].map(([c, v]) => [c, r2(v / k)]))
        };
    }

    // Subscriptions and bills spotted in the history: same merchant, about the same amount, every month (or year)
    function detectRecurring(txs, today, ignored) {
        const skip = new Set(ignored || []);
        const from = addDays(today, -400);
        const groups = new Map();
        (txs || []).forEach(t => {
            if (!isSpend(t) || t.pending || !t.date || t.date < from) return;
            const k = merchantKey(t.desc);
            if (!k || skip.has(k)) return;
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k).push(t);
        });
        const found = [];
        groups.forEach((list, key) => {
            if (list.length < 2) return;
            list.sort((a, b) => a.date.localeCompare(b.date));
            // one charge per period: drop same-month duplicates (keep the last)
            const gaps = [];
            for (let i = 1; i < list.length; i++) gaps.push(daysBetween(list[i - 1].date, list[i].date));
            const sorted = gaps.slice().sort((a, b) => a - b);
            const median = sorted[Math.floor(sorted.length / 2)];
            let cadence = null;
            if (median >= 26 && median <= 35) cadence = 'monthly';
            else if (median >= 6 && median <= 8 && list.length >= 4) cadence = 'weekly';
            else if (median >= 350 && median <= 380) cadence = 'yearly';
            if (!cadence) return;
            const regular = gaps.filter(g => Math.abs(g - median) <= (cadence === 'weekly' ? 2 : cadence === 'monthly' ? 6 : 20)).length;
            if (regular < Math.max(1, Math.ceil(gaps.length * 0.6))) return;
            // a real subscription charges (almost) the same amount; bills (energy, phone) can move a bit more.
            // Two charges are enough for a subscription; anything else needs three.
            const subLike = /abbonament|subscription|casa|home|bollett|bills/i.test(list[list.length - 1].category || '')
                || /netflix|spotify|disney|prime|apple|google|youtube|dazn|icloud|vodafone|iliad|tim|wind|fastweb|ho mobile|kena|palestra|gym|affitto/.test(key);
            if (!subLike && list.length < 3) return;
            if (/prelievo|giroconto/.test(key)) return;
            const amounts = list.map(t => r2(t.amount)).sort((a, b) => a - b);
            const typical = amounts[Math.floor(amounts.length / 2)];
            const tol = subLike ? 0.25 : 0.06;
            const steady = list.filter(t => Math.abs(r2(t.amount) - typical) <= Math.max(0.5, typical * tol)).length;
            if (steady < Math.ceil(list.length * 0.7)) return;
            const last = list[list.length - 1];
            const period = cadence === 'monthly' ? 30 : cadence === 'weekly' ? 7 : 365;
            if (daysBetween(last.date, today) > period * 1.6 + 5) return;          // stopped
            let next;
            if (cadence === 'monthly') {
                const day = parseInt(last.date.slice(8, 10), 10);
                const d = new Date(parseDay(last.date));
                const nm = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
                const dim = new Date(Date.UTC(nm.getUTCFullYear(), nm.getUTCMonth() + 1, 0)).getUTCDate();
                next = dayStr(Date.UTC(nm.getUTCFullYear(), nm.getUTCMonth(), Math.min(day, dim)));
            } else next = addDays(last.date, period);
            const monthly = cadence === 'monthly' ? typical : cadence === 'weekly' ? r2(typical * 52 / 12) : r2(typical / 12);
            found.push({ key, name: last.desc, amount: r2(last.amount), typical, cadence, next, last: last.date, count: list.length, category: last.category, monthly });
        });
        return found.sort((a, b) => a.next.localeCompare(b.next));
    }

    // Balance at the end of every day from `from` to `to`, walking back from today's balance
    function balanceSeries(txs, endBalance, from, to) {
        const booked = (txs || []).filter(t => t && !t.pending && t.date && t.date > from && t.date <= to);
        const delta = new Map();
        booked.forEach(t => delta.set(t.date, r2((delta.get(t.date) || 0) + (t.type === 'in' ? 1 : -1) * r2(t.amount))));
        const out = [];
        let bal = r2(endBalance);
        for (let d = to; d >= from; d = addDays(d, -1)) {
            out.push({ date: d, balance: bal });
            bal = r2(bal - (delta.get(d) || 0));
        }
        return out.reverse();
    }

    // How much a card payment rounds up to (round-ups for a piggy bank)
    function roundUp(amount, step) {
        const s = Number(step) || 1;
        const a = r2(amount);
        const up = Math.ceil(a / s - 1e-9) * s;
        return r2(up - a);
    }

    const api = {
        cleanDesc, merchantKey, categorize, resolveCategory, mapBankTx, assignIds, mergeBank, recategorize,
        monthSummary, averageMonths, detectRecurring, balanceSeries, roundUp, isSpend, isIncome, hash,
        addDays, daysBetween, langOf, CATS, INCOME
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.MoneyEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
