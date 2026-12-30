// Chase, far chase, hood, cockpit, bumper and cinematic cameras with inertia,
// speed-based field of view, collision avoidance against the terrain and shake.
import { Vector3, Quaternion, MathUtils, PerspectiveCamera } from 'three/webgpu';

const MODES = ['chase', 'far', 'hood', 'cockpit', 'bumper', 'cinematic'];
const _fwd = new Vector3(), _up = new Vector3(), _right = new Vector3(), _tmp = new Vector3(), _goal = new Vector3(), _look = new Vector3();

export class CameraRig {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.mode = 0;
    this.yaw = 0;
    this.position = new Vector3();
    this.target = new Vector3();
    this.fov = MathUtils.degToRad(62);
    this.shake = 0;
    this.shakeTime = 0;
    this.snap = true;
    this.cinematicTime = 0;
    this.baseFov = 62;
  }

  get modeName() { return MODES[this.mode]; }
  cycle() { this.mode = (this.mode + 1) % MODES.length; this.snap = true; return this.modeName; }
  setMode(name) { const i = MODES.indexOf(name); if (i >= 0) { this.mode = i; this.snap = true; } }

  addShake(amount) { this.shake = Math.min(1.5, this.shake + amount); }

  update(car, dt, { speedKmh, cockpit = null, visual = null } = {}) {
    const pos = car.position;
    const fwd = car.forward(_fwd), up = car.up(_up);
    const v = car.velocity;
    const movingForward = car.forwardSpeed > 2;
    const travelYaw = Math.atan2(-v.x, -v.z);
    const carYaw = car.heading;
    const rate = 1 - Math.exp(-dt * (movingForward ? 4.5 : 8));
    let eye = _goal, look = _look;
    const mode = MODES[this.mode];
    let fov = this.baseFov;
    if (mode === 'cinematic') {
      this.cinematicTime += dt;
      const t = this.cinematicTime * 0.25;
      const r = 7.5 + Math.sin(t * 0.7) * 1.5;
      eye.set(pos.x + Math.sin(t) * r, 0, pos.z + Math.cos(t) * r);
      eye.y = this.world.height(eye.x, eye.z) + 1.2 + Math.sin(t * 1.3) * 0.5;
      look.copy(pos).addScaledVector(up, 0.4);
      fov = 38;
      this.position.copy(eye); this.target.copy(look);
    } else if (mode === 'hood' || mode === 'cockpit' || mode === 'bumper') {
      const spec = car.spec;
      const local = mode === 'hood' ? new Vector3(0, spec.height * 0.78 - car.cgHeight + 0.05, -spec.length * 0.18)
        : mode === 'cockpit' ? (cockpit ?? new Vector3(-0.36, spec.height * 0.62 - car.cgHeight, spec.length * 0.05))
        : new Vector3(0, 0.45 - car.cgHeight, -spec.length / 2 + 0.1);
      eye.copy(local).applyQuaternion(car.quaternion).add(pos);
      look.copy(eye).addScaledVector(fwd, 30);
      fov = mode === 'cockpit' ? 70 : mode === 'hood' ? 66 : 72;
      this.position.copy(eye); this.target.copy(look);
    } else {
      // Follow the direction of travel partly so slides are visible.
      const blend = movingForward ? 0.45 : 0.0;
      const wrap0 = a => MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
      const goal = carYaw + wrap0(travelYaw - carYaw);
      const desired = carYaw + (goal - carYaw) * blend;
      const wrap = a => MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
      this.yaw += wrap(desired - this.yaw) * (this.snap ? 1 : rate);
      const back = _tmp.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const far = mode === 'far';
      const dist = (far ? 11 : 6.2) + speedKmh / (far ? 90 : 120);
      const height = (far ? 3.6 : 1.75) + speedKmh / 400;
      eye.set(pos.x + back.x * dist, pos.y + height, pos.z + back.z * dist);
      // Keep the camera above the ground.
      const ground = this.world.height(eye.x, eye.z) + 0.6;
      if (eye.y < ground) eye.y = ground;
      look.set(pos.x - back.x * 3, pos.y + 0.5, pos.z - back.z * 3);
      const damp = this.snap ? 1 : 1 - Math.exp(-dt * 12);
      this.position.lerp(eye, damp);
      this.target.lerp(look, this.snap ? 1 : 1 - Math.exp(-dt * 18));
      fov = (far ? 56 : 60) + MathUtils.clamp(speedKmh / 300, 0, 1) * 18;
    }
    // Shake from impacts and rough ground.
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const rough = car.wheels.some(w => w.grounded && w.surface >= 2) ? Math.min(1, speedKmh / 80) * 0.15 : 0;
    const amp = this.shake * 0.12 + rough * 0.03;
    this.shakeTime += dt * (18 + this.shake * 20);
    const sx = Math.sin(this.shakeTime * 1.3) * amp, sy = Math.cos(this.shakeTime * 1.7) * amp;
    const lateral = _right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.camera.position.copy(this.position).addScaledVector(lateral, sx).addScaledVector(up, sy);
    this.camera.lookAt(this.target);
    // Roll slightly into corners for the chase cameras.
    if (mode === 'chase' || mode === 'far') {
      const roll = -car.body.angvel().y * 0.012;
      this.camera.rotateZ(roll);
    }
    const targetFov = MathUtils.degToRad(fov);
    this.fov = this.snap ? targetFov : MathUtils.lerp(this.fov, targetFov, 1 - Math.exp(-dt * 4));
    if (this.camera.far !== 6000) { this.camera.near = 0.1; this.camera.far = 6000; }
    this.camera.fov = MathUtils.radToDeg(this.fov);
    this.camera.updateProjectionMatrix();
    this.snap = false;
  }
}
