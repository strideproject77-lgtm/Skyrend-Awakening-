// Versioned player profile. Storage can be unavailable (private mode); the game
// then plays without persistence. Older saves are migrated, never discarded.
import { CAR_SPECS } from '../game/cars.js';

const KEY = 'shinkai.save.v3';
const LEGACY_KEYS = ['shinkai.save.v2'];
export const START_CAR = 'hayate-kiri';

export const defaultSetup = id => ({ colour: CAR_SPECS[id]?.colour ?? '#888888', finish: 'metallic', upgrades: { engine: 0, tyres: 0, weight: 0, brakes: 0 }, tune: {} });

export const freshProfile = () => ({
  version: 3, credits: 40000, xp: 0, selected: START_CAR,
  cars: { [START_CAR]: defaultSetup(START_CAR) },
  records: {}, discovered: [], odometer: 0,
  settings: { quality: 'auto', volume: 0.7, units: 'kmh', weather: 'clear', timeOfDay: 'cycle', camera: 'chase', handling: 'sport', abs: true, tcs: true, esc: true, autoGears: true, motionBlur: true,
    input: { steeringSensitivity: 1.0, gamepadDeadzone: 0.12, invertSteer: false, steerAssist: 0.5 } }
});

export function loadProfile(storage) {
  const base = freshProfile();
  try {
    let raw = storage?.getItem(KEY);
    if (!raw) for (const k of LEGACY_KEYS) { raw = storage?.getItem(k); if (raw) break; }
    const saved = JSON.parse(raw ?? 'null');
    if (!saved || typeof saved !== 'object') return base;
    const cars = {};
    for (const id of Object.keys(CAR_SPECS)) {
      const c = saved.cars?.[id];
      if (!c) continue;
      const d = defaultSetup(id);
      cars[id] = { ...d, ...c, upgrades: { ...d.upgrades, ...c.upgrades } };
      // Old saves stored colours as numbers.
      if (typeof cars[id].colour === 'number') cars[id].colour = '#' + cars[id].colour.toString(16).padStart(6, '0');
    }
    if (!Object.keys(cars).length) return base;
    const settings = { ...base.settings, ...saved.settings, input: { ...base.settings.input, ...(saved.settings?.input ?? {}) } };
    // Old camera settings were indices over a different list.
    if (typeof settings.camera === 'number') settings.camera = 'chase';
    return { ...base, ...saved, version: 3, cars, selected: cars[saved.selected] ? saved.selected : Object.keys(cars)[0], settings };
  } catch { return base; }
}

export function saveProfile(storage, profile) {
  try { storage?.setItem(KEY, JSON.stringify(profile)); return true; } catch { return false; }
}
