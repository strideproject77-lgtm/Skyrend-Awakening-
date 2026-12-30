import { Renderer } from './gfx/renderer.js';
import { World } from './world/world.js';
import { LANDMARKS, DISTRICTS } from './world/layout.js';
import { SURFACE } from './world/terrain.js';
import { Vehicle, collideVehicles } from './vehicle/physics.js';
import { CarVisual } from './vehicle/car-visual.js';
import { VEHICLES, getVehicle, effectiveSpec, defaultSetup, fullName } from './vehicle/specs.js';
import { loadProfile, saveProfile, buyCar, sellCar, buyUpgrade, level } from './game/save.js';
import { EVENTS, Race, aiInput, payout, routeYaw } from './game/race.js';
import { Environment } from './game/environment.js';
import { Input } from './game/input.js';
import { Audio } from './audio/audio.js';
import { UI, SHELL, money, clock } from './ui/ui.js';
import { renderMapImage } from './ui/map-image.js';
import { Effects } from './gfx/effects.js';
import { clamp, damp, add, quatRotate, lerp, wrapAngle } from './core/math.js';

const STEP = 1 / 240;
const CAMERAS = ['Chase', 'Far chase', 'Cockpit', 'Bumper', 'Cinematic'];

class Game {
  static async create(root, progress) {
    const game = new Game(root);
    game.world = await World.create(game.renderer, progress);
    await progress('Starting the engine', 90);
    game.start(root);
    return game;
  }

  constructor(root) {
    this.storage = (() => { try { return window.localStorage; } catch { return null; } })();
    this.profile = loadProfile(this.storage);
    this.canvas = root.querySelector('#view');
    this.renderer = new Renderer(this.canvas);
    this.touch = matchMedia('(pointer: coarse)').matches;
    document.body.classList.toggle('touch-device', this.touch);
    this.autoQuality = this.touch ? 'low' : 'medium';
    this.applyQuality();
  }

  start(root) {
    this.terrain = this.world.terrain;
    this.mapImage = renderMapImage(this.terrain);
    this.environment = new Environment();
    this.effects = new Effects();
    this.audio = new Audio();
    this.audio.volume = this.profile.settings.volume;
    this.ui = new UI(root, this);
    this.input = new Input(root);
    this.viewing = this.profile.selected;
    this.garageTab = 'overview';
    this.history = [];
    this.race = null;
    this.rivals = [];
    this.paused = true;
    this.time = 0;
    this.accumulator = 0;
    this.drift = { score: 0, idle: 0 };
    this.upsideDown = 0;
    this.camera = { eye: [0, 30, 0], target: [0, 0, 0], yaw: 0, fov: 1.1 };
    this.frameTimes = [];
    this.car = null;
    this.spawnPlayer(180, 215, 0);
    this.ui.show('title');
    const unlock = () => this.audio.start();
    addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
    addEventListener('pagehide', () => this.save());
  }

  save() { saveProfile(this.storage, this.profile); }

  applyQuality() {
    const q = this.profile.settings.quality;
    this.renderer.setQuality(q === 'auto' ? this.autoQuality : q);
    if (this.world) { this.world.propCentre = null; this.world.grassCentre = null; }
  }

  spec(id) { return effectiveSpec(getVehicle(id), this.profile.cars[id] ?? defaultSetup(getVehicle(id))); }

  spawnPlayer(x, z, yaw) {
    const spec = this.spec(this.profile.selected);
    this.car = new Vehicle(spec, x, this.terrain.height(x, z), z, yaw);
    this.visual?.dispose();
    this.visual = new CarVisual(this.renderer, spec, this.profile.cars[this.profile.selected]);
    this.camera.yaw = yaw;
    this.snapCamera = true;
  }

  // Rebuild the player's car in place after garage changes.
  refitPlayer() {
    const { p, heading } = this.car;
    this.spawnPlayer(p[0], p[2], heading);
  }

  rebuildPreview() {
    this.preview?.visual.dispose();
    this.preview = null;
    if (this.ui.screen !== 'garage') return;
    const id = this.viewing, setup = this.profile.cars[id] ?? defaultSetup(getVehicle(id)), spec = effectiveSpec(getVehicle(id), setup);
    const car = new Vehicle(spec, this.car.p[0], this.car.p[1] - this.car.cgHeight, this.car.p[2], this.car.heading);
    car.q = this.car.q; car.p = [this.car.p[0], this.car.p[1] - this.car.cgHeight + car.cgHeight, this.car.p[2]];
    this.preview = { car, visual: new CarVisual(this.renderer, spec, setup) };
  }

  open(screen) {
    if (this.ui.screen) this.history.push(this.ui.screen);
    this.paused = true;
    this.viewing = this.profile.selected;
    this.ui.show(screen);
    this.rebuildPreview();
  }

  back() {
    const previous = this.history.pop();
    this.ui.show(previous ?? null);
    this.paused = Boolean(previous);
    this.rebuildPreview();
  }

  resume() {
    this.history = [];
    this.ui.show(null);
    this.rebuildPreview();
    this.paused = false;
    this.accumulator = 0;
    this.ui.$('hud').hidden = false;
  }

  action(act, arg) {
    const p = this.profile, id = this.viewing, setup = p.cars[id];
    const refit = () => {
      this.save(); this.ui.refresh(); this.rebuildPreview();
      if (id === p.selected) this.refitPlayer();
    };
    switch (act) {
      case 'drive': case 'resume': this.audio.start(); this.resume(); break;
      case 'open': this.open(arg); break;
      case 'back': this.back(); break;
      case 'view': this.viewing = arg; this.garageTab = 'overview'; this.ui.refresh(); this.rebuildPreview(); break;
      case 'tab': this.garageTab = arg; this.ui.refresh(); break;
      case 'buy': if (buyCar(p, arg)) refit(); break;
      case 'select': if (p.cars[arg]) { p.selected = arg; refit(); } break;
      case 'sell': {
        const wasCurrent = p.selected === arg;
        if (sellCar(p, arg)) { this.save(); this.viewing = p.selected; if (wasCurrent) this.refitPlayer(); this.ui.refresh(); this.rebuildPreview(); }
        break;
      }
      case 'upgrade': if (buyUpgrade(p, id, arg)) refit(); break;
      case 'colour': case 'rimColour': setup[act] = Number(arg); refit(); break;
      case 'finish': case 'rim': case 'spoiler': setup[act] = arg; refit(); break;
      case 'race': this.startRace(arg); break;
      case 'quit-race': this.endRace(); this.resume(); break;
      case 'travel': {
        if (this.race) break;
        const l = LANDMARKS.find(x => x.id === arg), r = this.terrain.nearestRoadPoint(l.x, l.z);
        this.spawnPlayer(r.position[0], r.position[2], r.yaw);
        this.resume();
        break;
      }
    }
  }

  change(key, value, type) {
    const s = this.profile.settings;
    if (key === 'customColour' || key === 'ride' || key.startsWith('tune.')) {
      const setup = this.profile.cars[this.viewing];
      if (key === 'customColour') setup.colour = parseInt(value.slice(1), 16);
      else if (key === 'ride') setup.ride = Number(value);
      else setup.tune[key.slice(5)] = Number(value);
      this.save(); this.rebuildPreview();
      if (this.viewing === this.profile.selected) this.refitPlayer();
      return;
    }
    s[key] = key === 'volume' ? Number(value) : value;
    if (key === 'volume') this.audio.setVolume(s.volume);
    if (key === 'quality') { this.applyQuality(); }
    this.save();
  }

  startRace(id) {
    const event = EVENTS.find(e => e.id === id);
    this.endRace();
    const race = (this.race = new Race(event, this.terrain));
    const route = race.route, yaw = routeYaw(route, 1);
    const ahead = [-Math.sin(yaw), -Math.cos(yaw)], side = [Math.cos(yaw), -Math.sin(yaw)];
    const grid = i => {
      const back = -Math.floor(i / 2) * 8 + 8, lane = i % 2 ? 2.8 : -2.8;
      return [route[0][0] + ahead[0] * back + side[0] * lane, route[0][1] + ahead[1] * back + side[1] * lane];
    };
    const [px, pz] = grid(event.rivals);
    this.spawnPlayer(px, pz, yaw);
    this.playerRacer = race.addRacer(this.car, 'You', true);
    // Rivals are matched to the player's performance level.
    const mine = this.car.spec.power / this.car.spec.mass;
    const pool = VEHICLES.filter(v => v.id !== this.profile.selected).sort((a, b) => Math.abs(a.power / a.mass - mine) - Math.abs(b.power / b.mass - mine));
    for (let i = 0; i < event.rivals; i++) {
      const v = pool[i % pool.length], setup = defaultSetup(v), spec = effectiveSpec(v, setup), [x, z] = grid(i);
      const car = new Vehicle(spec, x, this.terrain.height(x, z), z, yaw);
      this.rivals.push({ car, visual: new CarVisual(this.renderer, spec, setup), racer: race.addRacer(car, fullName(v), false) });
    }
    this.resume();
    this.countShown = null;
  }

  endRace() {
    for (const r of this.rivals) r.visual.dispose();
    this.rivals = [];
    this.race = null;
    this.ui.$('race').hidden = true;
    this.ui.$('banner').textContent = '';
  }

  resetCar() {
    const c = this.car;
    if (this.race) {
      const r = this.playerRacer, i = r.passed ? this.race.gates[(r.passed - 1) % this.race.gates.length] : 0, p = this.race.route[i];
      this.spawnPlayer(p[0], p[1], routeYaw(this.race.route, i));
      r.car = this.car;
    } else {
      const road = this.terrain.nearestRoadPoint(c.p[0], c.p[2]);
      this.spawnPlayer(road.position[0], road.position[2], road.yaw);
    }
  }

  handleButtons() {
    const i = this.input;
    if (i.consume('pause')) {
      if (this.ui.screen && this.ui.screen !== 'title') this.back();
      else if (!this.ui.screen) this.open('pause');
    }
    if (i.consume('map')) { if (this.ui.screen === 'map') this.back(); else if (!this.ui.screen) this.open('map'); }
    if (i.consume('garage') && !this.ui.screen && !this.race) this.open('garage');
    if (this.paused) { i.pressed.clear(); return; }
    if (i.consume('camera')) {
      this.profile.settings.camera = (this.profile.settings.camera + 1) % CAMERAS.length;
      this.ui.toast(`Camera: ${CAMERAS[this.profile.settings.camera]}`);
      this.save();
    }
    if (i.consume('reset')) this.resetCar();
  }

  simulate(dt, input) {
    this.accumulator = Math.min(this.accumulator + dt, 0.1);
    const env = { colliders: this.world.colliders, wet: this.environment.weather.wet };
    let manual = { shiftUp: input.shiftUp, shiftDown: input.shiftDown };
    const counting = this.race && this.race.countdown > 0;
    const finished = this.race && this.playerRacer.finished !== null;
    const rivalInputs = this.rivals.map(r => counting || r.racer.finished !== null ? { throttle: 0, brake: 1, steer: 0, handbrake: true }
      : aiInput(r.racer, this.race.route, Boolean(this.race.event.closed), this.race.event.skill, r.car.spec.grip * (1 - env.wet * 0.28)));
    Object.assign(this.car.assists, { abs: this.profile.settings.abs, tcs: this.profile.settings.tcs, stability: this.profile.settings.stability, autoGears: this.profile.settings.autoGears });
    while (this.accumulator >= STEP) {
      const drive = counting ? { throttle: 0, brake: 0, steer: input.steer, handbrake: true }
        : finished ? { throttle: 0, brake: 0.6, steer: input.steer, handbrake: false } : { ...input, ...manual };
      manual = { shiftUp: false, shiftDown: false };
      this.car.step(STEP, drive, this.terrain, env);
      this.rivals.forEach((r, i) => r.car.step(STEP, rivalInputs[i], this.terrain, env));
      for (let a = 0; a < this.rivals.length; a++) {
        collideVehicles(this.car, this.rivals[a].car);
        for (let b = a + 1; b < this.rivals.length; b++) collideVehicles(this.rivals[a].car, this.rivals[b].car);
      }
      this.world.clampToWorld(this.car);
      this.accumulator -= STEP;
    }
    this.world.stepCones(dt, [this.car, ...this.rivals.map(r => r.car)]);
  }

  updateGame(dt, input) {
    const c = this.car, p = this.profile;
    if (c.shifted) { this.audio.shift(); c.shifted = 0; }
    if (c.impact > 2.5 && this.time - (this.lastImpact ?? 0) > 0.25) { this.audio.impact(c.impact); this.lastImpact = this.time; }
    p.odometer += Math.hypot(c.v[0], c.v[2]) * dt;

    this.upsideDown = c.up()[1] < 0.25 ? this.upsideDown + dt : 0;
    if (c.submerged > 0.5) { if (!this.sinking) { this.sinking = this.time; this.audio.splash(); this.ui.toast('Too deep — recovering to the road'); } else if (this.time - this.sinking > 1.8) { this.sinking = 0; this.resetCar(); } }
    else this.sinking = 0;
    if (this.upsideDown > 2.2) { this.upsideDown = 0; this.resetCar(); }

    // Discoveries and drift scoring in free roam.
    for (const l of LANDMARKS) if (!p.discovered.includes(l.id) && Math.hypot(l.x - c.p[0], l.z - c.p[2]) < 70) {
      p.discovered.push(l.id); p.xp += 400; p.credits += 5000; this.save();
      this.ui.toast(`Discovered ${l.name} · +5,000 CR`); this.audio.beep(880, 0.3);
    }
    const local = c.toLocal(c.v), angle = Math.abs(Math.atan2(local[0], Math.abs(local[2])));
    const grounded = c.wheels.some(w => w.contact);
    if (grounded && c.speedKmh > 30 && angle > 0.22 && angle < 1.7) { this.drift.score += dt * angle * c.speedKmh * 1.6; this.drift.idle = 0; }
    else this.drift.idle += dt;
    if (c.impact > 3) this.drift.score = 0;
    if (this.drift.idle > 1.2 && this.drift.score > 0) {
      if (this.drift.score > 80) {
        const earned = Math.round(this.drift.score);
        p.credits += earned; p.xp += Math.round(earned / 4); this.save();
        this.ui.toast(`Drift +${earned.toLocaleString('en-US')} CR`);
      }
      this.drift.score = 0;
    }
    this.ui.$('drift').textContent = this.drift.score > 60 ? `DRIFT ${Math.round(this.drift.score)}` : '';

    const race = this.race;
    if (race) {
      const banner = this.ui.$('banner');
      race.step(dt);
      if (race.countdown > -1 && this.playerRacer.finished === null) {
        const n = race.countdown > 0 ? Math.ceil(Math.min(3, race.countdown)) : 'GO';
        if (n !== this.countShown) { this.countShown = n; this.audio.beep(n === 'GO' ? 990 : 550, n === 'GO' ? 0.4 : 0.15); }
        banner.textContent = n;
      } else if (this.playerRacer.finished === null) banner.textContent = '';
      this.ui.$('race').hidden = false;
      const me = this.playerRacer;
      this.ui.$('race-pos').textContent = `P${race.standing(me)}/${race.racers.length}`;
      this.ui.$('race-lap').textContent = race.event.laps > 1 ? `LAP ${me.lap}/${race.event.laps}` : `${Math.round((me.passed / race.total) * 100)}%`;
      this.ui.$('race-time').textContent = clock(me.finished ?? race.time);
      if (me.finished !== null && !race.done) {
        race.done = true;
        const place = race.results.indexOf(me) + 1, reward = payout(race.event, place);
        p.credits += reward; p.xp += Math.round(reward / 20);
        p.records[race.event.id] = Math.min(p.records[race.event.id] ?? 1e9, me.finished);
        this.save();
        banner.textContent = `${['1ST', '2ND', '3RD'][place - 1] ?? `${place}TH`} · +${money(reward)}`;
        this.finishTimer = 6;
      }
      if (race.done && (this.finishTimer -= dt) <= 0) this.endRace();
    }
  }

  updateCamera(dt) {
    const cam = this.camera, c = this.car;
    if (this.ui.screen === 'garage' || this.ui.screen === 'title') {
      const a = this.time * 0.18 + (this.ui.screen === 'title' ? 1.2 : 0), r = this.ui.screen === 'title' ? 5.8 : 6.2;
      cam.eye = [c.p[0] + Math.sin(a) * r, c.p[1] + 1.5, c.p[2] + Math.cos(a) * r];
      // Offset the car away from the menu panel.
      const wide = innerWidth > innerHeight;
      const right = [Math.cos(a), 0, -Math.sin(a)];
      cam.target = wide ? add(c.p, [right[0] * r * 0.22, 0, right[2] * r * 0.22]) : add(c.p, [0, -1.6, 0]);
      cam.fov = 0.85; this.snapCamera = true;
      return;
    }
    const mode = this.profile.settings.camera, fwd = c.forward(), speed = c.speedKmh;
    // Follow the direction of travel so slides are visible.
    const moving = Math.hypot(c.v[0], c.v[2]) > 6 && c.forwardSpeed > 0;
    const travel = moving ? Math.atan2(-c.v[0], -c.v[2]) : c.heading;
    const goal = c.heading + wrapAngle(travel - c.heading) * 0.45;
    cam.yaw += wrapAngle(goal - cam.yaw) * (this.snapCamera ? 1 : 1 - Math.exp(-dt * 4.5));
    const back = [Math.sin(cam.yaw), 0, Math.cos(cam.yaw)];
    let eye, target, fov = 1.0 + clamp(speed / 300, 0, 1) * 0.28, rate = 14;
    if (mode === 2) { eye = c.toWorld([this.visual.cabin.eye[0], this.visual.cabin.eye[1] - c.cgHeight + (c.spec.ride ?? 0), this.visual.cabin.eye[2]]); target = add(eye, fwd.map(v => v * 20)); fov += 0.1; rate = 0; }
    else if (mode === 3) { eye = c.toWorld([0, 0.25, -c.spec.length / 2 - 0.15]); target = add(eye, fwd.map(v => v * 20)); fov += 0.08; rate = 0; }
    else if (mode === 4) {
      const t = this.time * 0.11;
      eye = [c.p[0] + Math.sin(t) * 9, c.p[1] + 1.3 + Math.sin(t * 0.7), c.p[2] + Math.cos(t) * 9];
      target = [...c.p]; fov = 0.75; rate = 0;
    } else {
      const d = (mode === 1 ? 10.5 : 6.4) + speed / 110, h = (mode === 1 ? 3.8 : 1.9);
      eye = [c.p[0] + back[0] * d, c.p[1] + h, c.p[2] + back[2] * d];
      target = [c.p[0] - back[0] * 4, c.p[1] + 0.55, c.p[2] - back[2] * 4];
    }
    const floor = this.terrain.height(eye[0], eye[2], eye[1] + 2) + 0.6;
    if (mode < 2 || mode === 4) eye[1] = Math.max(eye[1], floor);
    const snap = this.snapCamera || !rate;
    cam.eye = snap ? eye : eye.map((v, i) => damp(cam.eye[i], v, rate, dt));
    cam.target = snap ? target : target.map((v, i) => damp(cam.target[i], v, rate, dt));
    cam.fov = this.snapCamera ? fov : lerp(cam.fov, fov, Math.min(1, dt * 4));
    this.snapCamera = false;
  }

  draw(dt) {
    const env = this.environment.uniforms(this.time);
    const c = this.car, showCar = this.preview ?? { car: c, visual: this.visual };
    const lightsOn = env.night > 0.45 || this.environment.weather.fog > 0.003 || this.environment.weather.rain > 0.5;
    const braking = c.brakeOut > 0.1 ? 1 : 0;
    const items = this.world.items(this.time, lightsOn);
    items.push(...showCar.visual.items(showCar.car, { brake: braking, headOn: lightsOn ? 1 : 0 }));
    for (const r of this.rivals) items.push(...r.visual.items(r.car, { brake: r.car.brakeOut > 0.1 ? 1 : 0, headOn: lightsOn ? 1 : 0 }));
    if (this.race && this.race.countdown <= 3.2 && this.playerRacer.finished === null) this.effects.gate(this.race.gatePosition(this.playerRacer.passed), this.race.gatePosition(this.playerRacer.passed + 1), this.terrain);
    else this.effects.clearGate();
    this.effects.update(dt, [this.car, ...this.rivals.map(r => r.car)], this.terrain, this.camera, this.environment.weather.rain);
    const view = { eye: this.camera.eye, target: this.camera.target, fov: this.camera.fov, focus: c.p };
    if (innerHeight > innerWidth) view.fov = Math.min(1.5, view.fov * 1.3);
    const fwd = c.forward();
    this.renderer.resize(innerWidth, innerHeight, devicePixelRatio || 1);
    this.renderer.render(view, env, items, this.world.water, {
      headPower: lightsOn && env.night > 0.25 ? 9 : 0, headPos: this.visual.lightPositions(c), headDir: [fwd[0], fwd[1] - 0.08, fwd[2]],
      lines: this.effects.batches(env), blur: this.paused ? 0 : clamp((c.speedKmh - 110) / 220, 0, 1)
    });
  }

  updateHud() {
    const c = this.car, mph = this.profile.settings.units === 'mph';
    this.ui.$('speed').textContent = Math.round(c.speedKmh * (mph ? 0.621371 : 1));
    this.ui.$('unit').textContent = mph ? 'MPH' : 'KM/H';
    this.ui.$('gear').textContent = c.reversing ? 'R' : c.spec.electric ? 'D' : c.gear;
    this.ui.$('rpm').textContent = `${Math.round(c.rpm / 100) * 100} RPM`;
    this.ui.dial(c.rpm, c.spec.redline);
    let district = 'Shinkai Peninsula';
    for (const d of DISTRICTS) if (Math.hypot(d.x - c.p[0], d.z - c.p[2]) < d.radius) district = d.name;
    const h = Math.floor(this.environment.hour), m = Math.floor((this.environment.hour % 1) * 6) * 10;
    this.ui.$('district').textContent = district;
    this.ui.$('wallet').textContent = `${money(this.profile.credits)} · LV ${level(this.profile.xp)} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const markers = LANDMARKS.map(l => ({ x: l.x, z: l.z, r: 9, colour: this.profile.discovered.includes(l.id) ? '#29d3c4' : '#9aa0a8' }));
    for (const r of this.rivals) markers.push({ x: r.car.p[0], z: r.car.p[2], r: 8, colour: '#ff4a5a' });
    if (this.race) { const g = this.race.gatePosition(this.playerRacer.passed); markers.push({ x: g[0], z: g[1], r: 14, colour: '#ffe14a' }); }
    this.ui.minimap(c, markers);
  }

  // Automatic quality: trade resolution first, then the preset, to hold frame rate.
  adapt(ms) {
    if (this.profile.settings.quality !== 'auto') { this.renderer.dynamicScale = 1; return; }
    this.frameTimes.push(ms);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    const r = this.renderer;
    if (avg > 24) {
      if (r.dynamicScale > 0.65) r.dynamicScale -= 0.12;
      else if (this.autoQuality !== 'low') { this.autoQuality = this.autoQuality === 'high' ? 'medium' : 'low'; r.dynamicScale = 0.9; this.applyQuality(); }
    } else if (avg < 17.5) {
      if (r.dynamicScale < 1) r.dynamicScale = Math.min(1, r.dynamicScale + 0.08);
      else if (this.autoQuality === 'medium' && !this.touch) { this.autoQuality = 'high'; this.applyQuality(); }
    }
  }

  frame(now) {
    const ms = now - (this.last ?? now);
    this.last = now;
    const dt = clamp(ms / 1000, 0, 0.1);
    this.time += dt;
    this.handleButtons();
    const input = this.input.read(dt);
    if (!this.paused) {
      this.simulate(dt, input);
      this.updateGame(dt, input);
    }
    this.lastInput = input;
    this.environment.update(this.paused ? dt * 0.001 : dt, this.profile.settings);
    this.updateCamera(dt);
    this.world.update(this.car.p);
    this.draw(dt);
    if (!this.paused) this.updateHud();
    const c = this.car;
    this.audio.update({
      spec: c.spec, rpm: c.rpm, throttle: c.throttleOut, speed: Math.hypot(c.v[0], c.v[2]), paused: this.paused,
      slide: Math.max(...c.wheels.map(w => (w.contact ? w.slide : 0))), surfaceRough: c.wheels[2].surface !== SURFACE.ASPHALT && c.wheels[2].surface !== SURFACE.PAVEMENT,
      rain: this.environment.weather.rain, coast: clamp((-c.p[0] - 900) / 350, 0, 1)
    });
    if (ms > 0) this.adapt(ms);
  }

  diagnostics() {
    const c = this.car;
    return {
      speedKmh: c.speedKmh, forwardSpeed: c.forwardSpeed, gear: c.gear, reversing: c.reversing, rpm: c.rpm, position: [...c.p], heading: c.heading,
      up: c.up()[1], steerAngle: c.steerAngle, contacts: c.wheels.filter(w => w.contact).length, surface: c.wheels[2].surface, submerged: c.submerged,
      input: this.lastInput, paused: this.paused, screen: this.ui.screen, camera: this.profile.settings.camera, credits: this.profile.credits,
      vehicle: c.spec.id, owned: Object.keys(this.profile.cars), render: this.renderer.stats, quality: this.renderer.quality.scale,
      race: this.race && { id: this.race.event.id, time: this.race.time, countdown: this.race.countdown, passed: this.playerRacer.passed, total: this.race.total, rivals: this.rivals.map(r => r.racer.passed) }
    };
  }
}

function boot() {
  const root = document.querySelector('#app');
  root.innerHTML = SHELL;
  const fail = error => {
    console.error(error);
    const el = root.querySelector('#loading') ?? root;
    el.hidden = false;
    el.innerHTML = '<h1>SHINKAI</h1><p></p><button>RELOAD</button>';
    el.querySelector('p').textContent = `Something went wrong: ${error?.message ?? error}`;
    el.querySelector('button').addEventListener('click', () => location.reload());
  };
  const text = root.querySelector('#loading-text');
  // A timer backs up requestAnimationFrame, which is paused in background tabs.
  const paint = () => new Promise(resolve => { requestAnimationFrame(() => setTimeout(resolve, 0)); setTimeout(resolve, 120); });
  const progress = async (label, percent) => { text.textContent = `${label}… ${percent}%`; await paint(); };
  Game.create(root, progress).then(game => {
    let failed = false;
    const loop = now => {
      if (failed) return;
      try { game.frame(now); requestAnimationFrame(loop); } catch (error) { failed = true; fail(error); }
    };
    root.querySelector('#loading').hidden = true;
    requestAnimationFrame(loop);
    window.__SHINKAI__ = Object.freeze({ snapshot: () => game.diagnostics() });
    for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) document.addEventListener(type, e => e.preventDefault(), { passive: false });
    root.querySelector('#view').addEventListener('webglcontextlost', e => { e.preventDefault(); failed = true; fail(new Error('The graphics context was lost. Reload to continue.')); });
  }).catch(fail);
}
boot();
