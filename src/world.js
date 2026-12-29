import * as THREE from 'three';
import * as CANNON from 'cannon-es';

export function createWorld(scene, physics) {
  physics.gravity.set(0, -9.82, 0);
  physics.broadphase = new CANNON.SAPBroadphase(physics);
  physics.allowSleep = true;
  physics.solver.iterations = 12;
  physics.defaultContactMaterial.friction = 0.82;
  physics.defaultContactMaterial.restitution = 0.02;

  scene.background = new THREE.Color(0x9bb6c5);
  scene.fog = new THREE.FogExp2(0x9bb6c5, 0.00145);
  scene.add(new THREE.HemisphereLight(0xd9edff, 0x52604d, 1.55));
  const sun = new THREE.DirectionalLight(0xffe3c0, 3.1);
  sun.position.set(-90, 130, -45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -110; sun.shadow.camera.right = 110;
  sun.shadow.camera.top = 110; sun.shadow.camera.bottom = -110;
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ color: 0x435447, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.16;
  ground.receiveShadow = true;
  scene.add(ground);
  const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: new CANNON.Material('asphalt') });
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  floor.position.y = -0.18;
  physics.addBody(floor);

  const roadMat = new THREE.MeshStandardMaterial({ color: 0x292e33, roughness: 0.94 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(22, 1000), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -0.12, -350);
  road.receiveShadow = true;
  scene.add(road);
  for (const x of [-10.7, 10.7]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.018, 1000), new THREE.MeshBasicMaterial({ color: 0xd8d1b4 }));
    line.position.set(x, -0.095, -350);
    scene.add(line);
  }
  for (let z = 25; z > -850; z -= 18) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 7), new THREE.MeshBasicMaterial({ color: 0xd9d7ca }));
    dash.position.set(0, -0.085, z);
    scene.add(dash);
  }

  const buildingMaterials = [0x69747a, 0x8c8174, 0x56636b, 0x9b9487].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 }));
  for (let i = 0; i < 72; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -i * 13 - 20;
    const width = 5 + (i * 7 % 12);
    const height = 5 + (i * 13 % 27);
    const depth = 7 + (i * 11 % 13);
    const building = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), buildingMaterials[i % buildingMaterials.length]);
    building.position.set(side * (19 + (i * 5 % 23)), height / 2 - 0.12, z);
    building.castShadow = true;
    building.receiveShadow = true;
    scene.add(building);
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, depth / 2)) });
    body.position.set(building.position.x, building.position.y, building.position.z);
    physics.addBody(body);
  }

  const treeMat = new THREE.MeshStandardMaterial({ color: 0x294c3b, roughness: 1 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x574534 });
  for (let i = 0; i < 110; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -i * 9 - 15;
    const x = side * (31 + (i * 17 % 42));
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 3.4, 7), trunkMat);
    trunk.position.set(x, 1.5, z);
    scene.add(trunk);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(2.2 + i % 3, 6 + i % 4, 8), treeMat);
    crown.position.set(x, 5.6, z);
    crown.castShadow = true;
    scene.add(crown);
  }
  return { sun };
}