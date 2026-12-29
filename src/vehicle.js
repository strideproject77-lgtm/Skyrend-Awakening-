import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { clamp, rpmFromSpeed, shiftGear, steeringForSpeed, torqueAtRpm } from './vehicle-math.js';

const V = (x, y, z) => new CANNON.Vec3(x, y, z);

export class PlayerVehicle {
  constructor(world, scene, vehicleDefinition) {
    this.world = world;
    this.gear = 1;
    this.rpm = 900;
    this.speedKmh = 0;
    this.steerInput = 0;
    this.shiftLatch = false;
    if (!vehicleDefinition) throw new Error('PlayerVehicle requires a validated vehicle definition');
    this.spec = vehicleDefinition;
    const chassis = new CANNON.Body({ mass: this.spec.mass, material: new CANNON.Material('painted-metal'), linearDamping: 0.015, angularDamping: 0.28 });
    chassis.addShape(new CANNON.Box(V(0.91, 0.34, 2.02)), V(0, 0.12, 0));
    chassis.addShape(new CANNON.Box(V(0.76, 0.36, 0.92)), V(0, 0.68, -0.25));
    chassis.position.set(0, 1.35, 8);
    chassis.allowSleep = false;
    world.addBody(chassis);
    this.body = chassis;
    this.vehicle = new CANNON.RaycastVehicle({ chassisBody: chassis, indexRightAxis: 0, indexUpAxis: 1, indexForwardAxis: 2 });
    const wheelBase = [
      { x: -0.91, z: -1.35, front: true },
      { x: 0.91, z: -1.35, front: true },
      { x: -0.91, z: 1.35, front: false },
      { x: 0.91, z: 1.35, front: false }
    ];
    wheelBase.forEach(w => this.vehicle.addWheel({
      chassisConnectionPointLocal: V(w.x, -0.12, w.z),
      directionLocal: V(0, -1, 0), axleLocal: V(-1, 0, 0),
      suspensionStiffness: 34, suspensionRestLength: 0.32,
      frictionSlip: 4.8, dampingRelaxation: 2.4, dampingCompression: 4.6,
      maxSuspensionForce: 100000, rollInfluence: 0.012,
      radius: this.spec.wheelRadius, maxSuspensionTravel: 0.28,
      customSlidingRotationalSpeed: -30, useCustomSlidingRotationalSpeed: true
    }));
    this.vehicle.addToWorld(world);
    this.wheels = [];
    this.mesh = this.createVisual(scene);
    this.wheelMeshes = wheelBase.map(() => {
      const wheel = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(this.spec.wheelRadius, this.spec.wheelRadius, 0.24, 24), new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.94 }));
      tire.rotation.z = Math.PI / 2;
      wheel.add(tire);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.245, 20), new THREE.MeshStandardMaterial({ color: 0x9ca8b6, metalness: 0.82, roughness: 0.26 }));
      hub.rotation.z = Math.PI / 2;
      wheel.add(hub);
      scene.add(wheel);
      return wheel;
    });
  }

  createVisual(scene) {
    const car = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color: 0xb82431, metalness: 0.72, roughness: 0.28 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x152a38, metalness: 0.45, roughness: 0.16 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.76 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 4.15), paint);
    body.position.y = 0.38;
    body.castShadow = true;
    car.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.67, 1.85), glass);
    cabin.position.set(0, 0.94, -0.25);
    cabin.castShadow = true;
    car.add(cabin);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.12, 0.85), paint);
    hood.position.set(0, 0.69, -1.48);
    car.add(hood);
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.2, 0.16), dark);
    bumper.position.set(0, 0.13, 2.08);
    car.add(bumper);
    for (const x of [-0.64, 0.64]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.04), new THREE.MeshBasicMaterial({ color: 0xe9f4ff }));
      lamp.position.set(x, 0.48, -2.09);
      car.add(lamp);
    }
    scene.add(car);
    return car;
  }

  update(input, dt) {
    const speed = this.body.velocity.length() * 3.6;
    this.speedKmh = speed;
    if (input.shiftUp && !this.shiftLatch) this.gear = shiftGear(this.gear, 1, this.spec.gearRatios.length);
    if (input.shiftDown && !this.shiftLatch) this.gear = shiftGear(this.gear, -1, this.spec.gearRatios.length);
    this.shiftLatch = input.shiftUp || input.shiftDown;
    this.steerInput = steeringForSpeed(input.steer, speed);
    this.vehicle.setSteeringValue(this.steerInput, 0);
    this.vehicle.setSteeringValue(this.steerInput, 1);

    const forwardSpeed = this.body.velocity.dot(this.body.quaternion.vmult(V(0, 0, -1)));
    const movingBackward = forwardSpeed < -0.5;
    const gearRatio = this.spec.gearRatios[this.gear - 1];
    const wheelRpm = rpmFromSpeed(speed, gearRatio, this.spec.finalDrive, this.spec.wheelRadius);
    this.rpm = clamp(wheelRpm, 900, this.spec.maxRpm);
    const torque = torqueAtRpm(this.rpm, this.spec.torqueCurve);
    const engineForce = input.throttle * torque * gearRatio * this.spec.finalDrive / this.spec.wheelRadius;
    const direction = movingBackward && input.throttle ? -1 : 1;
    const driveForce = clamp(engineForce * direction, -9500, 9500);
    this.vehicle.applyEngineForce(-driveForce, 2);
    this.vehicle.applyEngineForce(-driveForce, 3);
    const brakeForce = input.brake ? 4200 : 0;
    for (let i = 0; i < 4; i++) this.vehicle.setBrake(brakeForce + (input.handbrake && i >= 2 ? 5600 : 0), i);
    this.body.wakeUp();
    this.vehicle.updateVehicle(this.world.dt || dt);
    this.mesh.position.set(this.body.position.x, this.body.position.y - 0.48, this.body.position.z);
    this.mesh.quaternion.set(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w);
    this.vehicle.wheelInfos.forEach((wheel, i) => {
      this.vehicle.updateWheelTransform(i);
      const t = wheel.worldTransform;
      const mesh = this.wheelMeshes[i];
      mesh.position.set(t.position.x, t.position.y, t.position.z);
      mesh.quaternion.set(t.quaternion.x, t.quaternion.y, t.quaternion.z, t.quaternion.w);
    });
  }
}