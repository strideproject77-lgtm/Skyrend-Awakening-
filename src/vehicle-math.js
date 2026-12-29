export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const lerp = (a, b, t) => a + (b - a) * t;

export function rpmFromSpeed(speedKmh, gearRatio, finalDrive, wheelRadius, idle = 900) {
  const wheelRpm = Math.abs(speedKmh) / 3.6 / (2 * Math.PI * wheelRadius) * 60;
  return Math.max(idle, wheelRpm * gearRatio * finalDrive);
}

export function shiftGear(current, direction, gearCount = 7) {
  return clamp(current + Math.sign(direction), 1, gearCount);
}

export function torqueAtRpm(rpm, curve) {
  if (!Array.isArray(curve) || curve.length === 0) throw new TypeError('A torque curve is required');
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [r1, t1] = curve[i];
    const [r0, t0] = curve[i - 1];
    if (rpm <= r1) return lerp(t0, t1, (rpm - r0) / (r1 - r0));
  }
  return curve[curve.length - 1][1];
}

export function steeringForSpeed(input, speedKmh, maxAngle = 0.52, fadeSpeed = 220) {
  const speedFactor = 1 - clamp(speedKmh / fadeSpeed, 0, 0.72);
  return clamp(input, -1, 1) * maxAngle * speedFactor;
}

export function ackermannSteering(angle, wheelbase, trackWidth) {
  const magnitude = Math.abs(clamp(angle, -Math.PI / 2 + 0.001, Math.PI / 2 - 0.001));
  if (magnitude < 0.0001) return { left: 0, right: 0 };
  const radius = wheelbase / Math.tan(magnitude);
  const inner = Math.atan(wheelbase / Math.max(radius - trackWidth * 0.5, 0.1));
  const outer = Math.atan(wheelbase / (radius + trackWidth * 0.5));
  return angle < 0 ? { left: -inner, right: -outer } : { left: outer, right: inner };
}

export const ENGINE = Object.freeze({
  mass: 1540,
  wheelRadius: 0.355,
  finalDrive: 3.42,
  gearRatios: [2.92, 2.05, 1.58, 1.27, 1.03, 0.86, 0.72],
  maxRpm: 8700,
  torqueCurve: [[950,390],[1800,475],[2800,555],[4000,625],[5200,675],[6500,710],[7600,690],[8700,620]]
});

export function engineTorque(rpm, throttle, gear, clutch = 1) {
  const ratio = ENGINE.gearRatios[clamp(gear - 1, 0, ENGINE.gearRatios.length - 1)];
  return torqueAtRpm(rpm, ENGINE.torqueCurve) * clamp(throttle, 0, 1) * ratio * ENGINE.finalDrive * clamp(clutch, 0, 1);
}


// Signed speed along the vehicle's forward axis; lateral velocity is excluded.
export function longitudinalSpeed(velocity, forward) {
  return velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z;
}
