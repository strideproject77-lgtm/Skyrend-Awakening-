// Day/night cycle: physical sky (SkyMesh) driven by a sun direction, a directional
// sun/moon light with cascaded shadows, image-based lighting regenerated from the
// sky itself as the sun moves, distance fog tinted by the horizon, and stars.
import { DirectionalLight, Color, Vector3, PMREMGenerator, Scene, Points, BufferGeometry, BufferAttribute, PointsNodeMaterial, AdditiveBlending, MeshBasicNodeMaterial, BackSide, SphereGeometry, Mesh, EquirectangularReflectionMapping } from 'three/webgpu';
import { uniform, texture, uv, vec4, float, sin, cos, hash, instanceIndex, vec2, screenUV, positionLocal, vec3 } from 'three/tsl';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { CSMShadowNode } from './CSM.js';

const DEG = Math.PI / 180;

export class SkySystem {
  constructor(renderer, scene, { quality }) {
    this.renderer = renderer;
    this.scene = scene;
    this.hour = 14.5; // 24h clock
    this.timeScale = 1 / 60; // game hours per real second (a full day in 24 minutes)
    this.latitude = 35 * DEG;
    this.sunDir = new Vector3(0, 1, 0);
    this.sky = new SkyMesh();
    this.sky.scale.setScalar(10000);
    this.sky.frustumCulled = false;
    this.sky.cloudCoverage.value = 0.32;
    this.sky.cloudDensity.value = 0.45;
    this.sky.cloudElevation.value = 0.55;
    this.scene.add(this.sky);
    this.sun = new DirectionalLight(new Color(1, 0.95, 0.88), 4);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.04;
    const q = quality;
    this.csm = new CSMShadowNode(this.sun, { cascades: q.cascades, maxDistance: q.shadowDistance, mapSize: q.shadows, lambda: 0.55 });
    this.sun.shadow.shadowNode = this.csm;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.pmrem = new PMREMGenerator(renderer);
    this.envScene = new Scene();
    this.envSky = new SkyMesh();
    this.envSky.scale.setScalar(100);
    this.envScene.add(this.envSky);
    this.envRT = null;
    this._envSunDir = new Vector3(0, -1, 0);
    this.exposureScale = 0.7;     // user brightness setting multiplies the auto exposure
    this.envIntensity = 0.35;     // image-based lighting strength (sky irradiance relative to the sun)
    this.fogDensity = uniform(0.00008);
    this.fogColor = uniform(new Color(0.6, 0.7, 0.8));
    this.nightFactor = uniform(0);
    this._buildStars();
    this.update(0, true);
  }

  _buildStars() {
    const n = 4000;
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      pos[i * 3] = 9000 * r * Math.cos(t); pos[i * 3 + 1] = 9000 * Math.abs(u) * 0.98 + 100; pos[i * 3 + 2] = 9000 * r * Math.sin(t);
      size[i] = 1 + Math.pow(rnd(), 6) * 5;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('size', new BufferAttribute(size, 1));
    const mat = new PointsNodeMaterial({ size: 2.2, sizeAttenuation: false, transparent: true, depthWrite: false, blending: AdditiveBlending });
    mat.positionNode = positionLocal;
    mat.colorNode = vec4(1, 1, 1, this.nightFactor.mul(float(size ? 1 : 1)));
    this.stars = new Points(geo, mat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1;
    this.scene.add(this.stars);
  }

  // Compute the sun direction for the current hour (simple seasonal model).
  sunDirection() {
    const dayOfYear = 172; // northern midsummer; a fixed pleasant season
    const decl = 23.44 * DEG * Math.sin(2 * Math.PI * (284 + dayOfYear) / 365);
    const H = (this.hour - 12) * 15 * DEG;
    const lat = this.latitude;
    const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const el = Math.asin(sinEl);
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
    return new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  }

  update(dt, force = false) {
    this.hour = (this.hour + dt * this.timeScale) % 24;
    const d = this.sunDirection();
    this.sunDir.copy(d);
    this.sky.sunPosition.value.copy(d);
    const elevation = d.y;
    const day = smooth01((elevation + 0.03) / 0.12);        // 0 at night, 1 in day
    const twilight = Math.exp(-Math.pow((elevation - 0.02) / 0.08, 2)); // peaks around sunset/sunrise
    this.dayFactor = day;
    this.nightFactor.value = 1 - day;
    // Sun by day, a dim blue moon by night (keeps shadows working).
    if (day > 0.02) {
      this.sun.color.setRGB(1, 0.95 - twilight * 0.35, 0.88 - twilight * 0.55);
      this.sun.intensity = 4.2 * Math.pow(day, 0.6) * (1 - twilight * 0.35);
      this.sun.position.copy(d).multiplyScalar(2000);
    } else {
      const moon = d.clone().multiplyScalar(-1);
      moon.y = Math.abs(moon.y) * 0.6 + 0.3;
      this.sun.color.setRGB(0.55, 0.65, 1);
      this.sun.intensity = 0.12;
      this.sun.position.copy(moon.normalize().multiplyScalar(2000));
    }
    this.sun.target.position.set(0, 0, 0);
    this.csm.setSunDirection(this.sun.position.x, this.sun.position.y, this.sun.position.z);
    this.csm.setEnabled(this.sun.intensity > 0.01);
    // Eye adaptation: expose more at night.
    this.renderer.toneMappingExposure = (0.9 + (1 - day) * 2.0) * this.exposureScale;
    this.scene.environmentIntensity = this.envIntensity;
    // Fog follows the horizon colour.
    const fc = this.fogColor.value;
    fc.setRGB(0.62 - twilight * 0.15, 0.72 - twilight * 0.3, 0.86 - twilight * 0.25).multiplyScalar(0.25 + 0.75 * day);
    this.fogDensity.value = 0.00007 + (1 - day) * 0.00004;
    // Refresh the environment map when the sun has moved noticeably.
    if (force || this._envSunDir.angleTo(d) > 0.6 * DEG) {
      this._envSunDir.copy(d);
      this.envSky.sunPosition.value.copy(d);
      this.envSky.mieCoefficient.value = this.sky.mieCoefficient.value;
      this.envSky.rayleigh.value = this.sky.rayleigh.value;
      this.envSky.mieCoefficient.value = this.sky.mieCoefficient.value;
      this.envSky.cloudCoverage.value = this.sky.cloudCoverage.value * 0.5;
      const rt = this.pmrem.fromScene(this.envScene);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
  }

  get isNight() { return this.dayFactor < 0.35; }
}

function smooth01(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
