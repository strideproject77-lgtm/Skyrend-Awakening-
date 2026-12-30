import { clamp, lerp, quatRotate, quatInvRotate, quatIntegrate, quatYaw, add, sub, scale, dot, cross, normalize, length } from '../core/math.js';
import { SURFACE } from '../world/terrain.js';

const G = 9.81;
const SURFACE_GRIP = { [SURFACE.ASPHALT]: [1, 0.012], [SURFACE.PAVEMENT]: [0.96, 0.014], [SURFACE.DIRT]: [0.72, 0.03], [SURFACE.GRASS]: [0.6, 0.06], [SURFACE.SAND]: [0.55, 0.11], [SURFACE.ROCK]: [0.7, 0.04], [SURFACE.SNOW]: [0.35, 0.07] };

// Peak-and-falloff tyre curve: 1.0 at normalised slip 1, about 0.8 deep into a slide.
export const tyreCurve = s => Math.sin(1.6 * Math.atan(1.5 * s));

export function torqueAt(spec, rpm) {
  if (spec.electric) return Math.min(spec.torque, (spec.power * 1000) / Math.max(1, (rpm * Math.PI) / 30));
  const r = clamp(rpm / spec.redline, 0, 1.05);
  const shape = r < 0.55 ? lerp(0.62, 1, r / 0.55) : lerp(1, 0.8, (r - 0.55) / 0.45);
  const powerLimit = (spec.power * 1000) / Math.max(1, (rpm * Math.PI) / 30);
  return Math.min(spec.torque * shape, powerLimit);
}

export class Vehicle {
  constructor(spec, x, y, z, yaw = 0) {
    this.setSpec(spec);
    this.assists = { abs: true, tcs: true, stability: true, autoGears: true };
    this.reset(x, y, z, yaw);
  }

  setSpec(spec) {
    this.spec = { shiftTime: 0.2, brakeBias: 0.62, ride: 0, ...spec };
    const s = this.spec, m = s.mass;
    const height = 1.25;
    this.inertia = [(m * (height ** 2 + s.length ** 2)) / 12, (m * (s.width ** 2 + s.length ** 2)) / 12, (m * (s.width ** 2 + height ** 2)) / 12];
    this.cgHeight = 0.42 + s.ride * 0.8;
    const half = s.wheelbase / 2, travel = 0.16 + (s.ride > 0.1 ? 0.1 : 0);
    const stiffness = (m / 4) * (2 * Math.PI * s.springHz) ** 2;
    const sag = ((m / 4) * G) / stiffness;
    this.wheels = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([side, end]) => ({
      front: end < 0, side,
      // Hub rest position relative to the centre of mass.
      local: [(side * s.track) / 2, s.wheelRadius - this.cgHeight, end * half],
      stiffness, damping: 2 * 0.72 * Math.sqrt(stiffness * (m / 4)), travel, sag,
      compression: sag, omega: 0, spin: 0, load: 0, steer: 0, slipRatio: 0, slipAngle: 0, slide: 0, contact: false, surface: SURFACE.ASPHALT
    }));
  }

  reset(x, y, z, yaw) {
    this.p = [x, y + this.cgHeight + 0.05, z];
    this.q = quatYaw(yaw);
    this.v = [0, 0, 0];
    this.w = [0, 0, 0];
    for (const wh of this.wheels) { wh.omega = 0; wh.compression = wh.sag; }
    this.gear = 1; this.rpm = this.spec.idle; this.shiftTimer = 0; this.steerAngle = 0; this.reversing = false;
    this.impact = 0; this.submerged = 0; this.load = 0; this.accel = [0, 0, 0]; this.throttleOut = 0; this.brakeOut = 0;
  }

  forward() { return quatRotate(this.q, [0, 0, -1]); }
  right() { return quatRotate(this.q, [1, 0, 0]); }
  up() { return quatRotate(this.q, [0, 1, 0]); }
  toLocal(v) { return quatInvRotate(this.q, v); }
  toWorld(local) { return add(this.p, quatRotate(this.q, local)); }
  get heading() { const f = this.forward(); return Math.atan2(-f[0], -f[2]); }
  get forwardSpeed() { return dot(this.v, this.forward()); }
  get speedKmh() { return Math.abs(this.forwardSpeed) * 3.6; }
  pointVelocity(r) { return add(this.v, cross(this.w, r)); }

  // World-space inverse inertia applied to a torque or angular impulse.
  invInertia(t) {
    const l = this.toLocal(t);
    return quatRotate(this.q, [l[0] / this.inertia[0], l[1] / this.inertia[1], l[2] / this.inertia[2]]);
  }

  impulse(j, r) {
    this.v = add(this.v, scale(j, 1 / this.spec.mass));
    this.w = add(this.w, this.invInertia(cross(r, j)));
  }

  effectiveMass(r, n) {
    return 1 / (1 / this.spec.mass + dot(n, cross(this.invInertia(cross(r, n)), r)));
  }

  step(dt, input, terrain, env = {}) {
    const s = this.spec, fwd = this.forward(), right = this.right(), up = this.up();
    const vForward = dot(this.v, fwd), speed = length(this.v);
    this.impact *= Math.max(0, 1 - dt * 6);

    // --- driver intent -------------------------------------------------
    let throttle = clamp(input.throttle, 0, 1), brake = clamp(input.brake, 0, 1);
    if (this.assists.autoGears && !s.electric || s.electric) {
      if (!this.reversing && brake > 0.3 && vForward < 0.8 && throttle < 0.1) this.reversing = true;
      else if (this.reversing && throttle > 0.3 && vForward > -0.8) this.reversing = false;
      if (this.reversing) [throttle, brake] = [brake, throttle];
    } else this.reversing = this.gear < 0;
    this.brakeOut = brake;

    const maxSteer = s.steer / (1 + Math.abs(vForward) / 17);
    let target = input.steer * maxSteer;
    // Gentle counter-steer help when the car is sliding.
    const vRight = dot(this.v, right);
    if (this.assists.stability && vForward > 8) target = clamp(target + clamp(Math.atan2(vRight, vForward) * 0.55, -0.3, 0.3), -s.steer, s.steer);
    this.steerAngle += clamp(target - this.steerAngle, -dt * 2.6, dt * 2.6);

    // --- powertrain ----------------------------------------------------
    const driven = this.wheels.filter(w => s.drive === 'awd' || (s.drive === 'fwd') === w.front);
    const wheelOmega = driven.reduce((a, w) => a + w.omega, 0) / driven.length;
    const forwardGears = s.gears.length;
    if (this.reversing) this.gear = -1; else if (this.gear < 1) this.gear = 1;
    const ratio = (this.gear < 0 ? -s.gears[0] * 0.95 : s.gears[this.gear - 1]) * s.finalDrive;
    const coupled = (Math.abs(wheelOmega * ratio) * 30) / Math.PI;
    const launch = s.idle + throttle * (s.redline * 0.55 - s.idle);
    const targetRpm = s.electric ? coupled : Math.max(coupled, Math.abs(vForward) < 14 ? Math.min(launch, s.redline * 0.55) : s.idle);
    this.rpm += (clamp(targetRpm, s.idle, s.redline) - this.rpm) * Math.min(1, dt * 18);

    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (!this.reversing && !s.electric && this.shiftTimer === 0) {
      const shift = d => { this.gear += d; this.shiftTimer = s.shiftTime + 0.12; this.shifted = d; };
      if (this.assists.autoGears) {
        const roadRpm = (Math.abs(vForward / s.wheelRadius * ratio) * 30) / Math.PI;
        if (this.gear < forwardGears && roadRpm > s.redline * (0.62 + 0.34 * throttle) && this.wheels.some(w => w.contact)) shift(1);
        else if (this.gear > 1 && roadRpm * (s.gears[this.gear - 2] / s.gears[this.gear - 1]) < s.redline * (0.45 + 0.4 * throttle)) shift(-1);
      } else {
        if (input.shiftUp && this.gear < forwardGears) shift(1);
        if (input.shiftDown && this.gear > 1) shift(-1);
      }
    }
    const shifting = this.shiftTimer > 0.12;
    let engineTorque = 0;
    if (!shifting) {
      engineTorque = torqueAt(s, this.rpm) * throttle * (coupled >= s.redline ? 0 : 1);
      if (throttle < 0.05 && Math.abs(vForward) > 1) engineTorque = -s.torque * (s.electric ? 0.12 : 0.09) * (this.rpm / s.redline);
    }
    this.throttleOut = throttle;
    let driveTorque = engineTorque * ratio * 0.9;
    if (this.reversing && vForward < -12) driveTorque = 0;
    if (this.assists.tcs && driven.some(w => w.contact && w.slipRatio * Math.sign(ratio) > 0.13)) driveTorque *= 0.45;

    // --- wheels, suspension and tyres -----------------------------------
    const axleShare = w => s.drive === 'awd' ? (w.front ? s.split : 1 - s.split) / 2 : 0.5;
    let force = [0, -G * s.mass, 0], torque = [0, 0, 0];
    const push = (f, r) => { force = add(force, f); torque = add(torque, cross(r, f)); };

    // Snapshot axle partners so left and right see the same previous state.
    const before = this.wheels.map(w => ({ omega: w.omega, compression: w.compression }));
    for (let i = 0; i < 4; i++) {
      const wh = this.wheels[i], mate = before[i ^ 1];
      wh.steer = wh.front ? this.steerAngle : 0;
      const hub = quatRotate(this.q, wh.local), hx = this.p[0] + hub[0], hz = this.p[2] + hub[2], hy = this.p[1] + hub[1];
      const n = terrain.normal(hx, hz, hy + 1), ground = terrain.height(hx, hz, hy + 1);
      // Distance from hub to the ground plane along the chassis down axis.
      const gap = ((hy - ground) * n[1]) / Math.max(0.35, dot(up, n)) - s.wheelRadius;
      const compression = up[1] > 0.2 ? wh.sag - gap : -1;
      wh.contact = compression > 0;
      const rate = wh.contact ? (Math.min(compression, wh.sag + wh.travel) - wh.compression) / dt : 0;
      wh.compression = clamp(compression, 0, wh.sag + wh.travel);
      wh.surface = terrain.surfaceAt(hx, hz);

      let driveHere = 0;
      if (driven.includes(wh)) {
        driveHere = driveTorque * axleShare(wh);
        driveHere -= (before[i].omega - mate.omega) * s.lsd * 120;
      }
      let brakeTorque = brake * s.brake * s.mass * G * 1.15 * s.wheelRadius * (wh.front ? s.brakeBias : 1 - s.brakeBias) / 2;
      if (input.handbrake && !wh.front) { brakeTorque += s.mass * 2.4; driveHere = 0; }
      const inertia = 1.3 + (driven.includes(wh) && !s.electric ? 0.05 * ratio * ratio / driven.length : 0);

      let fx = 0, fy = 0, load = 0, peakForce = 0, long = null, lat = null, contactArm = null;
      if (wh.contact) {
        const bar = (wh.compression - mate.compression) * wh.stiffness * 0.55;
        const bump = compression > wh.sag + wh.travel ? (compression - wh.sag - wh.travel) * wh.stiffness * 6 : 0;
        load = clamp(wh.stiffness * wh.compression + wh.damping * clamp(rate, -3, 3) + bar + bump, 0, s.mass * G * 2.2);
        contactArm = sub([hx, ground, hz], this.p);
        const c = Math.cos(wh.steer), sn = Math.sin(wh.steer);
        const heading = normalize(add(scale(fwd, c), scale(right, sn)));
        long = normalize(sub(heading, scale(n, dot(heading, n))));
        lat = cross(long, n);
        const vc = this.pointVelocity(contactArm), vx = dot(vc, long), vy = dot(vc, lat);
        const denom = Math.max(Math.abs(vx), 3.5);
        const [grip, rolling] = SURFACE_GRIP[wh.surface] ?? SURFACE_GRIP[0];
        const offroadHelp = wh.surface === SURFACE.ASPHALT || wh.surface === SURFACE.PAVEMENT ? 1 : lerp(1, 1.35, s.offroad ?? 0);
        const loadSensitivity = 1 - clamp((load / ((s.mass * G) / 4) - 1) * 0.08, -0.05, 0.14);
        let mu = s.grip * grip * offroadHelp * loadSensitivity * (1 - (env.wet ?? 0) * 0.28);
        if (input.handbrake && !wh.front) mu *= 0.72;
        const sr = (wh.omega * s.wheelRadius - vx) / denom, sa = Math.atan2(vy, denom);
        wh.slipRatio = sr; wh.slipAngle = sa;
        const nx = sr / 0.11, ny = sa / 0.13, slip = Math.hypot(nx, ny);
        wh.slide = clamp(slip - 1, 0, 3) * clamp(speed / 5, 0, 1);
        const peak = mu * load;
        peakForce = peak;
        const total = slip > 1e-6 ? peak * tyreCurve(slip) : 0;
        const fx0 = slip > 1e-6 ? (total * nx) / slip : 0;
        fy = slip > 1e-6 ? (-total * ny) / slip : 0;
        // Implicit wheel-speed update keeps the stiff tyre stable.
        const k = (peak * 2.4 / 0.11 / Math.max(1, slip)) * s.wheelRadius / denom;
        const delta = (dt * (driveHere - s.wheelRadius * fx0)) / (inertia + dt * s.wheelRadius * k);
        fx = clamp(fx0 + k * delta, -peak, peak);
        wh.omega += delta;
        // Rolling resistance.
        push(scale(long, -clamp(vx, -1, 1) * rolling * load), contactArm);
      } else {
        wh.slipRatio = 0; wh.slide = 0;
        wh.omega += (dt * driveHere) / inertia;
      }
      // Anti-lock: never ask for more than the tyre can give.
      if (this.assists.abs && wh.contact && speed > 3 && !(input.handbrake && !wh.front)) brakeTorque = Math.min(brakeTorque, peakForce * s.wheelRadius * 0.97);
      if (brakeTorque > 0) {
        const change = (brakeTorque * dt) / inertia;
        wh.omega = Math.abs(wh.omega) <= change ? 0 : wh.omega - Math.sign(wh.omega) * change;
        if (wh.contact && wh.omega === 0) fx = -clamp(dot(this.pointVelocity(contactArm), long), -1, 1) * Math.min(brakeTorque / s.wheelRadius, Math.abs(load * s.grip));
      }
      wh.omega = clamp(wh.omega, -420, 420);
      wh.spin = (wh.spin + wh.omega * dt) % (Math.PI * 2);
      wh.load = load;
      if (wh.contact) {
        const hubArm = sub([hx, hy, hz], this.p);
        push(scale(n, load), hubArm);
        // Tyre forces act partway up to the centre of mass to limit body roll.
        const arm = add(contactArm, scale(up, this.cgHeight * 0.55));
        push(add(scale(long, fx), scale(lat, fy)), arm);
      }
    }

    // --- aerodynamics, stability and water ------------------------------
    push(scale(this.v, -0.5 * 1.2 * s.cda * speed), [0, 0, 0]);
    const grounded = this.wheels.some(w => w.contact);
    if (grounded) {
      push(scale(up, -s.downforce * vForward * vForward * 0.9), [0, 0, 0]);
      if (this.assists.stability && !input.handbrake && speed > 6) {
        const local = this.toLocal(this.w);
        const wanted = (-vForward * Math.tan(this.steerAngle)) / s.wheelbase;
        const limit = (s.grip * G) / Math.max(speed, 1);
        const error = local[1] - clamp(wanted, -limit, limit);
        if (Math.abs(error) > 0.12) torque = add(torque, scale(up, -(error - Math.sign(error) * 0.12) * this.inertia[1] * 2.5));
      }
    } else {
      // A little air control and self-levelling keeps jumps landable.
      const level = cross(up, [0, 1, 0]);
      torque = add(torque, scale(level, this.inertia[0] * 1.6));
    }
    const depth = -0.25 - (this.p[1] - this.cgHeight);
    this.submerged = clamp(depth / 0.8, 0, 1);
    if (this.submerged > 0) {
      force = add(force, scale(this.v, -s.mass * 2.4 * this.submerged));
      force[1] += s.mass * G * 0.75 * this.submerged;
      torque = add(torque, scale(this.w, -this.inertia[1] * 2 * this.submerged));
    }

    const accel = scale(force, 1 / s.mass);
    this.accel = accel;
    this.v = add(this.v, scale(accel, dt));
    this.w = add(this.w, scale(this.invInertia(torque), dt));
    this.w = scale(this.w, 1 - dt * (grounded ? 0.25 : 0.6));
    // Parked cars hold still instead of creeping.
    if (grounded && length(this.v) < 0.25 && throttle < 0.02 && (brake > 0.1 || input.handbrake || length(this.v) < 0.08)) {
      this.v = [0, this.v[1], 0];
      this.w = scale(this.w, 0.9);
    }
    this.p = add(this.p, scale(this.v, dt));
    this.q = quatIntegrate(this.q, this.w, dt);
    this.collideGround(terrain);
    if (env.colliders) this.collideStatic(env.colliders);
    this.load = load01(this);
  }

  // Body shell against terrain: stops the chassis sinking on bottom-outs and rollovers.
  collideGround(terrain) {
    const s = this.spec, w = s.width / 2 - 0.05, l = s.length / 2 - 0.1, floor = -this.cgHeight + 0.2 + s.ride * 0.6;
    for (const local of [[-w, floor, -l], [w, floor, -l], [-w, floor, l], [w, floor, l], [-w * 0.7, 0.75, -0.3], [w * 0.7, 0.75, -0.3], [-w * 0.7, 0.75, 0.9], [w * 0.7, 0.75, 0.9]]) {
      const r = quatRotate(this.q, local), x = this.p[0] + r[0], y = this.p[1] + r[1], z = this.p[2] + r[2];
      const depth = terrain.height(x, z, this.p[1] + 0.5) - y;
      if (depth <= 0) continue;
      const n = terrain.normal(x, z, this.p[1] + 0.5), v = this.pointVelocity(r), vn = dot(v, n);
      this.p = add(this.p, scale(n, Math.min(depth, 0.5) * 0.35));
      if (vn < 0) {
        const jn = -vn * 1.1 * this.effectiveMass(r, n) * 0.5;
        this.impulse(scale(n, jn), r);
        const tangent = sub(v, scale(n, vn)), speed = length(tangent);
        if (speed > 0.1) this.impulse(scale(tangent, -Math.min(jn * 0.4, speed * this.spec.mass * 0.05) / speed), r);
        this.impact = Math.max(this.impact, -vn);
      }
    }
  }

  collisionPoints() {
    const s = this.spec, x = s.width / 2 - 0.3, z = s.length / 2 - 0.35;
    return [[-x, 0, -z], [x, 0, -z], [0, 0, -z - 0.05], [-x, 0, 0], [x, 0, 0], [-x, 0, z], [x, 0, z], [0, 0, z + 0.05]];
  }

  collideStatic(colliders) {
    for (const local of this.collisionPoints()) {
      const r = quatRotate(this.q, local);
      const hit = colliders.hit(this.p[0] + r[0], this.p[1] + r[1] - 0.3, this.p[2] + r[2], 0.34);
      if (!hit) continue;
      const n = [hit.nx, 0, hit.nz];
      this.p = add(this.p, scale(n, hit.depth));
      const v = this.pointVelocity(r), vn = dot(v, n);
      if (vn < 0) {
        const jn = -vn * 1.18 * this.effectiveMass(r, n);
        const lever = [r[0], 0, r[2]];
        this.impulse(scale(n, jn), lever);
        const t = sub(v, scale(n, vn)); t[1] = 0;
        const speed = length(t);
        if (speed > 0.1) this.impulse(scale(t, -Math.min(jn * 0.22, speed * this.spec.mass * 0.2) / speed), lever);
        this.impact = Math.max(this.impact, -vn);
      }
    }
  }
}

const load01 = car => clamp(car.throttleOut, 0, 1);

export function collideVehicles(a, b) {
  const min = (a.spec.width + b.spec.width) / 2 * 0.95;
  for (const za of [-a.spec.length * 0.3, a.spec.length * 0.3]) for (const zb of [-b.spec.length * 0.3, b.spec.length * 0.3]) {
    const pa = a.toWorld([0, 0, za]), pb = b.toWorld([0, 0, zb]);
    const d = sub(pa, pb); d[1] = 0;
    const dist = length(d);
    if (dist >= min || dist < 1e-4 || Math.abs(pa[1] - pb[1]) > 1.4) continue;
    const n = scale(d, 1 / dist), depth = min - dist;
    a.p = add(a.p, scale(n, depth / 2)); b.p = sub(b.p, scale(n, depth / 2));
    const ra = sub(pa, a.p), rb = sub(pb, b.p); ra[1] = rb[1] = 0;
    const vn = dot(sub(a.pointVelocity(ra), b.pointVelocity(rb)), n);
    if (vn >= 0) continue;
    const j = (-vn * 1.25) / (1 / a.spec.mass + 1 / b.spec.mass) * 0.7;
    a.impulse(scale(n, j), ra); b.impulse(scale(n, -j), rb);
    a.impact = Math.max(a.impact, -vn); b.impact = Math.max(b.impact, -vn);
  }
}
