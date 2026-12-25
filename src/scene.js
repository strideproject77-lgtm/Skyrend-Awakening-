// Three.js view of the game. Game units (x, y) map to the ground plane (x, z).
import * as THREE from 'three';
import { WORLD, REGIONS, islandAt } from './world.js';
import { CORES, FIGHTERS } from './data.js';
import { NPCS } from './map.js';
import { toon, makeFighter, animate, makeBoat } from './models.js';

export const S = 1 / 30;
const LEAF = { coast: '#2fbf71', forest: '#1f7a45', volcanic: '#4a2f2f', ice: '#e8fbff', mystic: '#d8a6ff', ruins: '#7fb5a5' };
const GRASS = { coast: '#6fcf5f', forest: '#3f9e4d', volcanic: '#8a5a4a', ice: '#cfe9f5', mystic: '#9d7fd1', ruins: '#5fa58f' };
const PEAK = { coast: '#8d99ae', forest: '#52796f', volcanic: '#6b2d25', ice: '#cfefff', mystic: '#7b5ea7', ruins: '#5c7a75' };

export function createScene(canvas, overlay) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.65));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#8fd3ff');
  scene.fog = new THREE.Fog('#8fd3ff', 60, 200);
  const camera = new THREE.PerspectiveCamera(60, 1, .5, 500);
  scene.add(new THREE.HemisphereLight('#f3f7ff', '#45516f', 1.9));
  const sun = new THREE.DirectionalLight('#fff0d1', 2.15); sun.position.set(40, 80, 30); scene.add(sun);
  const fill = new THREE.DirectionalLight('#9bc9ff', .48); fill.position.set(-35, 24, -28); scene.add(fill);
  const rim = new THREE.PointLight('#b99cff', .7, 48); scene.add(rim);
  const label2d = overlay.getContext('2d');
  const view = { width: 1, height: 1, yaw: Math.PI, pitch: .2, dist: 9 };

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), toon('#1f8fc4'));
  sea.rotation.x = -Math.PI / 2; sea.position.set(WORLD.width * S / 2, -.9, WORLD.height * S / 2); scene.add(sea);
  const waves = new THREE.InstancedMesh(new THREE.TorusGeometry(.8, .07, 4, 10, 2), new THREE.MeshBasicMaterial({ color: '#bdeeff' }), 260);
  scene.add(waves);
  const dummy = new THREE.Object3D();

  const solids = buildWorld(scene); // buildings the camera must not hide behind
  scene.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), target = new THREE.Vector3(), back = new THREE.Vector3();

  const player = { model: null, fighter: null, boat: makeBoat() };
  scene.add(player.boat);
  const npcs = NPCS.map(n => {
    const m = makeFighter(n.type === 'dealer' ? { hair: '#57e389', coat: '#4a2c6d' } : { hair: '#e9ecef', coat: '#c9a227' });
    m.position.set(n.x * S, 0, n.y * S); scene.add(m); return { n, m };
  });
  const foes = new Map(), live = new Map(); // enemy -> view, effect/shot/strike -> mesh

  function resize(width, height) {
    view.width = width; view.height = height;
    renderer.setSize(width, height, false);
    camera.aspect = width / height; camera.fov = width < height ? 70 : 58; camera.updateProjectionMatrix();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    overlay.width = width * dpr; overlay.height = height * dpr; label2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const v = new THREE.Vector3();
  function project(x, y, z) {
    v.set(x, y, z).project(camera);
    return v.z < 1 ? [(v.x + 1) / 2 * view.width, (1 - v.y) / 2 * view.height] : null;
  }
  function label(text, x, y, z, size, color = '#fff') {
    const p = project(x, y, z);
    if (!p) return;
    label2d.font = `800 ${size}px system-ui`; label2d.textAlign = 'center';
    label2d.lineWidth = 3; label2d.strokeStyle = '#140f26'; label2d.strokeText(text, ...p);
    label2d.fillStyle = color; label2d.fillText(text, ...p);
  }

  function foeView(e) {
    const color = REGIONS[e.island].color;
    const model = makeFighter({ hair: e.boss ? '#f1f1f1' : color, coat: e.boss ? color : '#3d3552', weapon: e.boss ? 'sword' : 'fist', foe: true });
    if (e.boss) model.scale.setScalar(1.8);
    const warn = new THREE.Mesh(new THREE.CircleGeometry((e.boss ? 120 : 75) * S, 24), new THREE.MeshBasicMaterial({ color: '#ff2d55', transparent: true, opacity: .4, depthWrite: false }));
    warn.rotation.x = -Math.PI / 2; scene.add(model, warn);
    return { model, warn };
  }

  const glow = (color, geo) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const flat = mesh => { mesh.rotation.x = -Math.PI / 2; return mesh; };

  function effectMesh(f) {
    if (f.type === 'ring') return flat(glow(f.color, new THREE.RingGeometry(.8, 1, 40)));
    if (f.type === 'slash') return flat(glow(f.color, new THREE.RingGeometry(f.r * S * .55, f.r * S, 24, 1, -f.a - 1.1, 2.2)));
    if (f.type === 'pillar') return glow(f.color, new THREE.CylinderGeometry(f.r * S / 2, f.r * S, 14, 16, 1, true));
    const g = new THREE.Group(); // beam
    for (const [w, c] of [[f.width * S * .7, f.color], [f.width * S * .28, '#ffffff']]) {
      const m = glow(c, new THREE.CylinderGeometry(w, w, f.length * S, 10));
      m.rotation.z = Math.PI / 2; m.position.x = f.length * S / 2; g.add(m);
    }
    g.rotation.y = -f.a;
    return g;
  }

  function sync(game) {
    const seen = new Set();
    const put = (key, make) => {
      seen.add(key);
      if (!live.has(key)) { const m = make(); scene.add(m); live.set(key, m); }
      return live.get(key);
    };
    for (const s of game.shots) {
      const m = put(s, () => { const c = glow(s.color, new THREE.SphereGeometry(s.size * S, 12, 10)); c.add(glow('#ffffff', new THREE.SphereGeometry(s.size * S * .55, 8, 8))); return c; });
      m.position.set(s.x * S, 1.5, s.y * S);
      m.scale.set(1 + Math.random() * .2, 1, 1 + Math.random() * .2);
    }
    for (const s of game.strikes) {
      const m = put(s, () => flat(glow(s.color, new THREE.RingGeometry(s.radius * S * .75, s.radius * S * .85, 32))));
      m.position.set(s.x * S, .12, s.y * S); m.visible = s.delay < .5;
    }
    for (const f of game.effects) {
      if (f.type === 'name') continue;
      const m = put(f, () => effectMesh(f)), alpha = Math.min(1, f.life * 4);
      m.position.set(f.x * S, f.type === 'pillar' ? 7 : f.type === 'ring' ? .2 : 1.4, f.y * S);
      if (f.type === 'ring') m.scale.setScalar(Math.max(.01, f.r * S));
      m.traverse(o => { if (o.material) o.material.opacity = alpha; });
    }
    for (const [key, m] of live) if (!seen.has(key)) {
      scene.remove(m);
      m.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
      live.delete(key);
    }
  }

  function render(game) {
    const p = game.player, t = game.time, f = FIGHTERS[game.profile.fighter];
    const px = p.x * S, pz = p.y * S;
    if (player.fighter !== game.profile.fighter) {
      if (player.model) scene.remove(player.model);
      player.model = makeFighter(f); player.fighter = game.profile.fighter; scene.add(player.model);
    }
    const bob = p.sailing ? .5 + Math.sin(t * 3) * .12 : 0;
    player.model.position.set(px, p.height + bob, pz);
    player.model.rotation.y = Math.PI / 2 - p.facing;
    player.model.visible = !(p.invuln > .5 && Math.floor(t * 12) % 2);
    animate(player.model, { t, moving: p.moving && !p.sailing, swing: p.swing, air: p.height > .1, dash: p.dashTime > 0, aura: p.dashTime > 0 ? CORES[game.profile.core].color : null });
    rim.position.set(px, 3.2, pz);
    player.boat.visible = p.sailing;
    player.boat.position.set(px, -.55 + bob * .4, pz); player.boat.rotation.y = Math.PI / 2 - p.facing;

    // third-person camera behind the player
    const flatDist = Math.cos(view.pitch) * view.dist;
    camera.position.set(px - Math.sin(view.yaw) * flatDist, 2.4 + Math.sin(view.pitch) * view.dist + p.height * .5, pz - Math.cos(view.yaw) * flatDist);
    // aim above the head so the player sits low on screen and the horizon stays visible
    target.set(px, 2.4 + p.height, pz);
    back.copy(camera.position).sub(target);
    ray.set(target, back.clone().normalize()); ray.far = back.length();
    const hit = ray.intersectObjects(solids, false)[0];
    if (hit) camera.position.copy(target).addScaledVector(ray.ray.direction, Math.max(1.5, hit.distance - .6));
    camera.lookAt(px, 3.1 + p.height * .5, pz);

    for (let i = 0; i < 260; i++) {
      const gx = (Math.floor(px / 12) + (i % 20) - 10) * 12 + Math.sin(i * 7.3) * 5;
      const gz = (Math.floor(pz / 12) + Math.floor(i / 20) - 6) * 12 + Math.cos(i * 3.1) * 5;
      dummy.position.set(gx + Math.sin(t + i) * .8, islandAt(gx / S, gz / S) ? -5 : -.85, gz);
      dummy.rotation.set(-Math.PI / 2, 0, .5); dummy.updateMatrix(); waves.setMatrixAt(i, dummy.matrix);
    }
    waves.instanceMatrix.needsUpdate = true; waves.frustumCulled = false;

    const near = (x, y, r = 2400) => Math.abs(x - p.x) < r && Math.abs(y - p.y) < r;
    for (const { n, m } of npcs) {
      m.visible = near(n.x, n.y);
      if (m.visible) {
        m.position.set(n.x * S, Math.sin(t * 2.1 + n.phase) * .035, n.y * S);
        m.rotation.y = n.facing || Math.atan2(px - m.position.x, pz - m.position.z);
        animate(m, { t: t + n.phase, moving: n.moving });
      }
    }
    for (const e of game.enemies) {
      const show = e.alive && near(e.x, e.y);
      let view3d = foes.get(e);
      if (!view3d) { if (!show) continue; view3d = foeView(e); foes.set(e, view3d); }
      view3d.model.visible = show; view3d.warn.visible = show && e.windup > 0;
      if (!show) continue;
      view3d.model.position.set(e.x * S, 0, e.y * S);
      view3d.model.rotation.y = e.moving ? Math.PI / 2 - e.facing : Math.atan2(px - e.x * S, pz - e.y * S);
      view3d.warn.position.set(e.x * S, .1, e.y * S);
      animate(view3d.model, { t: t + e.homeX, moving: e.moving, swing: e.windup > 0 ? 1 : 0, aura: e.flash > 0 ? '#ffffff' : e.slow > 0 ? '#8fe3ff' : e.boss ? REGIONS[e.island].color : null });
    }
    sync(game);
    renderer.render(scene, camera);

    label2d.clearRect(0, 0, view.width, view.height);
    for (const { n } of npcs) if (near(n.x, n.y, 900)) label(n.type === 'dealer' ? '◆ ' + n.name : '❗ ' + n.name, n.x * S, 3.9, n.y * S, 13, '#ffe8a3');
    for (const l of WORLD.landmarks) if (near(l.x, l.y, 1400)) label(l.name, l.x * S, 7.5, (l.y - 110) * S, 14, '#ffe8a3');
    for (const e of game.enemies) {
      if (!e.alive || !near(e.x, e.y, e.boss ? 1200 : 700)) continue;
      const h = e.boss ? 6.8 : 3.8, at = project(e.x * S, h, e.y * S);
      if (!at) continue;
      label(`${e.name} · ${e.level}`, e.x * S, h + .35, e.y * S, e.boss ? 14 : 11, e.boss ? '#ffb3c1' : '#fff');
      const w = e.boss ? 90 : 46;
      label2d.fillStyle = '#140f26'; label2d.fillRect(at[0] - w / 2 - 1, at[1] - 1, w + 2, 7);
      label2d.fillStyle = '#ff5d6c'; label2d.fillRect(at[0] - w / 2, at[1], w * Math.max(0, e.hp / e.maxHp), 5);
    }
    for (const n of game.texts) label(n.text, n.x * S, 3.2 + (.8 - n.life) * 2, (n.y + 60) * S, 19, n.color);
    for (const fx of game.effects) if (fx.type === 'name') label(fx.text, px, 4.6, pz, 18, fx.color);
  }

  // Small 3D portrait for the fighter select screen.
  function portrait(fighter) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(200, 240, false);
    const stage = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 200 / 240, .1, 50);
    stage.add(new THREE.HemisphereLight('#ffffff', '#5a6b8c', 2.2));
    const model = makeFighter(fighter); model.rotation.y = .5; stage.add(model);
    cam.position.set(0, 2.2, 7.6); cam.lookAt(0, 1.7, 0); r.render(stage, cam);
    const url = r.domElement.toDataURL(); r.dispose(); r.forceContextLoss();
    return url;
  }

  return { render, resize, view, portrait };
}

function buildWorld(scene) {
  const mesh = (geo, color, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, toon(color)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); scene.add(m); return m;
  };
  const disc = new THREE.CylinderGeometry(1, 1.08, 1, 56), cone = new THREE.ConeGeometry(1, 1, 7), box = new THREE.BoxGeometry(1, 1, 1);
  const trunk = new THREE.CylinderGeometry(.25, .4, 2, 6), crown = new THREE.IcosahedronGeometry(1.5, 0), rock = new THREE.DodecahedronGeometry(1, 0);
  const dummy = new THREE.Object3D(), solids = [];
  for (const [n, island] of WORLD.islands.entries()) {
    const x = island.x * S, z = island.y * S, rx = island.rx * S, rz = island.ry * S;
    mesh(disc, '#e8d29a', x, -.62, z, rx, 1, rz);
    mesh(disc, GRASS[island.biome], x, -.5, z, rx * .93, 1, rz * .93);
    const land = WORLD.landmarks[n];
    const clear = (px, pz) => Math.hypot(px - land.x * S, pz - land.y * S) > 9;
    const spots = [];
    for (let i = 0; i < 90; i++) {
      const a = i * 2.399, r = Math.sqrt((i + .5) / 90) * .9, tx = x + Math.cos(a) * rx * r, tz = z + Math.sin(a) * rz * r;
      if (clear(tx, tz) && i % 2 === 0) spots.push([tx, tz, .7 + (i % 5) * .14]);
    }
    const trees = [[trunk, '#7a5236', 1], [crown, LEAF[island.biome], 2.8]].map(([geo, color, h]) => {
      const inst = new THREE.InstancedMesh(geo, toon(color), spots.length);
      spots.forEach(([tx, tz, s], i) => { dummy.position.set(tx, h * s, tz); dummy.scale.setScalar(s); dummy.rotation.set(0, i, 0); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); });
      scene.add(inst); return inst;
    });
    trees.forEach(tr => tr.computeBoundingSphere());
    for (let i = 0; i < 30; i++) {
      const a = i * 1.7, tx = x + Math.cos(a) * rx * .94, tz = z + Math.sin(a) * rz * .94, s = .5 + (i % 4) * .35;
      mesh(rock, PEAK[island.biome], tx, s * .3, tz, s, s, s);
    }
    // mountains on the far rim
    for (const [dx, dz, h] of [[-.62, -.7, 13], [-.34, -.88, 19], [-.04, -.93, 11]]) {
      mesh(cone, PEAK[island.biome], x + rx * dx, h / 2, z + rz * dz, h * .42, h, h * .42);
      mesh(cone, island.biome === 'volcanic' ? '#ff7a45' : '#ffffff', x + rx * dx, h * .875, z + rz * dz, h * .11, h * .26, h * .11);
    }
    // village / shrine at the landmark
    const lx = land.x * S, lz = (land.y - 110) * S;
    for (const [dx, dz, s] of [[0, 0, 1], [-7, 2, .7], [7, 1.5, .75]]) {
      const wall = mesh(box, '#f4ead2', lx + dx, 1.6 * s, lz + dz, 4.6 * s, 3.2 * s, 3.6 * s);
      const roof = mesh(cone, '#c1384c', lx + dx, 4.4 * s, lz + dz, 4 * s, 2.6 * s, 3.4 * s);
      roof.rotation.y = Math.PI / 7; solids.push(wall, roof);
      mesh(box, '#4a3326', lx + dx, .9 * s, lz + dz + 1.82 * s, 1.1 * s, 1.8 * s, .1);
    }
  }
  return solids;
}
