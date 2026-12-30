import { Builder, mat, KIND } from '../gfx/geometry.js';
import { clamp } from '../core/math.js';
import { HALF, CELL } from './layout.js';
import { Terrain, SIZE, SURFACE } from './terrain.js';
import { prototypes } from './models.js';
import { placeScenery, buildCity, buildLandmarks, terrainColour } from './scenery.js';

const CHUNK_CELLS = 64;
const CHUNKS = (SIZE - 1) / CHUNK_CELLS;
const CHUNK = CHUNK_CELLS * CELL;
const PROP_GROUPS = { pine: 'pineFar', broadleaf: 'broadleafFar', palm: 'palmFar' };

export class World {
  // Built in stages so the page can repaint and show progress between them.
  static async create(renderer, progress) {
    const world = new World(renderer);
    await progress('Shaping the terrain', 5);
    world.terrain = new Terrain();
    await progress('Planting forests', 40);
    world.plant();
    await progress('Raising the city', 60);
    world.construct();
    await progress('Laying roads', 75);
    world.roadItems = world.buildRoadMeshes();
    world.water = renderer.mesh(world.buildWater());
    return world;
  }

  constructor(renderer) {
    this.renderer = renderer;
    this.chunks = new Map();
    this.propCentre = null;
    this.grassCentre = null;
  }

  plant() {
    const renderer = this.renderer;
    const { props, colliders, cones } = placeScenery(this.terrain);
    this.colliders = colliders;
    this.cones = cones.map(([x, z]) => ({ x, y: this.terrain.height(x, z), z, vx: 0, vy: 0, vz: 0, yaw: 0, tip: 0, live: false }));

    // Props are bucketed by chunk so the instance buffers can be rebuilt cheaply.
    this.buckets = {};
    for (const [type, list] of Object.entries(props)) {
      const map = (this.buckets[type] = new Map());
      for (const p of list) {
        const k = this.key(Math.floor((p[0] + HALF) / CHUNK), Math.floor((p[2] + HALF) / CHUNK));
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(p);
      }
    }
    this.lampPosts = (props.lamp ?? []).length;
    const protos = prototypes();
    this.protoMesh = {};
    for (const [name, data] of Object.entries(protos)) {
      this.protoMesh[name] = renderer.mesh(data);
      renderer.setInstances(this.protoMesh[name], new Float32Array(0));
    }
  }

  construct() {
    const renderer = this.renderer, colliders = this.colliders;
    this.cityBlocks = buildCity(this.terrain, colliders).map(b => ({ mesh: renderer.mesh(b.data), bounds: b.bounds }));
    const landmarks = buildLandmarks(this.terrain, colliders);
    this.landmarkItem = { mesh: renderer.mesh(landmarks.data) };
    this.turbines = landmarks.turbines;
    this.rotorMesh = renderer.mesh(landmarks.rotor);
  }

  key(i, j) { return i * 1000 + j; }

  buildRoadMeshes() {
    const items = [], t = this.terrain;
    this.terrain.roads.forEach((road, index) => {
      const s = road.samples, n = s.length, half = road.width / 2, dirt = road.type === 'dirt';
      const offsets = [-half - (dirt ? 0.6 : 2.2), -half, -half / 2, 0, half / 2, half, half + (dirt ? 0.6 : 2.2)];
      const lift = 0.07 + (index % 12) * 0.006;
      const tarmac = dirt ? mat(0x8d6c4b, 0.95, 0, 0, KIND.DIRT) : mat(0x303336, 0.82, 0, half, KIND.ASPHALT);
      const junction = mat(0x303336, 0.82, 0, 0.5, KIND.ASPHALT);
      const shoulder = mat(dirt ? 0x7f6a48 : 0x77746a, 0.95, 0, 0, KIND.DIRT);
      const total = road.closed ? n : n - 1;
      let distance = 0;
      for (let start = 0; start < total; start += 48) {
        const b = new Builder(), rows = [];
        const end = Math.min(total, start + 48);
        let cx = 0, cy = 0, cz = 0;
        for (let i = start; i <= end; i++) {
          const k = i % n, a = s[road.closed ? (i - 1 + n) % n : Math.max(0, i - 1)], c = s[road.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
          const tx = c[0] - a[0], tz = c[2] - a[2], l = Math.hypot(tx, tz) || 1, nx = -tz / l, nz = tx / l;
          if (i > start) distance += Math.hypot(s[k][0] - s[(i - 1) % n][0], s[k][2] - s[(i - 1) % n][2]);
          // Suppress lane paint where another road crosses.
          const crossing = this.terrain.roads.some(o => o !== road && o.type !== 'dirt' && this.touches(o, s[k][0], s[k][2], o.width / 2 + 1));
          rows.push({ crossing, p: offsets.map((o, q) => {
            const x = s[k][0] + nx * o, z = s[k][2] + nz * o, edge = q === 0 || q === offsets.length - 1;
            const deck = road.bridge[k] ? s[k][1] : -1e9;
            return [x, Math.max(deck, t.groundHeight(x, z)) + (edge ? 0.02 : lift), z];
          }), d: distance });
          cx += s[k][0]; cy += s[k][1]; cz += s[k][2];
        }
        for (let r = 0; r < rows.length - 1; r++) for (let q = 0; q < offsets.length - 1; q++) {
          const A = rows[r], B = rows[r + 1];
          const m = q === 0 || q === offsets.length - 2 ? shoulder : A.crossing ? junction : tarmac;
          const corners = [A.p[q], A.p[q + 1], B.p[q + 1], B.p[q]];
          const uv = [[offsets[q], A.d], [offsets[q + 1], A.d], [offsets[q + 1], B.d], [offsets[q], B.d]];
          const base = b.count;
          corners.forEach((p, v) => b.vertex(p, t.normal(p[0], p[2], p[1] + 1), m, uv[v][0], uv[v][1]));
          b.tri(base, base + 1, base + 2); b.tri(base, base + 2, base + 3);
        }
        const count = end - start + 1;
        items.push({ mesh: this.renderer.mesh(b.data()), bounds: [cx / count, cy / count, cz / count, 150], castShadow: false });
      }
    });
    return items;
  }

  touches(road, x, z, radius) {
    road.lookup ??= (() => {
      const set = new Map();
      for (const s of road.samples) {
        const k = this.key(Math.floor(s[0] / 16), Math.floor(s[2] / 16));
        if (!set.has(k)) set.set(k, []);
        set.get(k).push(s);
      }
      return set;
    })();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const s of road.lookup.get(this.key(Math.floor(x / 16) + i, Math.floor(z / 16) + j)) ?? []) if ((s[0] - x) ** 2 + (s[2] - z) ** 2 < radius * radius) return true;
    }
    return false;
  }

  buildChunk(ci, cj, step) {
    const b = new Builder(), t = this.terrain, n = CHUNK_CELLS / step;
    const i0 = ci * CHUNK_CELLS, j0 = cj * CHUNK_CELLS;
    let min = 1e9, max = -1e9;
    const vertex = (u, v, drop) => {
      const i = i0 + u * step, j = j0 + v * step, x = i * CELL - HALF, z = j * CELL - HALF, h = t.cellHeight(i, j);
      min = Math.min(min, h); max = Math.max(max, h);
      const d = CELL * step, nx = t.cellHeight(i - step, j) - t.cellHeight(i + step, j), nz = t.cellHeight(i, j - step) - t.cellHeight(i, j + step), l = Math.hypot(nx, 2 * d, nz);
      const surface = t.surface[Math.min(j, SIZE - 1) * SIZE + Math.min(i, SIZE - 1)];
      return b.vertex([x, h - drop, z], [nx / l, (2 * d) / l, nz / l], mat(terrainColour(surface, h, x, z), 0.95, 0, 0, KIND.GROUND));
    };
    const at = [];
    for (let v = 0; v <= n; v++) for (let u = 0; u <= n; u++) at.push(vertex(u, v, 0));
    for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) {
      const a = at[v * (n + 1) + u], c = at[(v + 1) * (n + 1) + u];
      b.tri(a, c, a + 1); b.tri(a + 1, c, c + 1);
    }
    // Skirts hide cracks between neighbouring detail levels.
    for (const edge of [k => [k, 0], k => [k, n], k => [0, k], k => [n, k]]) {
      let prev = null;
      for (let k = 0; k <= n; k++) {
        const [u, v] = edge(k), top = at[v * (n + 1) + u], low = vertex(u, v, 6 * step);
        if (prev) { b.tri(prev[0], prev[1], top); b.tri(top, prev[1], low); }
        prev = [top, low];
      }
    }
    const x = (ci + 0.5) * CHUNK - HALF, z = (cj + 0.5) * CHUNK - HALF;
    return { step, mesh: this.renderer.mesh(b.data()), bounds: [x, (min + max) / 2, z, Math.hypot(CHUNK * 0.72, (max - min) / 2 + 6)], castShadow: step === 1 && max - min > 12 };
  }

  buildWater() {
    const b = [], idx = [], n = 256, size = (HALF * 2) / n;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = i * size - HALF, z = j * size - HALF;
      b.push(x, -this.terrain.groundHeight(x, z), z);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, c = a + n + 1;
      if (Math.max(b[a * 3 + 1], b[a * 3 + 4], b[c * 3 + 1], b[c * 3 + 4]) < -0.6) continue;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    // Open ocean out to the horizon.
    let base = b.length / 3;
    for (const [x, z] of [[-7000, -7000], [-HALF, -7000], [-HALF, 7000], [-7000, 7000]]) b.push(x, 18, z);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    const vertices = new Float32Array((b.length / 3) * 15);
    for (let v = 0; v < b.length / 3; v++) vertices.set([b[v * 3], b[v * 3 + 1], b[v * 3 + 2]], v * 15);
    return { vertices, indices: new Uint32Array(idx) };
  }

  // Streams terrain chunks and refreshes prop instances around the focus point.
  update(focus, budget = 2) {
    const q = this.renderer.quality, range = Math.ceil(q.viewDistance / CHUNK);
    const ci = Math.floor((focus[0] + HALF) / CHUNK), cj = Math.floor((focus[2] + HALF) / CHUNK);
    const wanted = [];
    for (let i = ci - range; i <= ci + range; i++) for (let j = cj - range; j <= cj + range; j++) {
      if (i < 0 || j < 0 || i >= CHUNKS || j >= CHUNKS) continue;
      const d = Math.hypot((i + 0.5) * CHUNK - HALF - focus[0], (j + 0.5) * CHUNK - HALF - focus[2]);
      if (d > q.viewDistance + CHUNK) continue;
      const step = d < 330 ? 1 : d < 700 ? 2 : d < 1300 ? 4 : 8;
      wanted.push({ i, j, step, d, key: this.key(i, j) });
    }
    wanted.sort((a, b) => a.d - b.d);
    let built = 0;
    for (const w of wanted) {
      const existing = this.chunks.get(w.key);
      if (existing && existing.step === w.step) continue;
      if (built >= budget && (existing || w.d > 400)) continue;
      if (existing) this.renderer.dispose(existing.mesh);
      this.chunks.set(w.key, this.buildChunk(w.i, w.j, w.step));
      built++;
    }
    const keep = new Set(wanted.map(w => w.key));
    for (const [k, chunk] of this.chunks) if (!keep.has(k)) { this.renderer.dispose(chunk.mesh); this.chunks.delete(k); }

    if (!this.propCentre || Math.hypot(focus[0] - this.propCentre[0], focus[2] - this.propCentre[2]) > 40) this.refreshProps(focus);
    if (!this.grassCentre || Math.hypot(focus[0] - this.grassCentre[0], focus[2] - this.grassCentre[2]) > 14) this.refreshGrass(focus);
    return wanted.length;
  }

  refreshProps(focus) {
    this.propCentre = [...focus];
    const near = 130, far = this.renderer.quality.props;
    for (const [type, map] of Object.entries(this.buckets)) {
      const hi = [], lo = [], farType = PROP_GROUPS[type];
      const limit = type.startsWith('house') ? 1500 : type === 'bush' ? 170 : type === 'rail' || type === 'lamp' ? Math.min(450, far) : far;
      const reach = Math.ceil(limit / CHUNK) + 1;
      const ci = Math.floor((focus[0] + HALF) / CHUNK), cj = Math.floor((focus[2] + HALF) / CHUNK);
      for (let i = ci - reach; i <= ci + reach; i++) for (let j = cj - reach; j <= cj + reach; j++) {
        for (const p of map.get(this.key(i, j)) ?? []) {
          const d = Math.hypot(p[0] - focus[0], p[2] - focus[2]);
          if (d > limit) continue;
          (farType && d > near ? lo : hi).push(...p);
        }
      }
      this.renderer.setInstances(this.protoMesh[type], new Float32Array(hi));
      if (farType) this.renderer.setInstances(this.protoMesh[farType], new Float32Array(lo));
    }
  }

  refreshGrass(focus) {
    this.grassCentre = [...focus];
    const radius = this.renderer.quality.grass, out = [], step = 2.2, t = this.terrain;
    if (radius) {
      const gx = Math.round(focus[0] / step), gz = Math.round(focus[2] / step), n = Math.ceil(radius / step);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
        if (i * i + j * j > n * n) continue;
        const a = gx + i, c = gz + j, h1 = Math.abs(Math.sin(a * 12.9898 + c * 78.233) * 43758.5453) % 1, h2 = Math.abs(Math.sin(a * 39.425 + c * 11.135) * 24634.6345) % 1;
        const x = (a + h1 - 0.5) * step, z = (c + h2 - 0.5) * step;
        if (t.surfaceAt(x, z) !== SURFACE.GRASS || t.roadEdgeDistance(x, z) < 3) continue;
        const h = t.groundHeight(x, z);
        if (h < 0.8) continue;
        out.push(x, h - 0.03, z, h1 * 6.28, 0.8 + h2 * 0.9, 0.7 + h1 * 1.1, 0.8 + h2 * 0.9, (h2 - 0.5) * 0.35);
      }
    }
    this.renderer.setInstances(this.protoMesh.grass, new Float32Array(out));
  }

  // Knocked cones fly, tumble and come to rest.
  stepCones(dt, cars) {
    for (const c of this.cones) {
      for (const car of cars) {
        const dx = c.x - car.p[0], dz = c.z - car.p[2];
        if (dx * dx + dz * dz > 9 || Math.abs(c.y - car.p[1]) > 2) continue;
        const local = car.toLocal([dx, 0, dz]);
        if (Math.abs(local[0]) < car.spec.width / 2 + 0.3 && Math.abs(local[2]) < car.spec.length / 2 + 0.3) {
          const speed = Math.hypot(car.v[0], car.v[2]);
          if (speed < 0.5) continue;
          c.vx = car.v[0] * 1.15 + dx * 2; c.vz = car.v[2] * 1.15 + dz * 2; c.vy = 2 + speed * 0.12; c.live = true;
        }
      }
      if (!c.live) continue;
      c.vy -= 9.81 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.yaw += dt * 7;
      c.tip = Math.min(1, c.tip + dt * 5);
      const ground = this.terrain.height(c.x, c.z, c.y + 1);
      if (c.y < ground) {
        c.y = ground; c.vy = Math.abs(c.vy) * 0.3; c.vx *= 0.7; c.vz *= 0.7;
        if (Math.hypot(c.vx, c.vy, c.vz) < 0.6) c.live = false;
      }
    }
  }

  items(time, lampsOn) {
    const list = [this.landmarkItem, ...this.roadItems, ...this.chunks.values(), ...this.cityBlocks];
    for (const [name, mesh] of Object.entries(this.protoMesh)) {
      if (name === 'cone' || !mesh.instances) continue;
      list.push({ mesh, castShadow: !(name === 'grass' || name.endsWith('Far') || name === 'bush') });
    }
    const coneData = [];
    for (const c of this.cones) coneData.push(c.x, c.y + (c.tip && !c.live ? 0.08 : 0), c.z, c.yaw, 1, 1 - c.tip * 0.45, 1, 0);
    this.renderer.setInstances(this.protoMesh.cone, new Float32Array(coneData));
    list.push({ mesh: this.protoMesh.cone });
    this.turbines.forEach((p, i) => {
      const a = time * 0.9 + i, c = Math.cos(a), s = Math.sin(a);
      list.push({ mesh: this.rotorMesh, model: new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1]), bounds: [p[0], p[1], p[2], 25] });
    });
    return list;
  }

  clampToWorld(body) {
    const limit = HALF - 30;
    for (const k of [0, 2]) if (Math.abs(body.p[k]) > limit) { body.p[k] = clamp(body.p[k], -limit, limit); body.v[k] *= -0.3; }
  }
}
