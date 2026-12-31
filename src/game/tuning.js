// Deep vehicle customization + gearbox / drivetrain tuning, mapped onto the
// physics spec so every slider changes real simulation behaviour. Pure module:
// also imported by Node unit tests and the garage UI.
export const TYRE_COMPOUNDS = Object.freeze({
  street: { label: 'Street', grip: 0.95 },
  sport: { label: 'Sport', grip: 1.0 },
  cup: { label: 'Track Cup 2', grip: 1.07 },
  slick: { label: 'Slick Racing', grip: 1.14 },
  drift: { label: 'Drift Compound', grip: 0.91 }
});

export const FINISHES = ['metallic', 'solid', 'matte', 'pearl', 'chrome'];
export const BODY_KITS = ['stock', 'street', 'gt', 'widebody'];
export const SPOILERS = ['stock', 'lip', 'gt', 'timeattack'];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, d = 3) => Number(v.toFixed(d));

export function gearSet(count, baseGears = [3.2, 2.2, 1.65, 1.3, 1.07, 0.89, 0.76]) {
  const n = clamp(Math.round(count), 5, 8);
  const first = baseGears[0] * 1.04;
  const last = baseGears[baseGears.length - 1];
  const out = [];
  for (let i = 0; i < n; i++) out.push(round(first * Math.pow(last / first, i / (n - 1)), 3));
  return out;
}

export const baseGearsFor = baseSpec => (baseSpec?.gears ?? [3.2, 2.2, 1.65, 1.3, 1.07]).slice();

export function defaultTuningSetup(id, baseSpec = {}) {
  return {
    colour: baseSpec.colour ?? '#9fb4c9',
    finish: 'metallic',
    accentColour: '#ff6a00',
    caliperColour: '#ff3b30',
    neon: true,
    neonColour: '#00f5ff',
    tint: 0.58,
    headlight: 0,
    headlightColour: '#dff3ff',
    rimColour: '#cfd6de',
    rimSize: 0,
    stance: 0,
    camber: -0.4,
    bodyKit: 'stock',
    spoiler: 'stock',
    upgrades: { engine: 0, turbo: 0, ecu: 0, exhaust: 0, tyres: 0, weight: 0, brakes: 0 },
    drivetrain: baseSpec.drive ?? 'rwd',
    tyreCompound: 'sport',
    tune: {
      gears: baseGearsFor(baseSpec),
      finalDrive: baseSpec.finalDrive ?? 3.6,
      shiftTime: baseSpec.shiftTime ?? 0.18,
      redline: baseSpec.redline ?? 8000,
      clutchLockRpm: baseSpec.clutchLockRpm ?? 2300,
      brakeBias: 0.62,
      lsd: baseSpec.lsd ?? 0.4,
      downforce: baseSpec.downforce ?? 0.6,
      springHz: baseSpec.springHz ?? 2.0,
      nitroPower: 1.0
    }
  };
}

export function normalizeSetup(id, partial, baseSpec = {}) {
  const d = defaultTuningSetup(id, baseSpec);
  if (!partial || typeof partial !== 'object') return d;
  const out = { ...d, ...partial };
  out.upgrades = { ...d.upgrades, ...(partial.upgrades ?? {}) };
  out.tune = { ...d.tune, ...(partial.tune ?? {}) };
  const bg = baseGearsFor(baseSpec);
  const rawGears = Array.isArray(out.tune.gears) && out.tune.gearsLen ? out.tune.gears : (Array.isArray(out.tune.gears) && out.tune.gears.length >= 5 ? out.tune.gears : bg);
  out.tune.gears = rawGears.slice(0, 8).map((g, i) => clamp(Number(g) || bg[Math.min(i, 4)] || 1, 0.4, 6));
  while (out.tune.gears.length < 5) out.tune.gears.push(out.tune.gears[out.tune.gears.length - 1] * 0.86);
  out.tune.finalDrive = clamp(Number(out.tune.finalDrive) || 3.6, 2.0, 6.5);
  out.tune.shiftTime = clamp(Number(out.tune.shiftTime) || 0.18, 0.04, 0.6);
  out.tune.redline = clamp(Number(out.tune.redline) || 8000, 4500, 12000);
  out.tune.clutchLockRpm = clamp(Number(out.tune.clutchLockRpm) || 2300, 1200, 6000);
  out.tune.brakeBias = clamp(Number(out.tune.brakeBias) || 0.62, 0.4, 0.8);
  out.tune.lsd = clamp(Number(out.tune.lsd) || 0.4, 0.1, 1.0);
  out.tune.downforce = clamp(Number.isFinite(Number(out.tune.downforce)) ? Number(out.tune.downforce) : 0.6, 0, 6);
  out.tune.springHz = clamp(Number(out.tune.springHz) || 2.0, 1.2, 4.2);
  out.tune.nitroPower = clamp(Number(out.tune.nitroPower) || 1, 0.6, 1.8);
  out.stance = clamp(Number(out.stance) || 0, -0.045, 0.035);
  out.tint = clamp(Number(out.tint) || 0.5, 0.15, 0.96);
  out.rimSize = clamp(Number(out.rimSize) || 0, -8, 10);
  if (!TYRE_COMPOUNDS[out.tyreCompound]) out.tyreCompound = 'sport';
  if (!FINISHES.includes(out.finish)) out.finish = 'metallic';
  if (!BODY_KITS.includes(out.bodyKit)) out.bodyKit = 'stock';
  if (!SPOILERS.includes(out.spoiler)) out.spoiler = 'stock';
  return out;
}

export function applySetupToSpec(baseSpec, rawSetup) {
  const setup = normalizeSetup(baseSpec.id, rawSetup, baseSpec);
  const u = setup.upgrades, t = setup.tune;
  const compound = TYRE_COMPOUNDS[setup.tyreCompound] ?? TYRE_COMPOUNDS.sport;
  const powerMul = 1 + 0.09 * (u.engine ?? 0) + 0.14 * (u.turbo ?? 0) + 0.05 * (u.ecu ?? 0) + 0.04 * (u.exhaust ?? 0);
  const power = baseSpec.power * powerMul;
  const torque = baseSpec.torque * powerMul * (1 + 0.035 * (u.turbo ?? 0));
  const mass = Math.max(720, baseSpec.mass * (1 - 0.035 * (u.weight ?? 0)));
  const grip = baseSpec.grip * (1 + 0.04 * (u.tyres ?? 0)) * compound.grip;
  return {
    ...baseSpec,
    colour: setup.colour,
    finish: setup.finish,
    bodyKit: setup.bodyKit,
    spoiler: setup.spoiler,
    power: round(power, 1),
    torque: round(torque, 1),
    mass: Math.round(mass),
    grip: round(grip, 3),
    drive: setup.drivetrain,
    brake: (baseSpec.brake ?? 1) * (1 + 0.07 * (u.brakes ?? 0)),
    brakeBias: t.brakeBias,
    lsd: t.lsd,
    springHz: t.springHz,
    suspensionTravel: clamp((baseSpec.suspensionTravel ?? 0.13) + setup.stance, 0.075, 0.2),
    cgHeight: Math.max(0.28, (baseSpec.cgHeight ?? 0.45) + setup.stance * 0.6),
    shiftTime: t.shiftTime,
    redline: Math.round(t.redline),
    clutchLockRpm: Math.round(t.clutchLockRpm),
    gears: t.gears.slice(),
    finalDrive: t.finalDrive,
    cda: baseSpec.cda * (setup.spoiler === 'timeattack' ? 1.1 : setup.spoiler === 'gt' ? 1.05 : 1),
    reverseRatio: baseSpec.reverseRatio ?? 3.2,
    downforce: t.downforce + (setup === null ? 0 : setup.spoiler === 'gt' ? 0.45 : setup.spoiler === 'timeattack' ? 0.9 : setup.spoiler === 'lip' ? 0.12 : 0),
    maxSteer: baseSpec.maxSteer ?? 0.55
  };
}

export function performanceIndex(spec) {
  const pwr = spec.power / (spec.mass / 1000);
  const accel = Math.pow(Math.max(60, pwr), 1.08);
  const gripTerm = Math.pow(spec.grip, 2.4) * 95;
  const pi = Math.round(clamp(accel * 0.86 + gripTerm + (spec.downforce ?? 0) * 3.5 + (spec.brake ?? 1) * 14, 80, 995));
  const cls = pi < 400 ? 'D' : pi < 500 ? 'C' : pi < 600 ? 'B' : pi < 700 ? 'A' : pi < 800 ? 'S1' : pi < 900 ? 'S2' : 'X';
  return { pi, cls };
}

function curveTorque(spec, rpm) {
  if (spec.electric) return spec.torque * Math.min(1, (spec.electricBaseRpm ?? 5000) / Math.max(rpm, 1));
  const r = clamp(rpm, 0, spec.redline * 1.02) / spec.redline;
  const shape = r < 0.65 ? 0.55 + 0.45 * Math.sin((r / 0.65) * Math.PI / 2) : 1 - 0.22 * Math.pow((r - 0.65) / 0.38, 2);
  return Math.max(0, Math.min(spec.torque * shape, spec.power * 1000 / Math.max(rpm * Math.PI / 30, 1)));
}

export function performanceEstimates(baseSpec, rawSetup) {
  const spec = applySetupToSpec(baseSpec, rawSetup);
  const { pi, cls } = performanceIndex(spec);
  const dt = 0.01, rho = 1.225, g = 9.81;
  let v = 0, t = 0, t100 = null, t200 = null;
  for (let step = 0; step < 6000; step++) {
    let gearIdx = 0;
    for (let i = 0; i < spec.gears.length; i++) {
      const engineRpm = (v / spec.wheelRF) * spec.gears[i] * spec.finalDrive * 30 / Math.PI;
      if (engineRpm <= spec.redline * 0.96) { gearIdx = i; break; }
      gearIdx = i;
    }
    const ratio = spec.gears[gearIdx] * spec.finalDrive;
    const rpm = clamp((v / spec.wheelRF) * ratio * 30 / Math.PI, spec.idle ?? 1000, spec.redline);
    const tq = curveTorque(spec, rpm);
    const wheelTorque = tq * ratio * 0.9;
    const tractionLimit = spec.grip * (spec.drive === 'rwd' ? 0.54 : spec.drive === 'fwd' ? 0.46 : 1) * spec.mass * g;
    const tractive = Math.min(wheelTorque / spec.wheelRF, tractionLimit * (1 - Math.min(0.5, v / 150)));
    const drag = 0.5 * rho * spec.cda * v * v + spec.mass * g * 0.013;
    const a = Math.max(0, (tractive - drag) / spec.mass) * 0.97;
    v += a * dt; t += dt;
    if (t100 === null && v * 3.6 >= 100) t100 = round(t, 2);
    if (t200 === null && v * 3.6 >= 200) t200 = round(t, 2);
    if (v * 3.6 > 460 || (a < 0.02 && t > 15)) break;
  }
  let topV = 0;
  for (const gRatio of spec.gears.slice(-2)) {
    for (let rpm = spec.redline * 0.75; rpm <= spec.redline; rpm += 40) {
      const vv = rpm * Math.PI / 30 / (gRatio * spec.finalDrive) * spec.wheelRF;
      const driveForce = curveTorque(spec, rpm) * gRatio * spec.finalDrive * 0.9 / spec.wheelRF;
      const drag = 0.5 * rho * spec.cda * vv * vv + spec.mass * g * 0.014;
      if (driveForce >= drag && vv > topV) topV = vv;
    }
  }
  const totalUpgradeLevels = Object.values(rawSetup?.upgrades ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return {
    pi, cls,
    powerHp: Math.round(spec.power * 1.341),
    powerKw: Math.round(spec.power),
    torqueNm: Math.round(spec.torque),
    massKg: Math.round(spec.mass),
    accel100: t100 ?? 9.99,
    accel200: t200 ?? 30,
    topSpeedKmh: Math.round(topV * 3.6),
    gearsCount: spec.gears.length,
    driveLabel: spec.drive ?? spec.drive,
    upgradeMul: 1 + totalUpgradeLevels * 0.028
  };
}

export const TUNE_PRESETS = {
  topSpeed: { label: 'Top Speed', apply: (s, base) => { s.tune.finalDrive = Math.max(2.4, base.finalDrive * 0.84); s.tune.gears = gearSet(s.tune.gears.length, base.gears).map((g, i, a) => round(g * (0.84 + 0.16 * (i / (a.length - 1))))); s.tune.downforce = Math.max(0, s.tune.downforce * 0.7); s.spoiler = 'lip'; } },
  drag: { label: 'Drag / Launch', apply: (s, base) => { s.tune.finalDrive = Math.min(5.8, base.finalDrive * 1.24); s.tune.gears = gearSet(s.tune.gears.length, base.gears).map(g => round(g * 1.12)); s.tune.shiftTime = 0.07; s.tune.clutchLockRpm = 4200; s.tune.brakeBias = 0.6; } },
  itest: null
};
// Fix: full presets object below
TUNE_PRESETS.itest = null;
