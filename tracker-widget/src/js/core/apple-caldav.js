// --- js/core/apple-caldav.js ---
// CalDAV for iCloud, without the app around it (so node can test it: tests/apple-caldav.test.js).
//
//   discover()                → the address of your iCloud calendars (calendar-home-set)
//   listCalendars(home)       → [{ href, name, color, ctag, events }]
//   makeCalendar(home, name)  → creates a calendar (MKCALENDAR)
//   listEtags(cal, from, to)  → [{ href, etag }] of the events in that time range
//   multiget(cal, hrefs)      → [{ href, etag, ics }]
//   query(cal, from, to)      → [{ href, etag, ics }] (the events themselves)
//   put(href, ics, etag)      → { ok, etag, status } (etag null = must be new)
//   remove(href)
// buildEventIcs(item) writes one Cortex item as an .ics with its alert; readEventIcs() reads one back.
// Requests go through the fetch you give (the desktop app's, which has no browser CORS limits).

(function (root) {
    'use strict';

    const ROOT = 'https://caldav.icloud.com/';
    const NS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:ic="http://apple.com/ns/ical/"';

    // ------------------------------------------------------------------ XML (only what CalDAV answers need)
    function decodeXml(s) {
        s = String(s || '');
        const cdata = s.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
        if (cdata) return cdata[1];
        return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
            .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
            .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }
    const escXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    // Tags without their namespace prefix: <d:href>, <D:href>, <href xmlns="DAV:"> all become <href>
    function stripPrefixes(xml) {
        return String(xml || '').replace(/<(\/?)[A-Za-z_][\w.-]*:([A-Za-z_][\w.-]*)/g, '<$1$2');
    }
    function children(xml) {
        const out = {};
        const re = /<([A-Za-z_][\w.-]*)\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1\s*>)/g;
        let m;
        while ((m = re.exec(xml))) out[m[1]] = m[2] === undefined ? '' : m[2];
        return out;
    }
    // <multistatus> → [{ href, status, props: { name: rawXml } }], only the props answered with 200
    function parseMultistatus(text) {
        const xml = stripPrefixes(text);
        const out = [];
        const respRe = /<response\b[^>]*>([\s\S]*?)<\/response\s*>/g;
        let r;
        while ((r = respRe.exec(xml))) {
            const body = r[1];
            const href = decodeXml(((body.match(/<href\b[^>]*>([\s\S]*?)<\/href\s*>/) || [])[1] || '').trim());
            const props = {};
            const psRe = /<propstat\b[^>]*>([\s\S]*?)<\/propstat\s*>/g;
            let ps;
            while ((ps = psRe.exec(body))) {
                const status = (ps[1].match(/<status\b[^>]*>([\s\S]*?)<\/status\s*>/) || [])[1] || '';
                if (!/\s2\d\d\s/.test(' ' + status + ' ')) continue;
                const prop = (ps[1].match(/<prop\b[^>]*>([\s\S]*?)<\/prop\s*>/) || [])[1] || '';
                Object.assign(props, children(prop));
            }
            const status = ((body.match(/<status\b[^>]*>([\s\S]*?)<\/status\s*>/) || [])[1] || '').trim();
            out.push({ href, status, props });
        }
        return out;
    }
    const innerHref = (raw) => decodeXml(((String(raw || '').match(/<href\b[^>]*>([\s\S]*?)<\/href\s*>/) || [])[1] || '').trim());
    const text = (raw) => decodeXml(String(raw || '')).trim();

    // ------------------------------------------------------------------ iCalendar
    const pad = (n) => String(n).padStart(2, '0');
    function icsEscape(s) {
        return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    }
    // 75 octets per line (counted in characters here, with a margin for accents and emoji)
    function fold(line) {
        const out = [];
        let rest = line;
        while (rest.length > 70) {
            let cut = 70;
            const code = rest.charCodeAt(cut - 1);
            if (code >= 0xd800 && code <= 0xdbff) cut--;      // never split an emoji in two
            out.push(rest.slice(0, cut));
            rest = ' ' + rest.slice(cut);
        }
        out.push(rest);
        return out.join('\r\n');
    }
    const utcStamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
    const ymd = (s) => String(s).replace(/-/g, '');
    function localDate(dateStr, hhmm) {
        const [y, mo, d] = String(dateStr).split('-').map(Number);
        const [h, mi] = String(hhmm || '00:00').split(':').map(Number);
        return new Date(y, mo - 1, d, h || 0, mi || 0, 0, 0);       // the device's time zone, summer time included
    }
    function nextDayStr(dateStr) {
        const d = localDate(dateStr, '12:00');
        d.setDate(d.getDate() + 1);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
    const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? +m[1] * 60 + +m[2] : null; };

    // item: { uid, key, date, start, end, title, notes, alarm (minutes before, null = none), url }
    function buildEventIcs(item, now = new Date()) {
        const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cortex//Apple Calendar//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT'];
        lines.push(`UID:${item.uid}`);
        lines.push(`DTSTAMP:${utcStamp(now)}`);
        if (item.start) {
            const s = localDate(item.date, item.start);
            let e;
            const sm = toMin(item.start), em = toMin(item.end);
            if (em === null || em <= sm) e = new Date(s.getTime() + (em === null ? 60 : (em === 0 ? 1440 - sm : 60)) * 60000);
            else e = localDate(item.date, item.end === '24:00' ? '23:59' : item.end);
            lines.push(`DTSTART:${utcStamp(s)}`);
            lines.push(`DTEND:${utcStamp(e)}`);
        } else {
            lines.push(`DTSTART;VALUE=DATE:${ymd(item.date)}`);
            lines.push(`DTEND;VALUE=DATE:${ymd(nextDayStr(item.date))}`);
        }
        lines.push(`SUMMARY:${icsEscape(item.title)}`);
        if (item.notes) lines.push(`DESCRIPTION:${icsEscape(item.notes)}`);
        if (item.url) lines.push(`URL:${icsEscape(item.url)}`);
        if (item.key) lines.push(`X-CORTEX-KEY:${icsEscape(item.key)}`);
        lines.push('TRANSP:OPAQUE');
        if (item.alarm !== null && item.alarm !== undefined && item.alarm !== '' && !isNaN(item.alarm)) {
            const mins = Math.max(0, Math.round(Number(item.alarm)));
            lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(item.title)}`,
                mins ? `TRIGGER:-PT${mins}M` : 'TRIGGER:PT0S', `X-WR-ALARMUID:${item.uid}-alarm`, 'END:VALARM');
        }
        lines.push('END:VEVENT', 'END:VCALENDAR');
        return lines.map(fold).join('\r\n') + '\r\n';
    }

    function unescapeIcs(s) { return String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }
    // The first VEVENT of an .ics: { uid, key, title, date, start, end, allDay, notes }
    function readEventIcs(ics) {
        const lines = String(ics || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
        const ev = {};
        let inEvent = false, depth = 0;
        for (const line of lines) {
            if (line === 'BEGIN:VEVENT') { if (ev.uid !== undefined) break; inEvent = true; continue; }
            if (line === 'END:VEVENT') { if (inEvent) break; continue; }
            if (!inEvent) continue;
            if (/^BEGIN:/.test(line)) { depth++; continue; }
            if (/^END:/.test(line)) { depth--; continue; }
            if (depth > 0) continue;                              // inside VALARM
            const i = line.indexOf(':');
            if (i < 0) continue;
            const head = line.slice(0, i), value = line.slice(i + 1);
            const name = head.split(';')[0].toUpperCase();
            const params = head.includes(';') ? head.slice(head.indexOf(';') + 1) : '';
            if (name === 'UID') ev.uid = value.trim();
            else if (name === 'SUMMARY') ev.title = unescapeIcs(value).trim();
            else if (name === 'DESCRIPTION') ev.notes = unescapeIcs(value);
            else if (name === 'X-CORTEX-KEY') ev.key = unescapeIcs(value).trim();
            else if (name === 'DTSTART') ev._start = { value: value.trim(), params };
            else if (name === 'DTEND') ev._end = { value: value.trim(), params };
            else if (name === 'DURATION') ev._dur = value.trim();
            else if (name === 'STATUS') ev.status = value.trim().toUpperCase();
        }
        const toLocal = (v) => {
            if (!v) return null;
            const val = v.value;
            let m = val.match(/^(\d{4})(\d{2})(\d{2})$/);
            if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: null };
            m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
            if (!m) return null;
            let d;
            if (m[7]) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
            else {
                const tz = (v.params.match(/TZID=("?)([^;:"]+)\1/i) || [])[2];
                d = tz && typeof root.__cortexZoned === 'function'
                    ? root.__cortexZoned(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0), tz)
                    : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
            }
            return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, ms: d.getTime() };
        };
        const s = toLocal(ev._start);
        const e = toLocal(ev._end);
        if (s) {
            ev.date = s.date;
            ev.allDay = !s.time;
            ev.start = s.time;
            if (s.time && e && e.time) ev.end = e.date === s.date ? e.time : '23:59';
            else if (s.time && ev._dur) {
                const dm = ev._dur.match(/PT?(?:(\d+)H)?(?:(\d+)M)?/);
                const mins = dm ? (+dm[1] || 0) * 60 + (+dm[2] || 0) : 60;
                const end = new Date(s.ms + mins * 60000);
                ev.end = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
            } else ev.end = null;
        }
        delete ev._start; delete ev._end; delete ev._dur;
        return ev;
    }

    // ------------------------------------------------------------------ requests
    function basic(user, pass) {
        const raw = `${user}:${pass}`;
        const bytes = new TextEncoder().encode(raw);
        let bin = '';
        bytes.forEach(b => { bin += String.fromCharCode(b); });
        return 'Basic ' + (typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64'));
    }
    const isIcloud = (u) => { try { return /(^|\.)icloud\.com$/i.test(new URL(u).hostname); } catch (e) { return false; } };

    function DavError(message, kind, status) {
        const e = new Error(message);
        e.kind = kind;
        e.status = status;
        return e;
    }

    function makeClient(opts) {
        const fetchFn = opts.fetch;
        const auth = basic(opts.user, opts.password);
        const rootUrl = opts.root || ROOT;
        const sameHost = opts.allowHost || isIcloud;

        async function req(method, url, o = {}) {
            let u = url;
            for (let hop = 0; hop < 5; hop++) {
                const headers = Object.assign({ Authorization: auth }, o.headers || {});
                if (o.depth !== undefined) headers.Depth = String(o.depth);
                if (o.body && !headers['Content-Type']) headers['Content-Type'] = 'application/xml; charset=utf-8';
                let res;
                try {
                    res = await fetchFn(u, { method, headers, body: o.body, maxRedirections: 0, redirect: 'manual' });
                } catch (e) {
                    throw DavError(String(e && e.message || e), 'offline');
                }
                if ([301, 302, 303, 307, 308].includes(res.status)) {
                    const loc = res.headers.get('location');
                    if (!loc) break;
                    const next = new URL(loc, u).href;
                    if (!sameHost(next)) throw DavError('iCloud sent Cortex somewhere else: ' + next, 'other', res.status);
                    u = next;
                    continue;
                }
                const body = await res.text();
                if (res.status === 401) throw DavError('Apple did not accept the Apple ID or the app-specific password.', 'auth', 401);
                if (res.status === 403 && !o.okStatuses) throw DavError('iCloud refused (403).', 'forbidden', 403);
                if (res.status === 429 || res.status === 503) throw DavError('iCloud asks to slow down: Cortex tries again in a while.', 'limit', res.status);
                if (res.status >= 500) throw DavError(`iCloud answered ${res.status}.`, 'down', res.status);
                return { status: res.status, text: body, etag: res.headers.get('etag'), url: u };
            }
            throw DavError('Too many redirects from iCloud.', 'other');
        }

        async function discover() {
            let r = await req('PROPFIND', rootUrl, { depth: 0, body: `<?xml version="1.0" encoding="utf-8"?><d:propfind ${NS}><d:prop><d:current-user-principal/></d:prop></d:propfind>` });
            const ms = parseMultistatus(r.text);
            const pHref = ms.map(x => innerHref(x.props['current-user-principal'])).find(Boolean);
            if (!pHref) throw DavError('iCloud did not say where your calendars are (' + r.status + ').', 'other', r.status);
            const principal = new URL(pHref, r.url).href;
            r = await req('PROPFIND', principal, { depth: 0, body: `<?xml version="1.0" encoding="utf-8"?><d:propfind ${NS}><d:prop><c:calendar-home-set/></d:prop></d:propfind>` });
            const hHref = parseMultistatus(r.text).map(x => innerHref(x.props['calendar-home-set'])).find(Boolean);
            if (!hHref) throw DavError('iCloud did not give the calendar address (' + r.status + ').', 'other', r.status);
            let home = new URL(hHref, r.url).href;
            if (!home.endsWith('/')) home += '/';
            return home;
        }

        async function listCalendars(home) {
            const r = await req('PROPFIND', home, {
                depth: 1,
                body: `<?xml version="1.0" encoding="utf-8"?><d:propfind ${NS}><d:prop><d:displayname/><d:resourcetype/><cs:getctag/><ic:calendar-color/><c:supported-calendar-component-set/></d:prop></d:propfind>`
            });
            return parseMultistatus(r.text)
                .filter(x => /<calendar\b/.test(stripPrefixes(x.props.resourcetype || '')))
                .map(x => {
                    const comps = (stripPrefixes(x.props['supported-calendar-component-set'] || '').match(/name="([A-Z]+)"/g) || []).map(s => s.slice(6, -1));
                    const color = text(x.props['calendar-color']).slice(0, 7);
                    return {
                        href: new URL(x.href, home).href,
                        name: text(x.props.displayname) || 'Calendar',
                        color: /^#[0-9a-f]{6}$/i.test(color) ? color : '',
                        ctag: text(x.props.getctag),
                        events: comps.length === 0 || comps.includes('VEVENT')
                    };
                });
        }

        async function makeCalendar(home, name, color) {
            const slug = 'cortex-' + Math.random().toString(36).slice(2, 10) + '/';
            const href = new URL(slug, home).href;
            const r = await req('MKCALENDAR', href, {
                body: `<?xml version="1.0" encoding="utf-8"?><c:mkcalendar ${NS}><d:set><d:prop><d:displayname>${escXml(name)}</d:displayname>${color ? `<ic:calendar-color>${escXml(color)}</ic:calendar-color>` : ''}<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>`,
                okStatuses: true
            });
            if (r.status !== 201 && r.status !== 200) throw DavError(`iCloud did not create the calendar (${r.status}).`, 'mkcalendar', r.status);
            return href;
        }

        const range = (from, to) => from && to
            ? `<c:time-range start="${ymd(from)}T000000Z" end="${ymd(nextDayStr(to))}T000000Z"/>`
            : '';
        async function report(cal, props, from, to) {
            const r = await req('REPORT', cal, {
                depth: 1,
                body: `<?xml version="1.0" encoding="utf-8"?><c:calendar-query ${NS}><d:prop>${props}</d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">${range(from, to)}</c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`
            });
            if (r.status === 404) throw DavError('The calendar is not on iCloud anymore.', 'gone', 404);
            if (r.status !== 207) throw DavError(`iCloud answered ${r.status} to a calendar query.`, 'other', r.status);
            return parseMultistatus(r.text).filter(x => x.href && !x.href.endsWith('/'));
        }
        async function listEtags(cal, from, to) {
            return (await report(cal, '<d:getetag/>', from, to)).map(x => ({ href: new URL(x.href, cal).href, etag: text(x.props.getetag) }));
        }
        async function query(cal, from, to) {
            return (await report(cal, '<d:getetag/><c:calendar-data/>', from, to))
                .map(x => ({ href: new URL(x.href, cal).href, etag: text(x.props.getetag), ics: decodeXml(x.props['calendar-data'] || '') }))
                .filter(x => x.ics);
        }
        async function multiget(cal, hrefs) {
            if (!hrefs.length) return [];
            const paths = hrefs.map(h => `<d:href>${escXml(new URL(h).pathname)}</d:href>`).join('');
            const r = await req('REPORT', cal, {
                depth: 1,
                body: `<?xml version="1.0" encoding="utf-8"?><c:calendar-multiget ${NS}><d:prop><d:getetag/><c:calendar-data/></d:prop>${paths}</c:calendar-multiget>`
            });
            if (r.status !== 207) throw DavError(`iCloud answered ${r.status} to a multiget.`, 'other', r.status);
            return parseMultistatus(r.text)
                .map(x => ({ href: new URL(x.href, cal).href, etag: text(x.props.getetag), ics: decodeXml(x.props['calendar-data'] || '') }))
                .filter(x => x.ics);
        }
        async function getCtag(cal) {
            const r = await req('PROPFIND', cal, { depth: 0, body: `<?xml version="1.0" encoding="utf-8"?><d:propfind ${NS}><d:prop><cs:getctag/></d:prop></d:propfind>`, okStatuses: true });
            if (r.status === 404) throw DavError('The calendar is not on iCloud anymore.', 'gone', 404);
            return parseMultistatus(r.text).map(x => text(x.props.getctag)).find(Boolean) || '';
        }
        async function put(href, ics, etag) {
            const headers = { 'Content-Type': 'text/calendar; charset=utf-8' };
            if (etag) headers['If-Match'] = etag; else headers['If-None-Match'] = '*';
            const r = await req('PUT', href, { body: ics, headers, okStatuses: true });
            if (r.status === 412) return { ok: false, conflict: true, status: 412 };
            if (r.status === 404 && etag) return { ok: false, gone: true, status: 404 };
            if (r.status < 200 || r.status >= 300) throw DavError(`iCloud did not save an event (${r.status}).`, 'other', r.status);
            return { ok: true, etag: r.etag || null, status: r.status };
        }
        async function get(href) {
            const r = await req('GET', href, { okStatuses: true });
            if (r.status === 404 || r.status === 410) return null;
            if (r.status !== 200) throw DavError(`iCloud answered ${r.status}.`, 'other', r.status);
            return { href, etag: r.etag || '', ics: r.text };
        }
        async function remove(href) {
            const r = await req('DELETE', href, { okStatuses: true });
            return r.status === 204 || r.status === 200 || r.status === 404 || r.status === 410;
        }

        return { discover, listCalendars, makeCalendar, listEtags, query, multiget, getCtag, put, get, remove, req };
    }

    root.CortexCalDAV = { makeClient, parseMultistatus, buildEventIcs, readEventIcs, stripPrefixes, decodeXml, ROOT };
})(typeof window !== 'undefined' ? window : globalThis);
