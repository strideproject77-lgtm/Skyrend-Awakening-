// Texture loading (KTX2/Basis) and PBR surface materials built with TSL nodes.
import { MeshStandardNodeMaterial, CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three/webgpu';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { texture, uv, mix, vec2, vec3, vec4, float, normalWorld, positionWorld, triplanarTexture, smoothstep, clamp, varying } from 'three/tsl';
import { noise2 } from './tsl-utils.js';

const cache = new Map();
let loader = null;
export function initTextures(renderer) {
  loader = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
}
export async function loadKTX(name, { srgb = false, repeat = 1 } = {}) {
  const key = `${name}:${srgb}:${repeat}`;
  if (cache.has(key)) return cache.get(key);
  const p = loader.loadAsync(`${import.meta.env.BASE_URL}assets/tex/${name}.ktx2`).then(t => {
    if (srgb) t.colorSpace = SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = false;
    return t;
  });
  cache.set(key, p);
  return p;
}

// Tangent-space normal map node from a KTX2 texture.
export const normalMapNode = tex => tex.xyz.mul(2).sub(1);

// Loads a PBR set and returns node builders that take a uv node.
export async function pbrSet(set) {
  const [diff, nor, arm] = await Promise.all([loadKTX(`${set}_diff`, { srgb: true }), loadKTX(`${set}_nor`), loadKTX(`${set}_arm`)]);
  return {
    color: uvNode => texture(diff, uvNode),
    normal: uvNode => normalMapNode(texture(nor, uvNode)),
    rough: uvNode => texture(arm, uvNode).g,
    metal: uvNode => texture(arm, uvNode).b,
    ao: uvNode => texture(arm, uvNode).r
  };
}

// A full PBR surface material tiled `repeat` times over the mesh uv.
export function surfaceMaterial(set, { repeat = 1, extra = {} } = {}) {
  return pbrSet(set).then(p => {
    const mat = new MeshStandardNodeMaterial({ ...extra });
    const u = uv().mul(repeat);
    mat.colorNode = p.color(u); mat.normalNode = p.normal(u);
    mat.roughnessNode = p.rough(u); mat.metalnessNode = p.metal(u); mat.aoNode = p.ao(u);
    mat.needsUpdate = true;
    return mat;
  });
}

// Terrain: meadow on flat ground, rock on slopes, dirt in between; tiled in world space.
// Two grass and two rock sets blended by low-frequency noise, plus a second sample scale,
// keep the tiling from reading as a grid and give the landscape large-scale variation.
export async function terrainMaterial({ grassSet = 'forrest_ground_01', grassSet2 = 'sparse_grass', rockSet = 'dark_rock', rockSet2 = 'rock_face', dirtSet = 'dirt_aerial_02', tile = 0.08, variant = null } = {}) {
  const load = async set => ({ diff: await loadKTX(`${set}_diff`, { srgb: true }), nor: await loadKTX(`${set}_nor`), arm: await loadKTX(`${set}_arm`) });
  const [g1, g2, r1, r2, d] = await Promise.all([load(grassSet), load(grassSet2), load(rockSet), load(rockSet2), load(dirtSet)]);
  const mat = new MeshStandardNodeMaterial();
  const p = positionWorld.mul(vec3(tile, tile, tile)); // one tile per 1/tile metres
  const topUV = vec2(p.x, p.z);
  const off2 = topUV.mul(0.31).add(vec2(0.37, 0.11));
  // Masks use the geometric (vertex) normal, not the normal-mapped one, so texture
  // bumps do not pull dirt speckles into flat meadow.
  const geoUp = varying(normalWorld, 'shinkaiTerrainNormal').y;
  const slope = smoothstep(0.62, 0.86, geoUp); // 1 on flat ground, 0 on cliffs
  const near = smoothstep(0.74, 0.93, geoUp);
  const macro = noise2(p.x.mul(0.045), p.z.mul(0.045));                       // ~280 m: regional dryness and brightness
  const meso = noise2(p.x.mul(0.21).add(7.3), p.z.mul(0.21).add(2.9));         // ~60 m: grass type patches
  const patch = smoothstep(0.45, 0.75, meso).mul(0.55);
  const lush = vec3(0.52, 0.8, 0.42), dry = vec3(0.78, 0.74, 0.42);
  const grassColor = mix(texture(g1.diff, topUV), texture(g1.diff, off2), 0.45)
    .mul(mix(lush, dry, macro.mul(0.6)));
  const sparse = texture(g2.diff, topUV.mul(0.73).add(vec2(0.53, 0.21))).mul(vec3(0.9, 0.85, 0.7));
  const grass = mix(grassColor, sparse, patch);
  const dirtColor = texture(d.diff, topUV.mul(1.7)).mul(mix(vec3(0.9, 0.86, 0.8), vec3(1.06, 1.0, 0.94), macro));
  // Rock uses triplanar projection so cliffs have no stretching (texture nodes, scale, position, normal).
  const rockColor = mix(triplanarTexture(texture(r1.diff), null, null, float(1), p.mul(0.6), normalWorld).xyz,
    triplanarTexture(texture(r2.diff), null, null, float(1), p.mul(0.9), normalWorld).xyz, meso);
  const ground = mix(rockColor, mix(dirtColor, grass, near), slope).mul(mix(float(0.88), float(1.1), macro));
  // Debug: show one stage of the chain (?debug=mat:g1|tint|grass|rock|slope|near).
  const stages = { g1: texture(g1.diff, topUV), tint: grassColor, grass, rock: rockColor, full: ground, slope: vec3(slope, 0.2, 0.1), near: vec3(near, 0.2, 0.1), up: vec3(geoUp, 0.1, 0.1) };
  mat.colorNode = variant ? stages[variant] : ground;
  const n1 = texture(g1.nor, topUV).xyz.mul(2).sub(1), n2 = texture(g1.nor, off2).xyz.mul(2).sub(1);
  const grassN = vec3(n1.xy.add(n2.xy.mul(0.5)), n1.z).normalize();
  const rockN = triplanarTexture(texture(r1.nor), null, null, float(1), p.mul(0.6), normalWorld).xyz.mul(2).sub(1);
  mat.normalNode = mix(rockN, grassN, slope).normalize();
  mat.roughnessNode = mix(texture(r1.arm, topUV).g, texture(g1.arm, topUV).g, slope).mul(0.95).add(0.05);
  mat.aoNode = mix(texture(r1.arm, topUV).r, texture(g1.arm, topUV).r, slope);
  mat.needsUpdate = true;
  return mat;
}

// Road markings mask sampled across (u) and along (v) the road. One v repeat is
// one dash cycle; edge lines are solid. White = paint.
export function markingsTexture({ width = 256, height = 64 } = {}) {
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  const lw = Math.max(3, Math.round(width * 0.012));
  ctx.fillRect(Math.round(width * 0.1), 0, lw, height);
  ctx.fillRect(Math.round(width * 0.9) - lw, 0, lw, height);
  ctx.fillRect(width / 2 - lw / 2, 0, lw, Math.round(height * 0.5));
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
