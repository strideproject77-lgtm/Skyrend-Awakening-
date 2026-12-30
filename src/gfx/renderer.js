import * as S from './shaders.js';
import { STRIDE } from './geometry.js';
import { identity, multiply, perspective, ortho, lookAt, frustumPlanes, sphereVisible } from '../core/math.js';

export const QUALITY = Object.freeze({
  low: { scale: 0.7, shadow: 0, bloom: false, viewDistance: 900, props: 260, grass: 0 },
  medium: { scale: 0.9, shadow: 1024, bloom: true, viewDistance: 1400, props: 420, grass: 70 },
  high: { scale: 1, shadow: 2048, bloom: true, viewDistance: 2200, props: 650, grass: 120 }
});

function invert(m) {
  const a = Array.from({ length: 4 }, (_, r) => [m[r], m[4 + r], m[8 + r], m[12 + r], +(r === 0), +(r === 1), +(r === 2), +(r === 3)]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c] || 1e-9;
    for (let k = 0; k < 8; k++) a[c][k] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r][c]; for (let k = 0; k < 8; k++) a[r][k] -= f * a[c][k]; }
  }
  const o = new Float32Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r][4 + c];
  return o;
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This game needs WebGL2, which this browser or device does not provide.');
    this.gl = gl;
    this.canvas = canvas;
    this.hdr = Boolean(gl.getExtension('EXT_color_buffer_float'));
    this.programs = {
      scene: this.program(S.SCENE_VS, S.SCENE_FS), shadow: this.program(S.SCENE_VS, S.SHADOW_FS),
      sky: this.program(S.SKY_VS, S.SKY_FS), water: this.program(S.WATER_VS, S.WATER_FS),
      line: this.program(S.LINE_VS, S.LINE_FS), bloom: this.program(S.FULL_VS, S.BLOOM_FS), composite: this.program(S.FULL_VS, S.COMPOSITE_FS)
    };
    this.emptyVao = gl.createVertexArray();
    this.lineVao = gl.createVertexArray();
    this.lineBuffer = gl.createBuffer();
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.quality = QUALITY.medium;
    this.shadowSize = 0;
    this.dynamicScale = 1;
    this.stats = { calls: 0, triangles: 0 };
    this.targets = null;
    this.dummyShadow = this.depthTexture(1);
  }

  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shader link failed: ${gl.getProgramInfoLog(p)}`);
    const cache = new Map();
    return { handle: p, u: name => { if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name)); return cache.get(name); } };
  }

  mesh({ vertices, indices }) {
    const gl = this.gl, vao = gl.createVertexArray(), vbo = gl.createBuffer(), ibo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 4, 9], [4, 2, 13]].forEach(([loc, size, off]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, off * 4);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, vbo, ibo, count: indices.length, instances: 0, instanceBuffer: null };
  }

  // instances: Float32Array of [x, y, z, yaw, sx, sy, sz, tint] per copy.
  setInstances(mesh, instances) {
    const gl = this.gl;
    gl.bindVertexArray(mesh.vao);
    if (!mesh.instanceBuffer) {
      mesh.instanceBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instanceBuffer);
      for (const [loc, off] of [[5, 0], [6, 16]]) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off);
        gl.vertexAttribDivisor(loc, 1);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, instances, gl.DYNAMIC_DRAW);
    mesh.instances = instances.length / 8;
    gl.bindVertexArray(null);
  }

  dispose(mesh) {
    const gl = this.gl;
    gl.deleteVertexArray(mesh.vao); gl.deleteBuffer(mesh.vbo); gl.deleteBuffer(mesh.ibo);
    if (mesh.instanceBuffer) gl.deleteBuffer(mesh.instanceBuffer);
  }

  depthTexture(size) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, size };
  }

  colourTarget(w, h, depth) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rb = null;
    if (depth) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    return { tex, fbo, rb, w, h };
  }

  resize(cssW, cssH, dpr) {
    const gl = this.gl;
    const k = Math.min(dpr, 2) * this.quality.scale * this.dynamicScale;
    const w = Math.max(2, Math.round(cssW * k)), h = Math.max(2, Math.round(cssH * k));
    if (this.targets && this.targets.main.w === w && this.targets.main.h === h) return;
    if (this.targets) for (const t of Object.values(this.targets)) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); if (t.rb) gl.deleteRenderbuffer(t.rb); }
    this.canvas.width = w; this.canvas.height = h;
    this.targets = { main: this.colourTarget(w, h, true), a: this.colourTarget(Math.max(1, w >> 2), Math.max(1, h >> 2)), b: this.colourTarget(Math.max(1, w >> 2), Math.max(1, h >> 2)) };
  }

  setQuality(name) {
    this.quality = QUALITY[name] ?? QUALITY.medium;
    const gl = this.gl;
    if (this.shadowSize !== this.quality.shadow) {
      if (this.shadow) { gl.deleteTexture(this.shadow.tex); gl.deleteFramebuffer(this.shadow.fbo); }
      this.shadow = this.quality.shadow ? this.depthTexture(this.quality.shadow) : null;
      this.shadowSize = this.quality.shadow;
    }
  }

  setSky(p, env) {
    const gl = this.gl;
    gl.uniform3fv(p.u('uSunDir'), env.sunDir); gl.uniform3fv(p.u('uSunColor'), env.sunColor);
    gl.uniform3fv(p.u('uZenith'), env.zenith); gl.uniform3fv(p.u('uHorizon'), env.horizon);
    gl.uniform1f(p.u('uCloud'), env.cloud); gl.uniform1f(p.u('uTime'), env.time); gl.uniform1f(p.u('uNight'), env.night);
  }

  draw(p, item) {
    const gl = this.gl, m = item.mesh;
    gl.uniformMatrix4fv(p.u('uModel'), false, item.model ?? this.identity);
    gl.bindVertexArray(m.vao);
    if (m.instanceBuffer) {
      if (!m.instances) return;
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0, m.instances);
    } else {
      gl.vertexAttrib4f(5, 0, 0, 0, 0); gl.vertexAttrib4f(6, 1, 1, 1, 0);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
    }
    this.stats.calls++;
    this.stats.triangles += (m.count / 3) * (m.instances || 1);
  }

  // view: {eye, target, fov, up}; items: {mesh, model, paint, bounds, glass, castShadow}
  render(view, env, items, water, effects) {
    const gl = this.gl, q = this.quality;
    this.identity ??= identity();
    this.stats = { calls: 0, triangles: 0 };
    const aspect = this.canvas.width / this.canvas.height;
    const projection = perspective(view.fov, aspect, 0.25, q.viewDistance * 1.6);
    const viewProj = multiply(projection, lookAt(view.eye, view.target, view.up));
    const planes = frustumPlanes(viewProj);
    const visible = items.filter(i => !i.bounds || sphereVisible(planes, ...i.bounds));
    let shadowMat = this.identity;

    if (this.shadow && env.shadowStrength > 0) {
      const c = view.focus, half = 75, texel = (half * 2) / this.shadow.size;
      const snap = [Math.round(c[0] / texel) * texel, c[1], Math.round(c[2] / texel) * texel];
      const eye = [snap[0] + env.sunDir[0] * 250, snap[1] + env.sunDir[1] * 250, snap[2] + env.sunDir[2] * 250];
      shadowMat = multiply(ortho(half, 1, 520), lookAt(eye, snap));
      const p = this.programs.shadow;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fbo);
      gl.viewport(0, 0, this.shadow.size, this.shadow.size);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.useProgram(p.handle);
      gl.uniformMatrix4fv(p.u('uViewProj'), false, shadowMat);
      gl.uniform1f(p.u('uTime'), env.time); gl.uniform1f(p.u('uWind'), env.wind);
      for (const i of items) {
        if (i.castShadow === false) continue;
        if (i.bounds && Math.hypot(i.bounds[0] - c[0], i.bounds[2] - c[2]) > half + i.bounds[3]) continue;
        this.draw(p, i);
      }
    }

    const { main, a, b } = this.targets;
    gl.bindFramebuffer(gl.FRAMEBUFFER, main.fbo);
    gl.viewport(0, 0, main.w, main.h);
    gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);

    const p = this.programs.scene;
    gl.useProgram(p.handle);
    this.setSky(p, env);
    gl.uniformMatrix4fv(p.u('uViewProj'), false, viewProj);
    gl.uniformMatrix4fv(p.u('uShadowMat'), false, shadowMat);
    gl.activeTexture(gl.TEXTURE0);
    const shadowOn = Boolean(this.shadow && env.shadowStrength > 0);
    gl.bindTexture(gl.TEXTURE_2D, shadowOn ? this.shadow.tex : this.dummyShadow.tex);
    gl.uniform1i(p.u('uShadow'), 0);
    gl.uniform1f(p.u('uShadowOn'), shadowOn ? 1 : 0);
    gl.uniform1f(p.u('uShadowTexel'), 1 / (this.shadow?.size || 1));
    gl.uniform3fv(p.u('uCamera'), view.eye);
    gl.uniform3fv(p.u('uAmbientSky'), env.ambientSky); gl.uniform3fv(p.u('uAmbientGround'), env.ambientGround);
    gl.uniform1f(p.u('uFog'), env.fog); gl.uniform1f(p.u('uWet'), env.wet); gl.uniform1f(p.u('uWind'), env.wind);
    gl.uniform1f(p.u('uHeadPower'), effects.headPower);
    if (effects.headPower > 0) { gl.uniform3fv(p.u('uHeadPos[0]'), effects.headPos.flat()); gl.uniform3fv(p.u('uHeadDir'), effects.headDir); }
    const paintFor = i => {
      const paint = i.paint;
      gl.uniform3fv(p.u('uPaint'), paint?.colour ?? [0.5, 0.5, 0.5]);
      gl.uniform4fv(p.u('uPaintParams'), paint?.params ?? [0.3, 0.3, 1, 0]);
      gl.uniform1f(p.u('uFlake'), paint?.flake ?? 0);
      gl.uniform1f(p.u('uBrake'), i.brake ?? 0);
      gl.uniform1f(p.u('uHeadOn'), i.headOn ?? 0);
    };
    gl.uniform1f(p.u('uAlpha'), 1);
    for (const i of visible) if (!i.glass) { paintFor(i); this.draw(p, i); }

    const sky = this.programs.sky;
    gl.useProgram(sky.handle);
    this.setSky(sky, env);
    gl.uniformMatrix4fv(sky.u('uInvViewProj'), false, invert(viewProj));
    gl.uniform3fv(sky.u('uCamera'), view.eye);
    gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LESS);

    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (water) {
      const w = this.programs.water;
      gl.useProgram(w.handle);
      this.setSky(w, env);
      gl.uniformMatrix4fv(w.u('uViewProj'), false, viewProj);
      gl.uniform3fv(w.u('uCamera'), view.eye); gl.uniform1f(w.u('uFog'), env.fog);
      gl.depthMask(true);
      gl.bindVertexArray(water.vao); gl.drawElements(gl.TRIANGLES, water.count, gl.UNSIGNED_INT, 0);
      this.stats.calls++;
    }
    gl.depthMask(false);
    gl.useProgram(p.handle);
    gl.uniform1f(p.u('uAlpha'), 0.55);
    for (const i of visible) if (i.glass) { paintFor(i); this.draw(p, i); }

    const l = this.programs.line;
    for (const batch of effects.lines ?? []) {
      if (!batch.count) continue;
      gl.useProgram(l.handle);
      gl.uniformMatrix4fv(l.u('uViewProj'), false, viewProj);
      gl.uniform4fv(l.u('uColor'), batch.colour);
      gl.bindVertexArray(this.lineVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * 4), gl.STREAM_DRAW);
      gl.drawArrays(batch.mode === 'lines' ? gl.LINES : batch.mode === 'points' ? gl.POINTS : gl.TRIANGLES, 0, batch.count);
      this.stats.calls++;
    }

    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.emptyVao);
    if (q.bloom) {
      const bl = this.programs.bloom;
      gl.useProgram(bl.handle);
      gl.uniform1i(bl.u('uTex'), 0);
      for (const [src, dst, step, threshold] of [[main, a, [2 / main.w, 0], this.hdr ? 1.6 : 0.92], [a, b, [0, 1.5 / a.h], 0]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo); gl.viewport(0, 0, dst.w, dst.h);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform2fv(bl.u('uStep'), step); gl.uniform1f(bl.u('uThreshold'), threshold);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    const c = this.programs.composite;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(c.handle);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, main.tex);
    gl.uniform1i(c.u('uTex'), 0); gl.uniform1i(c.u('uBloom'), 1);
    gl.uniform2f(c.u('uTexel'), 1 / main.w, 1 / main.h);
    gl.uniform1f(c.u('uExposure'), env.exposure);
    gl.uniform1f(c.u('uBlur'), effects.blur ?? 0);
    gl.uniform1f(c.u('uBloomOn'), q.bloom ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}
