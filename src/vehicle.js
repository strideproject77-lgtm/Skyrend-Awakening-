import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { clamp, longitudinalSpeed as longitudinalSpeedOf, rpmFromSpeed, shiftGear, steeringForSpeed, torqueAtRpm } from './vehicle-math.js';

const V = (x, y, z) => new CANNON.Vec3(x, y, z);

export class PlayerVehicle {
  constructor(world, scene, spec) {
    if (!spec?.physics || !spec?.powertrain || !spec?.visual) {
      throw new Error('PlayerVehicle requires a complete validated vehicle definition');
    }
    this.world = world;
    this.spec = spec;
    this.gear = 1;
    this.rpm = spec.powertrain.idleRpm;
    this.speedKmh = 0;
    this.signedForwardMs = 0;
    this.steerInput = 0;
    this.shiftLatch = false;
    this.shiftCut = 0;
    this.engineLoad = 0;
    this.isReverse = false;
    this.tractionControl = true;
    this.absEnabled = true;

    const p = spec.physics;
    const chassis = new CANNON.Body({
      mass: p.mass,
      material: new CANNON.Material('supercar-chassis'),
      linearDamping: p.linearDamping,
      angularDamping: p.angularDamping
    });
    chassis.addShape(new CANNON.Box(V(p.width * 0.48, p.chassisHeight * 0.5, p.length * 0.43)), V(0, p.chassisCenterY, 0.02));
    chassis.addShape(new CANNON.Box(V(p.width * 0.39, p.cabinHeight * 0.5, p.cabinLength * 0.5)), V(0, p.cabinCenterY, p.cabinCenterZ));
    chassis.addShape(new CANNON.Box(V(p.width * 0.47, 0.10, 0.48)), V(0, p.chassisCenterY - 0.12, -p.length * 0.37));
    chassis.addShape(new CANNON.Box(V(p.width * 0.47, 0.11, 0.48)), V(0, p.chassisCenterY - 0.11, p.length * 0.37));
    chassis.position.set(0, p.spawnHeight, 8);
    chassis.allowSleep = false;
    chassis.updateMassProperties();
    this.body = chassis;

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: chassis,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2
    });

    const axle = p.wheelbase * 0.5;
    const track = p.trackWidth * 0.5;
    const wheelPositions = [
      { x: -track, z: -axle, front: true },
      { x: track, z: -axle, front: true },
      { x: -track, z: axle, front: false },
      { x: track, z: axle, front: false }
    ];
    wheelPositions.forEach((wheel, index) => {
      const front = wheel.front;
      this.vehicle.addWheel({
        chassisConnectionPointLocal: V(wheel.x, p.wheelMountY, wheel.z),
        directionLocal: V(0, -1, 0),
        axleLocal: V(1, 0, 0),
        suspensionStiffness: front ? p.frontSuspensionStiffness : p.rearSuspensionStiffness,
        suspensionRestLength: front ? p.frontRestLength : p.rearRestLength,
        frictionSlip: front ? p.frontGrip : p.rearGrip,
        dampingRelaxation: p.dampingRelaxation,
        dampingCompression: p.dampingCompression,
        maxSuspensionForce: p.maxSuspensionForce,
        rollInfluence: front ? p.frontRollInfluence : p.rearRollInfluence,
        radius: p.wheelRadius,
        maxSuspensionTravel: p.maxSuspensionTravel,
        customSlidingRotationalSpeed: -30,
        useCustomSlidingRotationalSpeed: true,
        isFrontWheel: front
      });
    });
    this.vehicle.addToWorld(world);

    this.mesh = this.createVisual(scene);
    this.wheelMeshes = wheelPositions.map((wheel, index) => this.createWheel(scene, index));
    this.scene = scene;
  }

  material(color, metalness = 0, roughness = 0.5, extra = {}) {
    return new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  }

  addMesh(parent, geometry, material, position, rotation = null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    if (rotation) mesh.rotation.set(...rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  createVisual(scene) {
    const v = this.spec.visual;
    const car = new THREE.Group();
    const paint = new THREE.MeshPhysicalMaterial({ color: v.bodyColor, metalness: 0.82, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12 });
    const carbon = this.material(v.carbonColor, 0.48, 0.34);
    const glass = this.material(v.glassColor, 0.62, 0.12, { transparent: true, opacity: 0.91 });
    const dark = this.material(0x090c10, 0.25, 0.58);
    const trim = this.material(0x252b32, 0.76, 0.28);
    const red = new THREE.MeshStandardMaterial({ color: 0xff182d, emissive: 0xb90019, emissiveIntensity: 1.4 });
    const white = new THREE.MeshStandardMaterial({ color: 0xd9f4ff, emissive: 0x8acfff, emissiveIntensity: 1.8 });
    const L = this.spec.physics.length;
    const W = this.spec.physics.width;

    // Low, wide carbon-fibre monocoque and sculpted wedge body.
    this.addMesh(car, new THREE.BoxGeometry(W, 0.34, L * 0.91), paint, [0, 0.36, 0]);
    this.addMesh(car, new THREE.BoxGeometry(W * 0.94, 0.18, 1.05), paint, [0, 0.49, -1.53]);
    this.addMesh(car, new THREE.BoxGeometry(W * 0.96, 0.24, 0.92), paint, [0, 0.48, 1.62]);
    this.addMesh(car, new THREE.BoxGeometry(W * 1.04, 0.075, L * 0.88), carbon, [0, 0.17, 0]);
    this.addMesh(car, new THREE.BoxGeometry(W * 1.13, 0.075, 0.5), carbon, [0, 0.12, -2.17]);
    this.addMesh(car, new THREE.BoxGeometry(W * 1.08, 0.13, 0.48), carbon, [0, 0.14, 2.14]);

    // Front splitter, side aero blades and rear diffuser channels.
    this.addMesh(car, new THREE.BoxGeometry(W * 1.12, 0.055, 0.42), carbon, [0, 0.13, -2.25]);
    for (const side of [-1, 1]) {
      this.addMesh(car, new THREE.BoxGeometry(0.12, 0.19, 2.8), carbon, [side * (W * 0.49), 0.23, 0.02]);
      this.addMesh(car, new THREE.BoxGeometry(0.18, 0.22, 0.82), paint, [side * 0.77, 0.47, -1.48]);
      this.addMesh(car, new THREE.BoxGeometry(0.2, 0.23, 0.92), paint, [side * 0.79, 0.48, 1.52]);
      this.addMesh(car, new THREE.BoxGeometry(0.24, 0.16, 0.9), carbon, [side * 0.94, 0.29, 0.05]);
      const mirror = this.addMesh(car, new THREE.SphereGeometry(0.12, 16, 12), paint, [side * 1.03, 0.83, -0.72]);
      mirror.scale.set(1.35, 0.7, 1.1);
    }

    // Teardrop canopy, windscreen and rear glass.
    const canopy = this.addMesh(car, new THREE.SphereGeometry(1, 32, 20), glass, [0, 0.86, 0.02]);
    canopy.scale.set(0.78, 0.48, 1.16);
    const roof = this.addMesh(car, new THREE.SphereGeometry(1, 28, 16), paint, [0, 1.015, 0.16]);
    roof.scale.set(0.69, 0.11, 0.67);
    for (const side of [-1, 1]) {
      this.addMesh(car, new THREE.BoxGeometry(0.045, 0.34, 1.38), carbon, [side * 0.73, 0.84, 0.08], [0, 0, side * -0.12]);
    }
    this.addMesh(car, new THREE.BoxGeometry(1.34, 0.035, 0.06), trim, [0, 0.79, -0.98], [-0.42, 0, 0]);
    this.addMesh(car, new THREE.BoxGeometry(1.25, 0.03, 0.05), trim, [0, 0.78, 1.0], [0.35, 0, 0]);

    // Front light signatures, rear light bar, grille and exhaust outlets.
    for (const side of [-1, 1]) {
      this.addMesh(car, new THREE.BoxGeometry(0.52, 0.075, 0.035), white, [side * 0.64, 0.49, -2.08], [0, side * -0.12, 0]);
      this.addMesh(car, new THREE.BoxGeometry(0.54, 0.085, 0.04), red, [side * 0.62, 0.48, 2.08]);
      this.addMesh(car, new THREE.CylinderGeometry(0.085, 0.085, 0.13, 16), trim, [side * 0.52, 0.29, 2.22], [Math.PI / 2, 0, 0]);
    }
    this.addMesh(car, new THREE.BoxGeometry(1.0, 0.13, 0.025), dark, [0, 0.28, -2.19]);
    this.addMesh(car, new THREE.BoxGeometry(1.1, 0.08, 0.025), dark, [0, 0.29, 2.2]);
    // Sculpted wheel arches, aero channels and forged-carbon surface details.
    const archMat = this.material(v.carbonColor, 0.42, 0.38);
    for (const side of [-1, 1]) {
      for (const z of [-this.spec.physics.wheelbase * 0.5, this.spec.physics.wheelbase * 0.5]) {
        const arch = this.addMesh(car, new THREE.TorusGeometry(0.435, 0.062, 10, 36, Math.PI), archMat,
          [side * (this.spec.physics.trackWidth * 0.5), 0.36, z], [Math.PI / 2, Math.PI / 2, 0]);
        arch.scale.set(1, 1.04, 1);
      }
      // Deep side intake with a bright machined surround.
      this.addMesh(car, new THREE.BoxGeometry(0.035, 0.27, 0.76), trim,
        [side * 0.986, 0.59, 0.56], [0, 0, side * -0.08]);
      this.addMesh(car, new THREE.BoxGeometry(0.026, 0.18, 0.55), dark,
        [side * 1.008, 0.60, 0.56], [0, 0, side * -0.08]);
      for (let vent = 0; vent < 3; vent++) {
        this.addMesh(car, new THREE.BoxGeometry(0.025, 0.018, 0.42), carbon,
          [side * 1.025, 0.55 + vent * 0.045, 0.56]);
      }
      // Front canards and rear diffuser strakes.
      this.addMesh(car, new THREE.BoxGeometry(0.38, 0.045, 0.22), carbon,
        [side * 0.91, 0.22, -2.17], [0, side * 0.12, side * -0.08]);
      for (let fin = 0; fin < 3; fin++) {
        this.addMesh(car, new THREE.BoxGeometry(0.035, 0.13, 0.54), carbon,
          [side * (0.35 + fin * 0.18), 0.19, 2.05]);
      }
    }

    // Raised centre spine, heat extraction vents and precision body accents.
    this.addMesh(car, new THREE.BoxGeometry(0.11, 0.045, 1.18), paint, [0, 0.555, -1.52]);
    for (const side of [-1, 1]) {
      for (let vent = 0; vent < 4; vent++) {
        this.addMesh(car, new THREE.BoxGeometry(0.055, 0.018, 0.34), dark,
          [side * (0.43 + vent * 0.075), 0.615, 1.35 + vent * 0.045], [0.04, 0, side * 0.08]);
      }
    }
    const accent = this.material(0xd6e0e8, 0.88, 0.22);
    this.addMesh(car, new THREE.BoxGeometry(0.025, 0.018, 1.42), accent, [-0.91, 0.34, -0.02]);
    this.addMesh(car, new THREE.BoxGeometry(0.025, 0.018, 1.42), accent, [0.91, 0.34, -0.02]);
    this.addMesh(car, new THREE.BoxGeometry(1.55, 0.035, 0.055), carbon, [0, 1.17, 1.84]);
    this.addMesh(car, new THREE.BoxGeometry(1.3, 0.025, 0.04), accent, [0, 1.165, 1.84]);

    // Layered LED signatures and rear cooling mesh.
    this.addMesh(car, new THREE.BoxGeometry(1.48, 0.035, 0.025), red, [0, 0.48, 2.105]);
    this.addMesh(car, new THREE.BoxGeometry(0.92, 0.055, 0.03), white, [0, 0.49, -2.105]);
    for (let slot = 0; slot < 7; slot++) {
      this.addMesh(car, new THREE.BoxGeometry(0.12, 0.025, 0.025), dark,
        [-0.42 + slot * 0.14, 0.38, 2.16]);
    }


    // Active rear wing with uprights and a broad carbon blade.
    for (const side of [-1, 1]) {
      this.addMesh(car, new THREE.BoxGeometry(0.07, 0.44, 0.08), carbon, [side * 0.72, 0.88, 1.83], [0.16, 0, 0]);
    }
    this.addMesh(car, new THREE.BoxGeometry(2.12, 0.11, 0.42), carbon, [0, 1.1, 1.84], [-0.035, 0, 0]);
    this.addMesh(car, new THREE.BoxGeometry(1.8, 0.06, 0.08), paint, [0, 0.57, 1.75]);

    // Cockpit hints visible through the tinted canopy.
    const cockpit = new THREE.Group();
    this.addMesh(cockpit, new THREE.BoxGeometry(0.9, 0.12, 0.48), dark, [0, 0.78, 0.12]);
    for (const side of [-1, 1]) {
      const seat = this.addMesh(cockpit, new THREE.BoxGeometry(0.34, 0.38, 0.38), dark, [side * 0.28, 0.77, 0.24]);
      seat.rotation.x = -0.12;
    }
    this.addMesh(cockpit, new THREE.TorusGeometry(0.16, 0.025, 8, 20), trim, [0, 0.83, -0.34], [Math.PI / 2, 0, 0]);
    car.add(cockpit);

    car.traverse(object => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    scene.add(car);
    return car;
  }

  createWheel(scene, index) {
    const group = new THREE.Group();
    const p = this.spec.physics;
    const tireMat = this.material(0x111317, 0, 0.91);
    const sidewallMat = this.material(0x24282d, 0.08, 0.75);
    const rimMat = this.material(this.spec.visual.wheelColor, 0.92, 0.2);
    const discMat = this.material(0x8b9299, 0.88, 0.28);
    const caliperMat = this.material(0xb52a24, 0.5, 0.3);
    const tire = this.addMesh(group, new THREE.CylinderGeometry(p.wheelRadius, p.wheelRadius, p.tireWidth, 40, 1), tireMat, [0, 0, 0], [0, 0, Math.PI / 2]);
    tire.castShadow = true;
    this.addMesh(group, new THREE.CylinderGeometry(p.wheelRadius * 0.69, p.wheelRadius * 0.69, p.tireWidth * 1.015, 32), sidewallMat, [0, 0, 0], [0, 0, Math.PI / 2]);
    this.addMesh(group, new THREE.CylinderGeometry(p.wheelRadius * 0.54, p.wheelRadius * 0.54, p.tireWidth * 1.04, 32), discMat, [0, 0, 0], [0, 0, Math.PI / 2]);
    this.addMesh(group, new THREE.CylinderGeometry(p.wheelRadius * 0.49, p.wheelRadius * 0.49, p.tireWidth * 1.08, 24), rimMat, [0, 0, 0], [0, 0, Math.PI / 2]);
    this.addMesh(group, new THREE.CylinderGeometry(p.wheelRadius * 0.13, p.wheelRadius * 0.13, p.tireWidth * 1.1, 20), trimMatFallback(), [0, 0, 0], [0, 0, Math.PI / 2]);
    const spokeGeometry = new THREE.BoxGeometry(p.wheelRadius * 0.075, p.wheelRadius * 0.77, p.tireWidth * 1.1);
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5;
      const spoke = this.addMesh(group, spokeGeometry, rimMat, [0, Math.sin(angle) * p.wheelRadius * 0.31, Math.cos(angle) * p.wheelRadius * 0.31]);
      spoke.rotation.x = angle;
    }
    this.addMesh(group, new THREE.BoxGeometry(0.07, p.wheelRadius * 0.42, p.tireWidth * 0.7), caliperMat, [p.tireWidth * 0.34, p.wheelRadius * 0.27, -p.wheelRadius * 0.3]);
    scene.add(group);
    return group;
  }

  update(input, dt) {
    const p = this.spec.physics;
    const engine = this.spec.powertrain;
    const forward = this.body.quaternion.vmult(V(0, 0, -1));
    const longitudinalSpeed = longitudinalSpeedOf(this.body.velocity, forward);
    this.signedForwardMs = longitudinalSpeed;
    this.speedKmh = Math.abs(longitudinalSpeed) * 3.6;

    if (input.shiftUp && !this.shiftLatch && this.gear < engine.gearRatios.length) {
      this.gear = shiftGear(this.gear, 1, engine.gearRatios.length);
      this.shiftCut = engine.shiftInterruption;
    }
    if (input.shiftDown && !this.shiftLatch && this.gear > 1) {
      this.gear = shiftGear(this.gear, -1, engine.gearRatios.length);
      this.shiftCut = engine.shiftInterruption;
    }
    this.shiftLatch = Boolean(input.shiftUp || input.shiftDown);
    this.shiftCut = Math.max(0, this.shiftCut - dt);

    const steer = steeringForSpeed(input.steer, this.speedKmh, p.maxSteeringAngle, p.steeringFadeSpeed);
    this.steerInput = steer;
    const turnRadius = p.wheelbase / Math.max(Math.tan(Math.abs(steer)), 0.001);
    const innerAngle = Math.abs(steer) < 0.0001 ? 0 : Math.atan(p.wheelbase / Math.max(turnRadius - p.trackWidth * 0.5, 0.1));
    const outerAngle = Math.abs(steer) < 0.0001 ? 0 : Math.atan(p.wheelbase / (turnRadius + p.trackWidth * 0.5));
    this.vehicle.setSteeringValue(steer < 0 ? -innerAngle : outerAngle, 0);
    this.vehicle.setSteeringValue(steer < 0 ? -outerAngle : innerAngle, 1);

    const ratio = engine.gearRatios[this.gear - 1];
    const coupledRpm = rpmFromSpeed(Math.abs(longitudinalSpeed) * 3.6, ratio, engine.finalDrive, p.wheelRadius, engine.idleRpm);
    const freeRevRpm = engine.idleRpm + input.throttle * (engine.maxRpm - engine.idleRpm) * 0.72;
    this.rpm = clamp(Math.max(coupledRpm, freeRevRpm * (1 - clamp(Math.abs(longitudinalSpeed) / 18, 0, 0.88))), engine.idleRpm, engine.maxRpm);
    const torque = torqueAtRpm(this.rpm, engine.torqueCurve);
    const limiter = this.rpm >= engine.maxRpm - 80 ? 0.12 : 1;
    const shiftFactor = this.shiftCut > 0 ? 0.18 : 1;
    const driveForce = torque * ratio * engine.finalDrive * engine.efficiency / p.wheelRadius * clamp(input.throttle, 0, 1) * limiter * shiftFactor;
    const perWheelForce = clamp(driveForce * 0.5, 0, engine.maxWheelForce);
    this.isReverse = Boolean(input.throttle > 0.1 && input.brake > 0.5 && Math.abs(longitudinalSpeed) < 2.5);
    const leftSlip = this.vehicle.wheelInfos[2].skidInfo ?? 1;
    const rightSlip = this.vehicle.wheelInfos[3].skidInfo ?? 1;
    const leftTraction = this.tractionControl ? clamp(leftSlip + 0.16, 0.22, 1) : 1;
    const rightTraction = this.tractionControl ? clamp(rightSlip + 0.16, 0.22, 1) : 1;
    const direction = this.isReverse ? -1 : 1;
    // Cannon-es computes wheel forward as contactNormal × wheelAxle.
    // With local +X axle and world-up +Y, the forward axis is local -Z.
    this.vehicle.applyEngineForce(perWheelForce * leftTraction * direction, 2);
    this.vehicle.applyEngineForce(perWheelForce * rightTraction * direction, 3);

    const serviceBrake = this.isReverse ? 0 : clamp(input.brake, 0, 1) * engine.maxBrakeForce;
    const frontSkid = Math.min(this.vehicle.wheelInfos[0].skidInfo ?? 1, this.vehicle.wheelInfos[1].skidInfo ?? 1);
    const rearSkid = Math.min(this.vehicle.wheelInfos[2].skidInfo ?? 1, this.vehicle.wheelInfos[3].skidInfo ?? 1);
    const frontAbs = this.absEnabled && serviceBrake > 0 ? clamp(frontSkid + 0.18, 0.3, 1) : 1;
    const rearAbs = this.absEnabled && serviceBrake > 0 ? clamp(rearSkid + 0.18, 0.3, 1) : 1;
    const frontBrake = serviceBrake * engine.frontBrakeBias * frontAbs;
    const rearBrake = serviceBrake * (1 - engine.frontBrakeBias) * rearAbs;
    this.vehicle.setBrake(frontBrake, 0);
    this.vehicle.setBrake(frontBrake, 1);
    this.vehicle.setBrake(rearBrake + (input.handbrake ? engine.handbrakeForce : 0), 2);
    this.vehicle.setBrake(rearBrake + (input.handbrake ? engine.handbrakeForce : 0), 3);

    this.engineLoad = input.throttle;
    this.body.wakeUp();
  }

  // Render synchronization runs after world.step(), so visuals use the final
  // integrated chassis pose rather than the pre-step RaycastVehicle transform.
  syncVisuals() {
    const p = this.spec.physics;
    this.mesh.position.set(this.body.position.x, this.body.position.y - p.visualRideHeightOffset, this.body.position.z);
    this.mesh.quaternion.set(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w);
    this.vehicle.wheelInfos.forEach((wheel, index) => {
      this.vehicle.updateWheelTransform(index);
      const transform = wheel.worldTransform;
      const mesh = this.wheelMeshes[index];
      mesh.position.set(transform.position.x, transform.position.y, transform.position.z);
      mesh.quaternion.set(transform.quaternion.x, transform.quaternion.y, transform.quaternion.z, transform.quaternion.w);
    });
  }
}

function trimMatFallback() {
  return new THREE.MeshStandardMaterial({ color: 0x11151b, metalness: 0.86, roughness: 0.24 });
}
