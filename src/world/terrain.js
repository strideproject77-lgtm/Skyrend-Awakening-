import { fbm, noise2 } from '../core/noise.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { HALF, CELL, ROADS, RIVER, DISTRICTS } from './layout.js';

export const SURFACE = Object.freeze({ GRASS: 0, ASPHALT: 1, DIRT: 2, SAND: 3, ROCK: 4, SNOW: 5, PAVEMENT: 6 });
export const SIZE = (HALF * 2) / CELL + 1;

export function catmull(points, closed, spacing = CELL) {
  const n = points.length, out = [];
  const at = i => points[closed ? (i + n) % n : clamp(i, 0, n - 1)];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const steps = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / spacing));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  if (!closed) out.push([...points[n - 1]]);
  return out;
}

export function segmentDistance(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return [Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t), t];
}

export const coastLine = z => -1360 + (fbm(z * 0.0022, 3.7, 3, 5) - 0.5) * 260 - 90 * smoothstep(900, 1200, z) * (1 - smoothstep(1250, 1500, z));
const distanceSquared = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  let t = ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - ax - dx * t, ez = pz - az - dz * t;
  return ex * ex + ez * ez;
};
const RIVER_BOUNDS = RIVER.reduce((b, [x, z]) => [Math.min(b[0], x - 90), Math.max(b[1], x + 90), Math.min(b[2], z - 90), Math.max(b[3], z + 90)], [1e9, -1e9, 1e9, -1e9]);
// Exact within 90 m of the river; "far away" (1e9) anywhere else.
export const riverDistance = (x, z) => {
  if (x < RIVER_BOUNDS[0] || x > RIVER_BOUNDS[1] || z < RIVER_BOUNDS[2] || z > RIVER_BOUNDS[3]) return 1e9;
  let best = 1e18;
  for (let i = 0; i < RIVER.length - 1; i++) best = Math.min(best, distanceSquared(x, z, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]));
  return Math.sqrt(best);
};

function naturalHeight(x, z) {
  const inland = x - coastLine(z);
  let h = 6 + fbm(x * 0.0017, z * 0.0017, 4, 11) * 34 - 9 + (fbm(x * 0.011, z * 0.011, 3, 23) - 0.5) * 4;
  const north = smoothstep(-640, -1350, z) * smoothstep(-1250, -700, x);
  if (north > 0) {
    const ridge = 1 - Math.abs(fbm(x * 0.0022, z * 0.0022, 5, 47) * 2 - 1);
    h += north * (ridge * ridge * 210 + fbm(x * 0.009, z * 0.009, 4, 61) * 34 - 30);
  }
  h += smoothstep(1650, 2040, x) * 90 * fbm(x * 0.004, z * 0.004, 3, 9);
  const dune = 1 - smoothstep(260, 520, Math.hypot(x - 1100, z - 1180));
  h += dune * (Math.abs(noise2(x * 0.021, z * 0.013, 71) - 0.5) * 17 + noise2(x * 0.06, z * 0.06, 3) * 1.6);
  for (const d of DISTRICTS) {
    const level = d.id === 'city' ? 14 : d.id === 'village' ? 15 : null;
    if (level === null) continue;
    h = lerp(h, level, 1 - smoothstep(d.radius * 0.72, d.radius * 1.15, Math.hypot(x - d.x, z - d.z)));
  }
  // Beach shelf and sea floor.
  h = lerp(1.1 + clamp(inland, 0, 90) * 0.022, h, smoothstep(60, 330, inland));
  if (inland < 0) h = Math.max(-18, inland * 0.07 + 1.1);
  const river = riverDistance(x, z);
  if (river < 75 && z > -900) h = Math.min(h, lerp(-3.2, h, smoothstep(16, 75, river)));
  return h;
}

export class Terrain {
  constructor() {
    this.heights = new Float32Array(SIZE * SIZE);
    this.surface = new Uint8Array(SIZE * SIZE);
    this.roadDistance = new Float32Array(SIZE * SIZE).fill(1e9);
    const H = this.heights;
    for (let j = 0; j < SIZE; j += 2) for (let i = 0; i < SIZE; i += 2) H[j * SIZE + i] = naturalHeight(i * CELL - HALF, j * CELL - HALF);
    for (let j = 0; j < SIZE; j += 2) for (let i = 1; i < SIZE; i += 2) H[j * SIZE + i] = (H[j * SIZE + i - 1] + H[j * SIZE + i + 1]) / 2;
    for (let j = 1; j < SIZE; j += 2) for (let i = 0; i < SIZE; i++) H[j * SIZE + i] = (H[(j - 1) * SIZE + i] + H[(j + 1) * SIZE + i]) / 2;
    this.bridges = [];
    this.roads = [];
    this.buildRoads();
    this.bridgeCells = new Map();
    for (const s of this.bridges) {
      const reach = s.half + 1;
      for (let i = Math.floor((Math.min(s.a[0], s.b[0]) - reach) / 32); i <= Math.floor((Math.max(s.a[0], s.b[0]) + reach) / 32); i++)
        for (let j = Math.floor((Math.min(s.a[1], s.b[1]) - reach) / 32); j <= Math.floor((Math.max(s.a[1], s.b[1]) + reach) / 32); j++) {
          const k = i * 4096 + j;
          if (!this.bridgeCells.has(k)) this.bridgeCells.set(k, []);
          this.bridgeCells.get(k).push(s);
        }
    }
    this.classify();
  }

  buildRoads() {
    const base = Float32Array.from(this.heights);
    const roadHeight = new Float32Array(SIZE * SIZE);
    const blend = new Float32Array(SIZE * SIZE).fill(1e9);
    const sampleBase = (x, z) => base[clamp(Math.round((z + HALF) / CELL), 0, SIZE - 1) * SIZE + clamp(Math.round((x + HALF) / CELL), 0, SIZE - 1)];
    for (const def of ROADS) {
      const pts = catmull(def.points, def.closed);
      const n = pts.length, half = def.width / 2;
      const wet = pts.map(([x, z]) => riverDistance(x, z) < 70 && z > -900);
      const pins = pts.map(([x, z]) => {
        const k = clamp(Math.round((z + HALF) / CELL), 0, SIZE - 1) * SIZE + clamp(Math.round((x + HALF) / CELL), 0, SIZE - 1);
        return blend[k] < 2 ? roadHeight[k] : null;
      });
      let ys = pts.map(([x, z], i) => pins[i] ?? Math.max(3, wet[i] ? 8 : sampleBase(x, z)));
      const idx = i => def.closed ? (i + n) % n : clamp(i, 0, n - 1);
      for (let pass = 0; pass < 5; pass++) {
        const window = def.type === 'dirt' ? 4 : 16;
        ys = ys.map((_, i) => {
          if (pins[i] !== null) return pins[i];
          let s = 0;
          for (let k = -window; k <= window; k++) s += ys[idx(i + k)];
          return Math.max(3, s / (window * 2 + 1));
        });
      }
      const maxStep = (def.type === 'dirt' ? 0.18 : 0.11) * CELL;
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 1; i < n; i++) if (pins[i] === null) ys[i] = clamp(ys[i], ys[i - 1] - maxStep, ys[i - 1] + maxStep);
        for (let i = n - 2; i >= 0; i--) if (pins[i] === null) ys[i] = clamp(ys[i], ys[i + 1] - maxStep, ys[i + 1] + maxStep);
      }
      const road = { ...def, samples: pts.map(([x, z], i) => [x, ys[i], z]), bridge: wet };
      this.roads.push(road);

      for (let i = 0; i < n - (def.closed ? 0 : 1); i++) {
        const a = pts[i], b = pts[(i + 1) % n], ya = ys[i], yb = ys[(i + 1) % n];
        if (wet[i] || wet[(i + 1) % n]) { this.bridges.push({ a, b, ya, yb, half: half + 1 }); continue; }
        const reach = half + 34;
        const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach + HALF) / CELL)), i1 = Math.min(SIZE - 1, Math.ceil((Math.max(a[0], b[0]) + reach + HALF) / CELL));
        const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach + HALF) / CELL)), j1 = Math.min(SIZE - 1, Math.ceil((Math.max(a[1], b[1]) + reach + HALF) / CELL));
        for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
          const k = j * SIZE + ii, px = ii * CELL - HALF, pz = j * CELL - HALF;
          const dx = b[0] - a[0], dz = b[1] - a[1];
          let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1);
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const edge = Math.sqrt(distanceSquared(px, pz, a[0], a[1], b[0], b[1])) - half;
          if (edge < blend[k]) { blend[k] = edge; roadHeight[k] = lerp(ya, yb, t); }
          if (edge < this.roadDistance[k]) { this.roadDistance[k] = edge; this.surface[k] = def.type === 'dirt' ? SURFACE.DIRT : SURFACE.ASPHALT; }
        }
      }
    }
    for (let k = 0; k < this.heights.length; k++) {
      if (blend[k] < 34) this.heights[k] = lerp(roadHeight[k], base[k], smoothstep(6, 34, blend[k]));
    }
  }

  classify() {
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
      const k = j * SIZE + i, x = i * CELL - HALF, z = j * CELL - HALF, h = this.heights[k];
      if (this.roadDistance[k] <= 0.6) continue;
      const east = this.heights[j * SIZE + Math.min(SIZE - 1, i + 1)], south = this.heights[Math.min(SIZE - 1, j + 1) * SIZE + i];
      const slope = Math.hypot(east - h, south - h) / CELL;
      let s = SURFACE.GRASS;
      if (h < 3.4 && x < coastLine(z) + 190) s = SURFACE.SAND;
      else if (h > 150) s = SURFACE.SNOW;
      else if (slope > 0.75) s = SURFACE.ROCK;
      else if (Math.hypot(x - 1100, z - 1180) < 400 + noise2(x * 0.02, z * 0.02, 5) * 80) s = SURFACE.SAND;
      else if (x > -125 && x < 485 && z > -45 && z < 565) s = SURFACE.PAVEMENT;
      this.surface[k] = s;
    }
  }

  cellHeight(i, j) { return this.heights[clamp(j, 0, SIZE - 1) * SIZE + clamp(i, 0, SIZE - 1)]; }

  // Matches the render mesh triangulation exactly, so wheels touch what the player sees.
  groundHeight(x, z) {
    const gx = clamp((x + HALF) / CELL, 0, SIZE - 1.001), gz = clamp((z + HALF) / CELL, 0, SIZE - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const h10 = this.cellHeight(i + 1, j), h01 = this.cellHeight(i, j + 1);
    if (fx + fz <= 1) { const h00 = this.cellHeight(i, j); return h00 + (h10 - h00) * fx + (h01 - h00) * fz; }
    const h11 = this.cellHeight(i + 1, j + 1);
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  bridgeAt(x, z) {
    const near = this.bridgeCells?.get(Math.floor(x / 32) * 4096 + Math.floor(z / 32));
    if (!near) return null;
    for (const b of near) {
      const [d, t] = segmentDistance(x, z, b.a, b.b);
      if (d <= b.half) return lerp(b.ya, b.yb, t);
    }
    return null;
  }

  // Drivable surface height; `from` is the query height, so a bridge deck is ignored from underneath.
  height(x, z, from = 1e9) {
    const ground = this.groundHeight(x, z);
    const deck = this.bridgeAt(x, z);
    return deck !== null && from > deck - 1.6 ? Math.max(ground, deck) : ground;
  }

  normal(x, z, from = 1e9) {
    const e = 1.2;
    const nx = this.height(x - e, z, from) - this.height(x + e, z, from), nz = this.height(x, z - e, from) - this.height(x, z + e, from);
    const l = Math.hypot(nx, 2 * e, nz);
    return [nx / l, (2 * e) / l, nz / l];
  }

  surfaceAt(x, z) {
    if (this.bridgeAt(x, z) !== null) return SURFACE.ASPHALT;
    const i = clamp(Math.round((x + HALF) / CELL), 0, SIZE - 1), j = clamp(Math.round((z + HALF) / CELL), 0, SIZE - 1);
    return this.surface[j * SIZE + i];
  }

  roadEdgeDistance(x, z) {
    const i = clamp(Math.round((x + HALF) / CELL), 0, SIZE - 1), j = clamp(Math.round((z + HALF) / CELL), 0, SIZE - 1);
    return this.roadDistance[j * SIZE + i];
  }

  nearestRoadPoint(x, z) {
    let best = null, bestD = 1e18;
    for (const road of this.roads) for (let i = 0; i < road.samples.length; i++) {
      const s = road.samples[i], d = (s[0] - x) ** 2 + (s[2] - z) ** 2;
      if (d < bestD) {
        bestD = d;
        const j = Math.min(road.samples.length - 1, i + 1), k = j === i ? i - 1 : i;
        const a = road.samples[k], b = road.samples[k + 1];
        best = { position: s, road, index: i, yaw: Math.atan2(-(b[0] - a[0]), -(b[2] - a[2])) };
      }
    }
    return best;
  }
}
