import { SURFACE } from '../world/terrain.js';

// Tyre marks, smoke/dust, rain streaks and race gates, drawn as lightweight batches.
export class Effects {
  constructor() {
    this.marks = new Float32Array(9000 * 6 * 4); this.markHead = 0; this.markCount = 0; this.lastMark = new Map();
    this.particles = [];
    this.smoke = new Float32Array(500 * 4);
    this.dust = new Float32Array(500 * 4);
    this.rain = new Float32Array(1400 * 2 * 4);
    this.gateData = new Float32Array(4000 * 4); this.gateCount = 0;
  }

  quad(target, at, a, b, c, d, alpha) {
    [a, b, c, a, c, d].forEach((p, i) => target.set([p[0], p[1], p[2], alpha], (at + i) * 4));
  }

  update(dt, cars, terrain, camera, rain) {
    cars.forEach((car, ci) => car.wheels.forEach((w, wi) => {
      const key = ci * 4 + wi;
      const sliding = w.contact && w.slide > 0.35 && car.speedKmh > 8;
      const hub = car.toWorld([w.local[0], w.local[1], w.local[2]]);
      const soft = w.surface === SURFACE.DIRT || w.surface === SURFACE.SAND || w.surface === SURFACE.GRASS;
      if ((sliding || (soft && w.contact && car.speedKmh > 25 && !w.front)) && this.particles.length < 480 && Math.random() < dt * 30) {
        this.particles.push({ p: [hub[0], hub[1] - 0.2, hub[2]], v: [(Math.random() - 0.5) * 1.5 + car.v[0] * 0.2, 0.6 + Math.random(), (Math.random() - 0.5) * 1.5 + car.v[2] * 0.2], life: 1.1, dust: soft });
      }
      if (!sliding || soft) { this.lastMark.delete(key); return; }
      const right = car.right(), half = car.spec.tyreWidth / 2;
      const y = terrain.height(hub[0], hub[2], hub[1] + 1) + 0.13;
      const edge = [[hub[0] - right[0] * half, y, hub[2] - right[2] * half], [hub[0] + right[0] * half, y, hub[2] + right[2] * half]];
      const last = this.lastMark.get(key);
      if (last && Math.hypot(edge[0][0] - last[0][0], edge[0][2] - last[0][2]) < 0.35) return;
      if (last && Math.hypot(edge[0][0] - last[0][0], edge[0][2] - last[0][2]) < 4) {
        this.quad(this.marks, this.markHead * 6, last[0], last[1], edge[1], edge[0], Math.min(0.8, w.slide * 0.5));
        this.markHead = (this.markHead + 1) % 9000;
        this.markCount = Math.min(9000, this.markCount + 1);
      }
      this.lastMark.set(key, edge);
    }));

    let smoke = 0, dust = 0;
    this.particles = this.particles.filter(q => (q.life -= dt) > 0);
    for (const q of this.particles) {
      for (let k = 0; k < 3; k++) q.p[k] += q.v[k] * dt;
      const data = q.dust ? this.dust : this.smoke, i = q.dust ? dust++ : smoke++;
      data.set([q.p[0], q.p[1], q.p[2], Math.min(1, q.life)], i * 4);
    }
    this.smokeCount = smoke; this.dustCount = dust;

    this.rainCount = 0;
    if (rain > 0.05) {
      this.fall = (this.fall ?? 0) + dt * 17;
      const n = Math.floor(1400 * rain), e = camera.eye;
      for (let i = 0; i < n; i++) {
        const h = k => Math.abs(Math.sin(i * k) * 43758.5453) % 1;
        const x = Math.floor(e[0] / 40) * 40 + h(12.9) * 40, z = Math.floor(e[2] / 40) * 40 + h(78.2) * 40;
        const wx = x + (x < e[0] - 20 ? 40 : x > e[0] + 20 ? -40 : 0), wz = z + (z < e[2] - 20 ? 40 : z > e[2] + 20 ? -40 : 0);
        const y = e[1] + 9 - ((h(37.7) * 18 + this.fall) % 18);
        this.rain.set([wx, y, wz, 0.1, wx + 0.06, y + 0.65, wz, 0.9], i * 8);
      }
      this.rainCount = n * 2;
    }
  }

  clearGate() { this.gateCount = 0; }

  // A glowing arch at the next checkpoint and a marker on the one after.
  gate(next, after, terrain) {
    let n = 0;
    for (const [point, size, alpha] of [[next, 9, 0.75], [after, 4, 0.3]]) {
      const y = terrain.height(point[0], point[1]);
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2, b = ((i + 1) / 40) * Math.PI * 2;
        const P = (t, r) => [point[0] + Math.cos(t) * r, y + 0.25, point[1] + Math.sin(t) * r];
        this.quad(this.gateData, n, P(a, size), P(b, size), P(b, size - 0.8), P(a, size - 0.8), alpha); n += 6;
      }
      for (const dx of [-1, 1]) {
        const x = point[0] + dx * size;
        this.gateData.set([x - 0.25, y, point[1], alpha, x + 0.25, y, point[1], alpha, x, y + size * 1.3, point[1], 0], n * 4); n += 3;
      }
    }
    this.gateCount = n;
  }

  batches(env) {
    const light = 0.15 + env.day * 0.85;
    return [
      { data: this.marks, count: this.markCount * 6, colour: [0.004, 0.004, 0.004, 0.85] },
      { data: this.smoke, count: this.smokeCount ?? 0, colour: [0.55 * light, 0.56 * light, 0.58 * light, 0.5], mode: 'points' },
      { data: this.dust, count: this.dustCount ?? 0, colour: [0.35 * light, 0.24 * light, 0.13 * light, 0.6], mode: 'points' },
      { data: this.gateData, count: this.gateCount, colour: [2.2, 1.5, 0.15, 1] },
      { data: this.rain, count: this.rainCount, colour: [0.6 * light, 0.68 * light, 0.8 * light, 0.4], mode: 'lines' }
    ];
  }
}
