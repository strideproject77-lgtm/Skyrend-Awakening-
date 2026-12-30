// Game orchestration: fixed-step physics, world streaming, cameras, HUD and
// the title/pause flow. Rendering runs on the renderer's animation loop.
import RAPIER from '@dimforge/rapier3d-compat';
import { PerspectiveCamera, Scene, Color, Vector3, SpotLight, MathUtils, MeshStandardNodeMaterial } from 'three/webgpu';
import { Engine, QUALITY } from '../engine/renderer.js';
import { SkySystem } from '../engine/sky.js';
import { initTextures } from '../engine/materials.js';
import { CSMShadowNode } from '../engine/CSM.js';
import { World } from '../world/world.js';
import { Vehicle, SURFACE } from '../vehicle/physics.js';
import { CarVisual } from '../vehicle/visual.js';
import { Input } from './input.js';
import { CameraRig } from './camera.js';
import { HUD } from '../ui/hud.js';
import { loadProfile, saveProfile, defaultSetup } from './save.js';
import { CAR_SPECS } from './cars.js';

const STEP = 1 / 120;
const TEST_ROADS = [
  { width: 8.5, shoulder: 1.0, lanes: 2, speed: 90, type: 'rural', points: [
    { x: 120, z: 60 }, { x: 420, z: 30 }, { x: 760, z: 120 }, { x: 980, z: 360 }, { x: 1020, z: 700 }, { x: 880, z: 980 },
    { x: 600, z: 1100 }, { x: 300, z: 1060 }, { x: 60, z: 860 }, { x: -80, z: 560 }, { x: -60, z: 260 }, { x: 40, z: 110 } ] },
  { width: 6.5, shoulder: 0.8, lanes: 2, speed: 60, type: 'rural', points: [
    { x: 760, z: 120 }, { x: 820, z: -120 }, { x: 640, z: -340 }, { x: 300, z: -400 }, { x: 20, z: -260 }, { x: -60, z: 260 } ] }
];

export class Game {
  static async create(root, progress) {
    const game = new Game(root);
    await progress('Starting the renderer', 4);
    await game.init(progress);
    return game;
  }

  constructor(root) {
    this.root = root;
    this.storage = (() => { try { return window.localStorage; } catch { return null; } })();
    this.profile = loadProfile(this.storage);
    // Deep link for testing and sharing: ?car=<id> selects any car for this session.
    const params = this.params = new URLSearchParams(location.search);
    // Fixed camera relative to the car: ?debugcam=x,y,z[,fov] (debug screenshots).
    this.debugCam = params.has('debugcam') ? (params.get('debugcam').split(',').map(Number)) : null;
    this.debugHour = params.get('hour');
    const wanted = new URLSearchParams(location.search).get('car');
    if (wanted && CAR_SPECS[wanted]) { this.profile.selected = wanted; this.profile.cars[wanted] ??= defaultSetup(wanted); }
    this.canvas = root.querySelector('#view');
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 6000);
    this.paused = true;
    this.time = 0;
    this.accumulator = 0;
    this.drift = { score: 0, idle: 0 };
    this.upsideDown = 0;
    this.frameTimes = [];
    this.showStats = false;
  }

  async init(progress) {
    const quality = this.profile.settings.quality === 'auto' ? (matchMedia('(pointer: coarse)').matches ? 'low' : 'high') : this.profile.settings.quality;
    this.engine = await Engine.create(this.canvas, { quality });
    initTextures(this.engine.renderer);
    await progress('Preparing the sky', 10);
    this.sky = new SkySystem(this.engine.renderer, this.scene, { quality: QUALITY[quality] });
    if (this.debugHour !== null) { this.sky.hour = parseFloat(this.debugHour); this.sky.timeScale = 0; }
    this.scene.fogNode = null;
    await progress('Generating the world', 22);
    await RAPIER.init();
    this.physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.physics.timestep = STEP;
    this.world = new World(this.physics, this.scene);
    const dbg = this.params.get('debug') ?? '';
    if (dbg.startsWith('mat:')) this.world.terrainVariant = dbg.slice(4);
    await this.world.build(TEST_ROADS, { centre: { x: 480, z: 380 }, size: 2400 });

    this.physics.step();
    await progress('Loading your car', 78);
    this.spawnPlayer();
    this.visual = await CarVisual.create(this.profile.selected, this.profile.cars[this.profile.selected] ?? {});
    this.scene.add(this.visual.root);
    // Headlight spots (used at night).
    this.headlights = [];
    for (const side of [-1, 1]) {
      const spot = new SpotLight(new Color(1, 0.95, 0.85), 0, 90, Math.PI / 7, 0.45, 1.2);
      this.scene.add(spot); this.scene.add(spot.target);
      this.headlights.push(spot);
    }
    this.input = new Input(this.root);
    Object.assign(this.input.settings, this.profile.settings.input ?? {});
    this.rig = new CameraRig(this.camera, this.world);
    this.rig.setMode(this.profile.settings.camera ?? 'chase');
    this.hud = new HUD(this.root, this);
    if (this.params.has('debug')) this.hud.showScreen(null); // debug screenshots: no title card
    this.engine.buildPipeline(this.scene, this.camera);
    this.engine.motionBlurStrength = this.profile.settings.motionBlur ? 1 : 0;
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('pagehide', () => this.save());
    addEventListener('keydown', e => { if (e.code === 'F3') { e.preventDefault(); this.showStats = !this.showStats; } });
    await progress('Ready', 100);
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.engine.resize(innerWidth, innerHeight, devicePixelRatio || 1);
  }

  save() { saveProfile(this.storage, this.profile); }

  spawnPlayer() {
    const road = this.world.roads[0];
    const p = road.pointAt(0);
    const heading = Math.atan2(-p.tx, -p.tz);
    const spec = this.spec(this.profile.selected);
    this.car?.dispose();
    this.car = new Vehicle(this.physics, spec, { x: p.x, y: p.y, z: p.z }, heading);
    this.car.handlingPreset = this.profile.settings.handling ?? 'sport';
    this.car.assists = { abs: this.profile.settings.abs !== false, tcs: this.profile.settings.tcs !== false, esc: this.profile.settings.esc !== false, autoGears: this.profile.settings.autoGears !== false };
    if (this.rig) this.rig.snap = true;
  }

  spec(id) {
    // Specs are bundled at build time via the glob below.
    const base = CAR_SPECS[id];
    const u = this.profile.cars[id]?.upgrades ?? {};
    return { ...base, power: base.power * (1 + 0.08 * (u.engine ?? 0)), grip: base.grip * (1 + 0.05 * (u.tyres ?? 0)), mass: base.mass * (1 - 0.04 * (u.weight ?? 0)) };
  }

  resume() { this.paused = false; this.hud.showScreen(null); this.accumulator = 0; }
  pause() { this.paused = true; this.hud.showScreen('pause'); this.save(); }

  handleButtons() {
    const i = this.input;
    if (i.consume('Escape')) { if (this.paused && this.hud.screen === 'pause') this.resume(); else if (!this.paused) this.pause(); }
    if (i.consume('Enter') && this.hud.screen === 'title') this.resume();
    if (this.paused) return;
    if (i.consume('KeyC')) { this.profile.settings.camera = this.rig.cycle(); this.hud.toast(`Camera: ${this.rig.modeName}`); this.save(); }
    if (i.consume('KeyR')) this.resetCar();
    if (i.consume('KeyM')) { this.hud.toggleMap(); }
  }

  resetCar() {
    const c = this.car;
    // Nearest point on the nearest road, pointing along it.
    let best = null;
    for (const road of this.world.roads) { const n = road.nearest(c.position.x, c.position.z, 400); if (n && (!best || n.distance < best.distance)) best = { ...n, road }; }
    const p = best ? best.road.pointAt(best.sample.s) : { x: c.position.x, z: c.position.z, tx: -Math.sin(c.heading), tz: -Math.cos(c.heading) };
    const heading = Math.atan2(-p.tx, -p.tz);
    c.reset({ x: p.x, y: this.world.height(p.x, p.z), z: p.z }, heading);
    this.rig.snap = true;
  }

  simulate(dt, input) {
    this.accumulator = Math.min(this.accumulator + dt, 0.1);
    const wet = 0;
    const surface = (x, z) => this.world.surfaceAt(x, z);
    let manual = { shiftUp: input.shiftUp, shiftDown: input.shiftDown };
    while (this.accumulator >= STEP) {
      this.car.step(STEP, { throttle: input.throttle, brake: input.brake, steer: input.steer, handbrake: input.handbrake, ...manual }, surface, { wet });
      manual = { shiftUp: false, shiftDown: false };
      this.physics.timestep = STEP;
      this.physics.step();
      this.accumulator -= STEP;
    }
    // Keep the car inside the world.
    const p = this.car.position;
    const half = this.world.size / 2;
    if (Math.abs(p.x - this.world.centre.x) > half || Math.abs(p.z - this.world.centre.z) > half) this.resetCar();
  }

  updateGame(dt) {
    const c = this.car;
    if (c.impact > 4) this.rig.addShake(Math.min(1, c.impact / 25));
    this.profile.odometer = (this.profile.odometer ?? 0) + c.velocity.length() * dt;
    this.upsideDown = c.up().y < 0.25 ? this.upsideDown + dt : 0;
    if (this.upsideDown > 2) { this.upsideDown = 0; this.resetCar(); }
    if (c.submerged > 0.6) { this.sinking = (this.sinking ?? 0) + dt; if (this.sinking > 1.5) { this.sinking = 0; this.resetCar(); this.hud.toast('Recovered from the water'); } } else this.sinking = 0;
    if (c.shifted) { if (this.audio) this.audio.shift(); c.shifted = 0; }
    // Drift scoring.
    const grounded = c.wheels.some(w => w.grounded);
    const slip = Math.max(...c.wheels.slice(2).map(w => Math.abs(w.slipAngle)));
    if (grounded && c.speedKmh > 30 && slip > 0.2 && slip < 1.6) { this.drift.score += dt * slip * c.speedKmh * 1.4; this.drift.idle = 0; } else this.drift.idle += dt;
    if (this.drift.idle > 1.2) { if (this.drift.score > 80) { this.profile.credits += Math.round(this.drift.score); this.hud.toast(`Drift +${Math.round(this.drift.score).toLocaleString('en-US')} CR`); } this.drift.score = 0; }
  }

  frame(dt) {
    this.time += dt;
    this.handleButtons();
    const input = this.input.read(dt);
    this.lastInput = input;
    if (!this.paused) {
      this.simulate(dt, input);
      this.updateGame(dt);
    }
    this.sky.update(this.paused ? dt * 0.1 : dt);
    this.world.update(this.car.position);
    if (this.debugCam) { const [dx, dy, dz, fov = 50] = this.debugCam; this.camera.position.set(this.car.position.x + dx, this.car.position.y + dy, this.car.position.z + dz); this.camera.lookAt(this.car.position.x, this.car.position.y, this.car.position.z); this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    else this.rig.update(this.car, dt, { speedKmh: this.car.speedKmh, cockpit: this.cockpitEye() });
    const lightsOn = this.sky.isNight;
    this.visual.update(this.car, dt, { headlightsOn: lightsOn, brake: this.car.brakeOut > 0.1, reversing: this.car.reversing });
    this.updateHeadlights(lightsOn);
    this.hud.update(dt);
    this.engine.render(dt);
    this.adapt(dt);
  }

  cockpitEye() {
    const spec = this.car.spec;
    return new Vector3(-0.36, spec.height * 0.64 - this.car.cgHeight, spec.length * 0.04);
  }

  updateHeadlights(on) {
    const c = this.car;
    const fwd = c.forward(new Vector3()), right = c.right(new Vector3());
    this.headlights.forEach((spot, i) => {
      const side = i === 0 ? -1 : 1;
      const pos = c.position.clone().addScaledVector(right, side * spec_width(c) * 0.32).addScaledVector(fwd, spec_length(c) * 0.45).add(new Vector3(0, 0.1, 0));
      spot.position.copy(pos);
      spot.target.position.copy(pos).addScaledVector(fwd, 30).add(new Vector3(0, -2.5, 0));
      spot.intensity = on ? 260 : 0;
    });
  }

  adapt(dt) {
    if (this.profile.settings.quality !== 'auto') return;
    this.frameTimes.push(dt * 1000);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    const before = this.engine.dynamicScale;
    this.engine.adapt(avg);
    if (before !== this.engine.dynamicScale) this.resize();
  }

  diagnostics() {
    const c = this.car;
    return {
      speedKmh: c.speedKmh, forwardSpeed: c.forwardSpeed, gear: c.gear, reversing: c.reversing, rpm: c.rpm, position: [c.position.x, c.position.y, c.position.z], heading: c.heading,
      up: c.up().y, steerAngle: c.steerAngle, contacts: c.wheels.filter(w => w.grounded).length, surface: c.wheels[2].surface, paused: this.paused, screen: this.hud.screen,
      camera: this.rig.modeName, credits: this.profile.credits, vehicle: c.spec.id, input: this.lastInput, render: this.engine.stats, backend: this.engine.backend,
      drift: this.drift.score, slide: Math.max(...c.wheels.map(w => w.slipAngle)), assists: c.assistsState
    };
  }
}

