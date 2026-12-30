// Production build: generate any missing assets, syntax-check every module, bundle with Vite, report sizes.
import { readdir, readFile, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
async function* files(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p); else yield p;
  }
}
if (process.argv.includes('--no-assets')) process.argv.splice(process.argv.indexOf('--no-assets'), 1), process.env.SHINKAI_SKIP_ASSETS = '1';
else execFileSync(process.execPath, ['scripts/assets.mjs'], { stdio: 'inherit' });
let checked = 0;
for await (const f of files('src')) {
  if (!f.endsWith('.js')) continue;
  execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
  checked++;
}
execFileSync(process.execPath, [join('node_modules', 'vite', 'bin', 'vite.js'), 'build', ...process.argv.slice(2)], { stdio: 'inherit' });
let total = 0, largest = [];
for await (const f of files('dist')) { const s = (await stat(f)).size; total += s; largest.push([s, f]); }
largest.sort((a, b) => b[0] - a[0]);
console.log(`Built dist/: ${checked} modules checked, ${(total / 1024 / 1024).toFixed(1)} MB`);
for (const [s, f] of largest.slice(0, 6)) console.log(`  ${(s / 1024).toFixed(0).padStart(6)} KB  ${f}`);
