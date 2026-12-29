import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINE, ackermannSteering, clamp, engineTorque, longitudinalSpeed, rpmFromSpeed, shiftGear, steeringForSpeed, torqueAtRpm } from '../src/vehicle-math.js';
import aetherion from '../content/vehicles/aetherion-v12-rs.js';

test('clamp constrains values to the supplied interval', () => {
  assert.equal(clamp(12, 0, 10), 10);
  assert.equal(clamp(-2, 0, 10), 0);
  assert.equal(clamp(4, 0, 10), 4);
});

test('seven-speed gear selection stays within valid forward gears', () => {
  assert.equal(shiftGear(1, -1, 7), 1);
  assert.equal(shiftGear(7, 1, 7), 7);
  assert.equal(shiftGear(3, 1, 7), 4);
});

test('V12 torque curve interpolates through its peak', () => {
  assert.equal(torqueAtRpm(950, ENGINE.torqueCurve), 390);
  assert.equal(torqueAtRpm(6500, ENGINE.torqueCurve), 710);
  assert.ok(torqueAtRpm(4000, ENGINE.torqueCurve) > 600);
});

test('RPM rises with road speed for a fixed gear', () => {
  assert.ok(rpmFromSpeed(100, 2, ENGINE.finalDrive, ENGINE.wheelRadius) > rpmFromSpeed(50, 2, ENGINE.finalDrive, ENGINE.wheelRadius));
});

test('steering authority fades with speed and respects vehicle limits', () => {
  assert.ok(steeringForSpeed(1, 120, 0.48, 245) < steeringForSpeed(1, 10, 0.48, 245));
  assert.equal(steeringForSpeed(4, 0, 0.48, 245), 0.48);
  assert.equal(steeringForSpeed(-4, 0, 0.48, 245), -0.48);
});

test('engine torque is throttle and clutch dependent', () => {
  assert.equal(engineTorque(3000, 0, 2), 0);
  assert.ok(engineTorque(3000, 1, 2) > engineTorque(3000, 0.5, 2));
});

test('Aetherion is configured as a rear-drive seven-speed V12 hypercar', () => {
  assert.equal(aetherion.drivetrain, 'rwd');
  assert.equal(aetherion.powertrain.gearRatios.length, 7);
  assert.equal(aetherion.powertrain.maxRpm, 8700);
  assert.ok(aetherion.physics.mass > 1400 && aetherion.physics.mass < 1700);
  assert.ok(aetherion.powertrain.torqueCurve.at(-1)[0] === aetherion.powertrain.maxRpm);
});

test('Ackermann steering gives the inner front wheel a greater angle', () => {
  assert.deepEqual(ackermannSteering(0, 2.72, 1.72), { left: 0, right: 0 });
  const right = ackermannSteering(0.3, 2.72, 1.72);
  const left = ackermannSteering(-0.3, 2.72, 1.72);
  assert.ok(right.right > right.left);
  assert.ok(Math.abs(left.left) > Math.abs(left.right));
  assert.ok(right.left > 0 && right.right > 0);
});


test('signed longitudinal speed ignores lateral velocity and preserves reverse direction', () => {
  assert.equal(longitudinalSpeed({ x: 0, y: 0, z: -12 }, { x: 0, y: 0, z: -1 }), 12);
  assert.equal(longitudinalSpeed({ x: 7, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }), 0);
  assert.equal(longitudinalSpeed({ x: 0, y: 0, z: 8 }, { x: 0, y: 0, z: -1 }), -8);
});
