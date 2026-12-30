import { clamp, wrapAngle } from '../core/math.js';
import { catmull } from '../world/terrain.js';

// Routes are control points snapped onto the built road network.
export const EVENTS = Object.freeze([
  { id: 'city-gp', name: 'Kaigan Street Circuit', kind: 'Circuit', laps: 2, closed: true, reward: 18000, rivals: 3, skill: 0.82,
    points: [[180, 150], [180, -20], [460, -20], [460, 260], [320, 260], [320, 540], [40, 540], [40, 260], [180, 260], [180, 150]] },
  { id: 'coast-sprint', name: 'Shiosai Coast Sprint', kind: 'Sprint', laps: 1, reward: 22000, rivals: 3, skill: 0.86, roads: [['coast-highway', 0.02, 0.97]] },
  { id: 'raiden-climb', name: 'Raiden Hill Climb', kind: 'Hill climb', laps: 1, reward: 30000, rivals: 2, skill: 0.84, roads: [['mountain-pass', 0, 0.56]] },
  { id: 'peninsula', name: 'Peninsula Grand Tour', kind: 'Circuit', laps: 1, closed: true, reward: 45000, rivals: 4, skill: 0.9, roads: [['ring', 0, 1]] },
  { id: 'akasuna', name: 'Akasuna Dirt Rally', kind: 'Off-road', laps: 2, closed: true, reward: 26000, rivals: 3, skill: 0.8, roads: [['dune-trail', 0, 1]] }
]);

export function buildRoute(event, terrain) {
  let points = [];
  if (event.roads) {
    for (const [id, from, to] of event.roads) {
      const s = terrain.roads.find(r => r.id === id).samples;
      points.push(...s.slice(Math.floor(from * (s.length - 1)), Math.floor(to * (s.length - 1)) + 1).map(p => [p[0], p[2]]));
    }
  } else {
    // Straight street segments with rounded corners.
    const c = event.points;
    for (let i = 0; i < c.length - 1; i++) {
      const [ax, az] = c[i], [bx, bz] = c[i + 1], len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      const trim = 9, start = i ? trim : 0, end = i < c.length - 2 ? len - trim : len;
      for (let d = start; d < end; d += 4) points.push([ax + ux * d, az + uz * d]);
      const next = c[i + 2];
      if (next) {
        const nl = Math.hypot(next[0] - bx, next[1] - bz), vx = (next[0] - bx) / nl, vz = (next[1] - bz) / nl;
        points.push(...catmull([[bx - ux * trim, bz - uz * trim], [bx - (ux - vx) * trim * 0.28, bz - (uz - vz) * trim * 0.28], [bx + vx * trim, bz + vz * trim]], false, 3).slice(1, -1));
      }
    }
  }
  const out = [points[0]];
  for (const p of points) if (Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) >= 3) out.push(p);
  return out;
}

export function makeCheckpoints(route, spacing = 70) {
  const gates = [];
  let run = 0;
  for (let i = 1; i < route.length; i++) {
    run += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
    if (run >= spacing || i === route.length - 1) { gates.push(i); run = 0; }
  }
  return gates;
}

export const routeYaw = (route, i) => {
  const a = route[Math.max(0, i - 1)], b = route[Math.min(route.length - 1, i + 1)];
  return Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
};

// Curvature-aware path follower. Rivals drive the same physics as the player.
export function aiInput(racer, route, closed, skill, grip) {
  const car = racer.car, n = route.length;
  const idx = i => (closed ? (i + n) % n : clamp(i, 0, n - 1));
  let best = racer.index, bestD = 1e9;
  for (let k = -6; k <= 24; k++) {
    const i = idx(racer.index + k), d = Math.hypot(route[i][0] - car.p[0], route[i][1] - car.p[2]);
    if (d < bestD) { bestD = d; best = i; }
  }
  racer.index = best;
  const speed = Math.max(0, car.forwardSpeed);
  const aim = route[idx(best + Math.round(3 + speed * 0.14))];
  const wanted = Math.atan2(-(aim[0] - car.p[0]), -(aim[1] - car.p[2]));
  const error = wrapAngle(wanted - car.heading);
  const steer = clamp(-error * 2.4 * (1 + speed / 40), -1, 1);

  // Slowest speed needed for any bend within braking distance.
  let limit = 90;
  let distance = 0;
  for (let k = 1; k < 45; k++) {
    const a = route[idx(best + k - 1)], b = route[idx(best + k)], c = route[idx(best + k + 2)];
    distance += Math.hypot(b[0] - a[0], b[1] - a[1]);
    const h1 = Math.atan2(b[0] - a[0], b[1] - a[1]), h2 = Math.atan2(c[0] - b[0], c[1] - b[1]);
    const span = Math.max(3, Math.hypot(c[0] - b[0], c[1] - b[1]));
    const curvature = Math.abs(wrapAngle(h2 - h1)) / span;
    if (curvature < 0.002) continue;
    const corner = Math.sqrt((grip * 9.81 * skill * 0.78) / curvature);
    limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 6.5 * distance));
  }
  const delta = limit - speed;
  return { throttle: clamp(delta * 0.35, 0, skill), brake: delta < -1.5 ? clamp(-delta * 0.15, 0, 1) : 0, steer, handbrake: false };
}

export class Race {
  constructor(event, terrain) {
    this.event = event;
    this.route = buildRoute(event, terrain);
    this.gates = makeCheckpoints(this.route);
    this.total = this.gates.length * event.laps;
    this.countdown = 3.2;
    this.time = 0;
    this.racers = [];
    this.results = [];
    this.done = false;
  }

  addRacer(car, name, isPlayer) {
    const racer = { car, name, isPlayer, passed: 0, lap: 1, index: 0, finished: null, stuck: 0 };
    this.racers.push(racer);
    return racer;
  }

  gatePosition(passed) { return this.route[this.gates[passed % this.gates.length]]; }

  step(dt) {
    if (this.countdown > 0) { this.countdown -= dt; return false; }
    this.time += dt;
    for (const r of this.racers) {
      if (r.finished !== null) continue;
      const gate = this.gatePosition(r.passed);
      if (Math.hypot(gate[0] - r.car.p[0], gate[1] - r.car.p[2]) < 17) {
        r.passed++;
        r.lap = Math.min(this.event.laps, Math.floor(r.passed / this.gates.length) + 1);
        if (r.passed >= this.total) { r.finished = this.time; this.results.push(r); }
      }
    }
    return true;
  }

  progress(r) {
    if (r.finished !== null) return 1e9 - r.finished;
    const gate = this.gatePosition(r.passed);
    return r.passed * 1000 - Math.hypot(gate[0] - r.car.p[0], gate[1] - r.car.p[2]);
  }

  standing(racer) {
    const mine = this.progress(racer);
    return 1 + this.racers.filter(r => r !== racer && this.progress(r) > mine).length;
  }
}

export function payout(event, place) {
  return Math.round(event.reward * ([1, 0.6, 0.4][place - 1] ?? 0.2));
}
