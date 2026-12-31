import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultTuningSetup, normalizeSetup, applySetupToSpec, gearSet, performanceEstimates, applyTunePreset } from '../src/game/tuning.js';

const load = id => JSON.parse(readFileSync(new URL(`../src/vehicle/cars/${id}.json`, import.meta.url)));
const base = load('hayate-kiri');

test('default setup normalizes cleanly and preserves stock identity', () => {
  const s = normalizeSetup(base.id, {}, base);
  assert.equal(s.tune.gears.length, base.gears.length);
  const spec = applySetupToSpec(base, s);
  assert.equal(spec.gears.length, base.gears.length);
  assert.ok(Math.abs(spec.power - base.power) < 1);
});

test('upgrades and gearing raise power, change ratios and update PI', () => {
  const stockS = defaultTuningSetup(base.id, base);
  const modS = structuredClone(stockS);
  modS.upgrades.engine = 5; modS.upgrades.turbo = 5; modS.upgrades.ecu = 3; modS.upgrades.tyres = 4;
  modS.tune.finalDrive = base.finalDrive * 1.3;
  const stockSpec = applySetupToSpec(base, stockS), modSpec = applySetupToSpec(base, modS);
  assert.ok(modSpec.power > stockSpec.power * 2);
  assert.ok(modSpec.grip > stockSpec.grip);
  assert.notEqual(performanceEstimates(base, stockS).pi, performanceEstimates(base, modS).pi);
});

test('gear count supports 5–8 speeds and taller final drive raises top speed', () => {
  for (const n of [5, 6, 7, 8]) {
    const g = gearSet(n, base.gears);
    assert.equal(g.length, n);
    for (let i = 1; i < g.length; i++) assert.ok(g[i] < g[i - 1]);
  }
  const tall = structuredClone(defaultTuningSetup(base.id, base)); tall.tune.finalDrive = base.finalDrive * 0.7; tall.tune.downforce = 0;
  const short = structuredClone(defaultTuningSetup(base.id, base)); short.tune.finalDrive = base.finalDrive * 1.3;
  assert.ok(performanceEstimates(base, tall).topSpeedKmh > performanceEstimates(base, short).topSpeedKmh);
});

test('tune presets apply cleanly and stance keeps suspension travel safe', () => {
  let s = defaultTuningSetup(base.id, base);
  for (const key of ['topSpeed', 'drag', 'grip', 'drift', 'rally']) {
    s = applyTunePreset(s, key, base);
    const spec = applySetupToSpec(base, s);
    assert.ok(spec.suspensionTravel >= 0.075 && spec.suspensionTravel <= 0.2);
    assert.ok(spec.gears.every(g => g > 0.3));
  }
});

test('drivetrain swap, reverseRatio and weight reduction respected', () => {
  const s = defaultTuningSetup(base.id, base);
  s.drivetrain = 'awd'; s.upgrades.weight = 5;
  const spec = applySetupToSpec(base, s);
  assert.equal(spec.drive, 'awd');
  assert.ok(spec.mass < base.mass);
  assert.ok(spec.reverseRatio > 0);
});
