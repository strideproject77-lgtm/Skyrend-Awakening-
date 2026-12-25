import test from 'node:test';
import assert from 'node:assert/strict';
import { CORES } from '../src/data.js';
import { newProfile, gainXp, xpToNext, buyCore, spendPoint, upgradeGear, gearCost, derived, normalizeProfile } from '../src/combat.js';
import { WORLD, islandAt } from '../src/world.js';
import { SETTLEMENTS, regionalDiscovery } from '../src/atlas.js';
import { ATMOSPHERES, atmosphereFor } from '../src/atmosphere.js';
import { startWorldEvent } from '../src/events.js';
import { MATERIALS, createLootDrops, addMaterial, inventoryCount, normalizeInventory, craftConsumable } from '../src/loot.js';
import { createGame, update, attack, useSkill, hurtEnemy, startQuest, jump, useConsumable } from '../src/game.js';
import { NPCS, AMBIENT_NPCS, updateNpcs, nearestNpc, npcsAtSettlement, settlementServiceSummary } from '../src/map.js';

test('levelling grants stat points that can be spent', () => {
  const p = newProfile();
  assert.equal(gainXp(p, xpToNext(1)), 1);
  assert.equal(p.points, 3);
  assert.ok(spendPoint(p, 'strength'));
  assert.equal(p.points, 2);
});
test('cores need level and coins', () => {
  const p = newProfile();
  assert.equal(buyCore(p, 'frost'), 'level');
  p.level = 5;
  assert.equal(buyCore(p, 'frost'), 'coins');
  p.coins = 300;
  assert.equal(buyCore(p, 'frost'), 'bought');
  assert.equal(p.coins, 0);
});
test('regional quest completes after eight defeats', () => {
  const game = createGame(newProfile());
  startQuest(game, 'azure');
  game.enemies.filter(e => e.island === 'azure' && !e.boss).slice(0, 8).forEach(e => hurtEnemy(game, e, 1e6));
  assert.equal(game.profile.quest, null);
  assert.ok(game.profile.coins > 100);
});
test('every skill of every core runs and deals damage', () => {
  for (const [id, core] of Object.entries(CORES)) {
    core.skills.forEach((_, i) => {
      const game = createGame({ ...newProfile(), level: 60, core: id });
      const foe = game.enemies[0];
      Object.assign(game.player, { x: foe.x - 120, y: foe.y });
      foe.hp = foe.maxHp = 1e6;
      assert.ok(useSkill(game, i), id + i);
      for (let n = 0; n < 60; n++) update(game, { x: 0, y: 0 }, 1 / 30);
      assert.ok(foe.hp < foe.maxHp, `${id} skill ${i} missed`);
    });
  }
});
test('melee hits an adjacent enemy', () => {
  const game = createGame(newProfile());
  const foe = game.enemies[0];
  Object.assign(game.player, { x: foe.x - 50, y: foe.y });
  attack(game);
  assert.ok(foe.hp < foe.maxHp);
});

test('jumping dodges an enemy strike and lands again', () => {
  const game = createGame(newProfile());
  const foe = game.enemies[0];
  Object.assign(game.player, { x: foe.x - 40, y: foe.y });
  foe.windup = .2;
  jump(game);
  const hp = game.player.hp;
  for (let n = 0; n < 8; n++) update(game, { x: 0, y: 0 }, 1 / 30);
  assert.equal(game.player.hp, hp);
  for (let n = 0; n < 40; n++) update(game, { x: 0, y: 0 }, 1 / 30);
  assert.equal(game.player.height, 0);
});


test('player acceleration ramps movement instead of snapping to full speed', () => {
  const profile = newProfile();
  const game = createGame(profile);
  const startX = game.player.x;
  update(game, { x: 1, y: 0 }, 1 / 30);
  assert.ok(game.player.x > startX);
  assert.ok(game.player.vx > 0);
  assert.ok(game.player.vx < derived(profile).speed);
  update(game, { x: 0, y: 0 }, 1 / 30);
  assert.ok(game.player.vx > 0, 'movement should ease out rather than stop instantly');
});

test('village NPCs patrol within a small radius of their home positions', () => {
  const npc = NPCS[0];
  const homeX = npc.homeX, homeY = npc.homeY;
  updateNpcs(1 / 30, 4);
  assert.ok(Math.hypot(npc.x - homeX, npc.y - homeY) <= 26);
  assert.ok(Number.isFinite(npc.facing));
});

test('equipment upgrades spend coins and improve derived combat stats', () => {
  const p = newProfile();
  p.coins = 5000;
  const before = derived(p);
  const cost = gearCost(p, 'weapon');
  assert.equal(upgradeGear(p, 'weapon'), 'upgraded');
  assert.equal(p.coins, 5000 - cost);
  assert.ok(derived(p).melee > before.melee);
  assert.equal(upgradeGear(p, 'invalid'), 'unknown');
});
test('legacy saves receive default gear without losing progression', () => {
  const p = normalizeProfile({fighter:'blade',level:12,coins:420,stats:{strength:2},owned:['ember'],core:'ember'});
  assert.equal(p.level,12);
  assert.equal(p.coins,420);
  assert.deepEqual(p.gear,{weapon:0,armor:0,charm:0});
  assert.deepEqual(p.completedRegions,[]);
  assert.deepEqual(p.inventory,{materials:{},consumables:{},relics:0});
});
test('world atlas contains multiple settlements across all six islands', () => {
  assert.equal(WORLD.islands.length,6);
  assert.ok(WORLD.width >= 16000 && WORLD.height >= 12000);
  for(const island of WORLD.islands){
    const places=SETTLEMENTS.filter(s=>s.island===island.id);
    assert.ok(places.length>=4,island.id+' should have several points of interest');
    assert.ok(islandAt(island.x,island.y));
  }
});
test('enemy population includes elite patrols and a guardian on every island', () => {
  const game=createGame(newProfile());
  for(const island of WORLD.islands){
    const enemies=game.enemies.filter(e=>e.island===island.id);
    assert.ok(enemies.length>=19);
    assert.ok(enemies.some(e=>e.boss));
    assert.ok(enemies.some(e=>e.elite));
  }
});

test('every biome has a distinct atmosphere and weather profile', () => {
  const biomes = new Set(WORLD.islands.map(i => i.biome));
  assert.equal(biomes.size, 6);
  for (const biome of biomes) {
    const profile = atmosphereFor(biome);
    assert.ok(profile.day && profile.night && profile.fog && profile.weather && profile.particle);
    assert.ok(profile.fogFar > 100);
  }
  assert.equal(Object.keys(ATMOSPHERES).length, 6);
});

test('regional world events track elite defeats and grant completion rewards', () => {
  const game=createGame(newProfile());
  const event=startWorldEvent(game,'azure',game.player);
  assert.equal(event.target,5);
  const coins=game.profile.coins;
  const enemies=game.enemies.filter(e=>e.eventId===event.id);
  assert.equal(enemies.length,5);
  enemies.forEach(e=>hurtEnemy(game,e,1e6));
  assert.equal(game.worldEvent.status,'complete');
  assert.equal(game.worldEvent.defeated,5);
  assert.ok(game.profile.coins>coins+event.reward);
});

test('regional enemies drop materials and inventory stacks persist', () => {
  const normal=createLootDrops({island:'azure',elite:false,boss:false},()=>.1);
  assert.equal(normal[0].material,'tideglass');
  const boss=createLootDrops({island:'ashen',elite:true,boss:true},()=>.99);
  assert.equal(boss.length,2);
  assert.equal(boss[0].material,'emberstone');
  assert.equal(boss[1].material,'corefragment');
  const profile=newProfile();
  assert.ok(addMaterial(profile,'tideglass',2));
  assert.ok(addMaterial(profile,'tideglass',3));
  assert.equal(inventoryCount(profile),5);
  assert.equal(normalizeInventory(profile.inventory).materials.tideglass,5);
  assert.equal(Object.keys(MATERIALS).length,7);
});

test('crafted recovery items consume materials and restore player resources', () => {
  const profile=newProfile();
  addMaterial(profile,'wildseed',2);
  addMaterial(profile,'tideglass',1);
  assert.equal(craftConsumable(profile,'vitalityTonic'),'crafted');
  assert.equal(profile.inventory.consumables.vitalityTonic,1);
  const game=createGame(profile);
  game.player.hp=20;
  assert.ok(useConsumable(game,'vitalityTonic'));
  assert.ok(game.player.hp>20);
  assert.equal(profile.inventory.consumables.vitalityTonic,0);
  assert.equal(craftConsumable(profile,'vitalityTonic'),'materials');
});

test('nearest NPC lookup prioritizes the quest keeper at the starting settlement', () => {
  const game=createGame(newProfile());
  const npc=nearestNpc(game.player,125);
  assert.equal(npc.type,'quest');
  assert.ok(npcsAtSettlement('firstlight').length>=4);
  assert.ok(settlementServiceSummary('firstlight').some(service=>service.type==='blacksmith'));
});

test('regional discovery reports accurate settlement completion percentage', () => {
  const profile=newProfile();
  const places=SETTLEMENTS.filter(place=>place.island==='azure');
  assert.equal(regionalDiscovery(profile,'azure').percent,0);
  profile.discovered=places.map(place=>place.id).slice(0,2);
  const partial=regionalDiscovery(profile,'azure');
  assert.equal(partial.found,2);
  assert.equal(partial.complete,false);
  profile.discovered=places.map(place=>place.id);
  assert.equal(regionalDiscovery(profile,'azure').percent,100);
  assert.equal(regionalDiscovery(profile,'azure').complete,true);
});

test('expanded world provides larger islands and settlements stay on their landmasses', () => {
  assert.equal(WORLD.width,24000);
  assert.equal(WORLD.height,18000);
  for(const place of SETTLEMENTS)assert.equal(islandAt(place.x,place.y)?.id,place.island,place.id+' must remain on its island');
  for(const island of WORLD.islands)assert.ok(island.rx>=2400&&island.ry>=1800);
});

test('regional traveller population moves between settlements instead of clustering at capitals', () => {
  assert.ok(AMBIENT_NPCS.length>=30);
  const traveller=AMBIENT_NPCS[0],before={x:traveller.x,y:traveller.y};
  updateNpcs(1/30,90);
  assert.ok(Math.hypot(traveller.x-before.x,traveller.y-before.y)>0.01);
  assert.ok(WORLD.islands.some(island=>AMBIENT_NPCS.some(npc=>npc.island===island.id)));
});
