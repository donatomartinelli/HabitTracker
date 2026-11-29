// The requests to Enable Banking are signed with your key (RS256 JWT): this checks that the token
// js/core/bank.js builds is exactly what the API expects, for both key formats it may receive.
// Run with:  npm test   (from tracker-widget/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../src/js/core/bank.js', import.meta.url), 'utf8');
const APP_ID = '0f1e2d3c-4b5a-6978-8a9b-acbdcedf0011';

// bank.js in a fake desktop app: Tauri commands and HTTP are stand-ins that record what happens
function load(pem, reply = { status: 200, body: '{"name":"Cortex"}' }) {
    const requests = [];
    const T = {
        core: { invoke: async (cmd, args) => (cmd === 'bank_key_import' ? { app_id: args.appId, pem: args.pem } : cmd === 'bank_key_load' ? null : undefined) },
        http: {
            fetch: async (url, init) => {
                requests.push({ url, init });
                return { ok: reply.status < 400, status: reply.status, text: async () => reply.body };
            }
        },
        event: { listen: async () => () => {} }
    };
    const win = { __TAURI__: T, addEventListener() {}, CortexDevices: { deviceId: () => 'dev1' } };
    const doc = { addEventListener() {}, dispatchEvent() {} };
    const fn = new Function('window', 'document', 'crypto', 'CustomEvent', 'mBank', 'saveMoneyData', 'showToast', SRC + '\nreturn window.CortexBank;');
    const bank = fn(win, doc, webcrypto, class { constructor(t) { this.type = t; } }, {}, () => {}, () => {});
    return { bank, requests, pem };
}

function verify(token, publicKey) {
    const [h, p, s] = token.split('.');
    const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8'));
    const v = createVerify('RSA-SHA256');
    v.update(h + '.' + p);
    return { header: dec(h), payload: dec(p), ok: v.verify(publicKey, Buffer.from(s, 'base64url')) };
}

for (const format of ['pkcs8', 'pkcs1']) {
    test(`signed request with a ${format} key`, async () => {
        const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const pem = privateKey.export({ type: format, format: 'pem' });
        const { bank, requests } = load(pem);
        await bank.importKey({ appId: APP_ID, pem });
        assert.equal(requests.length, 1);
        assert.equal(requests[0].url, 'https://api.enablebanking.com/application');
        const auth = requests[0].init.headers.Authorization;
        assert.match(auth, /^Bearer /);
        const { header, payload, ok } = verify(auth.slice(7), publicKey);
        assert.equal(ok, true, 'the signature checks out with the public key');
        assert.deepEqual(header, { typ: 'JWT', alg: 'RS256', kid: APP_ID });
        assert.equal(payload.iss, 'enablebanking.com');
        assert.equal(payload.aud, 'api.enablebanking.com');
        assert.ok(payload.exp - payload.iat <= 86400 && payload.exp > payload.iat);
    });
}

test('a key Enable Banking does not know is refused and forgotten', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const { bank } = load(pem, { status: 403, body: '{"code":403,"message":"Application does not exist"}' });
    await assert.rejects(bank.importKey({ appId: APP_ID, pem }), /does not recognise this key/);
    assert.equal(bank.hasKey(), false);
});
