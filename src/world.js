import * as THREE from 'three';
import * as CANNON from 'cannon-es';

export function createWorld(scene, physics, mapDefinition) {
  if (!mapDefinition) throw new Error('World creation requires a validated map definition');
  const { road: roadConfig, environment, simulation, scenery } = mapDefinition;
  physics.gravity.set(0, simulation.gravity, 0);
  physics.broadphase = new CANNON.SAPBroadphase(physics);
  physics.allowSleep = true;
  physics.solver.iterations = simulation.solverIterations;
  physics.defaultContactMaterial.friction = simulation.surfaceFriction;
  physics.defaultContactMaterial.restitution = 0.015;

  scene.background = new THREE.Color(environment.skyColor);
  // Atmospheric sky gradient gives the coastal horizon depth without a texture dependency.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1450, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        zenith: { value: new THREE.Color(0x42677f) },
        horizon: { value: new THREE.Color(environment.skyColor) }
      },
      vertexShader: 'varying vec3 vWorldPosition; void main(){ vec4 world=modelMatrix*vec4(position,1.0); vWorldPosition=world.xyz; gl_Position=projectionMatrix*viewMatrix*world; }',
      fragmentShader: 'uniform vec3 zenith; uniform vec3 horizon; varying vec3 vWorldPosition; void main(){ float h=normalize(vWorldPosition).y; float blend=smoothstep(-0.12,0.72,h); gl_FragColor=vec4(mix(horizon,zenith,blend),1.0); }'
    })
  );
  scene.add(sky);
  scene.fog = new THREE.FogExp2(environment.fogColor, environment.fogDensity * 0.82);
  scene.add(new THREE.HemisphereLight(0xdceeff, 0x59614f, 1.75));
  scene.add(new THREE.AmbientLight(0xc4d8e8, 0.28));
  const sun = new THREE.DirectionalLight(environment.sunColor, 3.4);
  sun.position.set(-90, 145, -45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -105; sun.shadow.camera.right = 105;
  sun.shadow.camera.top = 115; sun.shadow.camera.bottom = -115;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 320;
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x8eb8d4, 0.72);
  fill.position.set(70, 42, 85);
  scene.add(fill);

  // Deterministic procedural terrain albedo: layered soil, grass flecks and subtle rock breakup.
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = terrainCanvas.height = 512;
  const terrainContext = terrainCanvas.getContext('2d');
  terrainContext.fillStyle = '#777b62';
  terrainContext.fillRect(0, 0, 512, 512);
  let terrainSeed = 918273;
  const terrainRandom = () => { terrainSeed = (terrainSeed * 1664525 + 1013904223) >>> 0; return terrainSeed / 4294967296; };
  for (let i = 0; i < 19000; i++) {
    const shade = Math.floor(terrainRandom() * 58);
    terrainContext.fillStyle = terrainRandom() > 0.56 ? `rgba(37, ${62 + shade}, 39, 0.22)` : `rgba(190, ${164 + shade}, 112, 0.13)`;
    const size = 1 + terrainRandom() * 5;
    terrainContext.fillRect(terrainRandom() * 512, terrainRandom() * 512, size, size * (0.4 + terrainRandom()));
  }
  const terrainTexture = new THREE.CanvasTexture(terrainCanvas);
  terrainTexture.wrapS = terrainTexture.wrapT = THREE.RepeatWrapping;
  terrainTexture.repeat.set(42, 42);
  terrainTexture.colorSpace = THREE.SRGBColorSpace;
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: terrainTexture, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.19;
  ground.receiveShadow = true;
  scene.add(ground);
  // A finite-thickness slab gives RaycastVehicle a robust, two-sided ray target.
  // The rendered terrain top and physics surface both sit at y=-0.18.
  const floor = new CANNON.Body({
    mass: 0,
    shape: new CANNON.Box(new CANNON.Vec3(470, 0.1, 900)),
    material: new CANNON.Material('asphalt')
  });
  // Land collision ends at x=-40. The ocean has no hidden ground collider beneath it.
  floor.position.set(430, -0.28, 0);
  physics.addBody(floor);

  // Open ocean on the left side of the coastal route with a narrow sandy verge.
  const oceanMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x1c6578, roughness: 0.24, metalness: 0.12,
    clearcoat: 0.9, clearcoatRoughness: 0.16
  });
  oceanMaterial.onBeforeCompile = shader => {
    shader.uniforms.uOceanTime = { value: 0 };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uOceanTime;'
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float waveA = sin(position.x * 0.045 + uOceanTime * 0.72) * 0.12;
      float waveB = sin(position.y * 0.031 - uOceanTime * 0.43) * 0.075;
      float waveC = sin((position.x + position.y) * 0.018 + uOceanTime * 0.31) * 0.045;
      transformed.z += waveA + waveB + waveC;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uOceanTime;'
    ).replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      float oceanGlint = pow(max(0.0, sin(vViewPosition.x * 0.17 + vViewPosition.y * 0.11 + uOceanTime * 0.8)), 20.0);
      roughnessFactor = clamp(roughnessFactor - oceanGlint * 0.12, 0.12, 1.0);`
    );
    oceanMaterial.userData.shader = shader;
  };
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(300, roadConfig.length + 500, 96, 256),
    oceanMaterial
  );
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(-225, -0.155, roadConfig.centerZ);
  ocean.receiveShadow = true;
  scene.add(ocean);
  const beach = new THREE.Mesh(
    new THREE.PlaneGeometry(34, roadConfig.length + 500),
    new THREE.MeshStandardMaterial({ color: 0xb5a17d, roughness: 1 })
  );
  beach.rotation.x = -Math.PI / 2;
  beach.position.set(-57, -0.165, roadConfig.centerZ);
  scene.add(beach);

  // Fine asphalt grain and aggregate variation, tiled along the road for a less synthetic surface.
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = asphaltCanvas.height = 512;
  const asphaltContext = asphaltCanvas.getContext('2d');
  asphaltContext.fillStyle = '#292e32';
  asphaltContext.fillRect(0, 0, 512, 512);
  let asphaltSeed = 271828;
  const asphaltRandom = () => { asphaltSeed = (asphaltSeed * 1103515245 + 12345) & 0x7fffffff; return asphaltSeed / 0x7fffffff; };
  for (let i = 0; i < 28000; i++) {
    const value = Math.floor(80 + asphaltRandom() * 105);
    asphaltContext.fillStyle = `rgba(${value}, ${value + 2}, ${value + 4}, ${0.08 + asphaltRandom() * 0.18})`;
    const radius = 0.35 + asphaltRandom() * 1.6;
    asphaltContext.fillRect(asphaltRandom() * 512, asphaltRandom() * 512, radius, radius);
  }
  const asphaltTexture = new THREE.CanvasTexture(asphaltCanvas);
  asphaltTexture.wrapS = asphaltTexture.wrapT = THREE.RepeatWrapping;
  asphaltTexture.repeat.set(3, Math.max(12, roadConfig.length / 24));
  asphaltTexture.colorSpace = THREE.SRGBColorSpace;
  asphaltTexture.anisotropy = 8;
  const roadMat = new THREE.MeshStandardMaterial({ color: 0xc5c9ca, map: asphaltTexture, roughness: 0.94, metalness: 0.015 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(roadConfig.width, roadConfig.length), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(roadConfig.centerX, -0.12, roadConfig.centerZ);
  road.receiveShadow = true;
  scene.add(road);

  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x73776f, roughness: 1 });
  const shoulderGeo = new THREE.PlaneGeometry(3.5, roadConfig.length);
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
    shoulder.rotation.x = -Math.PI / 2;
    shoulder.position.set(roadConfig.centerX + side * (roadConfig.width / 2 + 1.75), -0.145, roadConfig.centerZ);
    shoulder.receiveShadow = true;
    scene.add(shoulder);
  }

  const edgeMat = new THREE.MeshBasicMaterial({ color: 0xe9e2cb });
  const edgeGeo = new THREE.BoxGeometry(0.13, 0.018, roadConfig.length);
  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(edgeGeo, edgeMat);
    edge.position.set(roadConfig.centerX + side * (roadConfig.width / 2 - 0.75), -0.092, roadConfig.centerZ);
    scene.add(edge);
  }
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf2ead6 });
  const dashGeo = new THREE.BoxGeometry(0.13, 0.018, 6.2);
  for (let z = 24; z > roadConfig.centerZ - roadConfig.length / 2; z -= 18) {
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.position.set(0, -0.088, z);
    scene.add(dash);
  }
  const roadStudGeo = new THREE.SphereGeometry(0.045, 8, 6);
  const studMat = new THREE.MeshBasicMaterial({ color: 0xd6c9a4 });
  for (let z = 14; z > roadConfig.centerZ - roadConfig.length / 2; z -= 12) {
    for (const side of [-1, 1]) {
      const stud = new THREE.Mesh(roadStudGeo, studMat);
      stud.position.set(side * (roadConfig.width / 2 - 0.45), -0.075, z);
      scene.add(stud);
    }
  }

  // Distant coastal ridges give the road a readable horizon and sense of scale.
  // Layered cloud banks use instancing to add scale without hundreds of draw calls.
  const cloudGeometry = new THREE.SphereGeometry(1, 12, 8);
  const cloudMaterial = new THREE.MeshStandardMaterial({ color: 0xe5edf0, roughness: 1, transparent: true, opacity: 0.78, depthWrite: false });
  const cloudInstances = new THREE.InstancedMesh(cloudGeometry, cloudMaterial, 210);
  const cloudDummy = new THREE.Object3D();
  for (let i = 0; i < 70; i++) {
    const x = -330 + (i * 97 % 660);
    const z = -i * 31 - 120;
    const y = 72 + (i * 13 % 42);
    const width = 8 + (i * 7 % 17);
    for (let puff = 0; puff < 3; puff++) {
      cloudDummy.position.set(x + (puff - 1) * width * 0.62, y + (puff === 1 ? 2 : 0), z + (puff % 2) * 5);
      cloudDummy.scale.set(width * (puff === 1 ? 1.15 : 0.82), 3.5 + puff * 0.8, width * 0.62);
      cloudDummy.updateMatrix();
      cloudInstances.setMatrixAt(i * 3 + puff, cloudDummy.matrix);
    }
  }
  cloudInstances.instanceMatrix.needsUpdate = true;
  scene.add(cloudInstances);
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffe6bd }));
  sunDisc.position.set(-270, 155, -620);
  scene.add(sunDisc);
  const sunGlow = new THREE.PointLight(0xffd4a1, 85, 520, 2);
  sunGlow.position.copy(sunDisc.position);
  scene.add(sunGlow);

  const ridgeMaterials = [0x697f7e, 0x718783, 0x84918a].map(color =>
    new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }));
  for (let i = 0; i < 28; i++) {
    const side = i % 2 ? 1 : -1;
    const height = 18 + (i * 17 % 34);
    const radius = 24 + (i * 11 % 28);
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 7), ridgeMaterials[i % ridgeMaterials.length]);
    ridge.position.set(side * (100 + (i * 23 % 120)), height * 0.43 - 0.2, -i * 42 - 35);
    ridge.rotation.y = i * 0.71;
    ridge.castShadow = true;
    scene.add(ridge);
  }

  // Reused materials and geometries keep the denser roadside set inexpensive.
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x554333, roughness: 1 });
  const leafMats = [0x294c3b, 0x315b45, 0x3d654d].map(color =>
    new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.25, 3.2, 7);
  const crownGeo = new THREE.ConeGeometry(1.9, 5.8, 8);
  for (let i = 0; i < scenery.treeCount; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -i * scenery.treeSpacing - 15;
    const x = side * (29 + (i * 17 % 48));
    const scale = 0.78 + (i % 5) * 0.12;
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.set(x, 1.45 * scale, z);
    trunk.scale.setScalar(scale);
    scene.add(trunk);
    const trunkCollider = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(0.22 * scale, 0.22 * scale, 3.2 * scale, 8) });
    trunkCollider.position.set(x, 1.45 * scale, z);
    physics.addBody(trunkCollider);
    for (let layer = 0; layer < 3; layer++) {
      const crown = new THREE.Mesh(crownGeo, leafMats[(i + layer) % leafMats.length]);
      crown.position.set(x, (3.2 + layer * 1.05) * scale, z);
      crown.scale.set(1 - layer * 0.13, 1 - layer * 0.05, 1 - layer * 0.13);
      crown.rotation.y = (i * 0.7 + layer) % Math.PI;
      crown.castShadow = true;
      scene.add(crown);
    }
  }

  const buildingMaterials = [0x66757b, 0x897f73, 0x52636a, 0x9b9589].map(color =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.88 }));
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x9fc5d1, emissive: 0x304c58, emissiveIntensity: 0.22,
    metalness: 0.25, roughness: 0.32
  });
  const windowGeo = new THREE.BoxGeometry(0.62, 0.42, 0.045);
  const windowInstances = new THREE.InstancedMesh(windowGeo, windowMat, scenery.buildingCount * 18);
  const dummy = new THREE.Object3D();
  let windowIndex = 0;
  for (let i = 0; i < scenery.buildingCount; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -i * scenery.buildingSpacing - 20;
    const width = 5 + (i * 7 % 12);
    const height = 7 + (i * 13 % 29);
    const depth = 7 + (i * 11 % 13);
    const x = side * (22 + (i * 5 % 25));
    const building = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), buildingMaterials[i % buildingMaterials.length]);
    building.position.set(x, height / 2 - 0.12, z);
    building.castShadow = true;
    building.receiveShadow = true;
    scene.add(building);
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, depth / 2)) });
    body.position.set(building.position.x, building.position.y, building.position.z);
    physics.addBody(body);

    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        dummy.position.set(x - width * 0.28 + column * width * 0.28, 1.5 + row * 1.45, z - depth / 2 - 0.026);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        windowInstances.setMatrixAt(windowIndex++, dummy.matrix);
      }
    }
  }
  windowInstances.count = windowIndex;
  windowInstances.instanceMatrix.needsUpdate = true;
  scene.add(windowInstances);

  // Guardrails and repeating lamp posts establish a continuous roadside rhythm.
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9aa5a8, metalness: 0.72, roughness: 0.34 });
  const postGeo = new THREE.BoxGeometry(0.12, 0.9, 0.12);
  const railGeo = new THREE.BoxGeometry(0.16, 0.14, 18);
  const postInstances = new THREE.InstancedMesh(postGeo, railMat, 220);
  const railInstances = new THREE.InstancedMesh(railGeo, railMat, 100);
  let postIndex = 0;
  let railIndex = 0;
  for (const side of [-1, 1]) {
    for (let z = 12; z > roadConfig.centerZ - roadConfig.length / 2; z -= 9) {
      dummy.position.set(side * 14.2, 0.32, z);
      dummy.updateMatrix();
      postInstances.setMatrixAt(postIndex++, dummy.matrix);
    }
    for (let z = 8; z > roadConfig.centerZ - roadConfig.length / 2; z -= 18) {
      dummy.position.set(side * 14.2, 0.76, z);
      dummy.updateMatrix();
      railInstances.setMatrixAt(railIndex++, dummy.matrix);
    }
  }
  postInstances.count = postIndex;
  railInstances.count = railIndex;
  postInstances.instanceMatrix.needsUpdate = true;
  railInstances.instanceMatrix.needsUpdate = true;
  scene.add(postInstances, railInstances);
  // Instanced visuals need matching static bodies: Three.js meshes do not collide by themselves.
  for (const side of [-1, 1]) {
    for (let z = 12; z > roadConfig.centerZ - roadConfig.length / 2; z -= 9) {
      const postBody = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(0.09, 0.46, 0.09)) });
      postBody.position.set(side * 14.2, 0.32, z);
      physics.addBody(postBody);
    }
    for (let z = 8; z > roadConfig.centerZ - roadConfig.length / 2; z -= 18) {
      const railBody = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(0.11, 0.09, 9)) });
      railBody.position.set(side * 14.2, 0.76, z);
      physics.addBody(railBody);
    }
  }

  const lampMat = new THREE.MeshStandardMaterial({ color: 0x343d43, metalness: 0.78, roughness: 0.3 });
  const lampGeo = new THREE.CylinderGeometry(0.07, 0.11, 6.4, 8);
  const lampInstances = new THREE.InstancedMesh(lampGeo, lampMat, 28);
  let lampIndex = 0;
  for (let z = 4; z > roadConfig.centerZ - roadConfig.length / 2; z -= 62) {
    const side = lampIndex % 2 ? 1 : -1;
    dummy.position.set(side * 18.5, 3.05, z);
    dummy.rotation.z = side * -0.1;
    dummy.updateMatrix();
    lampInstances.setMatrixAt(lampIndex++, dummy.matrix);
  }
  lampInstances.count = lampIndex;
  lampInstances.instanceMatrix.needsUpdate = true;
  scene.add(lampInstances);
  for (let z = 4, index = 0; z > roadConfig.centerZ - roadConfig.length / 2; z -= 62, index++) {
    const side = index % 2 ? 1 : -1;
    const lampBody = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(0.09, 0.13, 6.4, 8) });
    lampBody.position.set(side * 18.5, 3.05, z);
    physics.addBody(lampBody);
  }

  return {
    sun,
    update(time) {
      if (oceanMaterial.userData.shader) oceanMaterial.userData.shader.uniforms.uOceanTime.value = time;
      cloudInstances.position.z = Math.sin(time * 0.012) * 4;
    }
  };
}
