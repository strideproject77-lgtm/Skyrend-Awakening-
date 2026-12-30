import { clamp, lerp, smoothstep, normalize } from '../core/math.js';

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const WEATHER = Object.freeze({
  clear: { label: 'Clear', cloud: 0.12, wet: 0, fog: 0.00042, rain: 0, wind: 0.8 },
  cloudy: { label: 'Overcast', cloud: 0.8, wet: 0, fog: 0.0007, rain: 0, wind: 1.3 },
  rain: { label: 'Rain', cloud: 0.95, wet: 1, fog: 0.0012, rain: 1, wind: 2.2 },
  fog: { label: 'Fog', cloud: 0.55, wet: 0.25, fog: 0.0045, rain: 0, wind: 0.3 }
});
export const TIMES = Object.freeze({ dawn: 6.4, noon: 12.5, sunset: 18.1, night: 23 });

export class Environment {
  constructor() {
    this.hour = 15.5;
    this.weather = { ...WEATHER.clear };
  }

  update(dt, settings) {
    if (settings.timeOfDay === 'cycle') this.hour = (this.hour + dt / 60) % 24; // one game hour per minute
    else this.hour = TIMES[settings.timeOfDay] ?? 15.5;
    const target = WEATHER[settings.weather] ?? WEATHER.clear;
    for (const k of ['cloud', 'wet', 'fog', 'rain', 'wind']) this.weather[k] = lerp(this.weather[k], target[k], Math.min(1, dt * 0.6));
  }

  uniforms(time) {
    const angle = ((this.hour - 6) / 12) * Math.PI;
    const altitude = Math.sin(angle);
    const day = smoothstep(-0.12, 0.22, altitude);
    const golden = (1 - smoothstep(0.05, 0.5, altitude)) * day;
    const night = 1 - day;
    const cloud = this.weather.cloud;
    // The moon takes over as the key light after dusk.
    const sunDir = altitude > -0.05 ? normalize([Math.cos(angle) * 0.82, Math.max(0.08, altitude), 0.42]) : normalize([-0.4, 0.75, -0.3]);
    let sunColor = mix3([3.5, 3.25, 2.9], [3.6, 1.7, 0.65], golden);
    sunColor = mix3(sunColor, [0.16, 0.2, 0.34], night).map(v => v * (1 - cloud * 0.68));
    let zenith = mix3([0.09, 0.24, 0.55], [0.08, 0.12, 0.3], golden);
    zenith = mix3(zenith, [0.003, 0.006, 0.018], night);
    let horizon = mix3([0.48, 0.64, 0.8], [1.0, 0.44, 0.2], golden);
    horizon = mix3(horizon, [0.014, 0.022, 0.046], night);
    const grey = [0.3, 0.33, 0.37].map(v => v * (0.08 + 0.92 * day));
    zenith = mix3(zenith, grey, cloud * 0.82);
    horizon = mix3(horizon, grey.map(v => v * 1.25), cloud * 0.75);
    return {
      time, sunDir, sunColor, zenith, horizon, cloud, night, day,
      ambientSky: mix3(zenith, horizon, 0.55).map(v => v * 1.15 + 0.035),
      ambientGround: [0.16, 0.14, 0.11].map(v => v * (0.12 + day)),
      fog: this.weather.fog, wet: this.weather.wet, rain: this.weather.rain, wind: this.weather.wind,
      shadowStrength: clamp(1 - cloud, 0, 1) > 0.15 ? 1 : 0,
      exposure: lerp(1.45, 1.0, day)
    };
  }
}
