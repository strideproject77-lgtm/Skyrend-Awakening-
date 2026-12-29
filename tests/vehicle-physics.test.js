import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { PlayerVehicle } from '../src/vehicle.js';
import vehicleSpec from '../content/vehicles/aetherion-v12-rs.js';

test('actual PlayerVehicle moves forward under throttle', () => {
  const world = new CANNON.World();
  world.gravity.set(0, -9.82, 0);
  world.solver.iterations = 12;
  world.defaultContactMaterial.friction = 0.9;
  const ground = new CANNON.Body({
    mass: 0,
    material: new CANNON.Material('asphalt'),
    shape: new CANNON.Box(new CANNON.Vec3(900, 0.1, 900))
  });
  ground.position.y = -0.28;
  world.addBody(ground);

  const car = new PlayerVehicle(world, new THREE.Scene(), vehicleSpec);
  const startZ = car.body.position.z;
  const input = { throttle: 1, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };

  for (let i = 0; i < 240; i++) {
    car.update(input, 1 / 60);
    world.step(1 / 60);
  }

  assert.ok(car.vehicle.wheelInfos.every(wheel => wheel.isInContact), `wheel raycasts missed ground: ${car.vehicle.wheelInfos.map(wheel => wheel.isInContact).join(',')}`);
  assert.ok(car.body.position.z < startZ - 2, `car did not travel forward: start z=${startZ}, end z=${car.body.position.z}, velocity z=${car.body.velocity.z}`);
  assert.ok(car.speedKmh > 5, `speed remained too low: ${car.speedKmh} km/h`);
  assert.ok(car.vehicle.wheelInfos.slice(2).some(wheel => wheel.engineForce > 0), 'rear wheels did not receive forward engine force along local -Z');
});
