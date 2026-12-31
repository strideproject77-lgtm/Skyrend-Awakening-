// Makes sure every generated asset exists before a build. Nothing here is stored
// in git: the Basis transcoder ships with three.js, the CC0 textures are fetched
// from Poly Haven and compressed, and the cars are built by Blender from specs.
import { access, copyFile, mkdir, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Convert file URLs with Node's platform-aware helper; URL.pathname produces
// /C:/... on Windows and breaks every generated-asset path.
const root = fileURLToPath(new URL('..', import.meta.url));
const exists = p => access(p).then(() => true, () => false);
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, env: { ...process.env, ...env } });

if (process.env.SHINKAI_SKIP_ASSETS === '1') { console.log('assets: skipped (SHINKAI_SKIP_ASSETS=1)'); process.exit(0); }

// 1. KTX2 transcoder (same version as three.js).
const basisSrc = join(root, 'node_modules/three/examples/jsm/libs/basis');
const basisDst = join(root, 'public/basis');
await mkdir(basisDst, { recursive: true });
for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) await copyFile(join(basisSrc, f), join(basisDst, f));

// 2. Textures.
if (!(await exists(join(root, 'public/assets/tex/manifest.json')))) run(process.execPath, ['scripts/fetch-textures.mjs']);

// 3. Cars.
const specs = (await readdir(join(root, 'src/vehicle/cars'))).filter(f => f.endsWith('.json'));
const missing = [];
for (const f of specs) if (!(await exists(join(root, 'public/assets/cars', f.replace('.json', '.glb'))))) missing.push(f);
if (missing.length) {
  let blender = process.env.BLENDER;
  if (!blender) {
    if (process.platform === 'win32') {
      throw new Error('Windows car generation requires BLENDER to point to blender.exe.');
    }
    blender = execFileSync('bash', [join(root, 'scripts/blender.sh')], { encoding: 'utf8' }).trim();
  }
  console.log(`assets: building ${missing.length} car(s) with ${blender}`);
  run(process.execPath, ['scripts/build-cars.mjs'], { BLENDER: blender });
}
console.log('assets: ready');
