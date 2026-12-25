// Character progression, Soul Cores and permanent equipment upgrades.
import { CORES, FIGHTERS } from './data.js';
import { emptyInventory, normalizeInventory } from './loot.js';

export const MAX_LEVEL = 100;
export const MAX_GEAR_LEVEL = 8;
export const GEAR = {
  weapon:{name:'Weapon',icon:'⚔️',base:180,growth:1.72,description:'Raises melee damage and combo finishers.'},
  armor:{name:'Armor',icon:'🛡️',base:160,growth:1.68,description:'Raises maximum health and reduces incoming damage.'},
  charm:{name:'Soul Charm',icon:'✦',base:220,growth:1.78,description:'Raises essence capacity and regeneration.'}
};
export const xpToNext = level => Math.round(40 + level * 22 + level * level * 1.6);

export function newProfile(fighter = 'blade') {
  return { fighter, level: 1, xp: 0, coins: 0, points: 0,
    stats: { strength: 0, vitality: 0, power: 0, spirit: 0 },
    gear:{weapon:0,armor:0,charm:0},
    core: 'ember', owned: ['ember'], quest: null, seen: ['azure'], bosses: [], discovered:[], completedRegions:[], inventory:emptyInventory(), playTime:0 };
}
export function normalizeProfile(profile) {
  const base=newProfile(profile.fighter);
  return {...base,...profile,stats:{...base.stats,...profile.stats},gear:{...base.gear,...profile.gear},
    owned:Array.isArray(profile.owned)?profile.owned:base.owned,
    seen:Array.isArray(profile.seen)?profile.seen:base.seen,
    bosses:Array.isArray(profile.bosses)?profile.bosses:base.bosses,
    discovered:Array.isArray(profile.discovered)?profile.discovered:[],completedRegions:Array.isArray(profile.completedRegions)?profile.completedRegions:[],inventory:normalizeInventory(profile.inventory)};
}
export function gainXp(profile, amount) {
  let levels = 0;
  profile.xp += amount;
  while (profile.level < MAX_LEVEL && profile.xp >= xpToNext(profile.level)) {
    profile.xp -= xpToNext(profile.level);
    profile.level++; profile.points += 3; levels++;
  }
  if (profile.level >= MAX_LEVEL) profile.xp = 0;
  return levels;
}
export function derived(profile) {
  const f=FIGHTERS[profile.fighter],s=profile.stats||{},g=profile.gear||{},L=profile.level-1;
  const armor=Math.max(0,Math.min(MAX_GEAR_LEVEL,g.armor||0));
  const weapon=Math.max(0,Math.min(MAX_GEAR_LEVEL,g.weapon||0));
  const charm=Math.max(0,Math.min(MAX_GEAR_LEVEL,g.charm||0));
  return {
    maxHp:Math.round((f.hp+L*9+(s.vitality||0)*12)*(1+armor*.075)),
    maxEssence:100+L*2+(s.spirit||0)*8+charm*12,
    regen:9+(s.spirit||0)*.5+charm*.8,
    melee:f.melee*(1+L*.045+(s.strength||0)*.06+weapon*.085),
    skillScale:1+L*.035+(s.power||0)*.06+charm*.025,
    speed:f.speed,
    damageReduction:Math.min(.32,armor*.035)
  };
}
export function gearCost(profile,slot) {
  const data=GEAR[slot],level=profile.gear?.[slot]||0;
  return data&&level<MAX_GEAR_LEVEL?Math.round(data.base*Math.pow(data.growth,level)):Infinity;
}
export function upgradeGear(profile,slot) {
  if(!GEAR[slot])return 'unknown';
  profile.gear=profile.gear||{weapon:0,armor:0,charm:0};
  const level=profile.gear[slot]||0;
  if(level>=MAX_GEAR_LEVEL)return 'max';
  const cost=gearCost(profile,slot);
  if(profile.coins<cost)return 'coins';
  profile.coins-=cost;profile.gear[slot]=level+1;
  return 'upgraded';
}
export function spendPoint(profile, stat) {
  if (profile.points < 1 || !(stat in profile.stats)) return false;
  profile.points--; profile.stats[stat]++;
  return true;
}
export function buyCore(profile, id) {
  const core = CORES[id];
  if (!core) return 'unknown';
  if (profile.owned.includes(id)) { profile.core = id; return 'equipped'; }
  if (profile.level < core.level) return 'level';
  if (profile.coins < core.price) return 'coins';
  profile.coins -= core.price; profile.owned.push(id); profile.core = id;
  return 'bought';
}
export const equipmentScore=profile=>Object.values(profile.gear||{}).reduce((a,b)=>a+b,0);
