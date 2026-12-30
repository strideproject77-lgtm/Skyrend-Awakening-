import { rng, noise2 } from '../core/noise.js';
import { Builder, mat, KIND } from '../gfx/geometry.js';
import { SURFACE, coastLine, riverDistance } from './terrain.js';
import { HALF, LANDMARKS } from './layout.js';

const BUCKET = 32;
export class Colliders {
  constructor() { this.cells = new Map(); }
  insert(c, minX, maxX, minZ, maxZ) {
    for (let i = Math.floor(minX / BUCKET); i <= Math.floor(maxX / BUCKET); i++) for (let j = Math.floor(minZ / BUCKET); j <= Math.floor(maxZ / BUCKET); j++) {
      const k = i * 4096 + j;
      if (!this.cells.has(k)) this.cells.set(k, []);
      this.cells.get(k).push(c);
    }
  }
  circle(x, z, r, top = 1e9) { this.insert({ x, z, r, top }, x - r, x + r, z - r, z + r); }
  box(x, z, hx, hz, yaw = 0, top = 1e9) {
    const e = Math.hypot(hx, hz);
    this.insert({ x, z, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw), top }, x - e, x + e, z - e, z + e);
  }
  near(x, z) { return this.cells.get(Math.floor(x / BUCKET) * 4096 + Math.floor(z / BUCKET)) ?? []; }
  // Push-out vector for a circle of radius r, or null.
  hit(x, y, z, r) {
    for (const c of this.near(x, z)) {
      if (y > c.top) continue;
      if (c.r !== undefined) {
        const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), depth = r + c.r - d;
        if (depth > 0 && d > 1e-5) return { nx: dx / d, nz: dz / d, depth };
      } else {
        const dx = x - c.x, dz = z - c.z;
        const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
        const px = Math.max(-c.hx, Math.min(c.hx, lx)), pz = Math.max(-c.hz, Math.min(c.hz, lz));
        let ex = lx - px, ez = lz - pz, d = Math.hypot(ex, ez), depth = r - d;
        if (depth <= 0) continue;
        if (d < 1e-5) {
          const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz);
          if (ox < oz) { ex = Math.sign(lx) || 1; ez = 0; depth = ox + r; } else { ex = 0; ez = Math.sign(lz) || 1; depth = oz + r; }
          d = 1;
        }
        const nx = ex / d, nz = ez / d;
        return { nx: nx * c.cos + nz * c.sin, nz: -nx * c.sin + nz * c.cos, depth };
      }
    }
    return null;
  }
}

// Deterministic placement of every prop: the same world for every player and session.
export function placeScenery(terrain) {
  const colliders = new Colliders();
  const props = {};
  const add = (type, x, y, z, yaw = 0, s = 1, tint = 0, sy = s) => (props[type] ??= []).push([x, y, z, yaw, s, sy, s, tint]);
  const R = rng(90210);
  const nearLandmark = (x, z) => LANDMARKS.some(l => Math.hypot(x - l.x, z - l.z) < 30);

  // Vegetation on a jittered lattice; density follows the district.
  const step = 11;
  for (let gz = -HALF + step; gz < HALF; gz += step) for (let gx = -HALF + step; gx < HALF; gx += step) {
    const x = gx + (R() - 0.5) * step, z = gz + (R() - 0.5) * step, roll = R(), size = 0.75 + R() * 0.65, yaw = R() * 6.283, tint = (R() - 0.5) * 0.3;
    if (terrain.roadEdgeDistance(x, z) < 5.5 || nearLandmark(x, z) || terrain.bridgeAt(x, z) !== null) continue;
    const h = terrain.groundHeight(x, z), surface = terrain.surfaceAt(x, z);
    if (h < 0.6 || surface === SURFACE.PAVEMENT || surface === SURFACE.SNOW) continue;
    if (Math.hypot(x + 760, z + 200) < 130) continue;
    const forest = Math.hypot(x - 1150, z + 150) < 540, cluster = noise2(x * 0.012, z * 0.012, 8);
    const density = forest ? 0.62 : cluster > 0.62 ? 0.36 : 0.035;
    if (surface === SURFACE.SAND) {
      if (x < coastLine(z) + 210 && roll < 0.045) { add('palm', x, h - 0.1, z, yaw, size, tint); colliders.circle(x, z, 0.35 * size); }
      else if (roll > 0.985) { add('rock', x, h - 0.2, z, yaw, size, tint); colliders.circle(x, z, 1.1 * size, h + 1.2 * size); }
      continue;
    }
    if (surface === SURFACE.ROCK) {
      if (roll < 0.12) { add('rock', x, h - 0.5, z, yaw, size * 2, tint); colliders.circle(x, z, 2 * size, h + 2 * size); }
      continue;
    }
    if (roll < density) {
      const type = h > 55 || (forest && cluster > 0.42) ? 'pine' : 'broadleaf';
      add(type, x, h - 0.15, z, yaw, size, tint);
      colliders.circle(x, z, 0.33 * size);
    } else if (roll > 0.955) add('bush', x, h - 0.1, z, yaw, size, tint);
    else if (roll > 0.947) { add('rock', x, h - 0.35, z, yaw, size * 0.8, tint); colliders.circle(x, z, 0.85 * size, h + size); }
  }

  // Village houses around the square.
  const V = rng(515);
  for (let ring = 0, n = 0; ring < 2; ring++) {
    const count = ring ? 16 : 9, radius = ring ? 112 : 58;
    for (let i = 0; i < count; i++, n++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.2, x = -760 + Math.cos(a) * radius, z = -200 + Math.sin(a) * radius;
      if (terrain.roadEdgeDistance(x, z) < 9) continue;
      const yaw = Math.atan2(-Math.cos(a), -Math.sin(a)) + (V() - 0.5) * 0.3, h = terrain.groundHeight(x, z);
      add(`house${n % 3}`, x, h - 0.1, z, yaw, 1);
      colliders.box(x, z, 4, 3.2, yaw);
    }
  }

  // Street furniture and mountain guardrails follow the road splines.
  const cones = [];
  for (const road of terrain.roads) {
    const s = road.samples;
    for (let i = 2; i < s.length - 2; i++) {
      const a = s[i - 1], b = s[i + 1], tx = b[0] - a[0], tz = b[2] - a[2], l = Math.hypot(tx, tz) || 1;
      const nx = -tz / l, nz = tx / l, yaw = Math.atan2(-tz, tx), half = road.width / 2;
      const [x, y, z] = s[i];
      if (road.bridge[i]) {
        for (const side of [-1, 1]) {
          const px = x + nx * side * (half + 0.6), pz = z + nz * side * (half + 0.6);
          add('rail', px, y, pz, side < 0 ? yaw : yaw + Math.PI, 1);
          colliders.box(px, pz, 2.1, 0.15, yaw, y + 1.6);
        }
        continue;
      }
      if (road.type === 'dirt') continue;
      if ((road.type === 'street' && i % 9 === 0) || (road.type === 'highway' && i % 17 === 0)) {
        const side = Math.floor(i / (road.type === 'street' ? 9 : 17)) % 2 ? 1 : -1;
        const px = x + nx * side * (half + 1.8), pz = z + nz * side * (half + 1.8);
        if (terrain.roadEdgeDistance(px, pz) > 0.8) {
          add('lamp', px, terrain.height(px, pz), pz, Math.atan2(nz * side, -nx * side), 1);
          colliders.circle(px, pz, 0.18);
        }
      }
      if (road.id === 'mountain-pass' || road.id === 'ridge-road') {
        for (const side of [-1, 1]) {
          if (terrain.groundHeight(x + nx * side * (half + 17), z + nz * side * (half + 17)) > y - 2.2) continue;
          const px = x + nx * side * (half + 1.4), pz = z + nz * side * (half + 1.4);
          add('rail', px, terrain.groundHeight(px, pz), pz, side < 0 ? yaw : yaw + Math.PI, 1);
          colliders.box(px, pz, 2.1, 0.15, yaw, terrain.groundHeight(px, pz) + 1.6);
        }
      }
    }
  }
  // Cones: knock-over objects around the plaza and the off-road camp.
  for (let i = 0; i < 10; i++) cones.push([186.5, 215 - i * 7], [173.5, 215 - i * 7]);
  for (let i = 0; i < 16; i++) cones.push([1100 + Math.cos(i * 0.39) * 26, 1180 + Math.sin(i * 0.39) * 26]);
  return { props, colliders, cones };
}

// City blocks between the street grid, merged into one mesh per block.
export function buildCity(terrain, colliders) {
  const R = rng(4242), blocks = [];
  const walls = [0x8b969c, 0xb6a890, 0x5d6d7a, 0xc9c4b8, 0x6f5d55, 0x45525c];
  const xs = [-100, 40, 180, 320, 460], zs = [-20, 120, 260, 400, 540];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const b = new Builder(), cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
    const paving = mat(0x8d8b84, 0.9, 0, 0, KIND.GROUND);
    const downtown = 1 - Math.min(1, Math.hypot(cx - 180, cz - 260) / 300);
    const park = (i === 2 && j === 1) || (i === 0 && j === 3);
    let maxH = 12;
    if (!park) for (const [ox, oz] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) {
      const x = cx + ox + (R() - 0.5) * 6, z = cz + oz + (R() - 0.5) * 6;
      const w = 30 + R() * 14, d = 30 + R() * 14, h = 9 + R() * 18 + downtown * R() * 95;
      if (terrain.roadEdgeDistance(x, z) < 8) continue;
      maxH = Math.max(maxH, h + 8);
      const y = terrain.groundHeight(x, z) - 0.5;
      const wall = mat(walls[Math.floor(R() * walls.length)], 0.75, 0.05, 0, KIND.WINDOWS);
      b.box([x, y + 2.3, z], [w, 4.6, d], mat(0x23303a, 0.15, 0.6));
      b.box([x, y + 4.9, z], [w + 1.6, 0.6, d + 1.6], paving);
      const main = h > 40 ? h * 0.68 : h;
      b.box([x, y + 5.2 + main / 2, z], [w, main, d], wall);
      let top = y + 5.2 + main, tw = w, td = d;
      if (h > 40) { tw = w * 0.68; td = d * 0.68; b.box([x, top + (h - main) / 2, z], [tw, h - main, td], wall); top += h - main; }
      b.box([x, top + 0.4, z], [tw + 0.5, 0.8, td + 0.5], paving);
      for (let u = 0; u < 3; u++) b.box([x + (R() - 0.5) * tw * 0.6, top + 1.5, z + (R() - 0.5) * td * 0.6], [2 + R() * 4, 1.4 + R(), 2 + R() * 4], mat(0x70767b, 0.5, 0.5));
      if (h > 60) b.rod([x, top, z], [x, top + 12, z], 0.2, mat(0xc0392b, 0.4, 0.3, 0.6));
      colliders.box(x, z, w / 2, d / 2);
    }
    if (park) {
      for (let k = 0; k < 14; k++) {
        const x = cx + (R() - 0.5) * 100, z = cz + (R() - 0.5) * 100, y = terrain.groundHeight(x, z);
        b.cylinder([x, y + 1.5, z], 0.25, 0.18, 3, 7, mat(0x5a4332, 0.95));
        b.blob([x, y + 4.2, z], [2.4, 2, 2.4], mat(k % 2 ? 0x4a7436 : 0x55803a, 0.85, 0, 0, KIND.FOLIAGE), { jitter: 0.4, seed: k + 1 });
        colliders.circle(x, z, 0.3);
      }
    }
    if (b.count) blocks.push({ data: b.data(), bounds: [cx, 20 + maxH / 2, cz, Math.hypot(100, maxH / 2 + 20)] });
  }
  return blocks;
}

export function buildLandmarks(terrain, colliders) {
  const b = new Builder(), white = mat(0xe9e6dc, 0.7), red = mat(0xb3342a, 0.5), steel = mat(0x8d969c, 0.35, 0.8);
  // Lighthouse.
  let x = -1402, z = 1180, y = Math.max(0.5, terrain.groundHeight(x, z));
  for (let i = 0; i < 5; i++) b.cylinder([x, y + 3 + i * 6, z], 4.2 - i * 0.45, 3.75 - i * 0.45, 6, 16, i % 2 ? red : white);
  b.cylinder([x, y + 31, z], 2.8, 2.8, 0.5, 16, steel);
  b.cylinder([x, y + 33, z], 1.5, 1.5, 3.4, 12, mat(0xfff2b0, 0.2, 0, 3));
  b.cylinder([x, y + 35.6, z], 2.2, 0.1, 1.8, 12, red);
  colliders.circle(x, z, 4.3);
  // Summit observatory.
  x = 352; z = -1585; y = terrain.groundHeight(x, z);
  b.cylinder([x, y + 4, z], 7, 6.5, 10, 20, white);
  b.blob([x, y + 9, z], [6.5, 5, 6.5], mat(0xb9c4cc, 0.2, 0.8), { rings: 10, segments: 20 });
  colliders.circle(x, z, 7);
  // Radio mast.
  for (let i = 0; i < 9; i++) {
    const r0 = 4 - i * 0.38, r1 = 4 - (i + 1) * 0.38, y0 = y + i * 6, mx = x + 24;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      b.rod([mx + sx * r0, y0, z + sz * r0], [mx + sx * r1, y0 + 6, z + sz * r1], 0.14, i % 2 ? red : white, 4);
      b.rod([mx + sx * r0, y0, z + sz * r0], [mx - sz * r1, y0 + 6, z + sx * r1], 0.07, steel, 3);
    }
  }
  colliders.circle(x + 24, z, 4.2);
  // Bridge deck structure and piers.
  for (const s of terrain.bridges) {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz), mx = (s.a[0] + s.b[0]) / 2, mz = (s.a[1] + s.b[1]) / 2, my = (s.ya + s.yb) / 2;
    b.box([mx, my - 0.75, mz], [s.half * 2 + 0.6, 1.2, l + 0.4], mat(0x8f918c, 0.85, 0, 0, KIND.GROUND), { yaw });
    if (Math.round(mz / 4) % 6 === 0) {
      const g = terrain.groundHeight(mx, mz);
      if (my - g > 3) b.box([mx, (my + g - 4) / 2, mz], [s.half * 1.2, my - g + 1, 2.2], mat(0x9a9b95, 0.9), { yaw });
    }
  }
  // Start gantries at the plaza.
  for (const gz of [150]) {
    const gy = terrain.groundHeight(180, gz);
    for (const side of [-1, 1]) { b.box([180 + side * 7.6, gy + 3.2, gz], [0.5, 6.4, 0.5], steel); colliders.box(180 + side * 7.6, gz, 0.3, 0.3); }
    b.box([180, gy + 6.6, gz], [15.7, 1.2, 0.6], mat(0x10151c, 0.5));
    for (let i = 0; i < 14; i++) b.box([173 + i * 1.08, gy + 6.6, gz + 0.32], [0.55, 0.55, 0.05], mat(i % 2 ? 0x29d3c4 : 0xf2f2ee, 0.5, 0, 0.5));
  }
  // Wind turbines: towers here, rotors animate separately.
  const turbines = [];
  for (const [tx, tz] of [[1520, -820], [1585, -940], [1500, -1060], [1310, -990]]) {
    const ty = terrain.groundHeight(tx, tz);
    b.cylinder([tx, ty + 24, tz], 1.7, 0.9, 50, 14, white);
    b.box([tx, ty + 49.5, tz + 0.5], [2, 2, 4.5], white);
    colliders.circle(tx, tz, 1.8);
    turbines.push([tx, ty + 49.5, tz + 3.1]);
  }
  const rotor = new Builder();
  rotor.blob([0, 0, 0], [0.9, 0.9, 1.1], white);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), P = (r, w) => [c * r - s * w, s * r + c * w, 0];
    rotor.quad(P(0.8, -0.7), P(22, -0.12), P(22, 0.18), P(3, 1.5), white);
  }
  return { data: b.data(), turbines, rotor: rotor.data() };
}

export const terrainColour = (surface, h, x, z) => {
  const n = noise2(x * 0.02, z * 0.02, 19);
  switch (surface) {
    case SURFACE.SAND: return x > 0 ? (n > 0.5 ? 0xb07a4a : 0xa56f43) : 0xcdb98a;
    case SURFACE.ROCK: return 0x6e675c;
    case SURFACE.SNOW: return 0xdfe6ea;
    case SURFACE.DIRT: return 0x8a6a4a;
    case SURFACE.PAVEMENT: return 0x8a8a85;
    case SURFACE.ASPHALT: return 0x6c6a62;
    default:
      if (h > 90) return n > 0.5 ? 0x6d7350 : 0x77725a;
      if (riverDistance(x, z) < 34 && z > -900) return 0x7d7458;
      return n > 0.66 ? 0x7f8a45 : n > 0.4 ? 0x587a38 : 0x4b6e33;
  }
};
