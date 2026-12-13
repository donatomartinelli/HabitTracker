// The phone, the tablet and the computer (js/core/devices.js), how each one looks (js/core/prefs.js)
// and what the computer may change of the other two (js/core/device-view.js, through boot.js's guest).
// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSandbox } from './helpers/sandbox.js';

const UA = {
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148',
    ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15',
    android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140 Mobile Safari/537.36',
    androidTablet: 'Mozilla/5.0 (Linux; Android 15; SM-X710) Chrome/140 Safari/537.36',
    windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140 Safari/537.36'
};
const plain = (v) => JSON.parse(JSON.stringify(v));

function device(ua, { store = {}, touch = 0, signedIn = true, guest = null, extra = {} } = {}) {
    const sb = makeSandbox({
        store,
        extra: Object.assign({
            innerWidth: 390, innerHeight: 844, marked: 0,
            markLocalChangeForCloud() { sb.ctx.marked++; },
            CortexAccount: { isSignedIn: () => signedIn },
            navigator: { userAgent: ua, maxTouchPoints: touch, onLine: true }
        }, guest ? { CortexGuest: guest } : {}, extra)
    });
    sb.ctx.document.documentElement = { dataset: {}, style: { setProperty() {} }, toggleAttribute() {} };
    sb.load('js/core/devices.js', 'js/core/prefs.js');
    return sb;
}
const kinds = (sb) => Object.keys(plain(sb.run('cortexDevices'))).sort();

test('every browser is the phone, the tablet or the computer', () => {
    const kind = (ua, touch, extra) => device(ua, { touch, extra }).ctx.CortexDevices.kind();
    assert.equal(kind(UA.iphone, 5), 'phone');
    assert.equal(kind(UA.ipad, 5), 'tablet', 'an iPad says it is a Mac, but it has a touch screen');
    assert.equal(kind(UA.ipad, 0), 'computer', 'a real Mac');
    assert.equal(kind(UA.android, 5), 'phone');
    assert.equal(kind(UA.androidTablet, 5), 'tablet');
    assert.equal(kind(UA.windows, 0), 'computer');
    assert.equal(kind(UA.windows, 10, { __TAURI__: {} }), 'computer', 'the desktop app is the same computer');
});

test('the history of before becomes one entry for each kind: the last one used', () => {
    const old = {
        'aaa-1': { label: 'Chrome', kind: 'computer', lastSeen: 10 }, 'aaa-2': { label: 'Desktop app', kind: 'desktop', lastSeen: 50 },
        'bbb-1': { label: 'Safari', kind: 'phone', lastSeen: 5 }, 'bbb-2': { label: 'Installed app', kind: 'phone', lastSeen: 90 }, broken: null
    };
    const sb = device(UA.iphone, { store: { cortex_devices: JSON.stringify(old) } });
    assert.deepEqual(plain(sb.run('cortexDevices')), { computer: { label: 'Desktop app', lastSeen: 50 }, phone: { label: 'Installed app', lastSeen: 90 } });
    sb.ctx.CortexDevices.touch();
    assert.ok(sb.ctx.marked, 'the tidy list goes out');
    assert.deepEqual(kinds(sb), ['computer', 'phone']);
    assert.deepEqual(Object.keys(JSON.parse(sb.mem.cortex_devices)).sort(), ['computer', 'phone']);
});

test('never more than three, whatever the others still send', () => {
    const sb = device(UA.windows);
    sb.ctx.CortexDevices.applySynced({ x1: { kind: 'phone', lastSeen: 1 }, x2: { kind: 'tablet', lastSeen: 2 }, x3: { kind: 'desktop', lastSeen: 3 }, x4: { kind: 'computer', lastSeen: 4 }, phone: { label: 'iPhone', w: 390, h: 844, lastSeen: 9 } });
    assert.deepEqual(kinds(sb), ['computer', 'phone', 'tablet']);
    assert.deepEqual(plain(sb.ctx.CortexDevices.get('phone')), { label: 'iPhone', lastSeen: 9, w: 390, h: 844 });
    assert.equal(sb.ctx.CortexDevices.rows().length, 3);
});

test('a device says how big it is; without an account nothing is written', () => {
    const sb = device(UA.iphone);
    sb.ctx.CortexDevices.touch();
    assert.deepEqual([sb.ctx.CortexDevices.get('phone').w, sb.ctx.CortexDevices.get('phone').h], [390, 844]);
    const marked = sb.ctx.marked;
    sb.ctx.CortexDevices.touch();
    assert.equal(sb.ctx.marked, marked, 'nothing new: nothing sent');
    const out = device(UA.iphone, { signedIn: false });
    out.ctx.CortexDevices.touch();
    assert.deepEqual(kinds(out), []);
});

test('the look is of the device, and the other two travel with the data', () => {
    const phone = device(UA.iphone);
    phone.run("setPref('theme', 'glass'); setPref('dayStart', '08:00')");
    const sent = JSON.parse(phone.mem.cortex_prefs);
    assert.equal(sent.theme, undefined, 'not loose among what is the same everywhere');
    assert.equal(sent.looks.phone.theme, 'glass');
    assert.equal(sent.dayStart, '08:00');

    const pc = device(UA.windows);
    pc.ctx.sent = sent;
    pc.run('applySyncedPrefs(sent)');
    assert.equal(pc.run("getPref('theme')"), 'terminal', 'the phone does not dress the computer');
    assert.equal(pc.run("getPref('dayStart')"), '08:00');
    assert.equal(pc.run("getPref('looks')").phone.theme, 'glass');
});

test('the computer changes the phone: only what was touched, and the phone takes it', () => {
    const pc = device(UA.windows);
    pc.run("saveLookOf('phone', { corners: 'round', dayStart: '05:00', transparent: true })");
    const sent = JSON.parse(pc.mem.cortex_prefs);
    assert.deepEqual(sent.looks.phone, { corners: 'round' }, 'nothing but the look can be changed');
    assert.ok(pc.ctx.marked);
    assert.equal(pc.run("getPref('corners')"), 'soft');

    const phone = device(UA.iphone);
    phone.run("setPref('theme', 'glass')");
    phone.ctx.sent = sent;
    phone.run('applySyncedPrefs(sent)');
    assert.equal(phone.run("getPref('corners')"), 'round');
    assert.equal(phone.run("getPref('theme')"), 'glass', 'what the computer did not touch stays');
    pc.run("saveLookOf('computer', { corners: 'square' }); saveLookOf('fridge', { corners: 'square' })");
    assert.deepEqual(Object.keys(JSON.parse(pc.mem.cortex_prefs).looks), ['phone']);
});

test('the phone in the frame hands over its changes and saves nothing itself', () => {
    const patches = [];
    const guest = { kind: 'phone', saveLook: (p) => patches.push(plain(p)) };
    const sb = device(UA.windows, { guest, store: { cortex_prefs: JSON.stringify({ looks: { phone: { theme: 'glass', corners: 'round' }, computer: { theme: 'terminal' } } }) } });
    assert.equal(sb.run("getPref('theme')"), 'glass', 'it wears the look of the phone, not of the computer it is on');
    sb.run("setPref('corners', 'square')");
    assert.deepEqual(patches, [{ corners: 'square' }]);
    sb.run("setPref('dock', ['study', 'money'])");
    assert.deepEqual(patches[1], { dock: ['study', 'money'] });
    assert.equal(sb.ctx.marked, 0, 'the computer syncs, not the guest');
});

test('what is of this machine never travels', () => {
    const sb = device(UA.windows);
    sb.run("setPref('notify', false); setPref('glassLevel', 0.8)");
    const all = sb.mem.cortex_prefs;
    ['notify', 'glassLevel', 'glassBlur', 'transparent', 'hudCards', 'hudCompact'].forEach(k => assert.ok(!all.includes(`"${k}"`), k));
    assert.equal(JSON.parse(sb.mem.cortex_prefs_device).notify, false);
});
