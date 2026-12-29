import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINE, clamp, engineTorque, rpmFromSpeed, shiftGear, steeringForSpeed, torqueAtRpm } from '../src/vehicle-math.js';

test('clamp constrains values to the supplied interval', () => {
  assert.equal(clamp(12, 0, 10), 10);
  assert.equal(clamp(-2, 0, 10), 0);
  assert.equal(clamp(4, 0, 10), 4);
});

test('gear shifting stays within the six forward gears', () => {
  assert.equal(shiftGear(1, -1), 1);
  assert.equal(shiftGear(6, 1), 6);
  assert.equal(shiftGear(3, 1), 4);
});

test('engine torque interpolates the configured torque curve', () => {
  assert.equal(torqueAtRpm(900, ENGINE.torqueCurve), 145);
  assert.equal(torqueAtRpm(3000, ENGINE.torqueCurve), 255);
  assert.ok(torqueAtRpm(3900, ENGINE.torqueCurve) > 255);
});

test('RPM rises with road speed for a fixed gear', () => {
  assert.ok(rpmFromSpeed(100, 2, ENGINE.finalDrive, ENGINE.wheelRadius) > rpmFromSpeed(50, 2, ENGINE.finalDrive, ENGINE.wheelRadius));
});

test('steering authority reduces progressively at speed', () => {
  assert.ok(steeringForSpeed(1, 120) < steeringForSpeed(1, 10));
  assert.equal(steeringForSpeed(4, 0), 0.52);
});

test('engine torque is throttle and clutch dependent', () => {
  assert.equal(engineTorque(3000, 0, 2), 0);
  assert.ok(engineTorque(3000, 1, 2) > engineTorque(3000, 0.5, 2));
});