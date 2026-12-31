// Ensures car GLBs, KTX2 textures and Basis transcoder exist before build.
// FAST PATH: reuses the prebuilt CC0 assets already published on the main
// GitHub Pages build (same car specs & engine) — downloads in ~30s instead of
// running Blender + Poly Haven encoding for 20+ minutes. Falls back to the
// original Blender/Poly Haven pipeline only for missing assets.
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const exists = p => access(p).then(() => true, () => false);
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, env: { ...process.env, ...env } });
const PREBUILT_BASE = process.env.PREBUILT_BASE ?? 'https://strideproject77-lgtm.github.io/Skyrend-Awakening-/';

if (process.env.SHINKAI_SKIP_ASSETS === '1') { console.log('assets: skipped'); process.exit(0); }

const basisSrc = join(root, 'node_modules/three/examples/jsm/libs/basis');
const basisDst = join(root, 'public/basis');
await mkdir(basisDst, { recursive: true });
for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) await copyFile(join(basisSrc, f), join(basisDst, f));

const carDir = join(root, 'public/assets/cars');
const texDir = join(root, 'public/assets/tex');
await mkdir(carDir, { recursive: true });
await mkdir(texDir, { recursive: true });

async function fetchRetry(url, dest, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) { await writeFile(dest, Buffer.from(await r.arrayBuffer())); return true; }
    } catch { /* retry */ }
    await new Promise(res => setTimeout(res, 600 * (i + 1)));
  }
  return false;
}

const specs = (await readdir(join(root, 'src/vehicle/cars'))).filter(f => f.endsWith('.json'));
const missingCars = [];
for (const f of specs) {
  const glb = join(carDir, f.replace('.json', '.glb'));
  if (!(await exists(glb))) missingCars.push({ f, glb });
}

const worldTexSets = ['asphalt_02', 'road_damaged', 'forrest_ground_01', 'sparse_grass', 'dark_rock', 'rock_face', 'dirt_aerial_02'];
const texMissing = async () => {
  for (const id of worldTexSets) for (const m of ['diff', 'nor', 'arm']) {
    if (!(await exists(join(texDir, `${id}_${m}.ktx2`)))) return true;
  }
  return false;
};

if (process.env.SKIP_PREBUILT !== '1' && (missingCars.length || (await texMissing()))) {
  console.log(`assets: fast prebuilt fetch from ${PREBUILT_BASE}`);
  await Promise.all(missingCars.map(c => fetchRetry(`${PREBUILT_BASE}assets/cars/${c.f.replace('.json', '.glb')}`, c.glb)));
  const manifestTmp = join(texDir, 'manifest.prebuilt.json');
  if (await fetchRetry(`${PREBUILT_BASE}assets/tex/manifest.json`, manifestTmp)) {
    const manifest = JSON.parse(await readFile(manifestTmp, 'utf8'));
    await writeFile(join(texDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    const jobs = [];
    for (const e of manifest) for (const m of ['diff', 'nor', 'arm']) {
      const name = `${e.id}_${m}.ktx2`, dest = join(texDir, name);
      if (!(await exists(dest))) jobs.push([name, dest]);
    }
    const queue = [...jobs];
    await Promise.all(Array.from({ length: 12 }, async () => {
      while (queue.length) {
        const [name, dest] = queue.shift();
        await fetchRetry(`${PREBUILT_BASE}assets/tex/${name}`, dest, 2);
      }
    }));
    console.log(`assets: downloaded ${jobs.length} texture maps (prebuilt)`);
  }
}

if (await texMissing()) {
  console.log('assets: fetching remaining textures from Poly Haven fallback…');
  run(process.execPath, ['scripts/fetch-textures.mjs']);
}
const stillMissingCars = [];
for (const f of specs) if (!(await exists(join(carDir, f.replace('.json', '.glb'))))) stillMissingCars.push(f.replace('.json', ''));
if (stillMissingCars.length) {
  console.log(`assets: Blender fallback for ${stillMissingCars.length} car(s)…`);
  const blender = execFileSync('bash', [join(root, 'scripts/blender.sh')], { encoding: 'utf8' }).trim();
  run(process.execPath, ['scripts/build-cars.mjs', ...stillMissingCars], { BLENDER: blender });
}
console.log('assets: ready');
