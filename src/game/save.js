import { VEHICLES, UPGRADES, MAX_LEVEL, defaultSetup, getVehicle } from '../vehicle/specs.js';

const KEY = 'shinkai.save.v2';
const START_CAR = 'hayate-kiri';

export const freshProfile = () => ({
  credits: 40000, xp: 0, selected: START_CAR,
  cars: { [START_CAR]: defaultSetup(getVehicle(START_CAR)) },
  records: {}, discovered: [], odometer: 0,
  settings: { quality: 'auto', volume: 0.7, units: 'kmh', weather: 'clear', timeOfDay: 'cycle', camera: 0, abs: true, tcs: true, stability: true, autoGears: true }
});

// Storage can be unavailable (private mode); the game then plays without persistence.
export function loadProfile(storage) {
  const base = freshProfile();
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (!saved || typeof saved !== 'object') return base;
    const cars = {};
    for (const v of VEHICLES) {
      const c = saved.cars?.[v.id];
      if (!c) continue;
      const d = defaultSetup(v);
      cars[v.id] = { ...d, ...c, upgrades: { ...d.upgrades, ...c.upgrades }, tune: { ...d.tune, ...c.tune } };
    }
    if (!Object.keys(cars).length) return base;
    return {
      ...base, ...saved, cars,
      selected: cars[saved.selected] ? saved.selected : Object.keys(cars)[0],
      settings: { ...base.settings, ...saved.settings }
    };
  } catch {
    return base;
  }
}

export function saveProfile(storage, profile) {
  try { storage?.setItem(KEY, JSON.stringify(profile)); return true; } catch { return false; }
}

export function buyCar(profile, id) {
  const v = getVehicle(id);
  if (profile.cars[id] || profile.credits < v.price) return false;
  profile.credits -= v.price;
  profile.cars[id] = defaultSetup(v);
  profile.selected = id;
  return true;
}

export const upgradeCost = (id, part, level) => Math.round(getVehicle(id).price * UPGRADES[part].cost * (level + 1));

export function resaleValue(profile, id) {
  const setup = profile.cars[id];
  if (!setup) return 0;
  let invested = getVehicle(id).price;
  for (const [part, level] of Object.entries(setup.upgrades)) for (let l = 0; l < level; l++) invested += upgradeCost(id, part, l);
  return Math.round(invested * 0.65);
}

export function sellCar(profile, id) {
  if (!profile.cars[id] || Object.keys(profile.cars).length < 2) return false;
  profile.credits += resaleValue(profile, id);
  delete profile.cars[id];
  if (profile.selected === id) profile.selected = Object.keys(profile.cars)[0];
  return true;
}

export function buyUpgrade(profile, id, part) {
  const setup = profile.cars[id];
  if (!setup || !UPGRADES[part] || setup.upgrades[part] >= MAX_LEVEL) return false;
  const cost = upgradeCost(id, part, setup.upgrades[part]);
  if (profile.credits < cost) return false;
  profile.credits -= cost;
  setup.upgrades[part]++;
  return true;
}

export const level = xp => Math.floor(Math.sqrt(xp / 500)) + 1;
