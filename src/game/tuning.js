// Deep vehicle customization + gearbox / drivetrain tuning, mapped onto physics spec.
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
  const first = baseGears[0] * 1.04, last = baseGears[baseGears.length - 1];
  const out = [];
  for (let i = 0; i < n; i++) out.push(round(first * Math.pow(last / first, i / (n - 1)), 3));
  return out;
}

export const baseGearsFor = baseSpec => (baseSpec?.gears ?? baseSpec?.gears ?? baseSpec?.gears ?? (baseSpec?.gears ?? baseSpec?.gears ?? (base?.gears ?? base?.gears))) ;
