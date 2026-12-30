// Downloads CC0 PBR texture sets from Poly Haven and converts them to KTX2
// (Basis Universal) with full mip chains: albedo (sRGB), tangent-space normal
// and ARM (AO / roughness / metalness, linear). Writes public/assets/tex/ and a
// manifest that CREDITS.md is generated from.
import { mkdir, writeFile, readFile, access, chmod } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'assets', 'tex');
const cache = process.env.TEXTURE_CACHE ?? '/tmp/shinkai-tex-cache';
const basisu = join(root, 'node_modules', 'basis_universal', 'bin', process.platform === 'win32' ? 'basisu.exe' : 'basisu');

// id, resolution, and which maps to take (all sets have Diffuse / nor_gl / arm).
const SETS = [
  ['asphalt_02', '2k'],          // road surface
  ['road_damaged', '1k'],        // worn, patched asphalt
  ['concrete_pavement', '1k'],   // kerbs and sidewalks
  ['concrete_wall_008', '1k'],   // modern building walls
  ['brick_wall_001', '1k'],      // brick facades
  ['white_stucco', '1k'],        // plaster facades
  ['grey_plaster', '1k'],
  ['aerial_grass_rock', '1k'],   // open grassland with rock
  ['forrest_ground_01', '1k'],   // meadow grass (bright green)
  ['sparse_grass', '1k'],        // dry, sparse grass variation
  ['forest_ground_04', '1k'],    // forest floor
  ['dirt_aerial_02', '1k'],      // dirt
  ['gravelly_sand', '1k'],       // gravel
  ['coast_sand_01', '1k'],       // beach sand
  ['rocky_gravel', '1k'],        // rocky ground
  ['dark_rock', '1k'],           // cliffs
  ['rock_face', '1k'],           // warm brown cliff rock
  ['bark_brown_01', '1k'],       // tree bark
  ['rectangular_facade_tiles', '1k'],
  ['corrugated_iron', '1k'],     // industrial roofs and walls
  ['terracotta_floor_tiles', '1k']
];
const MAPS = { diff: ['Diffuse', 'diff'], nor: ['nor_gl', 'nor'], arm: ['arm', 'arm'] };

const exists = p => access(p).then(() => true, () => false);
async function fetchJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }
async function download(url, file) {
  if (await exists(file)) return;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  await writeFile(file, Buffer.from(await r.arrayBuffer()));
}
function encode(args, src, dst) {
  execFileSync(basisu, ['-ktx2', '-mipmap', ...args, '-output_file', dst, src], { stdio: ['ignore', 'ignore', 'pipe'] });
}

// npm does not always preserve the executable bit on the prebuilt encoder.
await chmod(basisu, 0o755).catch(() => {});
await mkdir(out, { recursive: true });
await mkdir(cache, { recursive: true });
const manifest = [];
const only = process.argv.slice(2);
for (const [id, res] of SETS) {
  if (only.length && !only.includes(id)) continue;
  const files = await fetchJSON(`https://api.polyhaven.com/files/${id}`);
  const info = await fetchJSON(`https://api.polyhaven.com/info/${id}`);
  const entry = { id, name: info.name, authors: info.authors, date: info.date, source: `https://polyhaven.com/a/${id}` };
  for (const [key, [apiName, suffix]] of Object.entries(MAPS)) {
    const f = files[apiName]?.[res]?.jpg;
    if (!f) throw new Error(`${id}: missing ${apiName} ${res}`);
    const jpg = join(cache, `${id}_${suffix}_${res}.jpg`);
    const ktx = join(out, `${id}_${suffix}.ktx2`);
    await download(f.url, jpg);
    if (!(await exists(ktx))) {
      if (key === 'diff') encode(['-q', '190', '-comp_level', '1'], jpg, ktx);
      else if (key === 'nor') encode(['-normal_map', '-linear', '-q', '255', '-comp_level', '2'], jpg, ktx);
      else encode(['-linear', '-q', '230', '-comp_level', '1'], jpg, ktx);
    }
    entry[key] = (await readFile(ktx)).length;
  }
  const total = entry.diff + entry.nor + entry.arm;
  console.log(`${id.padEnd(26)} ${(total / 1024).toFixed(0).padStart(5)} KB`);
  manifest.push(entry);
}
const manifestFile = join(out, 'manifest.json');
let previous = [];
try { previous = JSON.parse(await readFile(manifestFile, 'utf8')); } catch { /* first run */ }
const merged = [...new Map([...previous, ...manifest].map(m => [m.id, m])).values()];
await writeFile(manifestFile, JSON.stringify(merged, null, 2));
console.log(`${merged.length} texture sets in manifest`);
