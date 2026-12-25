// Low-poly anime fighters with articulated locomotion and toon shading.
import * as THREE from 'three';

const ramp = new THREE.DataTexture(new Uint8Array([
  76, 76, 76, 255, 160, 160, 160, 255, 224, 224, 224, 255, 255, 255, 255, 255
]), 4, 1);
ramp.needsUpdate = true;
ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
const cache = new Map();
export function toon(color) {
  if (!cache.has(color)) cache.set(color, new THREE.MeshToonMaterial({ color, gradientMap: ramp }));
  return cache.get(color);
}
const ink = new THREE.MeshBasicMaterial({ color: '#160f28', side: THREE.BackSide });
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  ball: new THREE.SphereGeometry(1, 18, 14),
  spike: new THREE.ConeGeometry(1, 1, 7),
  coat: new THREE.CylinderGeometry(.34, .55, 1, 12)
};
function part(parent, geo, color, scale, pos, outline = true) {
  const m = new THREE.Mesh(geo, typeof color === 'string' ? toon(color) : color);
  m.scale.set(...scale); m.position.set(...pos);
  if (outline) {
    const o = new THREE.Mesh(geo, ink);
    o.scale.set(...scale.map(s => s + .045));
    m.add(o);
  }
  parent.add(m);
  return m;
}
function pivot(parent, x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g;
}
export function makeFighter({ hair = '#2b2d42', coat = '#d1495b', weapon = 'fist', foe = false }) {
  const root = new THREE.Group(), body = pivot(root, 0, 0, 0);
  const skin = foe ? '#d9b8c4' : '#ffd9b8';
  const legs = [-.2, .2].map(x => {
    const leg = pivot(body, x, .98, 0);
    part(leg, G.box, '#302b49', [.27, .78, .3], [0, -.39, 0]);
    part(leg, G.box, '#171329', [.31, .19, .46], [0, -.83, .08]);
    return leg;
  });
  const torso = part(body, G.coat, coat, [1, 1.08, .78], [0, 1.42, 0]);
  part(body, G.box, foe ? '#302b49' : '#ffd166', [.62, .14, .52], [0, 1.9, 0]);
  const scarf = pivot(body, 0, 1.86, -.25);
  part(scarf, G.box, foe ? '#302b49' : '#ffd166', [.25, .07, .8], [0, 0, -.4]);
  const arms = [-.53, .53].map(x => {
    const arm = pivot(body, x, 1.76, 0);
    part(arm, G.box, coat, [.22, .64, .24], [0, -.3, 0]);
    part(arm, G.ball, skin, weapon === 'fist' ? [.19, .19, .19] : [.13, .13, .13], [0, -.69, 0]);
    return arm;
  });
  const blades = weapon === 'sword' ? [arms[0]] : weapon === 'twin' ? arms : [];
  for (const arm of blades) {
    part(arm, G.box, '#e8f1ff', [.07, .14, 1.25], [0, -.72, .75]);
    part(arm, G.box, '#c9a227', [.34, .1, .1], [0, -.72, .14]);
  }
  const head = pivot(body, 0, 2.42, 0);
  part(head, G.ball, skin, [.48, .48, .46], [0, 0, 0]);
  for (const x of [-.17, .17]) {
    part(head, G.ball, '#ffffff', [.1, .13, .05], [x, -.02, .43], false);
    part(head, G.ball, foe ? '#e5383b' : '#3a2d8f', [.065, .1, .04], [x, -.035, .47], false);
    part(head, G.ball, '#ffffff', [.022, .03, .02], [x - .025, .02, .505], false);
    part(head, G.box, '#160f28', [.19, .035, .04], [x, .15, .45], false).rotation.z = foe ? Math.sign(x) * .3 : -Math.sign(x) * .08;
  }
  part(head, G.ball, hair, [.53, .44, .52], [0, .15, -.07]);
  for (const [x, y, z, rx, rz, len] of [
    [0, .62, 0, 0, 0, .7], [.28, .54, 0, 0, -.6, .62], [-.28, .54, 0, 0, .6, .62],
    [.48, .28, -.1, 0, -1.25, .55], [-.48, .28, -.1, 0, 1.25, .55],
    [0, .45, -.45, -.9, 0, .7], [.3, .25, -.48, -1.5, -.4, .6], [-.3, .25, -.48, -1.5, .4, .6],
    [.2, .43, .36, 2.3, -.25, .42], [-.14, .46, .38, 2.4, .2, .4]
  ]) part(head, G.spike, hair, [.2, len, .2], [x, y, z]).rotation.set(rx, 0, rz);
  if (foe) for (const x of [-.22, .22]) part(head, G.spike, '#ffe8a3', [.08, .36, .08], [x, .46, .34]).rotation.x = .5;

  const cape = pivot(body, 0, 1.85, -.42);
  const capeMesh = part(cape, G.box, foe ? '#26213b' : '#b23a55', [.72, .9, .09], [0, -.58, -.12]);
  capeMesh.rotation.x = -.12;
  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .22, depthWrite: false, blending: THREE.AdditiveBlending }));
  aura.position.y = 1.4; aura.scale.set(1, 1.6, 1); aura.visible = false; root.add(aura);
  root.userData = { body, torso, head, legs, arms, scarf, cape, aura };
  return root;
}

export function animate(model, { t, moving = false, swing = 0, combo = 0, aura = null, air = false, dash = false, hurt = false }) {
  const { body, torso, head, legs, arms, scarf, cape, aura: a } = model.userData;
  const phase = t * (dash ? 19 : 10.5);
  const stride = moving ? Math.sin(phase) : 0;
  const bounce = moving ? Math.abs(Math.sin(phase)) * .075 : Math.sin(t * 2.2) * .025;
  legs[0].rotation.x = air ? -.82 : stride * .78;
  legs[1].rotation.x = air ? .52 : -stride * .78;
  legs[0].rotation.z = moving ? -.05 : 0;
  legs[1].rotation.z = moving ? .05 : 0;
  const attackArc = swing > 0 ? Math.sin((1 - Math.min(1, swing)) * Math.PI) : 0;
  const attackDirection = combo === 1 ? -1 : combo === 2 ? .65 : 1;
  arms[0].rotation.x = swing > 0 ? -2.5 * attackArc : -stride * .48;
  arms[1].rotation.x = swing > 0 ? .55 * attackArc : stride * .48;
  arms[0].rotation.y = swing > 0 ? attackDirection * (.35 + attackArc * .5) : 0;
  arms[1].rotation.y = swing > 0 ? -attackDirection * .22 : 0;
  arms[0].rotation.z = -.12 + (dash ? -.12 : 0);
  arms[1].rotation.z = .12 + (dash ? .12 : 0);
  body.position.y = bounce + (air ? .06 : 0);
  body.rotation.x = dash ? -.32 : moving ? .12 : 0;
  body.rotation.y = swing > 0 ? attackDirection * attackArc * .24 : 0;
  body.rotation.z = hurt ? .1 : moving ? Math.sin(phase) * .035 : 0;
  torso.scale.y = 1.08 + Math.sin(t * 3) * .012 + attackArc * .035;
  head.rotation.x = air ? -.08 : Math.sin(t * 1.7) * .025;
  head.rotation.y = moving ? Math.sin(phase * .5) * .035 : Math.sin(t * .7) * .035;
  scarf.rotation.x = moving ? .12 + Math.sin(phase + .8) * .24 : -.72 + Math.sin(t * 2) * .04;
  cape.rotation.x = dash ? -.35 : swing > 0 ? -.2 - attackArc * .2 : moving ? .12 + Math.sin(phase - .7) * .12 : -.04;
  a.visible = !!aura;
  if (aura) {
    a.material.color.set(aura);
    const pulse = 1 + Math.sin(t * 8) * .07;
    a.scale.set(pulse, pulse * 1.6, pulse);
  }
}

export function makeBoat() {
  const g = new THREE.Group();
  part(g, G.box, '#8a5a36', [2.2, .7, 3.8], [0, .1, 0]);
  part(g, G.spike, '#8a5a36', [1.1, 1.6, .5], [0, .1, 2.6]).rotation.x = Math.PI / 2;
  part(g, G.box, '#6b4226', [.16, 4, .16], [0, 2.4, -1.3]);
  part(g, G.box, '#f4f1ea', [2.2, 2.2, .08], [0, 3, -1.4]);
  return g;
}
