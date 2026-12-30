// Vehicle simulation on a Rapier rigid body: ray-cast suspension, a combined-slip
// tyre model with load sensitivity and temperature, engine / clutch / gearbox /
// limited-slip differential, aero drag and downforce, and switchable assists.
//
// Forces are applied to the Rapier body each fixed step; the body's own contact
// solver handles chassis collisions with the world and other vehicles.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

const G = 9.81;
const RHO = 1.225;
export const SURFACE = Object.freeze({ ASPHALT: 0, PAVEMENT: 1, GRAVEL: 2, DIRT: 3, SAND: 4, GRASS: 5, ROCK: 6, WATER: 7 });
// [grip multiplier, rolling resistance coefficient] per surface.
export const SURFACE_PARAMS = Object.freeze({
  [SURFACE.ASPHALT]: [1.0, 0.012], [SURFACE.PAVEMENT]: [0.97, 0.013], [SURFACE.GRAVEL]: [0.7, 0.03],
  [SURFACE.DIRT]: [0.72, 0.03], [SURFACE.SAND]: [0.55, 0.1], [SURFACE.GRASS]: [0.6, 0.05],
  [SURFACE.ROCK]: [0.75, 0.02], [SURFACE.WATER]: [0.5, 0.4]
});
// Handling presets change how forgiving the car is, not how powerful it is.
export const PRESETS = Object.freeze({
  casual: { steerRate: 3.0, steerFalloff: 19, countersteer: 0.85, grip: 1.08, longStiffness: 0.14, latStiffness: 0.16, esc: 1.0 },
  sport: { steerRate: 3.4, steerFalloff: 17, countersteer: 0.55, grip: 1.0, longStiffness: 0.12, latStiffness: 0.13, esc: 1.0 },
  simulation: { steerRate: 3.6, steerFalloff: 15, countersteer: 0.0, grip: 1.0, longStiffness: 0.11, latStiffness: 0.12, esc: 1.0 }
});

const _pos = new THREE.Vector3(), _vel = new THREE.Vector3(), _fwdT = new THREE.Vector3(), _q = new THREE.Quaternion();
const _heading = new THREE.Vector3(), _lateral = new THREE.Vector3(), _vc = new THREE.Vector3(), _radius = new THREE.Vector3();
const _attach = new THREE.Vector3(), _impulse = new THREE.Vector3(), _aero = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;

// Pacejka-style tyre curve: peak at unit slip, gentle fall-off when sliding.
export const tyreCurve = s => Math.sin(1.55 * Math.atan(1.6 * s));

// Engine torque (Nm) at an rpm from the spec's peak power and torque.
export function torqueAt(spec, rpm) {
  if (spec.electric) {
    const base = spec.electricBaseRpm ?? 5000;
    const t = rpm < base ? spec.torque : spec.torque * Math.pow(base / Math.max(rpm, 1), 0.9);
    return Math.min(t, spec.power * 1000 / Math.max(rpm * Math.PI / 30, 1));
  }
  const r = clamp(rpm, 0, spec.redline * 1.03) / spec.redline;
  const shape = r < 0.65 ? 0.55 + 0.45 * Math.sin((r / 0.65) * Math.PI / 2) : 1 - 0.22 * Math.pow((r - 0.65) / 0.38, 2);
  const powerLimit = spec.power * 1000 / Math.max(rpm * Math.PI / 30, 1);
  return Math.max(0, Math.min(spec.torque * shape, powerLimit));
}

export class Vehicle {
  // world: Rapier world (step it once before creating vehicles so rays hit).
  // position: a point on the ground under the car; heading: radians around +Y.
  constructor(world, spec, position, heading = 0) {
    this.world = world;
    this.assists = { abs: true, tcs: true, esc: true, autoGears: true };
    this.handlingPreset = 'sport';
    this.assistsState = { absActive: false, tcsActive: false, escActive: false };
    this._fwd = new THREE.Vector3(); this._up = new THREE.Vector3(); this._right = new THREE.Vector3();
    this.setSpec(spec);
    const q = new THREE.Quaternion().setFromAxisAngle(UP, heading);
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y + this.cgHeight, position.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCcdEnabled(true).setAngularDamping(0.08));
    this.collider = world.createCollider(this._chassisShape(), this.body);
    this.cabinCollider = world.createCollider(this._cabinShape(), this.body);
    this._ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.reset(position, heading);
  }

  _chassisShape() {
    const s = this.spec, w = s.width / 2 - 0.05, l = s.length / 2 - 0.1, h = s.height * 0.28;
    return RAPIER.ColliderDesc.cuboid(w, h, l)
      .setTranslation(0, h - this.cgHeight + 0.12, 0)
      .setFriction(0.4).setRestitution(0.15)
      .setDensity(s.mass * 0.72 / (8 * w * h * l));
  }

  _cabinShape() {
    const s = this.spec, w = s.width * 0.37, l = s.length * 0.15, h = s.height * 0.2;
    return RAPIER.ColliderDesc.cuboid(w, h, l)
      .setTranslation(0, s.height * 0.74 - this.cgHeight, s.cabinZ ?? 0.3)
      .setFriction(0.4).setRestitution(0.1)
      .setDensity(s.mass * 0.28 / (8 * w * h * l));
  }

  setSpec(spec) {
    this.spec = { shiftTime: 0.18, brakeBias: 0.62, reverseRatio: 3.2, maxSteer: 0.55, springHz: 2.0, suspensionTravel: 0.13, cgHeight: 0.45, lsd: 0.4, downforce: 0.6, cda: 0.7, grip: 1.05, brake: 1, electricBaseRpm: 5000, clutchLockRpm: 2200, ...spec };
    const s = this.spec;
    this.cgHeight = s.cgHeight;
    this.restLength = s.suspensionTravel;
    const half = s.wheelbase / 2, trackF = s.trackF ?? s.track, trackR = s.trackR ?? trackF;
    this.frontShare = s.weightDistribution ?? 0.43;
    const defs = [
      { front: true, x: -trackF / 2, z: -half, r: s.wheelRF, width: s.tyreWF },
      { front: true, x: trackF / 2, z: -half, r: s.wheelRF, width: s.tyreWF },
      { front: false, x: -trackR / 2, z: half, r: s.wheelRR, width: s.tyreWR },
      { front: false, x: trackR / 2, z: half, r: s.wheelRR, width: s.tyreWR }
    ];
    this.wheels = defs.map(d => {
      const cornerMass = s.mass * (d.front ? this.frontShare : 1 - this.frontShare) / 2;
      const k = cornerMass * Math.pow(2 * Math.PI * s.springHz * (d.front ? 1 : 0.93), 2);
      const sag = cornerMass * G / k;
      // Suspension attachment height (body-local) so the hub hangs at ride height when settled.
      const attachY = d.r + s.suspensionTravel - sag - s.cgHeight;
      return {
        ...d, k, attachY, damper: 2 * 0.62 * Math.sqrt(k * cornerMass) * (d.front ? 1 : 1.08), arb: (s.arb ?? 0.6) * k * 0.5,
        compression: 0, prevCompression: 0, omega: 0, spin: 0, steer: 0, contact: false, grounded: false, load: 0,
        slipRatio: 0, slipAngle: 0, slide: 0, surface: SURFACE.ASPHALT, temperature: 60,
        normal: new THREE.Vector3(0, 1, 0), contactPoint: new THREE.Vector3(), force: new THREE.Vector3()
      };
    });
    this.driven = this.wheels.filter(w => s.drive === 'awd' || (s.drive === 'fwd') === w.front);
  }

  reset(position, heading = 0) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, heading);
    this.body.setTranslation({ x: position.x, y: position.y + this.cgHeight + 0.02, z: position.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.gear = 1; this.rpm = this.spec.idle; this.shiftTimer = 0; this.steerAngle = 0; this.reversing = false; this.clutch = 1;
    this.throttleOut = 0; this.brakeOut = 0; this.impact = 0; this.shifted = 0; this.submerged = 0; this.grounded = true;
    for (const w of this.wheels) { w.omega = 0; w.compression = 0; w.prevCompression = 0; w.temperature = 60; w.spin = 0; w.slipRatio = 0; w.slipAngle = 0; w.slide = 0; w.contact = false; }
  }

  dispose() { this.world.removeRigidBody(this.body); }

  get position() { const t = this.body.translation(); return _pos.set(t.x, t.y, t.z); }
  get quaternion() { const r = this.body.rotation(); return _q.set(r.x, r.y, r.z, r.w); }
  get velocity() { const v = this.body.linvel(); return _vel.set(v.x, v.y, v.z); }
  forward(out = new THREE.Vector3()) { return out.set(0, 0, -1).applyQuaternion(this.quaternion); }
  up(out = new THREE.Vector3()) { return out.set(0, 1, 0).applyQuaternion(this.quaternion); }
  right(out = new THREE.Vector3()) { return out.set(1, 0, 0).applyQuaternion(this.quaternion); }
  get forwardSpeed() { return this.velocity.dot(this.forward(_fwdT)); }
  get speedKmh() { return Math.abs(this.forwardSpeed) * 3.6; }
  get heading() { const f = this.forward(_fwdT); return Math.atan2(-f.x, -f.z); }
  pointVelocity(p, out = new THREE.Vector3()) {
    const av = this.body.angvel(), r = _radius.copy(p).sub(this.position);
    return out.set(
      this.velocity.x + (av.y * r.z - av.z * r.y),
      this.velocity.y + (av.z * r.x - av.x * r.z),
      this.velocity.z + (av.x * r.y - av.y * r.x));
  }

  // One fixed step (1/120 s). input: { throttle, brake, steer, handbrake, shiftUp, shiftDown }.
  // surfaceAt(x, z) returns a SURFACE id. wet in [0, 1].
  step(dt, input, surfaceAt, { wet = 0 } = {}) {
    const s = this.spec, m = s.mass;
    const fwd = this.forward(this._fwd), up = this.up(this._up), right = this.right(this._right);
    const pos = this.position.clone();
    const vForward = this.forwardSpeed, speed = this.velocity.length();
    this.impact *= Math.max(0, 1 - dt * 6);

    // --- driver intent --------------------------------------------------------
    let throttle = clamp(input.throttle, 0, 1), brake = clamp(input.brake, 0, 1);
    const autoReverse = this.assists.autoGears || s.electric;
    if (autoReverse) {
      if (!this.reversing && brake > 0.3 && vForward < 0.6 && throttle < 0.1) this.reversing = true;
      else if (this.reversing && throttle > 0.3 && vForward > -0.6) this.reversing = false;
      if (this.reversing) [throttle, brake] = [brake, throttle];
    } else this.reversing = this.gear < 0;
    this.brakeOut = brake;
    const preset = PRESETS[this.handlingPreset];
    const speedFactor = 1 / (1 + Math.abs(vForward) / preset.steerFalloff);
    let targetSteer = input.steer * s.maxSteer * speedFactor;
    const vRight = this.velocity.dot(right);
    if (this.assists.esc && preset.countersteer > 0 && Math.abs(vForward) > 6) {
      targetSteer = clamp(targetSteer + Math.atan2(vRight, Math.abs(vForward)) * preset.countersteer, -s.maxSteer, s.maxSteer);
    }
    const steerRate = preset.steerRate * (1 + Math.min(1, Math.abs(vForward) / 30) * 0.5);
    this.steerAngle += clamp(targetSteer - this.steerAngle, -dt * steerRate, dt * steerRate);

    // --- drivetrain -----------------------------------------------------------
    const gearRatio = this.reversing ? -s.reverseRatio : (s.electric ? 1 : s.gears[this.gear - 1]);
    const ratio = gearRatio * s.finalDrive;
    const wheelOmega = this.driven.reduce((a, w) => a + w.omega, 0) / this.driven.length;
    const engineFromWheels = Math.abs(wheelOmega * ratio) * 30 / Math.PI;
    // Clutch: slips while the wheels spin the engine up from idle, locked by clutchLockRpm.
    const lockRpm = s.clutchLockRpm;
    this.clutch = s.electric ? 1 : clamp(0.6 + 0.4 * engineFromWheels / lockRpm, 0.6, 1);
    if (s.electric) this.rpm = Math.max(engineFromWheels, Math.abs(vForward) * throttle * 200);
    else {
      const launchRpm = s.idle + throttle * (lockRpm * 1.6 - s.idle);
      const slipping = engineFromWheels < lockRpm;
      const coupled = slipping ? Math.max(engineFromWheels, launchRpm * (1 - this.clutch) + engineFromWheels * this.clutch) : engineFromWheels;
      this.rpm += (clamp(coupled, s.idle, s.redline) - this.rpm) * Math.min(1, dt * 25);
    }
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    const forwardGears = s.gears.length;
    if (!this.reversing && !s.electric && this.shiftTimer === 0) {
      const shift = d => { this.gear += d; this.shiftTimer = s.shiftTime; this.shifted = d; };
      const roadRpm = Math.abs(vForward / this.driven[0].r * ratio) * 30 / Math.PI;
      if (this.assists.autoGears) {
        if (this.gear < forwardGears && roadRpm > s.redline * (0.6 + 0.38 * throttle) && this.wheels.some(w => w.contact)) shift(1);
        else if (this.gear > 1 && roadRpm * (s.gears[this.gear - 2] / s.gears[this.gear - 1]) < s.redline * (0.42 + 0.4 * throttle)) shift(-1);
      } else {
        if (input.shiftUp && this.gear < forwardGears) shift(1);
        if (input.shiftDown && this.gear > 1) shift(-1);
      }
    }
    let engineTorque = s.electric ? torqueAt(s, Math.max(this.rpm, 1)) * throttle : torqueAt(s, this.rpm) * throttle * this.clutch;
    if (throttle < 0.05 && Math.abs(vForward) > 1) engineTorque = -s.torque * (s.electric ? 0.15 : 0.08) * (this.rpm / Math.max(s.redline, 1));
    if (this.reversing && vForward < -8) engineTorque = Math.min(engineTorque, 0);
    this.throttleOut = throttle;
    let driveTorque = engineTorque * ratio * (this.shiftTimer > s.shiftTime * 0.3 ? 0.3 : 1) * 0.92;
    this.assistsState.tcsActive = this.assists.tcs && this.driven.some(w => w.contact && w.slipRatio * Math.sign(ratio) > 0.12);
    if (this.assistsState.tcsActive) driveTorque *= 0.4;

    // --- suspension rays --------------------------------------------------------
    const ray = this._ray, down = _aero.copy(up).multiplyScalar(-1);
    for (const wh of this.wheels) {
      wh.steer = wh.front ? this.steerAngle : 0;
      _attach.set(wh.x, wh.attachY, wh.z).applyQuaternion(this.quaternion).add(pos);
      ray.origin = { x: _attach.x, y: _attach.y, z: _attach.z };
      ray.dir = { x: down.x, y: down.y, z: down.z };
      const hit = this.world.castRayAndGetNormal(ray, this.restLength + wh.r, true, undefined, undefined, this.collider, this.body);
      const next = hit ? clamp(this.restLength + wh.r - hit.timeOfImpact, 0, this.restLength) : 0;
      // A wheel finding ground this step must not produce a damper spike.
      wh.prevCompression = wh.contact ? wh.compression : next;
      wh.compression = next;
      wh.contact = !!hit;
      if (hit) {
        wh.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
        wh.contactPoint.set(_attach.x + down.x * hit.timeOfImpact, _attach.y + down.y * hit.timeOfImpact, _attach.z + down.z * hit.timeOfImpact);
        wh.surface = surfaceAt ? surfaceAt(wh.contactPoint.x, wh.contactPoint.z) : SURFACE.ASPHALT;
      } else wh.surface = SURFACE.ASPHALT;
    }
    // Spring, damper, anti-roll bar and bump stop per wheel.
    const arbFront = this.wheels[0].arb, arbRear = this.wheels[2].arb;
    for (const wh of this.wheels) {
      const mate = this.wheels[this.wheels.indexOf(wh) ^ 1];
      let load = 0;
      if (wh.contact) {
        const rate = (wh.compression - wh.prevCompression) / dt;
        load = wh.k * wh.compression + wh.damper * clamp(rate, -4, 4) + (wh.compression - mate.compression) * (wh.front ? arbFront : arbRear);
        if (wh.compression >= this.restLength - 1e-4) load += wh.k * 3;
        load = clamp(load, 0, m * G * 3);
      }
      wh.load = load;
      wh.grounded = wh.contact && load > 0;
    }
    this.grounded = this.wheels.some(w => w.grounded);
    // --- tyres -----------------------------------------------------------------
    let absActive = false;
    for (let i = 0; i < 4; i++) {
      const wh = this.wheels[i];
      const isDriven = this.driven.includes(wh);
      let driveHere = 0;
      if (isDriven && wh.grounded) {
        const share = s.drive === 'awd' ? (wh.front ? (s.awdSplit ?? 0.4) : 1 - (s.awdSplit ?? 0.4)) / 2 : 0.5;
        driveHere = driveTorque * share;
        // Limited-slip differential: torque flows toward the slower wheel, capped by the clutch capacity.
        const other = this.driven.find(w => w !== wh && w.front === wh.front);
        if (other) driveHere -= clamp((wh.omega - other.omega) * s.lsd * 60, -s.lsd * 900, s.lsd * 900);
      }
      let brakeTorque = brake * s.brake * m * G * (wh.front ? s.brakeBias : 1 - s.brakeBias) / 2 * wh.r * 1.3;
      if (input.handbrake && !wh.front) { brakeTorque += m * 2.4; driveHere = 0; }
      const inertia = 1.4 + (isDriven && !s.electric ? 0.06 * ratio * ratio / this.driven.length : 0);
      if (!wh.grounded) {
        wh.slipRatio = 0; wh.slipAngle = 0; wh.slide = 0; wh.force.set(0, 0, 0);
        wh.omega += dt * (driveHere - Math.sign(wh.omega || 1) * brakeTorque) / inertia;
        if (brakeTorque > 0 && Math.sign(wh.omega) !== Math.sign(wh.omega - dt * Math.sign(wh.omega || 1) * brakeTorque / inertia)) wh.omega = 0;
        wh.omega = clamp(wh.omega, -400, 400);
        wh.spin += wh.omega * dt;
        continue;
      }
      // Tyre frame: wheel heading projected into the contact plane.
      const c = Math.cos(wh.steer), sn = Math.sin(wh.steer);
      const heading = _heading.copy(fwd).multiplyScalar(c).addScaledVector(right, sn);
      const n = wh.normal;
      heading.addScaledVector(n, -heading.dot(n)).normalize();
      const lateral = _lateral.crossVectors(heading, n).normalize();
      const vc = this.pointVelocity(wh.contactPoint, _vc);
      const vLong = vc.dot(heading), vLat = vc.dot(lateral);
      const denom = Math.max(Math.abs(vLong), 3.0);
      const [grip, rolling] = SURFACE_PARAMS[wh.surface] ?? SURFACE_PARAMS[0];
      const onRoad = wh.surface === SURFACE.ASPHALT || wh.surface === SURFACE.PAVEMENT;
      const surfaceMu = grip * (1 - wet * (onRoad ? 0.3 : 0.1));
      const offroad = onRoad ? 1 : THREE.MathUtils.lerp(1, 1.3, s.offroad ?? 0);
      const loadSens = 1 - clamp((wh.load / (m * G / 4) - 1) * 0.09, -0.08, 0.16);
      const tempFactor = 1 - Math.abs(wh.temperature - 85) / 85 * 0.12;
      const handbrakeGrip = input.handbrake && !wh.front ? 0.75 : 1;
      const mu = s.grip * surfaceMu * offroad * loadSens * tempFactor * handbrakeGrip * preset.grip;
      const sr = (wh.omega * wh.r - vLong) / denom;
      const sa = Math.atan2(vLat, denom);
      wh.slipRatio = sr; wh.slipAngle = sa;
      const nx = sr / preset.longStiffness, ny = Math.tan(sa) / preset.latStiffness;
      const slip = Math.hypot(nx, ny);
      wh.slide = clamp(slip - 1, 0, 3) * clamp(speed / 5, 0, 1);
      const peak = mu * wh.load;
      const total = slip > 1e-6 ? peak * tyreCurve(slip) : 0;
      const fx0 = slip > 1e-6 ? total * nx / slip : 0;
      const fy = slip > 1e-6 ? -total * ny / slip : 0;
      // Anti-lock braking: the brake may not ask for more than the tyre can transmit.
      if (this.assists.abs && speed > 2 && !(input.handbrake && !wh.front) && brakeTorque > peak * wh.r * 0.98) {
        brakeTorque = peak * wh.r * 0.96; absActive = true;
      }
      // Implicit wheel-speed update: brake, drive and tyre force are solved together so the
      // stiff tyre stays stable at 120 Hz and the brake settles at the slip the tyre can carry.
      const k = peak * 2.4 / preset.longStiffness / Math.max(1, slip) * wh.r / denom;
      const rollingDir = wh.omega !== 0 ? Math.sign(wh.omega) : Math.sign(vLong);
      const driveTerm = driveHere - rollingDir * brakeTorque;
      const delta = dt * (driveTerm - wh.r * fx0) / (inertia + dt * wh.r * k);
      let newOmega = wh.omega + delta;
      let fx = clamp(fx0 + k * delta, -peak, peak);
      // A brake stops a wheel but never spins it backwards; a stopped wheel slides on kinetic friction.
      if (brakeTorque > 0 && wh.omega !== 0 && Math.sign(newOmega) !== Math.sign(wh.omega) && Math.abs(driveHere) < brakeTorque) {
        newOmega = 0;
        fx = -Math.sign(vLong) * peak * 0.8;
        wh.slipRatio = -Math.sign(vLong);
      }
      wh.omega = clamp(newOmega, -400, 400);
      wh.spin += wh.omega * dt;
      wh.temperature += dt * (Math.abs(sr * fx) + Math.abs(Math.tan(sa) * fy)) * 0.0006 - dt * (wh.temperature - 40) * 0.06;
      const rollForce = -clamp(vLong, -1, 1) * rolling * wh.load;
      const F = wh.force.copy(n).multiplyScalar(wh.load).addScaledVector(heading, fx + rollForce).addScaledVector(lateral, fy);
      // Lateral forces act part-way up toward the centre of mass (roll centre) to keep roll believable.
      _attach.copy(wh.contactPoint).addScaledVector(up, this.cgHeight * 0.35);
      this.body.applyImpulseAtPoint({ x: F.x * dt, y: F.y * dt, z: F.z * dt }, { x: _attach.x, y: _attach.y, z: _attach.z }, true);
    }
    this.assistsState.absActive = absActive;

    // --- electronic stability control ---------------------------------------------
    this.assistsState.escActive = false;
    if (this.assists.esc && !input.handbrake && speed > 8 && this.grounded) {
      const yawRate = this.body.angvel().y;
      const wanted = -vForward * Math.tan(this.steerAngle) / s.wheelbase;
      const maxYaw = s.grip * G / Math.max(speed, 1) * 1.2;
      const error = yawRate - clamp(wanted, -maxYaw, maxYaw);
      if (Math.abs(error) > 0.1) {
        const over = error - Math.sign(error) * 0.1;
        const inertiaYaw = m * (s.width * s.width + s.length * s.length) / 12;
        this.body.applyTorqueImpulse({ x: 0, y: -over * inertiaYaw * 6 * preset.esc * dt, z: 0 }, true);
        this.assistsState.escActive = true;
      }
    }
    // --- aerodynamics and water -------------------------------------------------------
    const v = this.velocity, q = 0.5 * RHO * speed;
    this.body.applyImpulse({ x: -v.x * q * s.cda * dt, y: -v.y * q * s.cda * dt, z: -v.z * q * s.cda * dt }, true);
    const downforce = (s.downforce ?? 0.6) * q * speed * 0.5;
    const balance = s.aeroBalance ?? 0.45;
    _attach.copy(pos).addScaledVector(fwd, (0.5 - balance) * s.wheelbase);
    this.body.applyImpulseAtPoint({ x: 0, y: -downforce * dt, z: 0 }, { x: _attach.x, y: _attach.y, z: _attach.z }, true);
    const depth = (this.waterLevel ?? -1e9) - (pos.y - this.cgHeight);
    this.submerged = clamp(depth / 0.6, 0, 1);
    if (this.submerged > 0) {
      const f = -m * 2.5 * this.submerged * dt;
      this.body.applyImpulse({ x: v.x * f, y: v.y * f + m * G * 0.7 * this.submerged * dt, z: v.z * f }, true);
      this.body.applyTorqueImpulse({ x: 0, y: -this.body.angvel().y * m * 1.5 * this.submerged * dt, z: 0 }, true);
    }
    // Parked cars hold still instead of creeping.
    if (this.grounded && speed < 0.3 && throttle < 0.02 && (brake > 0.1 || input.handbrake || speed < 0.1)) {
      const lv = this.body.linvel();
      this.body.setLinvel({ x: 0, y: lv.y, z: 0 }, true);
      const av = this.body.angvel();
      this.body.setAngvel({ x: av.x * 0.8, y: av.y * 0.8, z: av.z * 0.8 }, true);
    }
  }
}

