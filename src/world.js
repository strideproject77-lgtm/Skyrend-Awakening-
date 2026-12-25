import { SETTLEMENTS } from './atlas.js';

export const WORLD = Object.freeze({
  width: 16000, height: 12000, tile: 120,
  islands: [
    { id:'azure', name:'Azure Reach', x:1900, y:1750, rx:1700, ry:1280, color:'#397f82', level:1, biome:'coast', accent:'#8be0d0' },
    { id:'verdant', name:'Verdant Crown', x:6100, y:1500, rx:1850, ry:1370, color:'#397b58', level:8, biome:'forest', accent:'#b4e66d' },
    { id:'ashen', name:'Ashen Caldera', x:10900, y:1700, rx:1750, ry:1320, color:'#95604c', level:18, biome:'volcanic', accent:'#ff9b55' },
    { id:'frost', name:'Frostfall', x:2250, y:7600, rx:1700, ry:1320, color:'#7299aa', level:30, biome:'ice', accent:'#c9f4ff' },
    { id:'celestial', name:'Celestial Steppe', x:7350, y:7100, rx:2050, ry:1500, color:'#8874a8', level:45, biome:'mystic', accent:'#e2c3ff' },
    { id:'drowned', name:'Drowned Sanctum', x:12800, y:7700, rx:1750, ry:1400, color:'#397c83', level:60, biome:'ruins', accent:'#74e2d4' }
  ],
  landmarks: SETTLEMENTS.filter(s => s.kind === 'capital').map(s => ({
    x:s.x,y:s.y,name:s.name,kind:s.kind
  }))
});

export const REGIONS = {
  azure:     { foe:'Reef Bandit',   boss:'Captain Brine',  color:'#3f6fb5', title:'The Shattered Tide', weather:'Sea mist' },
  verdant:   { foe:'Thorn Ronin',   boss:'Elder Kagero',   color:'#3c8d40', title:'The Old-Growth Wilds', weather:'Falling petals' },
  ashen:     { foe:'Cinder Oni',    boss:'Magma Shogun',   color:'#c1440e', title:'The Ember Scar', weather:'Ashfall' },
  frost:     { foe:'Frost Wraith',  boss:'Yuki Empress',   color:'#5fa8d3', title:'The Silent Expanse', weather:'Snow flurries' },
  celestial: { foe:'Star Acolyte',  boss:'Astral Monk',    color:'#7b4fc9', title:'The Astral Frontier', weather:'Starlight' },
  drowned:   { foe:'Abyss Knight',  boss:'Drowned King',   color:'#1f6f78', title:'The Sunken Crown', weather:'Drifting spores' }
};

export function islandAt(x,y) {
  for (const island of WORLD.islands) {
    const dx=(x-island.x)/island.rx, dy=(y-island.y)/island.ry;
    if (dx*dx+dy*dy <= 1) return island;
  }
  return null;
}

export function clampWorld(x,y) {
  return {x:Math.max(24,Math.min(WORLD.width-24,x)),y:Math.max(24,Math.min(WORLD.height-24,y))};
}

export function distance(a,b) { return Math.hypot(a.x-b.x,a.y-b.y); }
export function islandProgress(profile, islandId) {
  const island = WORLD.islands.find(i => i.id === islandId);
  if (!island) return 0;
  const discovered = profile.seen.includes(islandId);
  const boss = profile.bosses.includes(islandId);
  const quest = profile.quest?.island === islandId ? profile.quest.done / profile.quest.need : 0;
  return Math.round((Number(discovered) * 25 + quest * 35 + Number(boss) * 40));
}
export function nearestSettlement(x,y) {
  let best=null, bestDistance=Infinity;
  for (const settlement of SETTLEMENTS) {
    const d=Math.hypot(settlement.x-x,settlement.y-y);
    if (d<bestDistance) { best=settlement; bestDistance=d; }
  }
  return best ? {...best,distance:bestDistance} : null;
}
