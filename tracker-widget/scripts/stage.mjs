// What Cortex is made of, in one list: version.json = { builtAt, files: { path: sha256 } }.
//
//   node scripts/stage.mjs            src → dist, what goes inside the Windows program (npm run stage)
//   node scripts/stage.mjs <folder>   only writes version.json in a folder that is already built: the
//                                     Pages workflow runs it on the site it publishes
//
// The program compares its own version.json with the site's and downloads what changed
// (src-tauri/src/live.rs). Not cached by the service worker: the phone has sw.js for that.
import { cp, rm, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, relative, resolve } from 'node:path';

const here = fileURLToPath(new URL('..', import.meta.url));
let dir = process.argv[2] && resolve(process.argv[2]);
if (!dir) {
    dir = join(here, 'dist');
    await rm(dir, { recursive: true, force: true });
    await cp(join(here, 'src'), dir, { recursive: true, filter: (f) => !/[\\/]\.[^\\/]+$/.test(relative(here, f)) });
}

const files = {};
for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const full = join(e.parentPath, e.name);
    const path = relative(dir, full).replaceAll('\\', '/');
    if (path === 'version.json' || path === 'sw.js' || path.split('/').some(p => p.startsWith('.'))) continue;
    files[path] = createHash('sha256').update(await readFile(full)).digest('hex');
}
// half a Cortex would open on an empty window: better to stop here
for (const must of ['index.html', 'js/core/boot.js', 'js/core/state.js']) if (!files[must]) throw new Error(`${must} is missing in ${dir}`);
const builtAt = Math.floor(Date.now() / 1000);
const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
await writeFile(join(dir, 'version.json'), JSON.stringify({ builtAt, files: sorted }));
console.log(`${Object.keys(files).length} files, version ${builtAt}`);
