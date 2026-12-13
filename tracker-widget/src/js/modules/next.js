// --- js/modules/next.js ---
// WHAT TO DO NOW: the sentence at the top of Today, and what fits in the gaps of the day.
//
// Only arithmetic on the day, no screen here (js/modules/today.js draws it, tests/next.test.js checks it):
//   blocks = what has a time today      [{ start, end, title, color, kind, windowId }]   minutes from midnight
//   todo   = what is left without a time [{ id, title, left, color, examDays, exam }]     left = minutes to do
// → look(): where you are in the day (free before something, busy until, nothing else, over)
// → gaps(): the empty stretches from now to the end of the day
// → fits(): what to propose for a stretch, best first, with how long
//
// The order of the proposals: the subject whose exam is closest, then what has more time left.

(function () {
    'use strict';

    const SHORTEST = 15;               // under this a stretch is not worth a proposal
    const LENGTHS = [90, 60, 45, 30, 25, 15];
    const pad = (n) => String(n).padStart(2, '0');
    const hhmm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

    // 70 → "70 minutes" · 120 → "2 hours" · 150 → "2 h 30" · 1 → "1 minute"
    function words(min) {
        const m = Math.max(0, Math.round(min));
        if (m < 100) return `${m} minute${m === 1 ? '' : 's'}`;
        const h = Math.floor(m / 60), r = m % 60;
        return r ? `${h} h ${pad(r)}` : `${h} hours`;
    }
    // the same, short: "70 min", "2 h 30"
    const short = (min) => (min < 100 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${pad(min % 60)}` : ''}`);

    function gaps(blocks, from, to, least = 30) {
        const out = [];
        let at = from;
        [...blocks].filter(b => b.end > from && b.start < to).sort((a, b) => a.start - b.start).forEach(b => {
            if (b.start - at >= least) out.push({ start: at, end: b.start, before: b });
            at = Math.max(at, b.end);
        });
        if (to - at >= least) out.push({ start: at, end: to, before: null });
        return out;
    }

    // How long a session of it would be in `room` minutes (0 = it does not fit)
    function lengthIn(room, left) {
        const most = Math.min(room, left > 0 ? left : 0);
        if (left > 0 && left < SHORTEST && left <= room) return left;      // the last few minutes of something
        return LENGTHS.find(l => l <= most) || 0;
    }

    function fits(room, todo, most = 3) {
        return (todo || [])
            .map(t => Object.assign({}, t, { minutes: lengthIn(room, t.left) }))
            .filter(t => t.minutes > 0)
            .sort((a, b) => {
                const ea = Number.isFinite(a.examDays) ? a.examDays : 1e6, eb = Number.isFinite(b.examDays) ? b.examDays : 1e6;
                return ea - eb || b.left - a.left;
            })
            .slice(0, most);
    }

    // "Linear Algebra · theory" is just "Linear Algebra" when that is the exam it is for
    const nameOf = (t) => (t.exam && t.title.toLowerCase().startsWith(t.exam.toLowerCase()) ? t.exam : t.title);
    const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

    function look({ blocks = [], now = 0, dayEnd = 1440, todo = [] }) {
        const today = [...blocks].sort((a, b) => a.start - b.start);
        const current = today.filter(b => b.start <= now && b.end > now).sort((a, b) => a.end - b.end)[0] || null;
        const next = today.find(b => b.start > now) || null;

        if (current) {
            // what comes after it: another thing straight away, some free time, or nothing
            const after = today.find(b => b.start >= current.end) || null;
            const free = after ? after.start - current.end : dayEnd - current.end;
            return {
                kind: 'busy', current, next: after, left: current.end - now, options: [],
                title: `${current.title}, until ${hhmm(current.end)}`,
                line: !after ? 'Then nothing else at a set time.'
                    : free < SHORTEST ? `Then ${after.title} at ${hhmm(after.start)}.`
                        : `Then ${words(free)} free before ${after.title}.`
            };
        }

        const end = next ? next.start : dayEnd;
        const room = end - now;
        if (next && room < SHORTEST) {
            return { kind: 'soon', current: null, next, left: room, options: [], title: `${next.title} in ${words(room)}`, line: `It starts at ${hhmm(next.start)}.` };
        }
        const options = room >= SHORTEST ? fits(room, todo, 4) : [];
        const best = options[0];
        let line = '';
        if (best) {
            line = `${nameOf(best)} fits.`;
            if (best.exam && Number.isFinite(best.examDays)) line += ` The exam is ${inDays(best.examDays)}.`;
        } else if (!todo.length) line = next ? 'Nothing left to do before that.' : 'Nothing left to do today.';
        if (next) return { kind: 'free', current: null, next, left: room, options, title: `${words(room)} free before ${next.title}`, line };
        if (room < SHORTEST) return { kind: 'over', current: null, next: null, left: 0, options: [], title: 'The day is over', line: todo.length ? `${todo.length} thing${todo.length === 1 ? '' : 's'} left for another day.` : 'Everything you planned is done.' };
        return {
            kind: 'open', current: null, next: null, left: room, options,
            title: todo.length ? 'Nothing else at a set time today' : 'The rest of the day is yours', line
        };
    }

    window.CortexNext = { look, gaps, fits, words, short, hhmm, nameOf, SHORTEST };
})();
