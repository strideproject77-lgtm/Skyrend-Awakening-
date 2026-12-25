// World atlas: every island has several distinct settlements and points of interest.
export const SETTLEMENTS = [
  { id:'firstlight', island:'azure', name:'Firstlight Village', kind:'capital', x:1900, y:1750, radius:250, style:'coast', services:['quest','dealer','blacksmith','guide'], description:'The safe harbor where the awakening begins.' },
  { id:'saltwind', island:'azure', name:'Saltwind Fishing Hamlet', kind:'village', x:900, y:1050, radius:170, style:'coast', services:['lore','merchant','guard'], description:'A quiet fishing village built above the tide pools.' },
  { id:'watchers-rest', island:'azure', name:'Watcher’s Rest', kind:'outpost', x:2850, y:1100, radius:145, style:'coast', services:['quest','scout','guard'], description:'A cliffside lookout tracking the reef bandits.' },
  { id:'reef-grotto', island:'azure', name:'Reef Grotto', kind:'dungeon', x:1050, y:2550, radius:110, style:'ruins', services:['lore','guard'], description:'A flooded cavern hiding the old sea shrine.' },

  { id:'greenhollow', island:'verdant', name:'Greenhollow', kind:'capital', x:6100, y:1450, radius:260, style:'forest', services:['quest','dealer','blacksmith','guide'], description:'A canopy town woven between ancient trees.' },
  { id:'mossmarket', island:'verdant', name:'Mossmarket', kind:'village', x:5050, y:700, radius:175, style:'forest', services:['merchant','lore','guard'], description:'A forest market for rare herbs and crafted charms.' },
  { id:'thornwatch', island:'verdant', name:'Thornwatch Fort', kind:'outpost', x:7350, y:2300, radius:150, style:'forest', services:['quest','scout','guard'], description:'A frontier fort holding back the Thorn Ronin.' },
  { id:'rootbound', island:'verdant', name:'Rootbound Sanctum', kind:'shrine', x:4900, y:2550, radius:120, style:'mystic', services:['lore','guide'], description:'A shrine where the forest remembers every oath.' },

  { id:'cinderfall', island:'ashen', name:'Cinderfall Port', kind:'capital', x:10900, y:1650, radius:260, style:'volcanic', services:['quest','dealer','blacksmith','guide'], description:'A fortified port beneath the smoking caldera.' },
  { id:'slagcross', island:'ashen', name:'Slagcross Camp', kind:'village', x:9650, y:850, radius:165, style:'volcanic', services:['merchant','guard','lore'], description:'A miners’ camp surrounded by black glass fields.' },
  { id:'emberwatch', island:'ashen', name:'Emberwatch Battery', kind:'outpost', x:12100, y:2600, radius:150, style:'volcanic', services:['quest','scout','guard'], description:'A defensive battery facing the Magma Shogun.' },
  { id:'caldera-core', island:'ashen', name:'Caldera Core', kind:'dungeon', x:9700, y:2600, radius:120, style:'ruins', services:['lore','guard'], description:'The sealed heart of the volcanic island.' },

  { id:'frosthaven', island:'frost', name:'Frosthaven', kind:'capital', x:2250, y:7600, radius:250, style:'ice', services:['quest','dealer','blacksmith','guide'], description:'A warm settlement protected by ancient ice walls.' },
  { id:'bluepine', island:'frost', name:'Bluepine Lodge', kind:'village', x:1050, y:6800, radius:165, style:'forest', services:['merchant','lore','guard'], description:'A hunter lodge beneath snow-heavy pines.' },
  { id:'northwatch', island:'frost', name:'Northwatch Bastion', kind:'outpost', x:3400, y:8500, radius:155, style:'ice', services:['quest','scout','guard'], description:'The last shield before the Yuki Empress’s domain.' },
  { id:'mirror-lake', island:'frost', name:'Mirror Lake Shrine', kind:'shrine', x:900, y:8750, radius:115, style:'mystic', services:['lore','guide'], description:'A frozen lake reflecting memories from another age.' },

  { id:'skyreach', island:'celestial', name:'Skyreach City', kind:'capital', x:7350, y:7100, radius:285, style:'mystic', services:['quest','dealer','blacksmith','guide'], description:'A highland city suspended between luminous stone arches.' },
  { id:'starglade', island:'celestial', name:'Starglade Village', kind:'village', x:5850, y:6250, radius:180, style:'mystic', services:['merchant','lore','guard'], description:'A village of astronomers and wandering storytellers.' },
  { id:'sunspire', island:'celestial', name:'Sunspire Watch', kind:'outpost', x:8750, y:8150, radius:155, style:'mystic', services:['quest','scout','guard'], description:'A watchtower overlooking the astral paths.' },
  { id:'echo-steps', island:'celestial', name:'Echoing Steps', kind:'shrine', x:5650, y:8500, radius:125, style:'ruins', services:['lore','guide'], description:'Ancient steps that hum when a Soul Core awakens.' },

  { id:'drowned-harbor', island:'drowned', name:'Drowned Harbor', kind:'capital', x:12800, y:7700, radius:270, style:'ruins', services:['quest','dealer','blacksmith','guide'], description:'A reclaimed harbor at the edge of the sunken kingdom.' },
  { id:'kelpward', island:'drowned', name:'Kelpward Refuge', kind:'village', x:11500, y:6650, radius:170, style:'coast', services:['merchant','lore','guard'], description:'A refuge built on the ribs of a forgotten sea beast.' },
  { id:'abysswatch', island:'drowned', name:'Abysswatch Tower', kind:'outpost', x:14300, y:8650, radius:160, style:'ruins', services:['quest','scout','guard'], description:'A lonely tower watching the Drowned King’s gate.' },
  { id:'sunken-archive', island:'drowned', name:'Sunken Archive', kind:'dungeon', x:11500, y:8950, radius:125, style:'ruins', services:['lore','guard'], description:'A drowned library sealed behind ancient mechanisms.' }
];

// Expand settlement spacing and footprints together with the enlarged world map.
for (const settlement of SETTLEMENTS) {
  settlement.x *= 1.5;
  settlement.y *= 1.5;
  settlement.radius *= 1.25;
}

export const ROLE_DATA = {
  quest: { title:'Quest Keeper', prefix:['Elder','Warden','Keeper','Envoy'] },
  dealer: { title:'Soul Core Dealer', prefix:['Core','Soul','Aether'] },
  blacksmith: { title:'Blacksmith', prefix:['Forge','Iron','Master'] },
  guide: { title:'Wayfinder', prefix:['Path','Sky','Trail'] },
  scout: { title:'Scout', prefix:['Ranger','Lookout','Tracker'] },
  merchant: { title:'Merchant', prefix:['Trader','Peddler','Collector'] },
  lore: { title:'Lorekeeper', prefix:['Scribe','Chronicler','Seer'] },
  guard: { title:'Guard', prefix:['Sentinel','Captain','Vanguard'] }
};

const PEOPLE = {
  azure:['Mira','Toma','Ren','Sora','Nami','Jiro'],
  verdant:['Aki','Haru','Mei','Kenta','Yori','Suzu'],
  ashen:['Daichi','Kira','Ryo','Emi','Taro','Akane'],
  frost:['Yuki','Noa','Hana','Isamu','Fuyu','Rei'],
  celestial:['Astra','Kiyo','Nori','Hikari','Itsu','Mako'],
  drowned:['Kai','Shin','Amaya','Rin','Tetsu','Mio']
};

export function buildSettlementNpcs() {
  const npcs = [];
  for (const settlement of SETTLEMENTS) {
    const names = PEOPLE[settlement.island];
    settlement.services.forEach((type, index) => {
      const angle = type === 'quest' ? Math.PI / 2 : index * 2.399 + .45;
      const radius = settlement.radius * (type === 'quest' ? .26 : .42 + (index % 2) * .12);
      npcs.push({
        id: settlement.id + '-' + type,
        type, island: settlement.island, settlement: settlement.id,
        x: settlement.x + Math.cos(angle) * radius,
        y: settlement.y + Math.sin(angle) * radius,
        name: names[(index + SETTLEMENTS.indexOf(settlement)) % names.length],
        title: ROLE_DATA[type].title,
        homeX: settlement.x + Math.cos(angle) * radius,
        homeY: settlement.y + Math.sin(angle) * radius,
        phase: npcs.length * 1.73,
        patrol: type === 'guard' || type === 'scout' ? 52 : 24,
        moving:false, facing:0
      });
    });
  }
  return npcs;
}

export const REGION_ACTIVITIES = {
  azure:['Reef Bandit patrols','Tidepool relic hunt','Captain Brine’s blockade'],
  verdant:['Thorn Ronin patrols','Ancient seed recovery','Elder Kagero’s challenge'],
  ashen:['Cinder Oni siege','Caldera supply route','Magma Shogun’s arena'],
  frost:['Frost Wraith hunt','Lost expedition rescue','Yuki Empress’s trial'],
  celestial:['Star Acolyte pursuit','Astral beacon repair','Astral Monk’s proving'],
  drowned:['Abyss Knight patrol','Archive key recovery','Drowned King’s gate']
};

export function regionalDiscovery(profile,islandId) {
  const places=SETTLEMENTS.filter(place=>place.island===islandId);
  const found=places.filter(place=>profile.discovered?.includes(place.id)).length;
  return {found,total:places.length,percent:places.length?Math.round(found/places.length*100):0,complete:places.length>0&&found===places.length};
}
export function settlementById(id) {
  return SETTLEMENTS.find(place=>place.id===id)||null;
}
