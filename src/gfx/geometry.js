import { add, sub, cross, normalize, scale } from '../core/math.js';

// Vertex layout: position3, normal3, colour3, material4 (roughness, metallic, emissive, kind), uv2.
export const STRIDE = 15;
export const KIND = Object.freeze({ PLAIN: 0, PAINT: 1, GLASS: 2, ASPHALT: 3, GROUND: 4, FOLIAGE: 5, WINDOWS: 6, BRAKE: 7, HEAD: 8, CARBON: 9, DIRT: 10 });

export const hex = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255].map(c => Math.pow(c, 2.2));
export const mat = (colour, rough = 0.7, metal = 0, emissive = 0, kind = 0) => ({ c: typeof colour === 'number' ? hex(colour) : colour, m: [rough, metal, emissive, kind] });

export class Builder {
  constructor() { this.v = []; this.i = []; this.count = 0; }
  vertex(p, n, m, u = 0, v = 0) {
    this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], m.c[0], m.c[1], m.c[2], m.m[0], m.m[1], m.m[2], m.m[3], u, v);
    return this.count++;
  }
  // Winding is made to agree with the vertex normals, so two-sided lighting stays correct.
  tri(a, b, c) {
    const v = this.v, A = a * STRIDE, B = b * STRIDE, C = c * STRIDE;
    const ux = v[B] - v[A], uy = v[B + 1] - v[A + 1], uz = v[B + 2] - v[A + 2];
    const wx = v[C] - v[A], wy = v[C + 1] - v[A + 1], wz = v[C + 2] - v[A + 2];
    const nx = v[A + 3] + v[B + 3] + v[C + 3], ny = v[A + 4] + v[B + 4] + v[C + 4], nz = v[A + 5] + v[B + 5] + v[C + 5];
    if ((uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz < 0) this.i.push(a, c, b);
    else this.i.push(a, b, c);
  }
  // Flat quad, corners counter-clockwise as seen from the front.
  quad(a, b, c, d, m, uv) {
    let n = cross(sub(c, a), sub(d, b));
    n = normalize(n);
    const q = [a, b, c, d].map((p, k) => this.vertex(p, n, m, uv ? uv[k][0] : 0, uv ? uv[k][1] : 0));
    this.tri(q[0], q[1], q[2]); this.tri(q[0], q[2], q[3]);
  }
  // Box with optional top taper (tx, tz are top-face size factors) and yaw.
  box(c, size, m, { tx = 1, tz = 1, yaw = 0 } = {}) {
    const [w, h, d] = [size[0] / 2, size[1] / 2, size[2] / 2], cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x, y, z) => [c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs];
    const b = [P(-w, -h, -d), P(w, -h, -d), P(w, -h, d), P(-w, -h, d)];
    const t = [P(-w * tx, h, -d * tz), P(w * tx, h, -d * tz), P(w * tx, h, d * tz), P(-w * tx, h, d * tz)];
    this.quad(t[0], t[3], t[2], t[1], m);
    this.quad(b[0], b[1], b[2], b[3], m);
    this.quad(b[0], t[0], t[1], b[1], m);
    this.quad(b[1], t[1], t[2], b[2], m);
    this.quad(b[2], t[2], t[3], b[3], m);
    this.quad(b[3], t[3], t[0], b[0], m);
  }
  // Lathe around an axis. profile = [[radius, offsetAlongAxis, material?]].
  lathe(c, profile, segments, m, axis = 'y') {
    const map = (a, r, h) => axis === 'y' ? [r * Math.cos(a), h, -r * Math.sin(a)]
      : axis === 'x' ? [h, r * Math.cos(a), r * Math.sin(a)] : [r * Math.cos(a), r * Math.sin(a), h];
    for (let k = 0; k < profile.length - 1; k++) {
      const [r0, h0] = profile[k], [r1, h1, pm] = profile[k + 1];
      const use = pm || m, dr = r1 - r0, dh = h1 - h0, len = Math.hypot(dr, dh) || 1;
      const base = this.count;
      for (let s = 0; s <= segments; s++) {
        const a = (s / segments) * Math.PI * 2;
        const n = map(a, dh / len, -dr / len);
        this.vertex(add(c, map(a, r0, h0)), n, use, s / segments, 0);
        this.vertex(add(c, map(a, r1, h1)), n, use, s / segments, 1);
      }
      for (let s = 0; s < segments; s++) {
        const q = base + s * 2;
        this.tri(q, q + 2, q + 1); this.tri(q + 1, q + 2, q + 3);
      }
    }
  }
  cylinder(c, r0, r1, h, segments, m, axis = 'y') {
    this.lathe(c, [[0, -h / 2], [r0, -h / 2], [r1, h / 2], [0, h / 2]], segments, m, axis);
  }
  // Tube between two arbitrary points.
  rod(a, b, r, m, segments = 6) {
    const d = normalize(sub(b, a)), side = normalize(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, d);
    const base = this.count;
    for (let s = 0; s <= segments; s++) {
      const an = (s / segments) * Math.PI * 2, n = add(scale(side, Math.cos(an)), scale(up, Math.sin(an)));
      this.vertex(add(a, scale(n, r)), n, m); this.vertex(add(b, scale(n, r)), n, m);
    }
    for (let s = 0; s < segments; s++) {
      const q = base + s * 2;
      this.tri(q, q + 2, q + 1); this.tri(q + 1, q + 2, q + 3);
    }
  }
  // Noisy ellipsoid: foliage clumps, rocks, seats, heads.
  blob(c, r, m, { rings = 6, segments = 9, jitter = 0, seed = 1 } = {}) {
    const base = this.count;
    const rand = (i, j) => { const x = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return x - Math.floor(x); };
    for (let i = 0; i <= rings; i++) {
      const phi = (i / rings) * Math.PI;
      for (let j = 0; j <= segments; j++) {
        const th = (j / segments) * Math.PI * 2;
        const k = 1 + (i && i < rings ? (rand(i, j % segments) - 0.5) * jitter : 0);
        const d = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
        this.vertex([c[0] + d[0] * r[0] * k, c[1] + d[1] * r[1] * k, c[2] + d[2] * r[2] * k], normalize([d[0] / r[0], d[1] / r[1], d[2] / r[2]]), m);
      }
    }
    const row = segments + 1;
    for (let i = 0; i < rings; i++) for (let j = 0; j < segments; j++) {
      const a = base + i * row + j;
      this.tri(a, a + 1, a + row); this.tri(a + 1, a + row + 1, a + row);
    }
  }
  data() { return { vertices: new Float32Array(this.v), indices: new Uint32Array(this.i) }; }
}
