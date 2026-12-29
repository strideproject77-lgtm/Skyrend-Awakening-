export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const lerp = (a, b, t) => a + (b - a) * t;

export function rpmFromSpeed(speedKmh, gearRatio, finalDrive, wheelRadius, idle = 900) {
  const wheelRpm = Math.abs(speedKmh) / 3.6 / (2 * Math.PI * wheelRadius) * 60;
  return Math.max(idle, wheelRpm * gearRatio * finalDrive);
}

export function shiftGear(current, direction, gearCount = 6) {
  return clamp(current + Math.sign(direction), 1, gearCount);
}

export function torqueAtRpm(rpm, curve) {
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [r1, t1] = curve[i];
    const [r0, t0] = curve[i - 1];
    if (rpm <= r1) return lerp(t0, t1, (rpm - r0) / (r1 - r0));
  }
  return curve[curve.length - 1][1];
}

export function steeringForSpeed(input, speedKmh) {
  const speedFactor = 1 - clamp(speedKmh / 220, 0, 0.72);
  return clamp(input, -1, 1) * 0.52 * speedFactor;
}

export const ENGINE = Object.freeze({
  mass: 1320,
  wheelRadius: 0.355,
  finalDrive: 3.9,
  gearRatios: [3.1, 2.13, 1.48, 1.15, 0.92, 0.76],
  reverseRatio: 2.9,
  maxRpm: 7200,
  torqueCurve: [[900, 145], [1800, 205], [3000, 255], [4400, 282], [5600, 275], [6800, 245], [7200, 210]]
});

export function engineTorque(rpm, throttle, gear, clutch = 1) {
  const ratio = ENGINE.gearRatios[clamp(gear - 1, 0, ENGINE.gearRatios.length - 1)];
  return torqueAtRpm(rpm, ENGINE.torqueCurve) * clamp(throttle, 0, 1) * ratio * ENGINE.finalDrive * clutch;
}