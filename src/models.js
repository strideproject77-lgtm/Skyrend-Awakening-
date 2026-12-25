// Low-poly anime fighters with toon shading and ink outlines. A model faces +Z.
import * as THREE from 'three';

const ramp = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]), 3, 1);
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
  ball: new THREE.SphereGeometry(1, 16, 12),
  spike: new THREE.ConeGeometry(1, 1, 6),
  coat: new THREE.CylinderGeometry(.34, .55, 1, 10)
};

function part(parent, geo, color, scale, pos, outline = true) {
  const m = new THREE.Mesh(geo, typeof color === 'string' ? toon(color) : color);
  m.scale.set(...scale); m.position.set(...pos);
  if (outline) {
    const o = new THREE.Mesh(geo, ink);
    o.scale.set(...scale.map(s => 1 + .06 / Math.max(s, .15)));
    m.add(o);
  }
  parent.add(m);
  return m;
}

function pivot(parent, x, y, z) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

export function makeFighter({ hair = '#2b2d42', coat = '#d1495b', weapon = 'fist', foe = false }) {
  const root = new THREE.Group(), body = pivot(root, 0, 0, 0);
  const skin = foe ? '#d9b8c4' : '#ffd9b8';
  const legs = [-.2, .2].map(x => {
    const leg = pivot(body, x, .95, 0);
    part(leg, G.box, '#2d2a45', [.27, .8, .3], [0, -.4, 0]);
    part(leg, G.box, '#1b1630', [.3, .2, .46], [0, -.85, .07]);
    return leg;
  });
  part(body, G.coat, coat, [1, 1, .75], [0, 1.4, 0]);
  part(body, G.box, foe ? '#2d2a45' : '#ffd166', [.6, .14, .5], [0, 1.88, 0]);
  const scarf = pivot(body, 0, 1.85, -.25);
  part(scarf, G.box, foe ? '#2d2a45' : '#ffd166', [.24, .07, .8], [0, 0, -.4]);
  const arms = [-.52, .52].map(x => {
    const arm = pivot(body, x, 1.75, 0);
    part(arm, G.box, coat, [.2, .65, .22], [0, -.3, 0]);
    part(arm, G.ball, skin, weapon === 'fist' ? [.19, .19, .19] : [.13, .13, .13], [0, -.7, 0]);
    return arm;
  });
  const blades = weapon === 'sword' ? [arms[0]] : weapon === 'twin' ? arms : [];
  for (const arm of blades) {
    part(arm, G.box, '#e8f1ff', [.07, .14, 1.25], [0, -.72, .75]);
    part(arm, G.box, '#c9a227', [.34, .1, .1], [0, -.72, .14]);
  }
  const head = pivot(body, 0, 2.4, 0);
  part(head, G.ball, skin, [.48, .48, .46], [0, 0, 0]);
  for (const x of [-.17, .17]) {
    part(head, G.ball, '#ffffff', [.1, .13, .05], [x, -.02, .43], false);
    part(head, G.ball, foe ? '#e5383b' : '#3a2d8f', [.065, .1, .04], [x, -.035, .47], false);
    part(head, G.ball, '#ffffff', [.022, .03, .02], [x - .025, .02, .505], false);
    part(head, G.box, '#160f28', [.19, .035, .04], [x, .15, .45], false).rotation.z = foe ? Math.sign(x) * .3 : -Math.sign(x) * .08;
  }
  part(head, G.ball, hair, [.53, .44, .52], [0, .15, -.07]);
  // [x, y, z, tiltX, tiltZ, length]
  for (const [x, y, z, rx, rz, len] of [
    [0, .62, 0, 0, 0, .7], [.28, .54, 0, 0, -.6, .62], [-.28, .54, 0, 0, .6, .62], [.48, .28, -.1, 0, -1.25, .55], [-.48, .28, -.1, 0, 1.25, .55],
    [0, .45, -.45, -.9, 0, .7], [.3, .25, -.48, -1.5, -.4, .6], [-.3, .25, -.48, -1.5, .4, .6], [.2, .43, .36, 2.3, -.25, .42], [-.14, .46, .38, 2.4, .2, .4]
  ]) part(head, G.spike, hair, [.2, len, .2], [x, y, z]).rotation.set(rx, 0, rz);
  if (foe) for (const x of [-.22, .22]) part(head, G.spike, '#ffe8a3', [.08, .36, .08], [x, .46, .34]).rotation.x = .5;

  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.1, 14, 10),
    new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .25, depthWrite: false, blending: THREE.AdditiveBlending }));
  aura.position.y = 1.4; aura.scale.set(1, 1.6, 1); aura.visible = false; root.add(aura);
  root.userData = { body, legs, arms, scarf, aura };
  return root;
}

export function animate(model, { t, moving = false, swing = 0, aura = null, air = false }) {
  const { body, legs, arms, scarf, aura: a } = model.userData;
  const step = moving ? Math.sin(t * 12) * .8 : 0;
  legs[0].rotation.x = air ? -.7 : step; legs[1].rotation.x = air ? .4 : -step;
  arms[0].rotation.x = swing > 0 ? -2.6 + (1 - swing) * 2.8 : -step * .8;
  arms[1].rotation.x = step * .8;
  arms[0].rotation.z = -.12; arms[1].rotation.z = .12;
  body.position.y = moving ? Math.abs(Math.sin(t * 12)) * .12 : Math.sin(t * 2.5) * .03;
  body.rotation.x = moving ? .14 : 0;
  scarf.rotation.x = moving ? .1 + Math.sin(t * 14) * .2 : -.9;
  a.visible = !!aura;
  if (aura) { a.material.color.set(aura); a.scale.setScalar(1 + Math.sin(t * 14) * .08); a.scale.y *= 1.6; }
}

export function makeBoat() {
  const g = new THREE.Group();
  part(g, G.box, '#8a5a36', [2.2, .7, 3.8], [0, .1, 0]);
  part(g, G.spike, '#8a5a36', [1.1, 1.6, .5], [0, .1, 2.6]).rotation.x = Math.PI / 2;
  part(g, G.box, '#6b4226', [.16, 4, .16], [0, 2.4, -1.3]);
  part(g, G.box, '#f4f1ea', [2.2, 2.2, .08], [0, 3, -1.4]);
  return g;
}
