import { Builder, mat, KIND } from '../gfx/geometry.js';

const bark = mat(0x5a4332, 0.95), stone = mat(0x76746c, 0.9, 0, 0, KIND.GROUND);
const leaf = c => mat(c, 0.85, 0, 0, KIND.FOLIAGE);

function pine(detail) {
  const b = new Builder();
  b.cylinder([0, 2, 0], 0.32, 0.18, 4, detail ? 8 : 4, bark);
  const tiers = detail ? 6 : 2;
  for (let t = 0; t < tiers; t++) {
    const k = t / tiers, y = 2.6 + k * 7.4, r = (1 - k) * 2.9 + 0.5, h = detail ? 2.5 : 5;
    const colour = leaf(t % 2 ? 0x2c5138 : 0x335c3d);
    if (!detail) { b.lathe([0, y, 0], [[r, 0], [0.02, h]], 6, colour); continue; }
    // Ragged skirt of individual boughs.
    const points = 14;
    for (let s = 0; s < points; s++) {
      const a0 = (s / points) * Math.PI * 2 + t, am = a0 + Math.PI / points, a1 = a0 + (Math.PI * 2) / points;
      const P = (a, rad, yy) => [Math.cos(a) * rad, yy, -Math.sin(a) * rad];
      const tip = [0, y + h, 0], inner0 = P(a0, r * 0.62, y + 0.35), inner1 = P(a1, r * 0.62, y + 0.35), out = P(am, r, y - 0.25);
      b.quad(inner0, out, inner1, tip, colour);
    }
  }
  return b.data();
}

function broadleaf(detail) {
  const b = new Builder();
  b.cylinder([0, 1.8, 0], 0.34, 0.2, 3.6, detail ? 8 : 4, bark);
  if (detail) for (const [x, y, z] of [[1.3, 4.6, 0.3], [-1.1, 4.4, -0.6], [0.1, 4.8, 1.1]]) b.rod([0, 2.8, 0], [x, y, z], 0.11, bark, 5);
  const clumps = detail ? [[0, 6, 0, 2.3], [1.6, 4.9, 0.4, 1.6], [-1.5, 4.8, -0.7, 1.7], [0.2, 4.9, 1.5, 1.5], [0.3, 5.1, -1.5, 1.4], [-0.6, 6.6, 0.8, 1.3], [1, 6.3, -0.8, 1.3]] : [[0, 5.3, 0, 2.9]];
  clumps.forEach(([x, y, z, r], i) => b.blob([x, y, z], [r, r * 0.82, r], leaf(i % 2 ? 0x4a7436 : 0x3f682f), { rings: detail ? 7 : 4, segments: detail ? 11 : 6, jitter: 0.42, seed: i + 3 }));
  return b.data();
}

function palm(detail) {
  const b = new Builder();
  let prev = [0, 0, 0];
  for (let i = 1; i <= 6; i++) {
    const next = [Math.pow(i / 6, 2) * 1.2, i * 1.25, 0];
    b.rod(prev, next, 0.27 - i * 0.02, mat(i % 2 ? 0x75604a : 0x6a5642, 0.95), detail ? 8 : 4);
    prev = next;
  }
  const fronds = detail ? 11 : 6;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    let last = prev, width = 0.55;
    for (let s = 1; s <= 4; s++) {
      const r = s * 0.9, p = [prev[0] + dx * r, prev[1] + Math.sin(s * 0.62) * 1.1 - s * s * 0.09, prev[2] + dz * r];
      const w2 = s === 4 ? 0.04 : 0.6 - s * 0.06;
      b.quad([last[0] - dz * width, last[1] - 0.12, last[2] + dx * width], [p[0] - dz * w2, p[1] - 0.12, p[2] + dx * w2], p, last, leaf(0x4d7a34));
      b.quad(last, p, [p[0] + dz * w2, p[1] - 0.12, p[2] - dx * w2], [last[0] + dz * width, last[1] - 0.12, last[2] - dx * width], leaf(0x446e30));
      last = p; width = w2;
    }
  }
  return b.data();
}

function rock() {
  const b = new Builder();
  b.blob([0, 0.45, 0], [1.3, 0.95, 1.1], stone, { rings: 7, segments: 10, jitter: 0.55, seed: 9 });
  b.blob([0.9, 0.2, 0.5], [0.6, 0.5, 0.7], stone, { rings: 5, segments: 8, jitter: 0.6, seed: 4 });
  return b.data();
}

function bush() {
  const b = new Builder();
  [[0, 0.5, 0, 0.8], [0.65, 0.35, 0.2, 0.55], [-0.5, 0.35, -0.3, 0.6]].forEach(([x, y, z, r], i) => b.blob([x, y, z], [r, r * 0.75, r], leaf(0x46672f), { jitter: 0.6, seed: i + 11 }));
  return b.data();
}

function grass() {
  const b = new Builder();
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4, r = (i % 4) * 0.19, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.28 + (i % 3) * 0.12;
    const m = mat(i % 2 ? 0x6d8a3c : 0x80934a, 0.9, 0, 0, KIND.FOLIAGE), base = b.count;
    const n = [0, 1, 0];
    b.vertex([x - 0.045 * Math.sin(a), 0, z + 0.045 * Math.cos(a)], n, m);
    b.vertex([x + 0.045 * Math.sin(a), 0, z - 0.045 * Math.cos(a)], n, m);
    b.vertex([x + Math.cos(a) * 0.12, h, z + Math.sin(a) * 0.12], n, m);
    b.tri(base, base + 1, base + 2);
  }
  return b.data();
}

function house(wall, roof) {
  const b = new Builder(), w = mat(wall, 0.85), r = mat(roof, 0.6, 0.15), wood = mat(0x4a3426, 0.8);
  b.box([0, 1.9, 0], [8, 3.8, 6.4], w);
  const y = 3.8, ry = 6.1;
  b.quad([-4.5, y - 0.15, 3.8], [4.5, y - 0.15, 3.8], [4.5, ry, 0], [-4.5, ry, 0], r);
  b.quad([4.5, y - 0.15, -3.8], [-4.5, y - 0.15, -3.8], [-4.5, ry, 0], [4.5, ry, 0], r);
  for (const sx of [-4, 4]) b.quad([sx, y, 3.2 * Math.sign(sx)], [sx, y, -3.2 * Math.sign(sx)], [sx, ry - 0.3, 0], [sx, ry - 0.3, 0], w);
  b.rod([-4.55, ry, 0], [4.55, ry, 0], 0.16, wood);
  b.box([0, 1.15, 3.25], [1.2, 2.3, 0.12], wood);
  const glass = mat(0x26404f, 0.08, 0.6, 0, KIND.PLAIN), lit = mat(0xffd08a, 0.5, 0, 0.35);
  for (const [x, z, m] of [[-2.5, 3.22, lit], [2.5, 3.22, glass], [-2.5, -3.22, glass], [2.5, -3.22, lit]]) {
    b.box([x, 2, z], [1.5, 1.3, 0.08], wood);
    b.box([x, 2, z * 1.012], [1.3, 1.1, 0.08], m);
    b.box([x, 2, z * 1.022], [0.07, 1.1, 0.07], wood);
  }
  b.box([0, 2.9, 3.7], [3, 0.14, 1.2], r);
  b.box([2.6, 5.4, -1.4], [0.7, 1.6, 0.7], mat(0x6d4a3d, 0.9));
  return b.data();
}

function lamp() {
  const b = new Builder(), steel = mat(0x4b545c, 0.35, 0.8);
  b.cylinder([0, 3.5, 0], 0.15, 0.09, 7, 8, steel);
  b.rod([0, 6.9, 0], [1.7, 7.4, 0], 0.07, steel);
  b.box([1.9, 7.35, 0], [0.8, 0.18, 0.35], steel);
  b.box([1.9, 7.24, 0], [0.6, 0.05, 0.26], mat(0xffd9a0, 0.3, 0, 1.6));
  return b.data();
}

function rail() {
  const b = new Builder(), steel = mat(0xa7b0b5, 0.35, 0.85);
  for (const x of [-2, 2]) b.box([x, 0.4, 0], [0.12, 0.8, 0.14], steel);
  b.box([0, 0.72, 0.09], [4.15, 0.14, 0.07], steel);
  b.box([0, 0.57, 0.12], [4.15, 0.14, 0.05], steel);
  b.box([0, 0.45, 0.09], [4.15, 0.1, 0.07], steel);
  b.box([2, 0.7, 0.15], [0.12, 0.12, 0.03], mat(0xff8a1e, 0.4, 0, 0.8));
  return b.data();
}

function cone() {
  const b = new Builder();
  b.box([0, 0.04, 0], [0.6, 0.08, 0.6], mat(0x1d1f22, 0.8));
  b.lathe([0, 0, 0], [[0.23, 0.08], [0.16, 0.34], [0.13, 0.46, mat(0xf2f2ee, 0.5)], [0.08, 0.64, mat(0xff5a12, 0.55)], [0.04, 0.8]], 12, mat(0xff5a12, 0.55));
  return b.data();
}

export const prototypes = () => ({
  pine: pine(true), pineFar: pine(false), broadleaf: broadleaf(true), broadleafFar: broadleaf(false),
  palm: palm(true), palmFar: palm(false), rock: rock(), bush: bush(), grass: grass(),
  house0: house(0xe4ddcd, 0x3c4a55), house1: house(0xb9957a, 0x7a3128), house2: house(0x9fb0ae, 0x2f3a34),
  lamp: lamp(), rail: rail(), cone: cone()
});
