import { buildCarGeometry } from './model.js';
import { compose, multiply, quatRotate, add } from '../core/math.js';
import { hex } from '../gfx/geometry.js';

export const FINISHES = Object.freeze({
  metallic: { params: [0.65, 0.34, 1, 0], flake: 0.3 },
  gloss: { params: [0.05, 0.22, 1, 0], flake: 0 },
  matte: { params: [0.25, 0.62, 0, 0], flake: 0 },
  chrome: { params: [1, 0.07, 0.6, 0], flake: 0 }
});

export class CarVisual {
  constructor(renderer, spec, setup) {
    this.renderer = renderer;
    this.spec = spec;
    const g = buildCarGeometry(spec, setup);
    this.cabin = g.cabin;
    this.meshes = Object.fromEntries(['body', 'glass', 'wheelRight', 'wheelLeft', 'caliperRight', 'caliperLeft', 'steering'].map(k => [k, renderer.mesh(g[k])]));
    this.setPaint(setup);
  }

  setPaint(setup) { this.paint = { colour: hex(setup.colour), ...(FINISHES[setup.finish] ?? FINISHES.metallic) }; }

  // Render items for the car in its current physical pose.
  items(car, { brake = 0, headOn = 0 } = {}) {
    const m = this.meshes, paint = this.paint;
    const origin = car.toWorld([0, -car.cgHeight + (this.spec.ride ?? 0), 0]);
    const model = compose(origin, car.q);
    const bounds = [car.p[0], car.p[1], car.p[2], 3.4];
    const list = [
      { mesh: m.body, model, paint, bounds, brake, headOn },
      { mesh: m.glass, model, paint, bounds, glass: true, castShadow: false }
    ];
    const s = this.cabin.steering, a = car.steerAngle * 4.5, c = Math.cos(a), sn = Math.sin(a);
    const wheelTilt = new Float32Array([c, sn, 0, 0, -sn, c, 0, 0, 0, 0, 1, 0, s[0], s[1], s[2], 1]);
    list.push({ mesh: m.steering, model: multiply(model, wheelTilt), bounds, castShadow: false });
    for (const w of car.wheels) {
      const drop = w.sag - w.compression;
      const hub = car.toWorld([w.local[0], w.local[1] - drop, w.local[2]]);
      const right = w.side > 0;
      const cs = Math.cos(w.steer / 2), ss = Math.sin(w.steer / 2);
      const q = mulQuat(car.q, [0, -ss, 0, cs]);
      const spin = mulQuat(q, [Math.sin(-w.spin / 2), 0, 0, Math.cos(-w.spin / 2)]);
      list.push({ mesh: right ? m.wheelRight : m.wheelLeft, model: compose(hub, spin), bounds });
      list.push({ mesh: right ? m.caliperRight : m.caliperLeft, model: compose(hub, q), bounds, castShadow: false });
    }
    return list;
  }

  lightPositions(car) {
    const z = -this.spec.length / 2 - 0.1;
    return [-1, 1].map(s => add(car.p, quatRotate(car.q, [s * this.spec.width * 0.32, 0.2, z])));
  }

  dispose() { for (const mesh of Object.values(this.meshes)) this.renderer.dispose(mesh); }
}

function mulQuat(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}
