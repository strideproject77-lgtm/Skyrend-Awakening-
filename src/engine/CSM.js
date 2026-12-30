// Cascaded shadow maps for a directional light on three.js r188's node renderer.
//
// The renderer's own directional shadow is a single orthographic map. Here the
// light's `shadow.shadowNode` is replaced with a node that owns N shadow maps,
// each fitted to a slice of the view frustum (see cascadeFit.js), blended across
// a band at each slice's far edge so the seams are invisible. Map rendering is
// still done by the renderer's ShadowNode, so depth bias, alpha-tested casters
// and instancing behave exactly as they do for built-in shadows.
import { Node, NodeUpdateType, LightShadow, OrthographicCamera, Vector3, DirectionalLight } from 'three/webgpu';
import { float, uniform, uniformArray, positionView, select, smoothstep, mix } from 'three/tsl';
import { shadow } from 'three/tsl';
import { fitCascade, splitDistances } from './cascadeFit.js';

export class CSMShadowNode extends Node {
  constructor(light, { cascades = 4, maxDistance = 2500, mapSize = 2048, lambda = 0.6, blend = 0.25 } = {}) {
    super();
    this.light = light;
    this.count = cascades;
    this.maxDistance = maxDistance;
    this.lambda = lambda;
    this.blend = blend;
    this.shadows = [];
    this.nodes = [];
    // One holder light per cascade: the renderer keeps a single shadow-matrix
    // uniform per light, so slices sharing the sun would overwrite each other.
    this.lights = [];
    this.splitFar = uniformArray(new Array(cascades).fill(1), 'float');
    this.enabledNode = uniform(1);
    this.softness = uniform(1);
    this._sunDir = new Vector3(0, 1, 0);
    for (let i = 0; i < cascades; i++) {
      const s = new LightShadow(new OrthographicCamera(-1, 1, 1, -1, 0.1, 100));
      s.mapSize.set(mapSize, mapSize);
      s.bias = light.shadow.bias;
      s.normalBias = light.shadow.normalBias;
      s.autoUpdate = true;
      s.radius = 1.5;
      // The renderer re-derives a shadow's camera pose from its light before
      // rendering the map. These cameras are fitted per slice in updateBefore,
      // so that derivation must not run.
      s.updateMatrices = () => {};
      const holder = new DirectionalLight(0xffffff, 1);
      holder.castShadow = true;
      holder.shadow = s;
      this.shadows.push(s);
      this.lights.push(holder);
      this.nodes.push(shadow(holder, s));
    }
    this.updateBeforeType = NodeUpdateType.RENDER;
    this.texelSizes = [];
  }

  // Direction from the scene toward the sun.
  setSunDirection(x, y, z) { this._sunDir.set(x, y, z).normalize(); }
  setEnabled(v) { this.enabledNode.value = v ? 1 : 0; }

  setup() {
    const depth = positionView.z.negate();
    let result = this.nodes[this.count - 1];
    // Blend each slice into the next one across a band at its far edge.
    for (let i = this.count - 2; i >= 0; i--) {
      const far = this.splitFar.element(i);
      const w = smoothstep(far.mul(1 - this.blend * 0.5), far, depth);
      result = select(depth.lessThan(far), mix(this.nodes[i], result, w), result);
    }
    return float(result).mul(this.enabledNode);
  }

  updateBefore(frame) {
    if (frame.renderer._precompilationState !== null) return;
    const camera = frame.camera;
    if (!camera || !camera.isPerspectiveCamera) return;
    const far = Math.min(camera.far, this.maxDistance);
    const splits = splitDistances(camera.near, far, this.count, this.lambda);
    for (let i = 0; i < this.count; i++) this.splitFar.array[i] = splits[i];
    this.texelSizes.length = 0;
    for (let i = 0; i < this.count; i++) {
      const sh = this.shadows[i];
      const zn = i === 0 ? camera.near : splits[i - 1] * (1 - this.blend * 0.5);
      this.texelSizes.push(fitCascade(camera, sh.camera, sh, this._sunDir, zn, splits[i]));
      sh.radius = this.softness.value * (1 + i * 0.6);
    }
  }
}
