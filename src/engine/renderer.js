// Renderer setup and the post-processing pipeline for three.js r188's node
// renderer (WebGPU when available, WebGL2 otherwise): GTAO, bloom, TRAA,
// optional motion blur and depth of field, with quality presets.
import { WebGPURenderer, RenderPipeline, AgXToneMapping, PCFShadowMap, Vector2 } from 'three/webgpu';
import { pass, mrt, output, normalView, velocity, texture, uv, vec2, float, clamp, smoothstep, dot, positionView } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';
import { createGrading, displayTransform } from './grading.js';

export const QUALITY = Object.freeze({
  low: { scale: 0.6, shadows: 1024, cascades: 2, shadowDistance: 250, ao: false, bloom: true, traa: false, motionBlur: false, maxPixelRatio: 1 },
  medium: { scale: 0.8, shadows: 2048, cascades: 3, shadowDistance: 600, ao: true, bloom: true, traa: true, motionBlur: false, maxPixelRatio: 1.5 },
  high: { scale: 1.0, shadows: 2048, cascades: 4, shadowDistance: 1500, ao: true, bloom: true, traa: true, motionBlur: true, maxPixelRatio: 2 },
  ultra: { scale: 1.0, shadows: 4096, cascades: 4, shadowDistance: 2500, ao: true, bloom: true, traa: true, motionBlur: true, maxPixelRatio: 2 }
});

export class Engine {
  static async create(canvas, { quality = 'high' } = {}) {
    const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL: false, alpha: false, powerPreference: 'high-performance' });
    await renderer.init();
    return new Engine(renderer, quality);
  }

  constructor(renderer, quality) {
    this.renderer = renderer;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.toneMapping = AgXToneMapping;
    renderer.toneMappingExposure = 1.0;
    this.backend = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
    this.qualityName = quality;
    this.dynamicScale = 1;
    this.frame = { dt: 0, cpu: 0, draws: 0, tris: 0, fps: 0 };
    this._fpsAccum = 0; this._fpsCount = 0;
    this.pipeline = null;
    this.scenePass = null;
    this.grading = createGrading();
    this._last = performance.now();
  }

  // (Re)build the pipeline for a scene/camera. Called when quality changes.
  buildPipeline(scene, camera) {
    const q = QUALITY[this.qualityName];
    this.scenePass = pass(scene, camera);
    this.scenePass.setMRT(mrt({ output, velocity, normalView }));
    const color = this.scenePass.getTextureNode('output');
    const depth = this.scenePass.getTextureNode('depth');
    const normal = this.scenePass.getTextureNode('normalView');
    const vel = this.scenePass.getTextureNode('velocity');
    let out = color;
    if (q.ao) out = out.mul(ao(depth, normal, camera));
    if (q.bloom) out = out.add(bloom(out, this.bloomStrength ?? 0.1, 0.5, this.bloomThreshold ?? 2.0));
    if (q.motionBlur && this.motionBlurStrength > 0) out = motionBlur(out, vel, 8);
    this.pipeline = new RenderPipeline(this.renderer);
    this.pipeline.outputColorTransform = false; // displayTransform does tone mapping, grading and the output colour space
    this.pipeline.outputNode = displayTransform(q.traa ? traa(out, depth, vel, camera) : out, this.renderer.toneMapping, this.grading);
    this.colorNode = color; this.depthNode = depth; this.velocityNode = vel;
  }

  setQuality(name) {
    if (!QUALITY[name]) throw new Error(`Unknown quality ${name}`);
    this.qualityName = name;
  }

  resize(width, height, pixelRatio) {
    const q = QUALITY[this.qualityName];
    const ratio = Math.min(pixelRatio || 1, q.maxPixelRatio) * this.dynamicScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
  }

  render(dt) {
    const now = performance.now();
    this.pipeline.render();
    this.frame.cpu = performance.now() - now;
    this.frame.dt = dt;
    this._fpsAccum += dt; this._fpsCount++;
    if (this._fpsAccum >= 0.5) { this.frame.fps = this._fpsCount / this._fpsAccum; this._fpsAccum = 0; this._fpsCount = 0; }
    const info = this.renderer.info;
    this.frame.draws = info.render.drawCalls;
    this.frame.tris = info.render.triangles;
  }

  // Automatic resolution scaling: trade pixels before features to hold frame rate.
  adapt(avgMs) {
    const q = QUALITY[this.qualityName];
    if (avgMs > 24 && this.dynamicScale > q.scale * 0.6) this.dynamicScale = Math.max(q.scale * 0.6, this.dynamicScale - 0.08);
    else if (avgMs < 15 && this.dynamicScale < q.scale) this.dynamicScale = Math.min(q.scale, this.dynamicScale + 0.04);
    return this.dynamicScale;
  }

  get stats() { return { backend: this.backend, quality: this.qualityName, scale: +this.dynamicScale.toFixed(2), fps: +this.frame.fps.toFixed(1), draws: this.frame.draws, tris: this.frame.tris, cpuMs: +this.frame.cpu.toFixed(2) }; }
}
