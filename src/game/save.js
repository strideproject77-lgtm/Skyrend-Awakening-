// Versioned player profile with multi-car instance garage (SKYREND Racing branch).
// Migrates cleanly from the main branch save; stores under its own key so
// testing never overwrites your main branch save.
import { CAR_SPECS } from '../game/cars.js';
import { defaultTuningSetup, normalizeSetup } from './tuning.js';
import { ensureGarage, syncProfileCars } from './economy.js';

const KEY = 'shinkai.racing.save.v1';
const LEGACY_KEYS = ['shinkai.racing.save.v0', 'shinkai.save.v3', 'shinkai.save.v2'];
export const START_CAR = 'hayate-kiri';

export const defaultSetup = id => normalizeSetup(id, defaultTuningSetup(id, CAR_SPECS[id]), CAR_SPECS[id]);

export const freshProfile = () => ({
  version: 4, credits: 2500000, xp: 0, selected: START_CAR, selectedUid: null,
  cars: { [START_CAR]: defaultSetup(START_CAR) }, garage: [],
  playerName: '', playerId: '', bestDrift: 0,
  records: {}, discovered: [], odometer: 0,
  settings: {
    quality: 'auto', volume: 0.65, units: 'kmh', weather: 'clear', timeOfDay: 'night', camera: 'chase',
    handling: 'sport', abs: true, tcs: true, esc: true, autoGears: true, motionBlur: true, nitroEnabled: true,
    input: { steeringSensitivity: 1.0, gamepadDeadzone: 0.12, invertSteer: false, steerAssist: 0.5 }
  }
});

function hydrate(raw) {
  const base = freshProfile();
  if (!raw || typeof raw !== 'object') return null;
  const p = { ...base, ...raw, version: 4 };
  p.settings = { ...base.settings, ...(raw.settings ?? {}), input: { ...base.settings.input, ...(raw.settings?.input ?? {}) } };
  const legacyCars = {};
  for (const [id, setup] of Object.entries(raw.cars ?? {})) {
    if (!CAR_SPECS[id]) continue;
    legacyCars[id] = { ...defaultSetup(id), ...(setup ?? {}) };
  }
  p.cars = Object.keys(legacyCars).length ? legacyCars : { [START_CAR]: defaultSetup(START_CAR) };
  p.garage = Array.isArray(raw.garage) ? raw.garage.map(g => ({
    ...g, setup: normalizeSetup(g.modelId, g.setup, CAR_SPECS[g.modelId])
  })).filter(g => CAR_SPECS[g.modelId]) : [];
  ensureGarage(p);
  syncProfileCars(p);
  return p;
}

export function loadProfile(storage) {
  try {
    const direct = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (direct) { const p = hydrate(direct); if (p) return p; }
    for (const k of LEGACY_KEYS) {
      const legacy = JSON.parse(storage?.getItem(k) ?? 'null');
      if (legacy) { const p = hydrate(legacy); if (p) return p; }
    }
  } catch { /* corrupt storage -> fresh */ }
  const fresh = freshProfile();
  ensureGarage(fresh);
  syncProfileCars(fresh);
  return fresh;
}

export function saveProfile(storage, profile) {
  try {
    syncProfileCars(profile);
    storage?.setItem(KEY, JSON.stringify(profile));
    return true;
  } catch { return false; }
}
