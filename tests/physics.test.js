import test from 'node:test';
import assert from 'node:assert/strict';
import { Vehicle, tyreCurve } from '../src/vehicle/physics.js';
import { VEHICLES, getVehicle, effectiveSpec } from '../src/vehicle/specs.js';
import { SURFACE } from '../src/world/terrain.js';
import { Colliders } from '../src/world/scenery.js';

const flat = (surface = SURFACE.ASPHALT, height = () => 0) => ({
  height, surfaceAt: () => surface,
  normal: (x, z) => { const e = 0.5, nx = height(x - e, z) - height(x + e, z), nz = height(x, z - e) - height(x, z + e), l = Math.hypot(nx, 2 * e, nz); return [nx / l, 2 * e / l, nz / l]; }
});
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
export function run(car, input, seconds, terrain = flat(), env = {}) {
  for (let i = 0; i < seconds * 240; i++) car.step(1 / 240, { ...idle, ...input }, terrain, env);
}
const spawn = id => { const c = new Vehicle(effectiveSpec(getVehicle(id)), 0, 0, 0, 0); run(c, { brake: 0 }, 1.5); return c; };

test('tyre curve peaks at unit slip and falls off when sliding', () => {
  assert.ok(tyreCurve(1) > 0.98);
  assert.ok(tyreCurve(4) < tyreCurve(1) && tyreCurve(4) > 0.6);
});

for (const spec of VEHICLES) {
  test(`${spec.id}: settles, launches, brakes and stays upright`, () => {
    const car = spawn(spec.id);
    assert.ok(car.wheels.every(w => w.contact), 'all four wheels on the ground');
    assert.ok(Math.hypot(...car.v) < 0.1, 'at rest');
    let t100 = null;
    for (let i = 0; i < 240 * 15; i++) {
      car.step(1 / 240, { ...idle, throttle: 1 }, flat());
      if (car.speedKmh >= 100) { t100 = i / 240; break; }
    }
    assert.ok(t100 !== null && t100 < 11 && t100 > 1.5, `0-100 in ${t100}s`);
    assert.ok(Math.abs(car.p[0]) < 1.5, `straight launch, drifted ${car.p[0]}`);
    const z = car.p[2];
    for (let i = 0; i < 240 * 8 && car.speedKmh > 2; i++) car.step(1 / 240, { ...idle, brake: 0.999 }, flat());
    assert.ok(z - car.p[2] > 20 && z - car.p[2] < 75, `100-0 distance ${z - car.p[2]} m`);
    assert.ok(car.up()[1] > 0.98);
  });
}

test('steering right turns right and left turns left', () => {
  for (const [steer, sign] of [[1, 1], [-1, -1]]) {
    const car = spawn('hayate-kiri');
    run(car, { throttle: 0.5 }, 3);
    run(car, { throttle: 0.3, steer }, 2);
    assert.ok(car.p[0] * sign > 2, `x=${car.p[0]}`);
    assert.ok(car.up()[1] > 0.95);
  }
});

test('holding brake from rest selects reverse, throttle returns to drive', () => {
  const car = spawn('eisenhardt-strom');
  run(car, { brake: 1 }, 3);
  assert.ok(car.forwardSpeed < -3 && car.reversing);
  run(car, { throttle: 1 }, 3);
  assert.ok(car.forwardSpeed > 3 && !car.reversing);
});

test('handbrake with assists off breaks rear traction', () => {
  const car = spawn('hayate-kiri');
  car.assists.stability = false; car.assists.tcs = false;
  run(car, { throttle: 0.8 }, 4);
  let worst = 0;
  for (let i = 0; i < 360; i++) {
    car.step(1 / 240, { ...idle, steer: 1, handbrake: i < 200, throttle: 0.6 }, flat());
    worst = Math.max(worst, Math.abs(car.wheels[2].slipAngle));
  }
  assert.ok(worst > 0.25, `rear slip angle ${worst}`);
});

test('a parked car holds on a slope with the brake applied', () => {
  const slope = flat(SURFACE.ASPHALT, (x, z) => z * 0.12);
  const car = new Vehicle(effectiveSpec(getVehicle('nordvik-tundra')), 0, 0, 0, 0);
  run(car, { handbrake: true }, 2, slope);
  const z = car.p[2];
  run(car, { handbrake: true }, 4, slope);
  assert.ok(Math.abs(car.p[2] - z) < 0.3, `crept ${car.p[2] - z}`);
});

test('a wall stops the car without letting it tunnel through', () => {
  const colliders = new Colliders();
  colliders.box(0, -60, 10, 1);
  const car = spawn('redford-brawler');
  run(car, { throttle: 1 }, 6, flat(), { colliders });
  assert.ok(car.p[2] > -60, `passed through the wall: z=${car.p[2]}`);
});

test('grass gives less grip than asphalt and upgrades add speed', () => {
  const stopped = surface => { const c = spawn('hayate-kiri'); run(c, { throttle: 1 }, 4, flat(surface)); return c.speedKmh; };
  assert.ok(stopped(SURFACE.GRASS) < stopped(SURFACE.ASPHALT));
  const v = getVehicle('hayate-kiri');
  assert.ok(effectiveSpec(v, { upgrades: { engine: 3, tyres: 0, brakes: 0, weight: 2, gearbox: 0 }, tune: { finalDrive: 1, stiffness: 1, brakeBias: 0.6, downforce: 1, diff: 0.4 }, ride: 0 }).power > v.power);
});
