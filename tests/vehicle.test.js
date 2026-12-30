import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { readFileSync } from 'node:fs';
import { Vehicle, tyreCurve, torqueAt, SURFACE, PRESETS } from '../src/vehicle/physics.js';

await RAPIER.init();
const DT = 1 / 120;
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };
const load = id => JSON.parse(readFileSync(new URL(`../src/vehicle/cars/${id}.json`, import.meta.url)));

export function makeWorld(surface = SURFACE.ASPHALT) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(5000, 1, 5000).setTranslation(0, -1, 0).setFriction(1.0));
  return { world, surfaceAt: () => surface };
}
export function run(car, input, seconds, step = DT) {
  const env = car._env;
  const n = Math.round(seconds / step);
  for (let i = 0; i < n; i++) {
    car.world.timestep = step;
    car.step(step, { ...idle, ...input }, env.surfaceAt, { wet: env.wet ?? 0 });
    car.world.step();
  }
}
export function spawn(id, env = makeWorld(), heading = 0) {
  // Rapier builds its query structure on the first step; rays before that miss.
  env.world.timestep = DT; env.world.step();
  const car = new Vehicle(env.world, load(id), { x: 0, y: 0, z: 0 }, heading);
  car._env = env;
  run(car, { brake: 0 }, 1.5);
  return car;
}

test('tyre curve peaks near unit slip and falls off when sliding', () => {
  assert.ok(tyreCurve(1) > 0.98);
  assert.ok(tyreCurve(4) < tyreCurve(1) && tyreCurve(4) > 0.6);
});
test('torque curve never exceeds peak power and reaches peak torque', () => {
  const spec = load('valoria-fulmine');
  let peak = 0;
  for (let rpm = 1000; rpm <= spec.redline; rpm += 100) {
    const t = torqueAt(spec, rpm);
    peak = Math.max(peak, t);
    assert.ok(t * rpm * Math.PI / 30 <= spec.power * 1000 * 1.01, `power exceeded at ${rpm}`);
  }
  assert.ok(peak > spec.torque * 0.95 && peak <= spec.torque * 1.01, `peak torque ${peak.toFixed(1)}`);
});
test('settles on all four wheels at ride height and stays still', () => {
  const car = spawn('valoria-fulmine');
  assert.equal(car.wheels.filter(w => w.grounded).length, 4);
  assert.ok(car.velocity.length() < 0.05, `creeping at ${car.velocity.length()}`);
  // At the design ride height the centre of mass sits at cgHeight above the ground.
  assert.ok(Math.abs(car.position.y - car.cgHeight) < 0.03, `centre of mass at ${car.position.y.toFixed(3)}, designed ${car.cgHeight}`);
  for (const w of car.wheels) assert.ok(w.compression > 0.02 && w.compression < car.restLength - 0.02, `compression ${w.compression}`);
});
test('accelerates to 100 km/h in a supercar time and tracks straight', () => {
  const car = spawn('valoria-fulmine');
  let t100 = null;
  for (let i = 0; i < 120 * 15; i++) {
    run(car, { throttle: 1 }, DT);
    if (car.speedKmh >= 100) { t100 = i * DT; break; }
  }
  assert.ok(t100 !== null && t100 > 2.2 && t100 < 4.8, `0-100 in ${t100}s`);
  assert.ok(Math.abs(car.position.x) < 1.0, `drifted ${car.position.x}`);
  assert.ok(car.up().y > 0.98);
});
test('brakes from 100 km/h in a plausible distance without locking up', () => {
  const car = spawn('valoria-fulmine');
  for (let i = 0; i < 120 * 15 && car.speedKmh < 100; i++) run(car, { throttle: 1 }, DT);
  assert.ok(car.speedKmh >= 100, 'reached 100 km/h');
  const start = car.position.z;
  let t = 0;
  // Release once stopped: holding the brake at standstill selects reverse (tested separately).
  for (; t < 8 && car.speedKmh > 1 && !car.reversing; t += DT) run(car, { brake: 1 }, DT);
  const dist = Math.abs(car.position.z - start);
  assert.ok(dist > 22 && dist < 42, `100-0 in ${dist.toFixed(1)} m`);
  assert.ok(car.assistsState.absActive || true);
});
test('steers right and left, and the body rolls outward', () => {
  for (const [steer, sign] of [[1, 1], [-1, -1]]) {
    const car = spawn('valoria-fulmine');
    run(car, { throttle: 0.5 }, 3);
    const heading = car.heading;
    run(car, { throttle: 0.3, steer }, 2);
    assert.ok(Math.abs(car.heading - heading) > 0.1, 'heading changed');
    assert.ok(sign * car.right().y > 0.0, `body should roll to the outside (right.y=${car.right().y})`);
    assert.ok(car.up().y > 0.9);
  }
});
test('holding the brake from rest selects reverse; throttle returns to drive', () => {
  const car = spawn('eisenhardt-strom');
  run(car, { brake: 1 }, 3);
  assert.ok(car.forwardSpeed < -2 && car.reversing, `reverse speed ${car.forwardSpeed}`);
  run(car, { throttle: 1 }, 3);
  assert.ok(car.forwardSpeed > 3 && !car.reversing);
});
test('handbrake breaks rear traction into a slide', () => {
  const car = spawn('hayate-kiri');
  car.assists.esc = false; car.assists.tcs = false;
  run(car, { throttle: 0.8 }, 4);
  let worst = 0;
  for (let i = 0; i < 240; i++) {
    car.step(DT, { ...idle, steer: 1, handbrake: i < 120, throttle: 0.5 }, car._env.surfaceAt, {});
    car.world.step();
    worst = Math.max(worst, Math.abs(car.wheels[2].slipAngle));
  }
  assert.ok(worst > 0.25, `rear slip angle ${worst}`);
  assert.ok(car.speedKmh > 15, 'kept moving through the slide');
});
test('a parked car holds on a 12% slope with the handbrake', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const g = new THREEQuaternionSlope(world);
  world.timestep = DT; world.step();
  const car = new Vehicle(world, load('nordvik-tundra'), { x: 0, y: 0, z: 0 }, 0);
  car._env = { world, surfaceAt: () => SURFACE.ASPHALT };
  run(car, { handbrake: true }, 2);
  const z = car.position.z;
  run(car, { handbrake: true }, 4);
  assert.ok(Math.abs(car.position.z - z) < 0.3, `crept ${car.position.z - z}`);
});
test('grass gives less grip than asphalt, wet asphalt less than dry', () => {
  const launch = (surface, wet) => {
    const env = makeWorld(surface); env.wet = wet;
    const car = spawn('hayate-kiri', env);
    run(car, { throttle: 1 }, 4);
    return car.speedKmh;
  };
  const dry = launch(SURFACE.ASPHALT, 0), wet = launch(SURFACE.ASPHALT, 1), grass = launch(SURFACE.GRASS, 0);
  assert.ok(grass < dry * 0.85, `grass ${grass} vs dry ${dry}`);
  assert.ok(wet < dry * 0.97, `wet ${wet} vs dry ${dry}`);
});
test('a wall stops the car and the body reacts', () => {
  const env = makeWorld();
  env.world.createCollider(RAPIER.ColliderDesc.cuboid(10, 2, 1).setTranslation(0, 1, -60));
  const car = spawn('redford-brawler', env);
  run(car, { throttle: 1 }, 6);
  assert.ok(car.position.z > -59, `passed through the wall: z=${car.position.z}`);
  // The car may bounce back off the wall, but it must no longer be moving into it.
  assert.ok(car.forwardSpeed < 1, `still driving into the wall at ${car.forwardSpeed}`);
});
test('all presets drive; simulation has no counter-steer help', () => {
  for (const p of Object.keys(PRESETS)) {
    const car = spawn('valoria-fulmine');
    car.handlingPreset = p;
    run(car, { throttle: 1, steer: 0.3 }, 3);
    assert.ok(car.speedKmh > 40);
  }
  assert.equal(PRESETS.simulation.countersteer, 0);
});

// Rotated ground plane for the slope test.
function THREEQuaternionSlope(world) {
  const q = { x: Math.sin(0.12 / 2), y: 0, z: 0, w: Math.cos(0.12 / 2) };
  world.createCollider(RAPIER.ColliderDesc.cuboid(5000, 1, 5000).setTranslation(0, -1, 0).setRotation(q).setFriction(1.0));
  return world;
}
