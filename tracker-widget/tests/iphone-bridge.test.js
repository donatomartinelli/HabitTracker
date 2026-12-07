// iPhone through Apple Shortcuts (js/core/iphone-bridge.js, js/modules/voice.js). Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortexCore } from './helpers/sandbox.js';

function cortex(now = '2026-12-05T10:00:00') {
    const sb = cortexCore({ now, extra: { crypto: globalThis.crypto, CortexDevices: { deviceId: () => 'pc-1', name: () => 'PC', kind: () => 'desktop' } } });
    sb.load('js/core/sync-merge.js', 'js/modules/gym.js', 'js/modules/reading.js', 'js/modules/calendar-sync.js',
        'js/core/apple-caldav.js', 'js/core/apple-calendar.js', 'js/core/nl-parser.js', 'js/modules/voice.js', 'js/core/iphone-bridge.js');
    sb.run(`
        gymPlan = { 1: [{ id: 'a1', group: 'Pettorali', name: 'Panca', repStr: '4x5-8', sets: 4, currentReps: 5 }] };
        gymRoutine = { enabled: true, timeWindows: [{ days: [1, 2, 4], start: '19:45', end: '21:15' }] };
        gymStartDate = '2026-11-01'; nextWorkoutDay = 1;
        syncGymRoutineTask(false); migrateExistingGymPlanStructure();
        specificEvents.push({ id: 'e_dent', title: 'Dentista', date: '2026-12-07', start: '15:00', end: '16:00' });
        specificEvents.push({ id: 'e_bday', title: 'Compleanno Luca', date: '2026-12-07', start: null });
        templates.push({ id: 't_lez', title: 'Analisi 2', category: 'Uni', type: 'timed', instances: 1, frequency: 'specific', daysOfWeek: [1], startDate: '2026-11-01', timeWindows: [{ days: [1], start: '09:00', end: '11:00' }] });
        templates.push({ id: 't_spesa', title: 'Fare la spesa', category: 'Casa', instances: 1, frequency: 'specific', daysOfWeek: [1], startDate: '2026-11-01' });
        appleSync = { wake: { weekday: '07:30', weekend: '09:00', beforeFirst: true, prep: 90 } };
    `);
    return sb;
}
const J = (sb, code) => JSON.parse(sb.run(`JSON.stringify(${code})`));

test('the brief: tomorrow (Monday) as the iPhone reads it — alarm, timed things in order, all-day, to-dos', () => {
    const sb = cortex();
    const b = J(sb, `CortexIPhone.computeBrief('2026-12-05')`);
    assert.equal(Object.keys(b.days).length, 8);
    assert.equal(b.from, '2026-12-05');
    const mon = b.days['2026-12-07'];
    assert.equal(mon.wake, '07:30');                       // lecture at 09:00 − 90 min = 07:30, same as usual
    assert.equal(mon.first, '09:00 Analisi 2');
    assert.deepEqual(mon.items.map(i => [i.s, i.k]), [['09:00', 'tpl'], ['15:00', 'event'], ['19:45', 'gym']]);
    assert.deepEqual(mon.allDay, ['Compleanno Luca']);
    assert.deepEqual(mon.todo, ['Fare la spesa']);
    // the weekend keeps its own wake-up time
    assert.equal(b.days['2026-12-06'].wake, '09:00');
});

test('an earlier first thing moves the alarm; a ticked to-do leaves the list', () => {
    const sb = cortex();
    sb.run(`templates.find(t => t.id === 't_lez').timeWindows[0].start = '08:00'`);
    sb.run(`logs['2026-12-07'] = { t_spesa: [true] }`);
    const mon = J(sb, `CortexIPhone.computeBrief('2026-12-05').days['2026-12-07']`);
    assert.equal(mon.wake, '06:30');
    assert.deepEqual(mon.todo, []);
});

test('turning it on makes a secret and writes the brief once; the same data does not write again', () => {
    const sb = cortex();
    assert.equal(sb.run('CortexIPhone.isOn()'), false);
    assert.equal(sb.run('CortexIPhone.refresh()'), false);          // off: nothing written
    sb.run('CortexIPhone.enable()');
    assert.match(sb.run('appleShortcuts.key'), /^[0-9a-f]{40}$/);
    assert.ok(sb.run(`Boolean(appleShortcuts.brief.days['2026-12-07'])`));
    assert.equal(sb.run('CortexIPhone.refresh()'), false);          // unchanged
    sb.run(`specificEvents.push({ id: 'e2', title: 'Ricevimento', date: '2026-12-08', start: '12:00', end: '12:30' })`);
    assert.equal(sb.run('CortexIPhone.refresh()'), true);
    assert.match(sb.run('CortexIPhone.link("tomorrow")'), /\/functions\/v1\/apple\?key=[0-9a-f]{40}&do=tomorrow$/);
    // saved on the device, in the backup and in what syncs
    assert.ok(JSON.parse(sb.mem.cortex_apple_shortcuts).brief);
    const k = sb.run('appleShortcuts.key');
    sb.run('CortexIPhone.newKey()');
    assert.notEqual(sb.run('appleShortcuts.key'), k);
    sb.run('CortexIPhone.disable()');
    assert.equal(sb.run('CortexIPhone.isOn()'), false);
});

test('Siri: a queued sentence without Gemini becomes a proposal from the command-bar parser', () => {
    const sb = cortex();
    sb.run(`voiceInbox = [{ id: 'vn_siri_1', at: '2026-12-05T09:58:00.000Z', src: 'siri', name: 'Siri', dur: 0, status: 'queued', text: 'dentista domani alle 15', actions: [] }]`);
    sb.run('CortexVoice.processQueued()');
    const it = J(sb, `voiceInbox[0]`);
    assert.equal(it.status, 'ready');
    assert.equal(it.actions.length, 1);
    assert.match(it.actions[0].cmd, /^event @2026-12-06 15:00/);
    assert.equal(it.actions[0].st, 'new');
});

test('Siri: what the parser does not understand is kept as a to-do, nothing is lost', () => {
    const sb = cortex();
    sb.run(`voiceInbox = [{ id: 'vn_siri_2', at: '2026-12-05T09:58:00.000Z', src: 'siri', name: 'Siri', dur: 0, status: 'queued', text: 'xq zzk', actions: [] }]`);
    sb.run('CortexVoice.processQueued()');
    assert.equal(sb.run('voiceInbox[0].actions[0].cmd'), 'todo xq zzk');
});
