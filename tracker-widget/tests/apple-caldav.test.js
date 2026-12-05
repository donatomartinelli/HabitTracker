// Apple Calendar both ways (js/core/apple-caldav.js + js/core/apple-calendar.js) against a fake iCloud.
// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';
import { fakeICloud } from './helpers/fake-icloud.js';

await import('../src/js/core/apple-caldav.js');
const C = globalThis.CortexCalDAV;

test('parses iCloud answers with default namespaces, prefixes and CDATA', () => {
    const xml = `<?xml version="1.0"?><multistatus xmlns="DAV:"><response><href>/1/calendars/home/</href>
        <propstat><prop><displayname>Casa &amp; Lavoro</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat>
        <propstat><prop><getctag/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>
        <D:response xmlns:D="DAV:"><D:href>/1/calendars/home/a.ics</D:href><D:propstat><D:prop><D:getetag>"x1"</D:getetag><C:calendar-data xmlns:C="urn:ietf:params:xml:ns:caldav"><![CDATA[BEGIN:VCALENDAR
END:VCALENDAR]]></C:calendar-data></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></multistatus>`;
    const r = C.parseMultistatus(xml);
    assert.equal(r.length, 2);
    assert.equal(C.decodeXml(r[0].props.displayname), 'Casa & Lavoro');
    assert.equal(r[0].props.getctag, undefined);              // a 404 prop is not an answer
    assert.equal(r[1].href, '/1/calendars/home/a.ics');
    assert.match(C.decodeXml(r[1].props['calendar-data']), /^BEGIN:VCALENDAR\nEND:VCALENDAR$/);
});

test('an item becomes an .ics with its alert, and reads back the same', () => {
    const ics = C.buildEventIcs({ uid: 'cortex-x', key: 'ev-1', date: '2026-12-07', start: '19:45', end: '21:15', title: 'Palestra · Pettorali, Spalle; e altro', notes: 'riga 1\nriga 2', alarm: 60 });
    assert.match(ics, /\r\nDTSTART:20261207T184500Z\r\n/);    // 19:45 in Rome = 18:45 UTC (winter)
    assert.match(ics, /\r\nTRIGGER:-PT60M\r\n/);
    const BS = String.fromCharCode(92);   // the .ics escapes commas and semicolons with a backslash
    assert.ok(ics.includes(`SUMMARY:Palestra · Pettorali${BS}, Spalle${BS}; e altro`));
    const back = C.readEventIcs(ics);
    assert.deepEqual([back.uid, back.key, back.date, back.start, back.end, back.title, back.notes], ['cortex-x', 'ev-1', '2026-12-07', '19:45', '21:15', 'Palestra · Pettorali, Spalle; e altro', 'riga 1\nriga 2']);
    const summer = C.readEventIcs(C.buildEventIcs({ uid: 'u', date: '2026-07-01', start: '09:00', end: '10:00', title: 't', alarm: null }));
    assert.equal(summer.start, '09:00');
    assert.doesNotMatch(C.buildEventIcs({ uid: 'u', date: '2026-07-01', title: 'all day', alarm: null }), /VALARM/);
    const allDay = C.readEventIcs(C.buildEventIcs({ uid: 'u', date: '2026-07-01', title: 'all day' }));
    assert.equal(allDay.allDay, true);
    assert.equal(allDay.date, '2026-07-01');
});

// ------------------------------------------------------------------ the whole thing, in a sandboxed Cortex
async function cortexWithApple(server, now = '2026-12-05T10:00:00') {
    const files = {};
    const sb = cortexCore({
        now,
        extra: {
            __TAURI__: {
                core: { invoke: async (cmd, a) => {
                    if (cmd === 'apple_cred_load') return files.cred || null;
                    if (cmd === 'apple_cred_save') { files.cred = { apple_id: a.appleId, password: a.password }; return null; }
                    if (cmd === 'apple_cred_forget') { delete files.cred; return null; }
                    throw new Error('unknown command ' + cmd);
                } },
                http: { fetch: (u, o) => server.fetch(u, o) }
            },
            CortexDevices: { deviceId: () => 'pc-1', name: () => 'PC', kind: () => 'desktop' }
        }
    });
    sb.load('js/modules/gym.js', 'js/modules/reading.js', 'js/modules/calendar-sync.js', 'js/core/apple-caldav.js', 'js/core/apple-calendar.js');
    sb.run(`
        gymPlan = { 1: [{ id: 'a1', group: 'Pettorali', name: 'Panca', repStr: '4x5-8', sets: 4, currentReps: 5 }],
                    2: [{ id: 'b1', group: 'Dorsali', name: 'Lat', repStr: '4x5-8', sets: 4, currentReps: 5 }] };
        gymRoutine = { enabled: true, timeWindows: [{ days: [1, 2, 4], start: '19:45', end: '21:15' }, { days: [6], start: '16:00', end: '17:30' }] };
        gymStartDate = '2026-11-01'; nextWorkoutDay = 1;
        syncGymRoutineTask(false); migrateExistingGymPlanStructure();
        specificEvents.push({ id: 'e_dent', title: 'Dentista', date: '2026-12-07', start: '15:00', end: '16:00', color: '#b84b4b' });
        templates.push({ id: 't_lez', title: 'Analisi 2', category: 'Uni', type: 'timed', instances: 1, frequency: 'specific', daysOfWeek: [3], startDate: '2026-11-01', timeWindows: [{ days: [3], start: '09:00', end: '11:00' }] });
        CortexReading.saveBook({ title: 'Atomic Habits', pages: 320 });
        readingData.goal.time = '23:00';
    `);
    return sb;
}
const byTitle = (server, re) => server.iphone.find('Cortex', re);

test('connect: makes the "Cortex" calendar on iCloud and writes the plan with its alerts', async () => {
    const server = fakeICloud();
    server.addCal('/1234/calendars/home/', 'Personal', '#1BADF8');
    const sb = await cortexWithApple(server);
    await sb.run(`CortexApple.connect('me@icloud.com', 'abcdefghijklmnop')`);
    assert.ok(server.iphone.cal('Cortex'), 'calendar created');
    assert.equal(sb.run('appleSync.on'), true);
    assert.equal(sb.run('appleSync.bridge'), 'pc-1');
    const gymMon = byTitle(server, /DTSTART:20261207T184500Z/);
    assert.match(gymMon.ics, /SUMMARY:Palestra · Dorsali/);           // Sat = A (Pettorali), Mon = B
    assert.match(gymMon.ics, /TRIGGER:-PT60M/);
    assert.match(gymMon.ics, /DESCRIPTION:Split B\\n• Lat/);
    assert.match(byTitle(server, /Dentista/).ics, /TRIGGER:-PT15M/);
    assert.ok(byTitle(server, /SUMMARY:Analisi 2/));
    assert.ok(byTitle(server, /📖 Atomic Habits → p\. 20/));
    assert.equal(server.iphone.events('Cortex').filter(e => /⏰/.test(e.ics)).length, 0);   // wake-up is off by default
    assert.deepEqual(sb.run('JSON.stringify(appleSync.calendars.map(c => c.name))'), '["Personal"]');
});

test('changes made on the iPhone come back to Cortex; Cortex keeps what it owns', async () => {
    const server = fakeICloud();
    const personal = server.addCal('/1234/calendars/home/', 'Personal', '#1BADF8');
    const sb = await cortexWithApple(server);
    await sb.run(`CortexApple.connect('me@icloud.com', 'abcd-efgh-ijkl-mnop')`);

    // 1. dentist moved to 16:30; 2. Monday's workout deleted; 3. a new event made on the iPhone
    // 4. tonight's reading deleted; 5. the lecture renamed; 6. an event in "Personal"
    const dent = byTitle(server, /Dentista/);
    server.iphone.edit('Cortex', dent.path, ics => ics.replace('DTSTART:20261207T140000Z', 'DTSTART:20261207T153000Z').replace('DTEND:20261207T150000Z', 'DTEND:20261207T163000Z'));
    server.iphone.remove('Cortex', byTitle(server, /DTSTART:20261207T184500Z/).path);
    const calPath = server.iphone.cal('Cortex')[0];
    server.iphone.add('Cortex', calPath + 'IPHONE-1.ics', 'BEGIN:VCALENDAR\r\nBEGIN:VTIMEZONE\r\nTZID:Europe/Rome\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT\r\nUID:IPHONE-1\r\nDTSTART;TZID=Europe/Rome:20261209T180000\r\nDTEND;TZID=Europe/Rome:20261209T190000\r\nSUMMARY:Calcetto\r\nBEGIN:VALARM\r\nTRIGGER:-PT10M\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
    server.iphone.remove('Cortex', byTitle(server, /📖.*\r\nDTSTART:20261205/s)?.path || byTitle(server, /DTSTART:20261205T220000Z/).path);
    const lez = byTitle(server, /SUMMARY:Analisi 2/);
    server.iphone.edit('Cortex', lez.path, ics => ics.replace('SUMMARY:Analisi 2', 'SUMMARY:Lezione'));
    server.iphone.add('Personal', '/1234/calendars/home/p1.ics', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:P1\r\nDTSTART:20261210T170000Z\r\nDTEND:20261210T180000Z\r\nSUMMARY:Cena da Luca\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
    // the old Personal calendar move: a new one appears after connect too
    assert.ok(personal);

    await sb.run(`CortexApple.syncNow({ reason: 'manual', full: true })`);

    const dentNow = JSON.parse(sb.run(`JSON.stringify(specificEvents.find(e => e.id === 'e_dent'))`));
    assert.deepEqual([dentNow.start, dentNow.end], ['16:30', '17:30']);
    assert.equal(sb.run(`gymInfoOn('2026-12-07')`), null);                         // Monday skipped…
    assert.equal(sb.run(`gymInfoOn('2026-12-08').split`), 2);                      // …and Tuesday trains B
    const imported = JSON.parse(sb.run(`JSON.stringify(specificEvents.find(e => e.title === 'Calcetto'))`));
    assert.deepEqual([imported.date, imported.start, imported.end, imported.appleUid], ['2026-12-09', '18:00', '19:00', 'IPHONE-1']);
    assert.ok(sb.run(`specificEvents.some(e => e.title === 'Cena da Luca' && e.extFeed && e.extFeed.startsWith('icloud_') && e.date === '2026-12-10')`));
    // what Cortex owns goes back as Cortex has it; what you deleted is not written again
    assert.ok(byTitle(server, /SUMMARY:Analisi 2/), 'the lecture name is Cortex\'s');
    assert.equal(server.iphone.events('Cortex').filter(e => /DTSTART:20261205T220000Z/.test(e.ics)).length, 0, 'tonight\'s reading stays deleted');
    assert.ok(byTitle(server, /DTSTART:20261206T220000Z/), 'tomorrow\'s reading is there');
    // the dentist was not overwritten back to 15:00, Calcetto was not rewritten
    assert.match(byTitle(server, /Dentista/).ics, /DTSTART:20261207T153000Z/);
    assert.match(server.iphone.cal('Cortex')[1].events.get(calPath + 'IPHONE-1.ics').ics, /TZID=Europe\/Rome/);
    // Tuesday's workout on the iPhone is now B
    assert.match(byTitle(server, /DTSTART:20261208T184500Z/).ics, /SUMMARY:Palestra · Dorsali/);

    // a change in Cortex reaches the iPhone (If-Match on the known version)
    sb.run(`specificEvents.find(e => e.id === 'e_dent').title = 'Dentista (controllo)'; saveData();`);
    await sb.run(`CortexApple.syncNow({ reason: 'manual' })`);
    assert.ok(byTitle(server, /SUMMARY:Dentista \(controllo\)/));
    // a Cortex event deleted in Cortex leaves the iPhone
    sb.run(`specificEvents = specificEvents.filter(e => e.title !== 'Calcetto'); saveData();`);
    await sb.run(`CortexApple.syncNow({ reason: 'manual' })`);
    assert.equal(server.iphone.events('Cortex').some(e => /Calcetto/.test(e.ics)), false);
});

test('a calendar emptied at once is written again, not taken as "skip everything"', async () => {
    const server = fakeICloud({ etagOnPut: false });
    const sb = await cortexWithApple(server);
    await sb.run(`CortexApple.connect('me@icloud.com', 'abcd-efgh-ijkl-mnop')`);
    const before = server.iphone.events('Cortex').length;
    assert.ok(before > 20);
    server.iphone.events('Cortex').forEach(e => server.iphone.remove('Cortex', e.path));
    await sb.run(`CortexApple.syncNow({ reason: 'manual' })`);
    assert.equal(server.iphone.events('Cortex').length, before);
    assert.ok(sb.run(`gymInfoOn('2026-12-07')`));                                  // nothing was skipped
    assert.ok(sb.run(`specificEvents.some(e => e.id === 'e_dent')`));
});

test('a wrong password is said clearly and nothing is saved', async () => {
    const server = fakeICloud();
    const sb = await cortexWithApple(server);
    await assert.rejects(sb.run(`CortexApple.connect('me@icloud.com', 'zzzz-zzzz-zzzz-zzzz')`), /did not accept/);
    assert.equal(sb.run('CortexApple.hasCred()'), false);
    await assert.rejects(sb.run(`CortexApple.connect('me@icloud.com', 'MyNormalPassword1')`), /app-specific password/);
});

test('wake-up: your usual time, earlier when the first thing of the day needs it', async () => {
    const server = fakeICloud();
    const sb = await cortexWithApple(server);
    sb.run(`appleSync.include = { wake: true }; appleSync.wake = { weekday: '07:30', weekend: '09:00', beforeFirst: true, prep: 90 };`);
    const items = JSON.parse(sb.run(`JSON.stringify(CortexApple.buildAgenda('2026-12-06', '2026-12-09').filter(i => i.kind === 'wake').map(i => [i.date, i.start]))`));
    assert.deepEqual(items, [['2026-12-06', '09:00'], ['2026-12-07', '07:30'], ['2026-12-08', '07:30'], ['2026-12-09', '07:30']]);
    sb.run(`templates.find(t => t.id === 't_lez').timeWindows[0].start = '08:30'`);
    const wed = JSON.parse(sb.run(`JSON.stringify(CortexApple.buildAgenda('2026-12-09', '2026-12-09').find(i => i.kind === 'wake'))`));
    assert.equal(wed.start, '07:00');
    assert.match(wed.notes, /First: 08:30 Analisi 2/);
});
