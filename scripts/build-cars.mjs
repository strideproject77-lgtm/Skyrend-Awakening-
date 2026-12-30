// Builds every car GLB from its spec with Blender, then compresses it with
// Meshopt. Rebuilds only when the spec or the generator changed (hash check).
import { readdir, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { meshopt, quantize, prune, dedup } from '@gltf-transform/functions';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const specsDir = join(root, 'src/vehicle/cars');
const outDir = join(root, 'public/assets/cars');
const tmpDir = '/tmp/shinkai-cars';
const only = process.argv.slice(2);
await mkdir(outDir, { recursive: true }); await mkdir(tmpDir, { recursive: true });
const libHash = createHash('sha1').update(await readFile(join(root, 'scripts/carlib.py'))).digest('hex').slice(0, 10);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
let built = 0;
for (const file of (await readdir(specsDir)).sort()) {
  if (!file.endsWith('.json')) continue;
  const id = file.replace('.json', '');
  if (only.length && !only.includes(id)) continue;
  const spec = await readFile(join(specsDir, file));
  const hash = createHash('sha1').update(spec).update(libHash).digest('hex').slice(0, 10);
  const stamp = join(tmpDir, `${id}.hash`);
  const out = join(outDir, `${file.replace('.json', '.glb')}`);
  try { if ((await readFile(stamp, 'utf8')) === hash && (await stat(out)).size > 0) { console.log(`${id}: up to date`); continue; } } catch { /* build */ }
  const raw = join(tmpDir, `${id}.raw.glb`);
  const t0 = Date.now();
  execFileSync(process.env.BLENDER ?? 'blender', ['-b', '--python', join(root, 'scripts/carlib.py'), '--', join(specsDir, file), raw], { stdio: ['ignore', 'pipe', 'pipe'] });
  // Compress: Meshopt geometry, keep materials and node names intact.
  const doc = await io.read(raw);
  await doc.transform(dedup(), prune(), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(out, doc);
  await writeFile(stamp, hash);
  built++;
  console.log(`${id}: built in ${((Date.now() - t0) / 1000).toFixed(0)}s, ${((await stat(out)).size / 1024).toFixed(0)} KB`);
}
console.log(`${built} car(s) built`);
