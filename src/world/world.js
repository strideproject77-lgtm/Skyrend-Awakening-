// The world: terrain heightfield with roads carved into it, road ribbons with
// markings and guardrails, chunked terrain meshes with Rapier heightfield
// colliders streamed around the player, and instanced vegetation.
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { BufferGeometry, BufferAttribute, Mesh, InstancedMesh, Matrix4, Vector3, Color, DoubleSide, Object3D } from 'three/webgpu';
import { fbm, ridged, seededRandom } from '../core/noise.js';
import { SURFACE } from '../vehicle/physics.js';
import { terrainMaterial, pbrSet, markingsTexture } from '../engine/materials.js';
import { noise2 } from '../engine/tsl-utils.js';
import { texture, uv, mix, vec3, vec4, float, vec2, smoothstep, fract, sin } from 'three/tsl';
import { MeshStandardNodeMaterial } from 'three/webgpu';

const CHUNK = 256, GRID = 32;
const ROAD_LIFT = 0.04;

// ---------------------------------------------------------------------------
// A road is a Catmull-Rom loop through control points with a smoothed height
// profile; it provides dense samples for geometry, carving and AI.
export class Road {
  constructor(points, { width = 8, shoulder = 1.2, closed = true, lanes = 2, speed = 60, type = 'rural', markings = true }) {
    this.width = width; this.shoulder = shoulder; this.closed = closed; this.lanes = lanes; this.speed = speed; this.type = type; this.markings = markings;
    this.control = points;
    this.step = 3;
    this.samples = [];
  }

  // Build samples once the terrain height function is available.
  layout(heightAt) {
    const pts = this.control.map(p => ({ x: p.x, z: p.z, y: heightAt(p.x, p.z) }));
    const n = pts.length;
    const get = i => this.closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
    const samples = [];
    const segs = this.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      const len = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const steps = Math.max(2, Math.ceil(len / this.step));
      for (let k = 0; k < steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t;
        const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const z = 0.5 * ((2 * p1.z) + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
        samples.push({ x, z, y: heightAt(x, z) });
      }
    }
    if (!this.closed) samples.push({ ...pts[n - 1] });
    // Smooth the height profile so grades stay gentle and crests are rounded.
    const smoothed = samples.map((s, i) => {
      let sum = 0, count = 0;
      for (let k = -6; k <= 6; k++) {
        const j = this.closed ? (i + k + samples.length) % samples.length : Math.max(0, Math.min(samples.length - 1, i + k));
        sum += samples[j].y; count++;
      }
      return sum / count;
    });
    let s = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i], b = samples[(i + 1) % samples.length];
      if (i > 0) s += Math.hypot(a.x - samples[i - 1].x, a.z - samples[i - 1].z);
      const prev = samples[(i - 1 + samples.length) % samples.length], next = samples[(i + 1) % samples.length];
      const tx = next.x - prev.x, tz = next.z - prev.z, tl = Math.hypot(tx, tz) || 1;
      this.samples.push({ x: a.x, z: a.z, y: smoothed[i], tx: tx / tl, tz: tz / tl, rx: -tz / tl, rz: tx / tl, s, index: i });
    }
    this.length = s;
    this._buildIndex();
  }

  _buildIndex() {
    this.cell = 32;
    this.grid = new Map();
    for (const s of this.samples) {
      const r = Math.ceil((this.width / 2 + 14) / this.cell);
      const cx = Math.floor(s.x / this.cell), cz = Math.floor(s.z / this.cell);
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        const key = `${cx + i},${cz + j}`;
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key).push(s);
      }
    }
  }

  // Nearest sample within the corridor, or null.
  nearest(x, z, maxDist = this.width / 2 + 14) {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    const list = this.grid.get(`${cx},${cz}`);
    if (!list) return null;
    let best = null, bestD = maxDist * maxDist;
    for (const s of list) {
      const dx = x - s.x, dz = z - s.z, d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = s; }
    }
    if (!best) return null;
    return { sample: best, road: this, distance: Math.sqrt(bestD), side: (x - best.x) * best.rx + (z - best.z) * best.rz };
  }

  // Point on the road centreline at arc length s.
  pointAt(s) {
    const L = this.samples.length;
    const target = ((s % this.length) + this.length) % this.length;
    let lo = 0, hi = L - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.samples[mid].s <= target) lo = mid; else hi = mid - 1; }
    const a = this.samples[lo], b = this.samples[(lo + 1) % L];
    const t = (target - a.s) / Math.max(1e-6, (b.s > a.s ? b.s - a.s : this.length - a.s));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, tx: a.tx, tz: a.tz, rx: a.rx, rz: a.rz };
  }
}

// ---------------------------------------------------------------------------
export class World {
  constructor(physics, scene) {
    this.physics = physics;
    this.scene = scene;
    this.roads = [];
    this.chunks = new Map();
    this.roadMeshes = [];
    this.colliders = [];
    this.seaLevel = 0;
    this.props = [];
    this.viewDistance = 2;
    this.terrainMat = null;
  }

  // Raw terrain before roads. Override per world.
  rawHeight(x, z) {
    const large = fbm(x * 0.00042, z * 0.00042, { octaves: 4, seed: 7 });
    const medium = fbm(x * 0.0021, z * 0.0021, { octaves: 4, seed: 11 });
    const small = fbm(x * 0.011, z * 0.011, { octaves: 3, seed: 23 });
    const ridge = ridged(x * 0.0006 + 100, z * 0.0006 - 50, { octaves: 4, seed: 5 });
    let h = 18 + large * 28 + medium * 7 + small * 0.9 + Math.pow(ridge, 2.2) * 95;
    // Coast: the land falls away to the south-west.
    const d = (x * 0.7 + z * 0.7) / 1500;
    h -= Math.max(0, d - 0.55) * 120;
    return h;
  }

  async build(roadDefs, { centre = { x: 0, z: 0 }, size = 2400 } = {}) {
    this.centre = centre; this.size = size;
    for (const def of roadDefs) {
      const road = new Road(def.points, def);
      road.layout((x, z) => this.rawHeight(x, z));
      this.roads.push(road);
    }
    // Terrain material and geometry are built lazily per chunk.
    this.terrainMat = await terrainMaterial({ variant: this.terrainVariant ?? null });
    await this._buildRoadMeshes();
    this._buildVegetation();
  }

  // Final ground height including the carving under roads.
  height(x, z) {
    const raw = this.rawHeight(x, z);
    let best = null, bestD = Infinity;
    for (const road of this.roads) {
      const n = road.nearest(x, z);
      if (n && n.distance < bestD) { bestD = n.distance; best = n; }
    }
    if (!best) return raw;
    const flat = best.road.width;
    const inner = flat / 2 + 0.5, outer = inner + 9;
    if (bestD <= inner) return best.sample.y - ROAD_LIFT;
    if (bestD >= outer) return raw;
    const t = (bestD - inner) / (outer - inner);
    const w = t * t * (3 - 2 * t);
    return (best.sample.y - ROAD_LIFT) * (1 - w) + raw * w;
  }

  surfaceAt(x, z) {
    for (const road of this.roads) {
      const n = road.nearest(x, z);
      if (n && n.distance < road.width / 2 + road.shoulder) return SURFACE.ASPHALT;
    }
    return SURFACE.GRASS;
  }

  normal(x, z, out = new THREE.Vector3()) {
    const e = 1.5;
    const hx = this.height(x - e, z) - this.height(x + e, z), hz = this.height(x, z - e) - this.height(x, z + e);
    return out.set(hx, 2 * e, hz).normalize();
  }

  roadHeightAt(x, z) {
    for (const road of this.roads) {
      const n = road.nearest(x, z);
      if (n && n.distance < road.width / 2 + 2) return n.sample.y;
    }
    return null;
  }

  // Stream terrain chunks around a position.
  update(player) {
    const cx = Math.floor(player.x / CHUNK), cz = Math.floor(player.z / CHUNK);
    const r = this.viewDistance;
    const needed = new Set();
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const x = cx + i, z = cz + j;
      const wx = x * CHUNK + CHUNK / 2, wz = z * CHUNK + CHUNK / 2;
      if (Math.abs(wx - this.centre.x) > this.size / 2 + CHUNK || Math.abs(wz - this.centre.z) > this.size / 2 + CHUNK) continue;
      needed.add(`${x},${z}`);
    }
    for (const [key, chunk] of this.chunks) if (!needed.has(key)) { this._disposeChunk(chunk); this.chunks.delete(key); }
    for (const key of needed) if (!this.chunks.has(key)) { const [x, z] = key.split(',').map(Number); this.chunks.set(key, this._buildChunk(x, z)); }
  }

  _buildChunk(cx, cz) {
    const n = GRID + 1;
    const positions = new Float32Array(n * n * 3), uvs = new Float32Array(n * n * 2), heights = new Float32Array(n * n);
    const x0 = cx * CHUNK, z0 = cz * CHUNK, cell = CHUNK / GRID;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * cell, z = z0 + j * cell;
      const h = this.height(x, z);
      const k = j * n + i;
      positions[k * 3] = x; positions[k * 3 + 1] = h; positions[k * 3 + 2] = z;
      uvs[k * 2] = i / GRID; uvs[k * 2 + 1] = j / GRID;
      heights[k] = h;
    }
    const index = [];
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(positions, 3));
    geo.setAttribute('uv', new BufferAttribute(uvs, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mesh = new Mesh(geo, this.terrainMat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.frustumCulled = true;
    this.scene.add(mesh);
    // Rapier heightfield: rows along x, columns along z, centred on the chunk.
    const hfHeights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) hfHeights[i * n + j] = heights[j * n + i];
    const col = this.physics.createCollider(RAPIER.ColliderDesc.heightfield(n - 1, n - 1, hfHeights, { x: CHUNK / 2, y: 1, z: CHUNK / 2 })
      .setTranslation(x0 + CHUNK / 2, 0, z0 + CHUNK / 2).setFriction(1.0));
    return { mesh, collider: col };
  }

  _disposeChunk(chunk) {
    this.scene.remove(chunk.mesh);
    chunk.mesh.geometry.dispose();
    this.physics.removeCollider(chunk.collider, false);
  }

  async _buildRoadMeshes() {
    const asphalt = await pbrSet('asphalt_02');
    const worn = await pbrSet('road_damaged');
    const markingTex = markingsTexture();
    for (const road of this.roads) {
      const S = road.samples, L = S.length;
      const hw = road.width / 2, sh = road.shoulder, full = road.width + 2 * sh;
      const across = [-hw - sh, -hw, 0, hw, hw + sh];
      const verts = [], uvs = [], idx = [];
      const cols = across.length;
      for (let i = 0; i <= L; i++) {
        const s = S[i % L];
        for (let c = 0; c < cols; c++) {
          const o = across[c];
          const edge = c === 0 || c === cols - 1;
          const x = s.x + s.rx * o, z = s.z + s.rz * o;
          const y = edge ? this.height(x, z) + 0.005 : s.y;
          verts.push(x, y, z);
          uvs.push((o + hw + sh) / full, s.s / 8);
        }
      }
      for (let i = 0; i < L; i++) for (let c = 0; c < cols - 1; c++) {
        const a = i * cols + c, b = a + 1, d = a + cols, e = d + 1;
        idx.push(a, b, d, b, e, d); // counter-clockwise seen from above, so the ribbon faces up
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
      geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      // Material: tiled asphalt, worn patches, and painted markings.
      const mat = new MeshStandardNodeMaterial();
      const roadUV = uv();
      const tileUV = vec2(roadUV.x.mul(full / 8), roadUV.y);
      const patchMask = smoothstep(0.42, 0.8, noise2(tileUV.x.mul(0.35), tileUV.y.mul(0.12)).mul(0.7).add(noise2(tileUV.x.mul(1.3), tileUV.y.mul(0.9)).mul(0.3))).mul(0.6);
      const paint = texture(markingTex, vec2(roadUV.x, roadUV.y)).r;
      const color = mix(asphalt.color(tileUV), worn.color(tileUV), patchMask.mul(0.7));
      mat.colorNode = mix(color.mul(vec3(0.82, 0.82, 0.8)), vec3(0.8, 0.8, 0.76), paint.mul(0.9));
      mat.normalNode = asphalt.normal(tileUV);
      mat.roughnessNode = mix(mix(asphalt.rough(tileUV), worn.rough(tileUV), patchMask).mul(0.1).add(0.84), float(0.5), paint);
      mat.aoNode = asphalt.ao(tileUV);
      mat.needsUpdate = true;
      const mesh = new Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.roadMeshes.push(mesh);
      // Trimesh collider exactly matching the ribbon.
      const col = this.physics.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx)).setFriction(1.0));
      this.colliders.push(col);
      this._buildGuardrails(road);
    }
  }

  _buildGuardrails(road) {
    const S = road.samples;
    const posts = [], rails = [];
    for (let i = 0; i < S.length; i += 2) {
      const a = S[i], b = S[(i + 2) % S.length];
      const curve = Math.abs(a.tx * b.rz - a.tz * b.rx);
      const drop = this.height(a.x + a.rx * (road.width / 2 + 9), a.z + a.rz * (road.width / 2 + 9)) < a.y - 2.5 || this.height(a.x - a.rx * (road.width / 2 + 9), a.z - a.rz * (road.width / 2 + 9)) < a.y - 2.5;
      if (!drop) continue;
      for (const side of [-1, 1]) {
        const ox = a.x + a.rx * side * (road.width / 2 + road.shoulder + 0.6), oz = a.z + a.rz * side * (road.width / 2 + road.shoulder + 0.6);
        if (this.height(ox, oz) > a.y + 1.5) continue;
        posts.push({ x: ox, y: this.height(ox, oz), z: oz, tx: a.tx, tz: a.tz });
      }
    }
    if (posts.length < 2) return;
    const mat = new MeshStandardNodeMaterial({ color: 0xb8bcc0, metalness: 0.9, roughness: 0.35 });
    const postGeo = new THREE.BoxGeometry(0.12, 0.75, 0.12);
    const inst = new InstancedMesh(postGeo, mat, posts.length);
    const m = new Matrix4();
    posts.forEach((p, i) => { m.makeRotationY(Math.atan2(p.tx, p.tz)); m.setPosition(p.x, p.y + 0.375, p.z); inst.setMatrixAt(i, m); });
    inst.castShadow = true; inst.receiveShadow = true;
    this.scene.add(inst);
    this.props.push(inst);
    // Rail beam: a strip following the posts.
    const verts = [], idx = [];
    const railY = 0.7, h = 0.16;
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      const nx = -p.tz, nz = p.tx;
      for (const [o, y] of [[-0.04, railY + h], [0.04, railY + h], [-0.04, railY - h], [0.04, railY - h]]) verts.push(p.x + nx * o, p.y + y, p.z + nz * o);
    }
    for (let i = 0; i < posts.length - 1; i++) {
      const a = i * 4, b = a + 4;
      idx.push(a, a + 1, b, b, a + 1, b + 1, a + 2, b + 2, a + 3, a + 3, b + 2, b + 3, a, b, a + 2, a + 2, b, b + 2, a + 1, a + 3, b + 1, b + 1, a + 3, b + 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const rail = new Mesh(geo, mat);
    rail.castShadow = true; rail.receiveShadow = true;
    this.scene.add(rail);
    this.props.push(rail);
  }

  _buildVegetation() {
    // Trees are placed deterministically on open ground away from roads.
    const rnd = seededRandom(99);
    const count = 1800;
    const trunkMat = new MeshStandardNodeMaterial({ color: 0x4a3a2a, roughness: 0.9 });
    const leafMat = new MeshStandardNodeMaterial({ color: 0x2f6a2a, roughness: 0.85 });
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 3.2, 7);
    trunkGeo.translate(0, 1.6, 0);
    const leafGeo = new THREE.IcosahedronGeometry(2.2, 1);
    leafGeo.scale(1, 1.25, 1);
    leafGeo.translate(0, 4.6, 0);
    const trunks = new InstancedMesh(trunkGeo, trunkMat, count);
    const leaves = new InstancedMesh(leafGeo, leafMat, count);
    const m = new Matrix4(), q = new THREE.Quaternion(), pos = new Vector3(), scl = new Vector3(), up = new Vector3(0, 1, 0);
    let placed = 0, tries = 0;
    while (placed < count && tries < count * 20) {
      tries++;
      const x = this.centre.x + (rnd() - 0.5) * this.size, z = this.centre.z + (rnd() - 0.5) * this.size;
      const y = this.height(x, z);
      if (y < this.seaLevel + 1.5) continue;
      let nearRoad = false;
      for (const road of this.roads) { const n = road.nearest(x, z, 22); if (n) { nearRoad = true; break; } }
      if (nearRoad) continue;
      if (this.normal(x, z).y < 0.86) continue;
      const density = fbm(x * 0.0015, z * 0.0015, { octaves: 3, seed: 41 }) * 0.5 + 0.5;
      if (rnd() > density * density * 1.3) continue;
      const scale = 0.75 + rnd() * 0.7;
      pos.set(x, y, z); scl.set(scale, scale * (0.9 + rnd() * 0.3), scale);
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      m.compose(pos, q, scl);
      trunks.setMatrixAt(placed, m);
      leaves.setMatrixAt(placed, m);
      placed++;
    }
    trunks.count = placed; leaves.count = placed;
    trunks.castShadow = leaves.castShadow = true;
    trunks.receiveShadow = leaves.receiveShadow = true;
    this.scene.add(trunks, leaves);
    this.props.push(trunks, leaves);
  }

  dispose() {
    for (const [, c] of this.chunks) this._disposeChunk(c);
    this.chunks.clear();
    for (const m of [...this.roadMeshes, ...this.props]) this.scene.remove(m);
  }
}
