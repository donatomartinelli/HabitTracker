// What the Windows app downloads from the site (scripts/stage.mjs → version.json, src-tauri/src/live.rs)
// and what the phone keeps offline (sw.js) must be all of Cortex. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
const boot = read('js/core/boot.js');
const scripts = [...boot.slice(boot.indexOf('const APP_SCRIPTS = ['), boot.indexOf('];', boot.indexOf('const APP_SCRIPTS = ['))).matchAll(/'(js\/[^']+)'/g)].map(m => m[1]);

test('every script of the app exists and is kept offline', () => {
    const sw = read('sw.js');
    assert.ok(scripts.length > 40);
    assert.deepEqual(scripts.filter(s => !fs.existsSync(path.join(ROOT, 'src', s))), []);
    assert.deepEqual(scripts.filter(s => !sw.includes(`'./${s}'`)), []);
});

test('version.json lists every file with its sha256, and nothing that is not one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-version-'));
    try {
        fs.cpSync(path.join(ROOT, 'src'), dir, { recursive: true });
        execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'stage.mjs'), dir]);
        const v = JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8'));
        assert.ok(Math.abs(v.builtAt - Date.now() / 1000) < 60);
        ['index.html', 'js/core/boot.js', ...scripts].forEach(f => assert.equal(v.files[f], createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex'), f));
        Object.keys(v.files).forEach(f => assert.ok(!f.includes('\\') && !f.includes('..') && !f.startsWith('/') && f !== 'version.json', f));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('half a Cortex is refused', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-half-'));
    try {
        fs.writeFileSync(path.join(dir, 'index.html'), 'x');
        assert.throws(() => execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'stage.mjs'), dir], { stdio: 'pipe' }));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
