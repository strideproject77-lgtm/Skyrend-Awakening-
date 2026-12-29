import * as THREE from 'three';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = (a, b, value) => {
  const t = clamp((value - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const hash = (x, z, seed = 0) => {
  let n = Math.imul(x ^ seed, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};
function valueNoise(x, z, scale, seed) {
  const px = x / scale, pz = z / scale;
  const ix = Math.floor(px), iz = Math.floor(pz);
  const fx = px - ix, fz = pz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, sx), THREE.MathUtils.lerp(c, d, sx), sz) * 2 - 1;
}
function terrainHeight(x, z) {
  const coastBlend = smooth(-72, -18, x);
  const roadsideFlat = 1 - smooth(24, 62, Math.abs(x));
  const broad = valueNoise(x + 180, z, 310, 17) * 7.5;
  const medium = valueNoise(x, z, 92, 41) * 3.2;
  const detail = valueNoise(x, z, 26, 83) * 0.72;
  const inland = (broad + medium + detail) * coastBlend * (1 - roadsideFlat);
  const coastBank = Math.pow(1 - smooth(-78, -39, x), 2) * 1.6;
  return -0.2 + inland + coastBank;
}
function makeTerrainTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d', { alpha: false });
  const image = ctx.createImageData(1024, 1024);
  let seed = 0x51a7c0de;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < image.data.length; i += 4) {
    const grain = (random() - 0.5) * 25;
    const patch = random();
    const base = patch > 0.82 ? [103, 91, 67] : patch > 0.48 ? [91, 105, 68] : [112, 112, 79];
    image.data[i] = clamp(base[0] + grain, 0, 255);
    image.data[i + 1] = clamp(base[1] + grain, 0, 255);
    image.data[i + 2] = clamp(base[2] + grain, 0, 255);
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  for (let i = 0; i < 14000; i++) {
    const x = random() * 1024, y = random() * 1024;
    const radius = 0.5 + random() * 2.6;
    ctx.fillStyle = random() > 0.55 ? 'rgba(35,65,34,0.22)' : 'rgba(184,157,105,0.18)';
    ctx.beginPath(); ctx.ellipse(x, y, radius * 1.8, radius, random() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(34, 34);
  texture.anisotropy = 8;
  return texture;
}
function createTerrainGeometry() {
  const segments = 180;
  const size = 1800;
  const positions = [], colors = [], uvs = [], indices = [];
  const grass = new THREE.Color(0x536347);
  const dryGrass = new THREE.Color(0x898064);
  const exposedSoil = new THREE.Color(0x665744);
  const rock = new THREE.Color(0x77776f);
  for (let iz = 0; iz <= segments; iz++) {
    const z = size * (iz / segments - 0.5);
    for (let ix = 0; ix <= segments; ix++) {
      const x = size * (ix / segments - 0.5);
      const y = terrainHeight(x, z);
      positions.push(x, y, z);
      const slopeNoise = valueNoise(x, z, 34, 29);
      const dry = smooth(0.05, 0.72, valueNoise(x + 800, z - 500, 160, 71));
      const soil = smooth(0.54, 0.88, slopeNoise + Math.abs(y) * 0.012);
      const color = grass.clone().lerp(dryGrass, dry * 0.58).lerp(exposedSoil, soil * 0.54);
      if (y > 5) color.lerp(rock, smooth(5, 12, y) * 0.68);
      colors.push(color.r, color.g, color.b);
      uvs.push(ix / segments * 34, iz / segments * 34);
      if (ix < segments && iz < segments) {
        const a = iz * (segments + 1) + ix;
        const b = a + 1, c = a + segments + 1, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
function createMountain(scene, x, z, radius, height, seed) {
  const rings = 18, segments = 48;
  const positions = [], colors = [], indices = [];
  const base = new THREE.Color(0x596b5c);
  const stone = new THREE.Color(0x777b75);
  const pale = new THREE.Color(0xaaa99b);
  for (let ring = 0; ring <= rings; ring++) {
    const v = ring / rings;
    const profile = Math.pow(1 - v, 0.78);
    for (let segment = 0; segment <= segments; segment++) {
      const angle = segment / segments * Math.PI * 2;
      const noise = valueNoise(Math.cos(angle) * radius + x, Math.sin(angle) * radius + z, 48, seed + ring * 7) * 0.11;
      const ridge = 1 + noise + Math.sin(angle * 5 + seed) * 0.035 + Math.sin(angle * 11 + seed * 0.3) * 0.018;
      const r = radius * profile * ridge;
      const px = x + Math.cos(angle) * r;
      const pz = z + Math.sin(angle) * r;
      const py = height * (1 - profile) + valueNoise(px, pz, 38, seed) * 1.8 * profile;
      positions.push(px, py, pz);
      const altitude = py / height;
      const c = base.clone().lerp(stone, smooth(0.24, 0.78, altitude));
      c.lerp(pale, smooth(0.82, 0.98, altitude) * 0.5);
      const weathering = valueNoise(px, pz, 19, seed + 91) * 0.08;
      c.offsetHSL(0, 0, weathering);
      colors.push(c.r, c.g, c.b);
      if (ring < rings && segment < segments) {
        const a = ring * (segments + 1) + segment;
        const b = a + segments + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, flatShading: false });
  const mountain = new THREE.Mesh(geometry, material);
  mountain.position.y = -0.15;
  mountain.castShadow = true;
  mountain.receiveShadow = true;
  scene.add(mountain);
  return mountain;
}
function createGroundCover(scene) {
  const bladeGeometry = new THREE.ConeGeometry(0.055, 0.42, 3);
  const bladeMaterial = new THREE.MeshStandardMaterial({ color: 0x617b48, roughness: 1 });
  const grass = new THREE.InstancedMesh(bladeGeometry, bladeMaterial, 5200);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 5200; i++) {
    const x = -38 + hash(i, 17, 101) * 190;
    const z = 160 - hash(i, 29, 307) * 1050;
    const y = terrainHeight(x, z);
    dummy.position.set(x, y + 0.15, z);
    dummy.rotation.y = hash(i, 41, 503) * Math.PI * 2;
    const scale = 0.55 + hash(i, 53, 701) * 1.25;
    dummy.scale.set(0.7 + scale * 0.35, scale, 0.7 + scale * 0.35);
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
    const tint = new THREE.Color().setHSL(0.22 + hash(i, 61, 809) * 0.07, 0.25 + hash(i, 67, 907) * 0.22, 0.25 + hash(i, 71, 1009) * 0.17);
    grass.setColorAt(i, tint);
  }
  grass.instanceMatrix.needsUpdate = true;
  grass.instanceColor.needsUpdate = true;
  scene.add(grass);
}
export function createCoastalLandscape(scene, roadConfig) {
  const terrain = new THREE.Mesh(
    createTerrainGeometry(),
    new THREE.MeshStandardMaterial({ map: makeTerrainTexture(), roughness: 1, vertexColors: true })
  );
  terrain.position.y = -0.12;
  terrain.receiveShadow = true;
  scene.add(terrain);
  createGroundCover(scene);
  const mountainSets = [
    [-185, -520, 112, 58], [-260, -760, 145, 76], [-115, -990, 98, 48],
    [180, -470, 120, 66], [275, -740, 158, 88], [155, -1040, 118, 62],
    [440, -620, 205, 102], [-430, -380, 170, 82]
  ];
  mountainSets.forEach((entry, index) => createMountain(scene, entry[0], entry[1], entry[2], entry[3], 31 + index * 13));
  const foothillMaterial = new THREE.MeshStandardMaterial({ color: 0x65735b, roughness: 1 });
  for (let i = 0; i < 24; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (78 + (i * 31 % 190));
    const z = -i * 52 - 90;
    const radius = 26 + (i * 17 % 25);
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14), foothillMaterial);
    hill.position.set(x, 7 + (i * 7 % 11), z);
    hill.scale.set(radius * 1.7, 12 + (i * 11 % 18), radius * 1.3);
    hill.castShadow = true; hill.receiveShadow = true;
    scene.add(hill);
  }
}
export function createRoadSurfaceMaterial(length) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#292d30';
  ctx.fillRect(0, 0, 1024, 1024);
  let seed = 0x7a11f00d;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 62000; i++) {
    const value = 72 + random() * 112;
    const radius = 0.3 + random() * 1.55;
    ctx.fillStyle = `rgba(${value}, ${value + 2}, ${value + 4}, ${0.045 + random() * 0.16})`;
    ctx.beginPath(); ctx.ellipse(random() * 1024, random() * 1024, radius * 1.8, radius, random() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 42; i++) {
    const x = random() * 1024, y = random() * 1024;
    ctx.strokeStyle = `rgba(12, 14, 15, ${0.13 + random() * 0.22})`;
    ctx.lineWidth = 0.35 + random() * 1.2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (random() - 0.5) * 35, y + 5 + random() * 60); ctx.stroke();
  }
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(12, 15, 16, ${0.12 + random() * 0.1})`;
    ctx.beginPath(); ctx.ellipse(random() * 1024, random() * 1024, 8 + random() * 28, 12 + random() * 48, random() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, Math.max(12, length / 20));
  texture.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ color: 0xd0d1cd, map: texture, roughness: 0.96, metalness: 0.01 });
  return material;
}
