// An in-memory CalDAV server that answers like iCloud: principal on caldav.icloud.com, calendars on a
// "pXX-caldav" partition with :443 in the href, default and prefixed XML namespaces, ETags.
export function fakeICloud({ user = 'me@icloud.com', password = 'abcd-efgh-ijkl-mnop', canMake = true, etagOnPut = true } = {}) {
    const HOST = 'https://p42-caldav.icloud.com';
    const HOME = '/1234/calendars/';
    const auth = 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
    let n = 0;
    const etag = () => `"e${++n}"`;
    const cals = new Map();      // path → { name, color, ctag, events: Map(path → { etag, ics }) }
    const log = [];
    const addCal = (path, name, color) => { cals.set(path, { name, color, ctag: 'c0', events: new Map() }); return HOST + path; };
    const touch = (c) => { c.ctag = 'c' + (++n); };
    const ms = (inner) => `<?xml version="1.0" encoding="UTF-8"?>\n<multistatus xmlns="DAV:">${inner}</multistatus>`;
    const ok = (href, props) => `<response><href>${href}</href><propstat><prop>${props}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const dtstart = (ics) => { const m = ics.match(/DTSTART[^:]*:(\d{8})/); return m ? m[1] : ''; };
    const reply = (status, body = '', headers = {}) => new Response(status === 204 ? null : body, { status, headers });

    async function fetch(url, init = {}) {
        const u = new URL(url);
        const method = init.method || 'GET';
        const h = init.headers || {};
        const body = init.body || '';
        log.push(`${method} ${u.pathname}`);
        if (h.Authorization !== auth) return reply(401, 'Unauthorized');
        if (!/icloud\.com$/.test(u.hostname)) return reply(404);
        const path = u.pathname;
        if (method === 'PROPFIND' && path === '/') {
            return reply(207, ms(ok('/', `<current-user-principal><href>/1234/principal/</href></current-user-principal>`)));
        }
        if (method === 'PROPFIND' && path === '/1234/principal/') {
            return reply(207, ms(ok('/1234/principal/', `<calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">${HOST}:443${HOME}</href></calendar-home-set>`)));
        }
        if (method === 'PROPFIND' && path === HOME) {
            let inner = ok(HOME, '<resourcetype><collection/></resourcetype>');
            inner += ok(HOME + 'inbox/', '<resourcetype><collection/><C:schedule-inbox xmlns:C="urn:ietf:params:xml:ns:caldav"/></resourcetype>');
            for (const [p, c] of cals) {
                inner += `<response><href>${p}</href><propstat><prop><displayname>${esc(c.name)}</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><getctag xmlns="http://calendarserver.org/ns/">${c.ctag}</getctag><calendar-color xmlns="http://apple.com/ns/ical/">${c.color}FF</calendar-color><C:supported-calendar-component-set xmlns:C="urn:ietf:params:xml:ns:caldav"><C:comp name="VEVENT"/></C:supported-calendar-component-set></prop><status>HTTP/1.1 200 OK</status></propstat></response>`;
            }
            return reply(207, ms(inner));
        }
        if (method === 'MKCALENDAR') {
            if (!canMake) return reply(403, 'Forbidden');
            const name = (body.match(/<d:displayname>([\s\S]*?)<\/d:displayname>/) || [])[1] || 'Untitled';
            addCal(path, name, '#5F7A61');
            return reply(201);
        }
        const calPath = [...cals.keys()].find(p => path.startsWith(p));
        const cal = calPath && cals.get(calPath);
        if (method === 'PROPFIND' && cal && path === calPath) {
            return reply(207, ms(ok(calPath, `<CS:getctag xmlns:CS="http://calendarserver.org/ns/">${cal.ctag}</CS:getctag>`)));
        }
        if (method === 'REPORT' && cal) {
            const withData = /calendar-data/.test(body);
            let list = [...cal.events.entries()];
            if (/calendar-multiget/.test(body)) {
                const want = [...body.matchAll(/<d:href>([\s\S]*?)<\/d:href>/g)].map(m => m[1]);
                list = list.filter(([p]) => want.includes(p));
            } else {
                const tr = body.match(/time-range start="(\d{8})T\d+Z" end="(\d{8})T\d+Z"/);
                if (tr) list = list.filter(([, e]) => dtstart(e.ics) >= tr[1] && dtstart(e.ics) < tr[2]);
            }
            return reply(207, ms(list.map(([p, e]) => `<response><href>${p}</href><propstat><prop><getetag>${esc(e.etag)}</getetag>${withData ? `<C:calendar-data xmlns:C="urn:ietf:params:xml:ns:caldav"><![CDATA[${e.ics}]]></C:calendar-data>` : ''}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`).join('')));
        }
        if (method === 'PUT' && cal) {
            const cur = cal.events.get(path);
            if (h['If-None-Match'] === '*' && cur) return reply(412);
            if (h['If-Match'] && (!cur || cur.etag !== h['If-Match'])) return reply(cur ? 412 : 404);
            const e = { etag: etag(), ics: body };
            cal.events.set(path, e);
            touch(cal);
            return reply(cur ? 204 : 201, '', etagOnPut ? { ETag: e.etag } : {});
        }
        if (method === 'GET' && cal) {
            const e = cal.events.get(path);
            return e ? reply(200, e.ics, { ETag: e.etag }) : reply(404);
        }
        if (method === 'DELETE' && cal) {
            const had = cal.events.delete(path);
            if (had) touch(cal);
            return reply(had ? 204 : 404);
        }
        return reply(404);
    }

    // what "the iPhone" does
    const iphone = {
        cal: (name) => [...cals.entries()].find(([, c]) => c.name === name),
        events: (name) => [...(iphone.cal(name) || [, { events: new Map() }])[1].events.entries()].map(([p, e]) => ({ path: p, ...e })),
        find: (name, re) => iphone.events(name).find(e => re.test(e.ics)),
        edit(name, path, fn) { const c = iphone.cal(name)[1]; const e = c.events.get(path); c.events.set(path, { etag: etag(), ics: fn(e.ics) }); touch(c); },
        remove(name, path) { const c = iphone.cal(name)[1]; c.events.delete(path); touch(c); },
        add(name, path, ics) { const c = iphone.cal(name)[1]; c.events.set(path, { etag: etag(), ics }); touch(c); }
    };
    return { fetch, addCal, cals, log, iphone, HOST, HOME };
}
