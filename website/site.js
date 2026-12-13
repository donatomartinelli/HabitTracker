// The public page of Cortex, Italian (/cortex/) and English (/cortex/en/).
// The bar at the top runs the app's own parser (nl-parser.js, copied here by build.py).
(() => {
    'use strict';
    const $ = (s) => document.querySelector(s);
    const it = document.documentElement.lang === 'it';
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ------------------------------------------------------------------ the line
    const WORDS = it ? {
        examples: ['dentista domani alle 15', '12€ pranzo', 'palestra sabato alle 11', 'peso 72,4'],
        kind: { event: 'Evento', todo: 'Da fare', expense: 'Spesa', income: 'Entrata', weight: 'Peso', note: 'Nota', repeat: 'Ogni settimana' },
        where: { event: 'nel calendario', todo: 'nella lista', expense: 'tra le spese', income: 'tra le entrate', weight: 'nella dieta', note: 'nelle note', repeat: 'nel piano' },
        empty: 'Prova con una frase tua', search: 'La cerca tra note, cose da fare e spese', other: 'Comando'
    } : {
        examples: ['dentist tomorrow at 15', 'spent 12 on lunch', 'gym saturday at 11', 'weight 72.4'],
        kind: { event: 'Event', todo: 'To do', expense: 'Spent', income: 'Earned', weight: 'Weight', note: 'Note', repeat: 'Every week' },
        where: { event: 'in the calendar', todo: 'in the list', expense: 'in the spending', income: 'in the income', weight: 'in the diet', note: 'in the notes', repeat: 'in the plan' },
        empty: 'Try a line of your own', search: 'It looks for it in notes, to-dos and spending', other: 'Command'
    };
    const line = $('#line'), [what, where] = $('#answer').children, landed = $('#landed');
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    function read(text) {
        if (!text.trim()) return null;
        let r;
        try { r = window.CortexNL.interpret(text, { today, noteCategories: ['Ideas'] })[0]; } catch (e) { /* not a sentence */ }
        if (!r) return { what: WORDS.search, where: '' };
        const day = r.date ? new Date(r.date + 'T12:00').toLocaleDateString(it ? 'it-IT' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
        const time = r.start != null && Number.isFinite(r.start) ? `${hm(r.start)}–${hm(r.end)}` : '';
        const rest = r.title || String(r.label || '').split(' · ').slice(1).reverse().join(', ');
        return { what: [WORDS.kind[r.kind] || WORDS.other, day, time, rest].filter(Boolean).join(', '), where: WORDS.where[r.kind] || '', kind: r.kind };
    }
    function show() {
        const r = read(line.value);
        what.textContent = r ? r.what : WORDS.empty;
        where.textContent = r ? r.where : '';
        return r;
    }

    // it types by itself until you touch it
    let timer = 0, at = 0, n = 0;
    const stop = () => { clearTimeout(timer); timer = -1; };
    function type() {
        const s = WORDS.examples[at];
        line.value = s.slice(0, ++n);
        if (n < s.length) { timer = setTimeout(type, 46); return; }
        show();
        timer = setTimeout(() => { at = (at + 1) % WORDS.examples.length; n = 0; type(); }, 2800);
    }
    WORDS.examples.forEach(text => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.addEventListener('click', () => { stop(); line.value = text; show(); });
        $('#examples').append(b);
    });
    line.addEventListener('focus', () => { if (timer !== -1) { stop(); line.value = WORDS.examples[at]; show(); line.select(); } });
    line.addEventListener('input', () => { stop(); show(); });
    $('#bar').addEventListener('submit', (e) => {
        e.preventDefault();
        stop();
        const r = show();
        if (!r || !r.where) { line.focus(); return; }
        const li = document.createElement('li');
        [r.what, r.where].forEach(t => { const s = document.createElement('span'); s.textContent = t; li.append(s); });
        landed.prepend(li);
        while (landed.children.length > 3) landed.lastChild.remove();
        landed.hidden = false;
        line.value = '';
        show();
        line.focus();
    });
    line.value = WORDS.examples[0];
    show();
    if (!still) timer = setTimeout(() => { at = 1; n = 0; type(); }, 3200);

    // ------------------------------------------------------------------ the looks
    const picks = [...document.querySelectorAll('[data-look]')];
    picks.forEach(b => b.addEventListener('click', () => {
        picks.forEach(x => {
            const on = x === b;
            x.setAttribute('aria-pressed', String(on));
            document.getElementById(x.dataset.look).hidden = !on;
        });
    }));

    // ------------------------------------------------------------------ the film
    const play = $('#film-play'), film = $('#film');
    if (play) play.addEventListener('click', () => { play.hidden = true; film.hidden = false; film.play().catch(() => {}); film.focus(); });

    // ------------------------------------------------------------------ the field behind: Van der Pol, as in the app
    const c = $('.field'), g = c.getContext('2d');
    let dots = [], W = 0, H = 0, raf = 0;
    const place = (p) => { p.x = Math.random() * W; p.y = Math.random() * H; p.life = 80 + Math.random() * 200; return p; };
    function step() {
        g.fillStyle = 'rgba(0,0,0,.045)';
        g.fillRect(0, 0, W, H);
        g.lineWidth = 1;
        for (const p of dots) {
            const u = (p.x / W - 0.8) * 3.2, v = (p.y / H - 0.5) * 3;
            const a = -v, b = u - u * u * u * 0.28 + 0.15 * v, k = Math.hypot(a, b) + 0.25;
            const x = p.x + a / k * 1.2, y = p.y + b / k * 1.2;
            g.strokeStyle = `rgba(242,242,240,${Math.max(0.02, Math.min(0.5, (p.x / W - 0.4) * 0.9))})`;
            g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(x, y); g.stroke();
            p.x = x; p.y = y;
            if (--p.life < 0 || x < 0 || x > W || y < 0 || y > H) place(p);
        }
    }
    const loop = () => { step(); raf = requestAnimationFrame(loop); };
    new ResizeObserver(() => {
        const r = c.getBoundingClientRect();
        if (Math.round(r.width) === W && Math.abs(r.height - H) < 120) return;   // the address bar of the phone comes and goes
        W = c.width = Math.round(r.width); H = c.height = Math.round(r.height);
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        dots = Array.from({ length: Math.min(1100, Math.round(W * 0.8)) }, () => place({}));
        if (still) for (let i = 0; i < 160; i++) step();
    }).observe(c);
    if (!still) new IntersectionObserver(([e]) => { cancelAnimationFrame(raf); if (e.isIntersecting) loop(); }).observe(c);
})();
