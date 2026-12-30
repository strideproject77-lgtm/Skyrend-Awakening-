import { Builder, mat, hex, KIND } from '../gfx/geometry.js';
import { add, sub, cross, normalize, scale, dot, lerp, clamp } from '../core/math.js';

const paint = mat([0.5, 0.5, 0.5], 0.3, 0.5, 0, KIND.PAINT);
const glass = mat([0.02, 0.035, 0.045], 0.05, 0, 0, KIND.GLASS);
const carbon = mat(0x22262b, 0.38, 0.45, 0, KIND.CARBON);
const black = mat(0x0b0c0e, 0.75);
const gloss = mat(0x0a0b0d, 0.15, 0.3);
const chrome = mat(0xcfd6dc, 0.12, 1);
const leather = mat(0x241c18, 0.6);
const head = mat(0xdcefff, 0.15, 0.2, 0, KIND.HEAD);
const tail = mat(0xe01020, 0.2, 0.1, 0, KIND.BRAKE);

const spline = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);

export function sampleStation(spec, u) {
  const s = spec.stations;
  let i = 0;
  while (i < s.length - 2 && u > s[i + 1][0]) i++;
  const t = clamp((u - s[i][0]) / (s[i + 1][0] - s[i][0]), 0, 1);
  const at = k => s[clamp(k, 0, s.length - 1)];
  return [1, 2, 3, 4, 5].map(c => {
    const v = spline(at(i - 1)[c], at(i)[c], at(i + 1)[c], at(i + 2)[c], t);
    // Keep the spline from overshooting its control stations.
    return clamp(v, Math.min(at(i)[c], at(i + 1)[c]) - 0.015, Math.max(at(i)[c], at(i + 1)[c]) + 0.015);
  });
}

function bodyShell(b, spec) {
  const L = spec.length, scaleW = spec.width / 2, SLICES = 72;
  const R = spec.wheelRadius + 0.065, axles = [-spec.wheelbase / 2, spec.wheelbase / 2];
  const slices = [];
  for (let k = 0; k <= SLICES; k++) {
    const u = k / SLICES, z = (u - 0.5) * L;
    let [w, sill, belt, centre, roof] = sampleStation(spec, u);
    w = Math.min(w, 1.04) * scaleW; roof = Math.min(roof * scaleW, w * 0.88);
    let arch = 0, flare = 0;
    for (const a of axles) {
      const d = Math.abs(z - a);
      if (d < R) { arch = Math.max(arch, spec.wheelRadius + Math.sqrt(R * R - d * d)); }
      flare = Math.max(flare, 1 - Math.min(1, d / (R * 1.5)));
    }
    const lift = y => (arch ? Math.max(y, arch) : y);
    const inner = Math.min(w * 0.8, spec.track / 2 - spec.tyreWidth / 2 - 0.06);
    const out = w * (1 + flare * 0.035);
    slices.push({ z, greenhouse: centre - belt, centre, belt, roof, w: out, pts: [
      [0, sill], [inner, sill], [inner + 0.002, lift(sill)], [out * 0.965, lift(sill + 0.1)],
      [out, Math.max(lerp(sill, belt, 0.55), arch + 0.035)], [out * 0.975, Math.max(belt - 0.075, arch + 0.07)],
      [w * 0.9, Math.max(belt, arch + 0.09)], [roof, Math.max(centre - 0.045, arch + 0.1)],
      [roof * 0.62, Math.max(centre - 0.008, arch + 0.11)], [0, Math.max(centre, arch + 0.11)]
    ].map(([x, y]) => [x, y, z]) });
  }
  const count = slices[0].pts.length;
  const dir = (s, j) => normalize(sub(s.pts[j + 1], s.pts[j]));
  const normalAt = (k, j, end, side) => {
    const s = slices[k];
    let d = [0, 0, 0];
    const base = dir(s, j), nb = end ? j + 1 : j - 1;
    d = base;
    if (nb >= 0 && nb < count - 1) { const o = dir(s, nb); if (dot(o, base) > 0.72) d = normalize(add(base, o)); }
    const p = end ? j + 1 : j;
    const along = sub(slices[Math.min(SLICES, k + 1)].pts[p], slices[Math.max(0, k - 1)].pts[p]);
    let n = normalize(cross(d, along));
    // Outward for the right-hand half.
    const out = [d[1], -d[0], 0];
    if (dot(n, out) < 0) n = scale(n, -1);
    return [n[0] * side, n[1], n[2]];
  };
  const roofStations = slices.filter(s => s.greenhouse > 0.3);
  const cabinMid = roofStations.length ? (roofStations[0].z + roofStations.at(-1).z) / 2 : 0;
  for (const side of [1, -1]) for (let k = 0; k < SLICES; k++) {
    const A = slices[k], B = slices[k + 1];
    const slope = (B.centre - A.centre) / (B.z - A.z), green = Math.min(A.greenhouse, B.greenhouse);
    for (let j = 0; j < count - 1; j++) {
      let m = paint;
      if (j < 2) m = black;
      else if (j === 2) m = carbon;
      else if (j === 6 && green > 0.2) m = Math.abs(A.z - cabinMid - 0.08) < 0.055 ? gloss : glass;
      else if (j === 8 && green > 0.09 && Math.abs(slope) > 0.17) m = glass;
      const q = [[k, j, false], [k, j + 1, true], [k + 1, j + 1, true], [k + 1, j, false]].map(([sk, pj, end]) => {
        const p = slices[sk].pts[pj];
        return b.vertex([p[0] * side, p[1], p[2]], normalAt(sk, j, end, side), m);
      });
      b.tri(q[0], q[1], q[2]); b.tri(q[0], q[2], q[3]);
    }
  }
  // Close the nose and tail.
  for (const [s, n] of [[slices[0], [0, 0, -1]], [slices[SLICES], [0, 0, 1]]]) {
    const ring = [...s.pts, ...s.pts.slice(1, -1).reverse().map(p => [-p[0], p[1], p[2]])];
    const mid = b.vertex([0, (s.pts[0][1] + s.pts[9][1]) / 2, s.z], n, paint);
    const ids = ring.map(p => b.vertex(p, n, paint));
    ids.forEach((id, i) => b.tri(mid, id, ids[(i + 1) % ids.length]));
  }
  return slices;
}

function lamps(b, spec, slices) {
  const L = spec.length, nose = slices[0], rear = slices.at(-1);
  const zf = -L / 2 - 0.012, zr = L / 2 + 0.012;
  const fw = nose.w, fy = lerp(nose.pts[0][1], nose.belt, 0.74), rw = rear.w, ry = lerp(rear.pts[0][1], rear.belt, 0.76);
  const disc = (x, y, z, r, m, depth = 0.04, sx = 1) => {
    const start = b.count, sign = Math.sign(z);
    const c = b.vertex([x, y, z + sign * depth / 2], [0, 0, sign], m);
    const ring = [];
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2; ring.push(b.vertex([x + Math.cos(a) * r * sx, y + Math.sin(a) * r, z + sign * depth / 2], [0, 0, sign], m)); }
    for (let i = 0; i < 16; i++) b.tri(c, ring[i], ring[i + 1]);
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2; b.rod([x + Math.cos(a) * r * sx, y + Math.sin(a) * r, z], [x + Math.cos((i + 1) / 16 * Math.PI * 2) * r * sx, y + Math.sin((i + 1) / 16 * Math.PI * 2) * r, z + 0.0001], 0.016, chrome, 4); }
    return start;
  };
  for (const s of [-1, 1]) {
    const x = s * fw * 0.66;
    switch (spec.headlamp) {
      case 'blade': b.rod([x - s * 0.17, fy - 0.02, zf], [x + s * 0.19, fy + 0.05, zf + 0.05], 0.032, head); break;
      case 'quad': disc(x - s * 0.11, fy, zf, 0.072, head); disc(x + s * 0.1, fy + 0.01, zf, 0.072, head); break;
      case 'round': disc(x, fy, zf, 0.115, head); break;
      case 'hook': b.rod([x - s * 0.19, fy + 0.04, zf], [x + s * 0.18, fy + 0.04, zf], 0.022, head); b.rod([x + s * 0.18, fy + 0.04, zf], [x + s * 0.12, fy - 0.08, zf], 0.022, head); disc(x - s * 0.04, fy - 0.02, zf, 0.04, head); break;
      case 'bar': b.rod([s * 0.02, fy + 0.03, zf - 0.005], [s * fw * 0.86, fy + 0.02, zf + 0.04], 0.018, head); disc(x, fy - 0.07, zf, 0.045, head, 0.03, 1.8); break;
      case 'oval': disc(x, fy, zf, 0.085, head, 0.05, 1.45); break;
      default: b.rod([x - s * 0.19, fy - 0.045, zf], [x + s * 0.2, fy + 0.055, zf + 0.06], 0.024, head); b.rod([x + s * 0.02, fy - 0.07, zf], [x + s * 0.2, fy - 0.03, zf], 0.016, head);
    }
    const tx = s * rw * 0.66;
    switch (spec.taillamp) {
      case 'twin': disc(tx - s * 0.12, ry, zr, 0.07, tail); disc(tx + s * 0.09, ry, zr, 0.07, tail); break;
      case 'pillar': b.box([s * rw * 0.82, ry + 0.02, zr], [0.1, 0.34, 0.04], tail); break;
      case 'triple': for (let i = -1; i <= 1; i++) b.box([tx + i * 0.11, ry, zr], [0.065, 0.22, 0.04], tail); break;
      case 'bar': b.box([s * rw * 0.43, ry + 0.02, zr], [rw * 0.86, 0.05, 0.035], tail); break;
      case 'arc': b.rod([tx - s * 0.22, ry + 0.02, zr], [tx + s * 0.02, ry + 0.07, zr], 0.022, tail); b.rod([tx + s * 0.02, ry + 0.07, zr], [tx + s * 0.2, ry - 0.02, zr - 0.02], 0.022, tail); break;
      default: disc(tx, ry, zr, 0.075, tail, 0.04, 2); b.rod([tx - s * 0.16, ry - 0.11, zr], [tx + s * 0.16, ry - 0.11, zr], 0.012, tail);
    }
  }

  // Grille and lower intake, each with its own signature.
  const gy = lerp(nose.pts[0][1], nose.belt, 0.34), h = nose.belt - nose.pts[0][1];
  const slats = (cx, w, y, ht, n, frame) => {
    b.box([cx, y, zf], [w, ht, 0.03], black);
    for (let i = 1; i < n; i++) b.box([cx, y - ht / 2 + (ht * i) / n, zf - 0.014], [w * 0.96, 0.012, 0.012], gloss);
    if (frame) for (const [ax, ay, bx, by] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) b.rod([cx + ax * w / 2, y + ay * ht / 2, zf - 0.012], [cx + bx * w / 2, y + by * ht / 2, zf - 0.012], 0.014, chrome, 5);
  };
  if (spec.grille === 'slot') slats(0, fw * 0.95, gy, h * 0.28, 3);
  if (spec.grille === 'wide') slats(0, fw * 1.45, gy, h * 0.42, 5);
  if (spec.grille === 'full') slats(0, fw * 1.6, lerp(nose.pts[0][1], nose.belt, 0.55), h * 0.55, 6, true);
  if (spec.grille === 'shield') slats(0, fw * 0.78, lerp(nose.pts[0][1], nose.belt, 0.55), h * 0.62, 6, true);
  if (spec.grille === 'oval') { disc(0, gy + 0.03, zf, h * 0.24, black, 0.02, 2.1); for (let i = -4; i <= 4; i++) b.box([i * h * 0.1, gy + 0.03, zf - 0.016], [0.008, h * 0.38, 0.006], chrome); }
  if (spec.grille === 'twin') for (const s of [-1, 1]) slats(s * fw * 0.52, fw * 0.66, gy, h * 0.4, 3);
  if (spec.grille === 'none') slats(0, fw * 1.1, gy - 0.03, h * 0.14, 1);

  // Exhausts, number plate and diffuser.
  const low = rear.pts[0][1] + 0.08;
  if (!spec.electric) for (const s of [-1, 1]) for (let i = 0; i < (spec.sound.cylinders >= 10 ? 2 : 1); i++) b.cylinder([s * (rw * 0.55 - i * 0.14), low, zr - 0.02], 0.055, 0.062, 0.14, 12, chrome, 'z');
  b.box([0, ry - 0.14, zr], [0.36, 0.1, 0.015], mat(0xe8e8e2, 0.4));
}

function details(b, spec, slices, setup) {
  const L = spec.length, W = spec.width, n = slices.length - 1;
  const sillY = sampleStation(spec, 0.5)[1];
  b.box([0, sampleStation(spec, 0.01)[1] - 0.015, -L / 2 + 0.16], [slices[2].w * 1.9, 0.045, 0.42], carbon);
  for (let i = -2; i <= 2; i++) b.box([i * 0.2, sampleStation(spec, 0.99)[1] - 0.06, L / 2 - 0.18], [0.025, 0.14, 0.42], carbon);
  for (const s of [-1, 1]) {
    b.box([s * (W / 2 - 0.07), sillY + 0.01, 0], [0.14, 0.09, spec.wheelbase - spec.wheelRadius * 2 - 0.14], carbon);
    // Mirrors on stalks at the base of the screen.
    const at = slices.find(x => x.greenhouse > 0.16) ?? slices[Math.floor(n * 0.4)];
    const mz = at.z + 0.14, mx = s * (at.w * 0.92), my = at.belt + 0.1;
    b.rod([mx, my - 0.07, mz], [mx + s * 0.14, my, mz], 0.022, gloss);
    b.blob([mx + s * 0.19, my + 0.015, mz], [0.11, 0.07, 0.08], paint, { rings: 7, segments: 10 });
    b.box([mx + s * 0.19, my + 0.015, mz + 0.066], [0.16, 0.09, 0.012], chrome);
    // Door shut lines and handle follow the body side.
    const side = z => { const u = z / L + 0.5, st = sampleStation(spec, u); return { x: Math.min(st[0], 1.04) * W / 2 + 0.008, sill: st[1], belt: st[2] }; };
    for (const z of [mz + 0.05, mz + 1.08]) { const q = side(z); b.rod([s * q.x * 0.97, q.sill + 0.1, z], [s * q.x, lerp(q.sill, q.belt, 0.55), z], 0.006, black, 4); b.rod([s * q.x, lerp(q.sill, q.belt, 0.55), z], [s * (q.x - 0.035), q.belt - 0.05, z], 0.006, black, 4); }
    const q = side(mz + 0.88);
    b.box([s * q.x, q.belt - 0.13, mz + 0.88], [0.025, 0.03, 0.15], chrome);
    if (spec.intakes) {
      const zi = spec.wheelbase / 2 - spec.wheelRadius - 0.3, p = side(zi);
      b.box([s * (p.x - 0.008), lerp(p.sill, p.belt, 0.55), zi], [0.03, (p.belt - p.sill) * 0.45, 0.34], black);
      b.rod([s * (p.x + 0.012), lerp(p.sill, p.belt, 0.8), zi - 0.2], [s * (p.x + 0.012), lerp(p.sill, p.belt, 0.32), zi + 0.18], 0.022, carbon);
    }
    b.rod([s * 0.08, slices[Math.floor(n * 0.34)].centre + 0.012, slices[Math.floor(n * 0.34)].z], [s * 0.55, slices[Math.floor(n * 0.34)].centre - 0.02, slices[Math.floor(n * 0.34)].z + 0.05], 0.009, black, 4);
  }
  const deck = sampleStation(spec, 0.96)[3];
  if (setup.spoiler === 'lip') b.box([0, deck + 0.035, L / 2 - 0.13], [W * 0.78, 0.035, 0.17], paint);
  if (setup.spoiler === 'wing') {
    for (const s of [-1, 1]) { b.box([s * W * 0.3, deck + 0.15, L / 2 - 0.3], [0.05, 0.32, 0.12], carbon); b.box([s * W * 0.47, deck + 0.3, L / 2 - 0.25], [0.025, 0.17, 0.42], carbon); }
    b.box([0, deck + 0.31, L / 2 - 0.25], [W * 0.95, 0.04, 0.32], carbon);
  }
  if (setup.spoiler === 'roof') {
    const top = [...slices].reverse().find(x => x.greenhouse > 0.38) ?? slices[Math.floor(n * 0.8)];
    b.box([0, top.centre + 0.03, top.z + 0.12], [top.roof * 2, 0.05, 0.34], paint);
    b.box([0, top.centre - 0.02, top.z + 0.26], [top.roof * 1.7, 0.02, 0.06], tail);
  }
  if (spec.stripes) for (const x of [-0.2, 0.2]) for (let k = 2; k < n - 1; k++) {
    const A = slices[k], B = slices[k + 1];
    if (A.greenhouse > 0.09 && Math.abs((B.centre - A.centre) / (B.z - A.z)) > 0.17) continue;
    b.quad([x - 0.08, A.centre + 0.008, A.z], [x - 0.08, B.centre + 0.008, B.z], [x + 0.08, B.centre + 0.008, B.z], [x + 0.08, A.centre + 0.008, A.z], mat(0xe9e7df, 0.3, 0.2));
  }
  const roofed = slices.filter(x => x.greenhouse > 0.4);
  if (spec.rack && roofed.length) {
    const a = roofed[0].z + 0.2, c = roofed.at(-1).z - 0.15, y = Math.max(...roofed.map(x => x.centre)) + 0.09, hw = roofed[0].roof;
    for (const s of [-1, 1]) b.rod([s * hw, y, a], [s * hw, y, c], 0.03, gloss);
    for (let z = a; z <= c; z += 0.35) b.rod([-hw, y, z], [hw, y, z], 0.022, gloss);
    for (let i = -2; i <= 2; i++) b.box([i * 0.2, y + 0.03, a - 0.02], [0.14, 0.08, 0.08], head);
  }
  if (spec.pods) for (let i = -1.5; i <= 1.5; i++) {
    b.cylinder([i * 0.2, lerp(slices[0].pts[0][1], slices[0].belt, 0.5), -L / 2 - 0.08], 0.075, 0.085, 0.1, 12, gloss, 'z');
    b.cylinder([i * 0.2, lerp(slices[0].pts[0][1], slices[0].belt, 0.5), -L / 2 - 0.138], 0.062, 0.062, 0.016, 12, head, 'z');
  }
}

function interior(b, spec, slices) {
  const roofed = slices.filter(s => s.greenhouse > 0.2);
  const front = roofed[0]?.z ?? -0.6, floor = sampleStation(spec, 0.5)[1] + 0.06, beltY = sampleStation(spec, 0.5)[2];
  const W = spec.width, seatZ = front + 0.85;
  // Heads must stay under the roof where the headrests sit.
  const top = Math.min(...[seatZ, seatZ + 0.4].map(z => sampleStation(spec, z / spec.length + 0.5)[3]));
  b.box([0, floor, seatZ - 0.1], [W * 0.82, 0.04, 2], black);
  b.box([0, beltY - 0.1, front + 0.36], [W * 0.8, 0.14, 0.34], leather);
  b.box([-0.38, beltY, front + 0.47], [0.3, 0.09, 0.05], mat(0x58d8ff, 0.3, 0, 1.1));
  b.box([0, beltY - 0.14, front + 0.55], [0.26, 0.17, 0.04], mat(0x2e7b96, 0.2, 0, 0.6));
  b.box([0, floor + 0.14, seatZ - 0.25], [0.2, 0.26, 1], carbon);
  const headY = Math.min(top - 0.2, beltY + 0.3);
  for (const s of [-1, 1]) {
    b.blob([s * 0.39, floor + 0.14, seatZ], [0.25, 0.09, 0.28], leather);
    b.blob([s * 0.39, floor + 0.44, seatZ + 0.3], [0.25, 0.38, 0.1], leather);
    b.blob([s * 0.39, headY - 0.02, seatZ + 0.34], [0.12, 0.09, 0.07], leather);
  }
  if (spec.length > 4.8 || spec.rack) for (const s of [-1, 1]) { b.blob([s * 0.39, floor + 0.4, seatZ + 1.1], [0.3, 0.35, 0.1], leather); }
  // Driver.
  const suit = mat(0x1d3b55, 0.8), skin = mat(0xb98a68, 0.7);
  b.blob([-0.39, floor + 0.4, seatZ + 0.13], [0.2, 0.3, 0.14], suit);
  b.blob([-0.39, headY + 0.01, seatZ + 0.08], [0.12, 0.14, 0.13], mat(0xe7e9ec, 0.2, 0.3));
  b.box([-0.39, headY + 0.015, seatZ - 0.04], [0.18, 0.055, 0.035], gloss);
  for (const s of [-1, 1]) {
    b.rod([-0.39 + s * 0.17, floor + 0.55, seatZ + 0.1], [-0.39 + s * 0.2, floor + 0.36, seatZ - 0.18], 0.055, suit);
    b.rod([-0.39 + s * 0.2, floor + 0.36, seatZ - 0.18], [-0.39 + s * 0.13, beltY - 0.04, front + 0.64], 0.045, suit);
    b.blob([-0.39 + s * 0.13, beltY - 0.04, front + 0.64], [0.045, 0.045, 0.045], skin);
  }
  return { steering: [-0.39, beltY - 0.06, front + 0.62], eye: [-0.39, headY + 0.03, seatZ - 0.02] };
}

function steeringWheel() {
  const b = new Builder();
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, c = ((i + 1) / 18) * Math.PI * 2;
    b.rod([Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0], [Math.cos(c) * 0.17, Math.sin(c) * 0.17, 0], 0.021, black, 6);
  }
  for (const a of [0, Math.PI, -Math.PI / 2]) b.rod([0, 0, 0], [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0], 0.016, chrome, 5);
  b.blob([0, 0, 0], [0.05, 0.05, 0.03], carbon);
  return b.data();
}

// Wheel built around the X axis; `side` = +1 puts the face outward on the right.
export function buildWheel(spec, setup, side) {
  const b = new Builder(), R = spec.wheelRadius, w = spec.tyreWidth / 2, offroad = setup.rim === 'beadlock';
  const rubber = mat(0x141518, 0.92), rim = mat(hex(setup.rimColour), 0.24, 0.95), dark = mat(0x23262a, 0.45, 0.8);
  const inner = R * (offroad ? 0.62 : 0.73);
  b.lathe([0, 0, 0], [[inner, -w * 0.9], [R * 0.9, -w], [R * 0.985, -w * 0.82], [R, -w * 0.5], [R * 0.97, -w * 0.42], [R, -w * 0.34], [R, w * 0.34], [R * 0.97, w * 0.42], [R, w * 0.5], [R * 0.985, w * 0.82], [R * 0.9, w], [inner, w * 0.9]], 32, rubber, 'x');
  if (offroad) for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    b.box([(i % 2 ? 1 : -1) * w * 0.45, Math.cos(a) * R, Math.sin(a) * R], [w * 0.9, 0.045, 0.045], rubber);
  }
  const face = side * w * 0.82;
  b.lathe([0, 0, 0], [[inner, -w * 0.9], [inner * 0.96, -w * 0.5], [inner * 0.93, w * 0.5], [inner, w * 0.9]], 28, dark, 'x');
  b.lathe([face, 0, 0], [[inner * 1.01, -0.02], [inner * 0.98, 0.022], [inner * 0.88, 0.012]].map(([r, h]) => [r, h * side]), 30, rim, 'x');
  // Brake disc behind the spokes.
  b.cylinder([side * w * 0.2, 0, 0], inner * 0.78, inner * 0.78, 0.035, 26, mat(0x8a9096, 0.32, 0.9), 'x');
  const P = (a, r, x) => [x, Math.cos(a) * r, Math.sin(a) * r];
  const spoke = (a0, a1, t0, t1, depth = 0) => {
    const xh = face - side * (0.012 + depth), xo = face + side * 0.008;
    const h0 = P(a0 - t0, R * 0.14, xh), h1 = P(a0 + t0, R * 0.14, xh), o1 = P(a1 + t1, inner * 0.92, xo), o0 = P(a1 - t1, inner * 0.92, xo);
    const n = [side, 0, 0];
    const ids = [h0, h1, o1, o0].map(p => b.vertex(p, n, rim));
    b.tri(ids[0], ids[1], ids[2]); b.tri(ids[0], ids[2], ids[3]);
    b.rod(h0, o0, 0.011, rim, 4); b.rod(h1, o1, 0.011, rim, 4);
  };
  const style = setup.rim, T = Math.PI * 2;
  if (style === 'five') for (let i = 0; i < 5; i++) spoke((i / 5) * T, (i / 5) * T, 0.42, 0.14);
  if (style === 'six') for (let i = 0; i < 6; i++) spoke((i / 6) * T, (i / 6) * T, 0.24, 0.12);
  if (style === 'multi') for (let i = 0; i < 14; i++) spoke((i / 14) * T, (i / 14) * T, 0.11, 0.045);
  if (style === 'split') for (let i = 0; i < 5; i++) { const a = (i / 5) * T; spoke(a - 0.08, a - 0.23, 0.1, 0.05, 0.02); spoke(a + 0.08, a + 0.23, 0.1, 0.05, 0.02); }
  if (style === 'turbine') for (let i = 0; i < 11; i++) spoke((i / 11) * T, (i / 11) * T + 0.55, 0.25, 0.11, 0.015);
  if (offroad) { for (let i = 0; i < 6; i++) spoke((i / 6) * T, (i / 6) * T, 0.3, 0.2, 0.03); for (let i = 0; i < 16; i++) b.blob(P((i / 16) * T, inner * 0.95, face + side * 0.022), [0.012, 0.018, 0.018], chrome, { rings: 4, segments: 6 }); }
  b.cylinder([face, 0, 0], R * 0.15, R * 0.13, 0.05, 14, rim, 'x');
  b.cylinder([face + side * 0.028, 0, 0], R * 0.055, R * 0.055, 0.02, 10, gloss, 'x');
  return b.data();
}

function caliper(spec, setup, side) {
  const b = new Builder(), r = spec.wheelRadius * (setup.rim === 'beadlock' ? 0.62 : 0.73) * 0.66;
  const colour = mat(0xc4171f, 0.3, 0.4);
  for (let i = 0; i < 5; i++) {
    const a = 0.5 + i * 0.22;
    b.blob([side * spec.tyreWidth * 0.14, Math.cos(a) * r, Math.sin(a) * r], [0.045, 0.05, 0.055], colour, { rings: 5, segments: 8 });
  }
  return b.data();
}

// Pure geometry for one configured car; upload happens in the renderer.
export function buildCarGeometry(spec, setup) {
  const body = new Builder();
  const slices = bodyShell(body, spec);
  lamps(body, spec, slices);
  details(body, spec, slices, setup);
  const cabin = interior(body, spec, slices);
  // Split glass into its own index list for the transparent pass.
  const { vertices, indices } = body.data(), solid = [], clear = [];
  for (let i = 0; i < indices.length; i += 3) (vertices[indices[i] * 15 + 12] === KIND.GLASS ? clear : solid).push(indices[i], indices[i + 1], indices[i + 2]);
  return {
    body: { vertices, indices: new Uint32Array(solid) }, glass: { vertices, indices: new Uint32Array(clear) },
    wheelRight: buildWheel(spec, setup, 1), wheelLeft: buildWheel(spec, setup, -1),
    caliperRight: caliper(spec, setup, 1), caliperLeft: caliper(spec, setup, -1),
    steering: steeringWheel(), cabin
  };
}
