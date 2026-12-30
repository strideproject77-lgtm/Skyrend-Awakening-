// Small TSL helpers shared by materials.
import { fract, sin, float, mix } from 'three/tsl';

// Value noise in [0,1] from two TSL floats (hash-based, smooth interpolation).
export function noise2(x, y) {
  const fx = fract(x), fy = fract(y);
  const h = (a, b) => fract(sin(a.mul(127.1).add(b.mul(311.7))).mul(43758.5453));
  const xi = float(x).floor(), yi = float(y).floor();
  const a = h(xi, yi), b = h(xi.add(1), yi), c = h(xi, yi.add(1)), d = h(xi.add(1), yi.add(1));
  const u = fx.mul(fx).mul(float(3).sub(fx.mul(2))), v = fy.mul(fy).mul(float(3).sub(fy.mul(2)));
  return mix(mix(a, b, u), mix(c, d, u), v);
}
