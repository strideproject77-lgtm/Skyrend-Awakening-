import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import vehicleSpec from '../content/vehicles/aetherion-v12-rs.js';

test('rear-wheel drive force accelerates the -Z-facing vehicle forward', () => {
  const p = vehicleSpec.physics;
  const world = new CANNON.World();
  world.gravity.set(0, -9.82, 0);
  world.solver.iterations = 12;

  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.position.y = -0.18;
  world.addBody(ground);

  const chassis = new CANNON.Body({ mass: p.mass, linearDamping: p.linearDamping, angularDamping: p.angularDamping });
  chassis.addShape(new CANNON.Box(new CANNON.Vec3(p.width * 0.48, p.chassisHeight * 0.5, p.length * 0.43)), new CANNON.Vec3(0, p.chassisCenterY, 0.02));
  chassis.position.set(0, p.spawnHeight, 8);
  chassis.allowSleep = false;

  const vehicle = new CANNON.RaycastVehicle({
    chassisBody: chassis,
    indexRightAxis: 0,
    indexUpAxis: 1,
    indexForwardAxis: 2
  });
  const axle = p.wheelbase * 0.5;
  const track = p.trackWidth * 0.5;
  for (const wheel of [
    { x: -track, z: -axle, front: true },
    { x: track, z: -axle, front: true },
    { x: -track, z: axle, front: false },
    { x: track, z: axle, front: false }
  ]) {
    vehicle.addWheel({
      chassisConnectionPointLocal: new CANNON.Vec3(wheel.x, p.wheelMountY, wheel.z),
      directionLocal: new CANNON.Vec3(0, -1, 0),
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      suspensionStiffness: wheel.front ? p.frontSuspensionStiffness : p.rearSuspensionStiffness,
      suspensionRestLength: wheel.front ? p.frontRestLength : p.rearRestLength,
      frictionSlip: wheel.front ? p.frontGrip : p.rearGrip,
      dampingRelaxation: p.dampingRelaxation,
      dampingCompression: p.dampingCompression,
      maxSuspensionForce: p.maxSuspensionForce,
      rollInfluence: wheel.front ? p.frontRollInfluence : p.rearRollInfluence,
      radius: p.wheelRadius,
      maxSuspensionTravel: p.maxSuspensionTravel,
      isFrontWheel: wheel.front
    });
  }
  vehicle.addToWorld(world);

  for (let step = 0; step < 180; step++) {
    vehicle.applyEngineForce(8500, 2);
    vehicle.applyEngineForce(8500, 3);
    world.step(1 / 60);
  }

  assert.ok(chassis.position.z < 7.5, `expected forward (-Z) movement, got z=${chassis.position.z}`);
  assert.ok(chassis.velocity.z < 0, `expected negative forward velocity, got vz=${chassis.velocity.z}`);
});
