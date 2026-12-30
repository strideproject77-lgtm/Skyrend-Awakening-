import { clamp } from '../core/math.js';

// Fully synthesised sound: engine harmonics, tyres, wind, rain, surf and impacts.
export class Audio {
  constructor() { this.ctx = null; this.volume = 0.7; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = noise;
    const layer = (type, frequency, q) => {
      const source = ctx.createBufferSource(); source.buffer = noise; source.loop = true;
      const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency; filter.Q.value = q;
      const gain = ctx.createGain(); gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.master); source.start();
      return { filter, gain };
    };
    this.tyres = layer('bandpass', 950, 5);
    this.wind = layer('lowpass', 500, 0.5);
    this.road = layer('lowpass', 140, 1);
    this.rain = layer('highpass', 2600, 0.4);
    this.surf = layer('lowpass', 420, 0.6);
    this.turbo = layer('bandpass', 2800, 9);

    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.Q.value = 1.4;
    const shaper = ctx.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * 2.4));
    shaper.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    this.voices = [[0.5, 'sawtooth', 0.35], [1, 'sawtooth', 0.55], [2, 'square', 0.14], [3.01, 'triangle', 0.18], [0.251, 'square', 0.16]].map(([mult, type, level]) => {
      const osc = ctx.createOscillator(); osc.type = type;
      const gain = ctx.createGain(); gain.gain.value = level;
      osc.connect(gain).connect(shaper); osc.start();
      return { osc, mult, gain, level };
    });
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  update({ spec, rpm, throttle, speed, slide, surfaceRough, rain, coast, paused }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, to = (param, value, k = 0.04) => param.setTargetAtTime(value, t, k);
    const electric = spec.electric, cylinders = spec.sound.cylinders;
    const fire = electric ? 90 + rpm * 0.075 : (rpm / 60) * (cylinders / 2) * spec.sound.tone;
    const load = clamp(rpm / spec.redline, 0, 1);
    this.voices.forEach((v, i) => {
      to(v.osc.frequency, electric ? fire * [1, 2, 4.02, 6, 0.5][i] : Math.max(20, fire * v.mult), 0.025);
      v.osc.type = electric ? 'sine' : ['sawtooth', 'sawtooth', 'square', 'triangle', 'square'][i];
    });
    to(this.engineFilter.frequency, electric ? 5000 : 350 + load * 2600 + throttle * 1500);
    to(this.engineGain.gain, paused ? 0 : electric ? 0.015 + load * 0.05 + throttle * 0.04 : 0.07 + throttle * 0.11 + load * 0.05);
    to(this.tyres.gain.gain, paused ? 0 : clamp(slide * 0.16, 0, 0.22) * (surfaceRough ? 0.25 : 1));
    to(this.tyres.filter.frequency, surfaceRough ? 320 : 850 + slide * 160);
    to(this.wind.gain.gain, paused ? 0 : clamp((speed / 75) ** 2, 0, 1) * 0.35);
    to(this.wind.filter.frequency, 300 + speed * 14);
    to(this.road.gain.gain, paused ? 0 : clamp(speed / 40, 0, 1) * (surfaceRough ? 0.5 : 0.18));
    to(this.rain.gain.gain, paused ? 0 : rain * 0.09, 0.3);
    to(this.surf.gain.gain, paused ? 0 : coast * (0.07 + 0.05 * Math.sin(t * 0.7)), 0.3);
    to(this.turbo.gain.gain, paused || electric ? 0 : throttle * load * 0.012);
    to(this.turbo.filter.frequency, 1800 + load * 3200);
  }

  burst(type, frequency, level, duration) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const source = ctx.createBufferSource(); source.buffer = this.noise;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency;
    const gain = ctx.createGain(); gain.gain.setValueAtTime(level, t); gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t, Math.random()); source.stop(t + duration);
  }

  impact(strength) { this.burst('lowpass', 500 + strength * 90, clamp(strength * 0.09, 0.05, 0.8), 0.28); }
  shift() { this.burst('bandpass', 1500, 0.08, 0.09); }
  splash() { this.burst('lowpass', 1400, 0.6, 0.9); }
  beep(frequency = 660, duration = 0.14) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.frequency.value = frequency; gain.gain.setValueAtTime(0.18, t); gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(this.master); osc.start(t); osc.stop(t + duration);
  }
}
