// Loads a car GLB and animates wheels, steering wheel, suspension and lights
// from the physics state. One GLB is shared per model; instances clone the
// materials they change (paint, glass, lamps).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshStandardNodeMaterial, MeshPhysicalNodeMaterial, Color, Vector3, Quaternion, MathUtils, DoubleSide } from 'three/webgpu';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

export function loadCarModel(id) {
  if (!cache.has(id)) {
    cache.set(id, loader.loadAsync(`${import.meta.env.BASE_URL}assets/cars/${id}.glb`).then(gltf => {
      gltf.scene.traverse(o => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          o.frustumCulled = false;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            // Glass: tinted alpha-blended with sharp reflections; transmission is too costly for traffic.
            if (m.name === 'Glass' || m.name === 'LampGlass') {
              const g = new MeshPhysicalNodeMaterial({ color: new Color(0x0b1014), transparent: true, opacity: m.name === 'Glass' ? 0.55 : 0.35, roughness: 0.05, metalness: 0.0, envMapIntensity: 1.4, depthWrite: false });
              g.name = m.name;
              o.material = mats.map(x => x === m ? g : x);
            }
          }
        }
      });
      return gltf;
    }));
  }
  return cache.get(id);
}

export class CarVisual {
  static async create(id, setup = {}) {
    const gltf = await loadCarModel(id);
    return new CarVisual(gltf, setup);
  }

  constructor(gltf, setup) {
    this.root = gltf.scene.clone(true);
    this.nodes = { wheels: {}, headlights: [], taillights: [], reverse: [], indicators: [], glass: [] };
    this.materials = new Map();
    this.root.traverse(o => {
      if (!o.isMesh) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = list.map(m => {
        const key = m.uuid;
        if (!this.materials.has(key)) {
          // Paint gets a physical material so the clearcoat layer (and the garage
          // finishes: metallic / solid / matte / pearl) actually changes the surface.
          const c = m.name === 'Paint'
            ? new MeshPhysicalNodeMaterial({ color: m.color.clone(), metalness: m.metalness, roughness: m.roughness, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.2 })
            : m.clone();
          c.name = m.name;
          this.materials.set(key, c);
        }
        return this.materials.get(key);
      });
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
      for (const m of cloned) {
        if (m.name === 'Paint') this.paint = m;
        else if (m.name === 'Headlight') this.nodes.headlights.push(m);
        else if (m.name === 'Taillight') this.nodes.taillights.push(m);
        else if (m.name === 'Reverse') this.nodes.reverse.push(m);
        else if (m.name === 'Indicator') this.nodes.indicators.push(m);
        else if (m.name === 'Glass') this.nodes.glass.push(m);
      }
      if (o.name.startsWith('wheel_')) this.nodes.wheels[o.name] = o;
      if (o.name === 'steering_wheel') { this.nodes.steering = o; this.steerRest = o.quaternion.clone(); }
    });
    for (const m of [...this.nodes.headlights, ...this.nodes.taillights, ...this.nodes.reverse, ...this.nodes.indicators]) { m.emissiveIntensity = 0; m.baseEmissive = m.emissive.clone(); }
    this.setPaint(setup.colour, setup.finish ?? 'metallic');
    this._q = new Quaternion();
    this.wheelOrder = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
  }

  setPaint(colour, finish = 'metallic') {
    if (!this.paint || colour === undefined) return;
    this.paint.color.set(colour);
    if (finish === 'metallic') { this.paint.metalness = 0.6; this.paint.roughness = 0.38; this.paint.clearcoat = 1; this.paint.clearcoatRoughness = 0.02; }
    else if (finish === 'solid') { this.paint.metalness = 0.05; this.paint.roughness = 0.45; this.paint.clearcoat = 1; this.paint.clearcoatRoughness = 0.03; }
    else if (finish === 'matte') { this.paint.metalness = 0.1; this.paint.roughness = 0.78; this.paint.clearcoat = 0; }
    else if (finish === 'pearl') { this.paint.metalness = 0.4; this.paint.roughness = 0.3; this.paint.clearcoat = 1; this.paint.clearcoatRoughness = 0.01; }
    this.paint.needsUpdate = true;
  }

  // Sync to a physics Vehicle.
  update(car, dt, { headlightsOn = false, brake = false, reversing = false, indicator = 0 } = {}) {
    const t = car.body.translation(), r = car.body.rotation();
    this.root.position.set(t.x, t.y, t.z);
    this.root.quaternion.set(r.x, r.y, r.z, r.w);
    for (let i = 0; i < 4; i++) {
      const w = this.nodes.wheels[this.wheelOrder[i]];
      if (!w) continue;
      const wh = car.wheels[i];
      w.rotation.order = 'YXZ';
      w.rotation.y = wh.steer;
      w.rotation.x = -wh.spin;
      // Hub offset from the designed ride position (sag) along the car's up axis.
      const sag = (car.spec.mass * (wh.front ? car.frontShare : 1 - car.frontShare) / 2 * 9.81) / wh.k;
      w.position.y = wh.attachY + car.restLength - (wh.compression) + wh.r - (car.restLength - sag + wh.r) + (wh.attachY - wh.attachY);
      w.position.y = wh.attachY + (sag - wh.compression);
    }
    if (this.nodes.steering) {
      this._q.setFromAxisAngle(new Vector3(0, 1, 0), -car.steerAngle * 7.5);
      this.nodes.steering.quaternion.copy(this.steerRest).multiply(this._q);
    }
    const h = headlightsOn ? 14 : 0;
    for (const m of this.nodes.headlights) m.emissiveIntensity = h;
    for (const m of this.nodes.taillights) m.emissiveIntensity = headlightsOn ? 4 : 0;
    if (brake) for (const m of this.nodes.taillights) m.emissiveIntensity = 14;
    for (const m of this.nodes.reverse) m.emissiveIntensity = reversing ? 8 : 0;
    const blink = indicator !== 0 && Math.floor(performance.now() / 300) % 2 === 0 ? 10 : 0;
    for (const m of this.nodes.indicators) m.emissiveIntensity = blink;
  }

  dispose() {
    this.root.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of this.materials.values()) m.dispose();
  }
}
