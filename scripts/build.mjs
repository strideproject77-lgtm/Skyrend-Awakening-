// Dependency-free production build: the source is native ES modules.
import { cp, mkdir, rm, readdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

async function* files(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* files(path); else yield path;
  }
}

let checked = 0;
for await (const file of files('src')) {
  if (!file.endsWith('.js')) continue;
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  // Every relative import must resolve, or the page would fail at runtime.
  for (const [, spec] of (await readFile(file, 'utf8')).matchAll(/from '(\.[^']+)'/g)) await readFile(join(file, '..', spec));
  checked++;
}
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await cp('index.html', 'dist/index.html');
await cp('src', 'dist/src', { recursive: true });
console.log(`Built dist/ (${checked} modules checked)`);
