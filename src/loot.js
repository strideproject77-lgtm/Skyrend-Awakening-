// Regional material drops and persistent inventory stacks.
export const MATERIALS = {
  tideglass:{name:'Tideglass',region:'Azure Reach',icon:'◇',color:'#74dce8',description:'Polished fragments charged by the ocean current.'},
  wildseed:{name:'Wildseed',region:'Verdant Crown',icon:'❋',color:'#9ddd78',description:'Living seeds used by forest artisans.'},
  emberstone:{name:'Emberstone',region:'Ashen Caldera',icon:'◆',color:'#ff9366',description:'Heatproof ore from the volcanic fields.'},
  frostshard:{name:'Frostshard',region:'Frostfall',icon:'❄',color:'#c8f1ff',description:'Crystalline ice that never melts.'},
  stardust:{name:'Stardust',region:'Celestial Steppe',icon:'✦',color:'#d6b8ff',description:'Luminous particles from astral stone.'},
  abyssalglass:{name:'Abyssal Glass',region:'Drowned Sanctum',icon:'⬡',color:'#6de1d0',description:'Dark glass recovered from the sunken ruins.'},
  corefragment:{name:'Core Fragment',region:'World Bosses',icon:'✧',color:'#ffe19a',description:'A rare remnant of a powerful guardian.'}
};
const REGION_MATERIAL={
  azure:'tideglass',verdant:'wildseed',ashen:'emberstone',
  frost:'frostshard',celestial:'stardust',drowned:'abyssalglass'
};
export function emptyInventory(){return {materials:{},relics:0};}
export function normalizeInventory(value){
  const base=emptyInventory();
  return {...base,...value,materials:{...base.materials,...value?.materials}};
}
export function materialForRegion(islandId){return REGION_MATERIAL[islandId]||'tideglass';}
export function createLootDrops(enemy,random=Math.random){
  const drops=[];
  const chance=enemy.boss?1:enemy.elite ? 0.92 : 0.28;
  if(random()>chance)return drops;
  const material=materialForRegion(enemy.island);
  const quantity=enemy.boss?4:enemy.elite?2:1;
  drops.push({material,quantity,color:MATERIALS[material].color,rare:!!enemy.boss});
  if(enemy.boss)drops.push({material:'corefragment',quantity:1,color:MATERIALS.corefragment.color,rare:true});
  return drops;
}
export function addMaterial(profile,material,quantity=1){
  if(!MATERIALS[material]||!Number.isFinite(quantity)||quantity<1)return false;
  profile.inventory=normalizeInventory(profile.inventory);
  profile.inventory.materials[material]=(profile.inventory.materials[material]||0)+Math.floor(quantity);
  return true;
}
export function inventoryCount(profile){
  const inventory=normalizeInventory(profile.inventory);
  return Object.values(inventory.materials).reduce((sum,count)=>sum+count,0);
}
export function materialStacks(profile){
  const inventory=normalizeInventory(profile.inventory);
  return Object.entries(MATERIALS).map(([id,data])=>({id,...data,count:inventory.materials[id]||0}));
}
