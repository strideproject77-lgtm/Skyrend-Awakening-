export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = a => Math.hypot(a[0], a[1], a[2]);
export const normalize = a => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Quaternions are [x, y, z, w].
export const quatYaw = yaw => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
export function quatRotate(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
export const quatInvRotate = (q, v) => quatRotate([-q[0], -q[1], -q[2], q[3]], v);
export function quatIntegrate(q, w, dt) {
  const [x, y, z, s] = q, h = dt / 2;
  const n = [
    x + h * (w[0] * s + w[1] * z - w[2] * y),
    y + h * (w[1] * s + w[2] * x - w[0] * z),
    z + h * (w[2] * s + w[0] * y - w[1] * x),
    s + h * (-w[0] * x - w[1] * y - w[2] * z)
  ];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l, n[3] / l];
}

// Column-major 4x4 matrices.
export const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export function multiply(a, b, out = new Float32Array(16)) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return out;
}
export function compose(p, q, s = [1, 1, 1]) {
  const x = quatRotate(q, [s[0], 0, 0]), y = quatRotate(q, [0, s[1], 0]), z = quatRotate(q, [0, 0, s[2]]);
  return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, p[0], p[1], p[2], 1]);
}
export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
export function ortho(half, near, far) {
  const nf = 1 / (near - far);
  return new Float32Array([1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, 2 * nf, 0, 0, 0, (far + near) * nf, 1]);
}
export function lookAt(eye, target, up = [0, 1, 0]) {
  const z = normalize(sub(eye, target)), x = normalize(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
export function frustumPlanes(m) {
  const row = i => [m[i], m[4 + i], m[8 + i], m[12 + i]];
  const w = row(3), planes = [];
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) {
    const r = row(i), p = [w[0] + s * r[0], w[1] + s * r[1], w[2] + s * r[2], w[3] + s * r[3]];
    const l = Math.hypot(p[0], p[1], p[2]) || 1;
    planes.push([p[0] / l, p[1] / l, p[2] / l, p[3] / l]);
  }
  return planes;
}
export const sphereVisible = (planes, x, y, z, r) => planes.every(p => p[0] * x + p[1] * y + p[2] * z + p[3] > -r);
