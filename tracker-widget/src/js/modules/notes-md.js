// --- js/modules/notes-md.js ---
// A NOTE, WRITTEN OUT: Markdown → page. What it knows: headings, lists and checkboxes, quotes and
// callouts (> [!note]), code, tables, **bold** *italic* ==marked==, links, $formulas$, and what makes
// the notes a web: [[note]], [[note|shown]], ![[note]] (put inside), #tag, @2026-12-14.
//
// Everything is escaped before anything is made of it: a note, whoever wrote it, can never run code here.
//
// CortexNoteMd.html(text, { resolve, embed })   resolve(title) → is there such a note? embed(title) → its html
// CortexNoteMd.formulas(el)                     draws the formulas of a page (KaTeX, loaded the first time)

(function (root) {
    'use strict';

    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const N = () => root.CortexNotes;

    // ---------------------------------------------------------------- inside a line

    function inline(src, o) {
        const kept = [], keep = (html) => `\u0001${kept.push(html) - 1}\u0002`;
        let t = String(src).replace(/[\u0001\u0002]/g, '');
        t = t.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m, q, code) => keep(`<code>${esc(code.trim())}</code>`));
        t = t.replace(/\\([\\`*_{}[\]()#+\-.!$~=|@])/g, (m, c) => keep(esc(c)));
        t = t.replace(/\$\$([^$]+)\$\$/g, (m, tex) => keep(`<span class="md-tex" data-tex="${esc(tex.trim())}" data-block>${esc(m)}</span>`));
        // $5 and $10 are money: a formula has no space just inside its dollars and no digit after them
        t = t.replace(/\$(?![\s$])([^$\n]*?[^\s\\$])\$(?!\d)/g, (m, tex) => keep(`<span class="md-tex" data-tex="${esc(tex)}">${esc(m)}</span>`));
        t = t.replace(N().LINK, (m, bang, inner) => {
            const title = N().targetOf(inner), shown = N().shownOf(inner), known = o.resolve ? o.resolve(title) : true;
            if (bang && o.embed) { const html = o.embed(title); if (html) return keep(html); }
            return keep(`<a class="md-link ${known ? '' : 'is-new'}" data-note="${esc(title)}" tabindex="0" role="link" ${known ? '' : 'title="Not written yet"'}>${esc(o.name ? o.name(title, shown) : shown)}</a>`);
        });
        t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (m, label, url) => keep(`<a class="md-url" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`));
        t = t.replace(/\bhttps?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g, (url) => keep(`<a class="md-url" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`));
        t = t.replace(N().TAG, (m, before, tag) => (/^\d+$/.test(tag) ? m : `${before}${keep(`<a class="md-tag" data-tag="${esc(tag.toLowerCase())}" tabindex="0" role="link">#${esc(tag)}</a>`)}`));
        t = t.replace(/(^|[\s(])@(\d{4}-\d{2}-\d{2}|oggi|today|domani|tomorrow|ieri|yesterday)\b/gi, (m, before, day) => `${before}${keep(`<a class="md-day" data-day="${esc(day)}" tabindex="0" role="link">@${esc(day)}</a>`)}`);
        t = esc(t)
            .replace(/\*\*\*([^\s*](?:[\s\S]*?[^\s*])?)\*\*\*/g, '<strong><em>$1</em></strong>')
            .replace(/\*\*([^\s*](?:[\s\S]*?[^\s])?)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^\p{L}\p{N}_])__([^\s_](?:[\s\S]*?[^\s_])?)__(?![\p{L}\p{N}_])/gu, '$1<strong>$2</strong>')
            .replace(/\*([^\s*](?:[^*\n]*?[^\s*])?)\*/g, '<em>$1</em>')
            .replace(/(^|[^\p{L}\p{N}_])_([^\s_](?:[^_\n]*?[^\s_])?)_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>')
            .replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
            .replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
        for (let i = 0; i < 3 && t.includes('\u0001'); i++) t = t.replace(/\u0001(\d+)\u0002/g, (m, k) => kept[k]);
        return t;
    }

    // ---------------------------------------------------------------- line by line

    const ITEM = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
    const CHECK = /^\[([ xX])\]\s+(.*)$/;
    const FENCE = /^\s*(```+|~~~+)\s*([\w+-]*)\s*$/;
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const CALL = { note: 'Note', info: 'Note', tip: 'Tip', important: 'Important', warning: 'Careful', danger: 'Careful', question: 'Question', example: 'Example', quote: 'Quote', todo: 'To do', definition: 'Definition', theorem: 'Theorem', proof: 'Proof' };

    function blocks(lines, o, first = 0) {
        const out = [];
        let i = 0, text = [];
        const flush = () => { if (text.length) out.push(`<p>${text.map(l => inline(l, o)).join('<br>')}</p>`); text = []; };
        while (i < lines.length) {
            const line = lines[i], fence = FENCE.exec(line);
            let m;
            if (fence) {
                flush();
                const body = [];
                for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1].slice(0, 3)); i++) body.push(lines[i]);
                i++;
                out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
            } else if (/^\s*\$\$\s*$/.test(line)) {
                flush();
                const body = [];
                for (i++; i < lines.length && !/\$\$\s*$/.test(lines[i]); i++) body.push(lines[i]);
                if (i < lines.length) body.push(lines[i].replace(/\$\$\s*$/, ''));
                i++;
                out.push(`<span class="md-tex" data-tex="${esc(body.join('\n').trim())}" data-block>${esc(body.join('\n'))}</span>`);
            } else if (!line.trim()) { flush(); i++; }
            else if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line))) {
                flush();
                out.push(`<h${Math.min(6, m[1].length + 1)} data-line="${first + i}">${inline(m[2], o)}</h${Math.min(6, m[1].length + 1)}>`);
                i++;
            } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); i++; }
            else if (/^\s*>/.test(line)) {
                flush();
                const from = i, body = [];
                for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ''));
                const c = /^\[!(\w+)\][+-]?\s*(.*)$/.exec(body[0] || '');
                if (c) out.push(`<div class="md-call is-${esc(c[1].toLowerCase())}"><b>${inline(c[2] || CALL[c[1].toLowerCase()] || c[1], o)}</b>${blocks(body.slice(1), o, first + from + 1)}</div>`);
                else out.push(`<blockquote>${blocks(body, o, first + from)}</blockquote>`);
            } else if (ITEM.test(line)) {
                flush();
                const from = i, body = [];
                for (; i < lines.length; i++) {
                    if (ITEM.test(lines[i]) || (lines[i].trim() && /^\s{2,}/.test(lines[i]))) body.push(lines[i]);
                    else if (!lines[i].trim() && lines[i + 1] && (ITEM.test(lines[i + 1]) || /^\s{2,}\S/.test(lines[i + 1]))) body.push('');
                    else break;
                }
                out.push(list(body, o, first + from));
            } else if (line.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] || '') && cells(lines[i + 1]).length === cells(line).length) {
                flush();
                const head = cells(line), side = cells(lines[i + 1]).map(c => (/^:.*:$/.test(c) ? 'center' : /:$/.test(c) ? 'right' : ''));
                const td = (tag, c, k) => `<${tag}${side[k] ? ` style="text-align:${side[k]}"` : ''}>${inline(c || '', o)}</${tag}>`;
                const rows = [];
                for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]));
                out.push(`<div class="md-table"><table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((h, k) => td('td', r[k], k)).join('')}</tr>`).join('')}</tbody></table></div>`);
            } else { text.push(line); i++; }
        }
        flush();
        return out.join('');
    }

    // A list and the lists inside it, by how far they are from the edge
    function list(lines, o, first) {
        const items = [];
        lines.forEach((l, k) => {
            const m = ITEM.exec(l);
            if (m) items.push({ deep: m[1].replace(/\t/g, '    ').length, num: /\d/.test(m[2]), text: m[3], line: first + k, more: [] });
            else if (items.length && l.trim()) items[items.length - 1].more.push(l.trim());
        });
        const level = (at, deep) => {
            const num = items[at].num, start = parseInt(ITEM.exec(lines[items[at].line - first])[2], 10);
            let html = '';
            while (at < items.length && items[at].deep >= deep) {
                const it = items[at], c = CHECK.exec(it.text);
                let body = `${inline(c ? c[2] : it.text, o)}${it.more.map(l => `<br>${inline(l, o)}`).join('')}`, inner = '';
                at++;
                if (at < items.length && items[at].deep > it.deep) [inner, at] = level(at, items[at].deep);
                if (c) body = `<span class="check-box ${c[1] === ' ' ? '' : 'checked'}" data-check="${it.line}" role="checkbox" tabindex="0" aria-checked="${c[1] !== ' '}"></span><span class="md-did">${body}</span>`;
                html += `<li class="${c ? `is-check ${c[1] === ' ' ? '' : 'is-done'}` : ''}">${body}${inner}</li>`;
            }
            return [num ? `<ol${start > 1 ? ` start="${start}"` : ''}>${html}</ol>` : `<ul>${html}</ul>`, at];
        };
        let html = '', at = 0;
        while (at < items.length) { const [h, next] = level(at, items[at].deep); html += h; at = next; }
        return html;
    }

    const html = (text, o = {}) => blocks(String(text || '').replace(/\r\n?/g, '\n').split('\n'), o);
    const headings = (text) => {
        let code = false;
        return String(text || '').split('\n').map((l, line) => {
            if (FENCE.test(l)) code = !code;
            const m = !code && /^(#{1,6})\s+(.*?)\s*#*$/.exec(l);
            return m ? { deep: m[1].length, text: N().plain(m[2]), line } : null;
        }).filter(Boolean);
    };
    // Ticks or unticks the checkbox of that line
    function toggle(text, line) {
        const lines = String(text || '').split('\n');
        if (lines[line] === undefined) return text;
        lines[line] = lines[line].replace(/^(\s*(?:[-*+•]|\d+[.)])\s+)\[([ xX])\]/, (m, a, x) => `${a}[${x === ' ' ? 'x' : ' '}]`);
        return lines.join('\n');
    }

    // ---------------------------------------------------------------- formulas

    const FROM = 'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/';
    let katexing = null;
    function loadKatex() {
        if (root.katex) return Promise.resolve();
        if (!katexing) {
            katexing = new Promise((ok, no) => {
                const css = document.createElement('link'), js = document.createElement('script');
                css.rel = 'stylesheet'; css.href = `${FROM}katex.min.css`;
                js.src = `${FROM}katex.min.js`; js.onload = ok; js.onerror = no;
                document.head.append(css, js);
            }).catch(() => { katexing = null; throw new Error('offline'); });
        }
        return katexing;
    }
    // Offline and never loaded: the formula stays as it is written
    function formulas(el) {
        const all = [...el.querySelectorAll('.md-tex:not(.is-drawn)')];
        if (!all.length) return;
        loadKatex().then(() => all.forEach(s => {
            try { root.katex.render(s.dataset.tex, s, { displayMode: 'block' in s.dataset, throwOnError: false }); s.classList.add('is-drawn'); } catch (e) { /* stays as text */ }
        })).catch(() => {});
    }

    root.CortexNoteMd = { html, inline: (t, o = {}) => inline(t, o), headings, toggle, formulas };
})(typeof window !== 'undefined' ? window : globalThis);
