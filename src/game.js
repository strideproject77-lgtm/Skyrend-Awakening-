// Simulation: player, enemies, skills and quests. Rendering and DOM live elsewhere.
import { WORLD, REGIONS, islandAt, clampWorld, distance } from './world.js';
import { SETTLEMENTS } from './atlas.js';
import { updateWorldEvents, recordEventDefeat } from './events.js';
import { createLootDrops, addMaterial, MATERIALS, CONSUMABLES, consumeConsumable } from './loot.js';
import { CORES, FIGHTERS } from './data.js';
import { derived, gainXp } from './combat.js';

const rand = (a, b) => a + Math.random() * (b - a);

export function spawnEnemies() {
  const list = [];
  for (const island of WORLD.islands) {
    const region = REGIONS[island.id], L = island.level;
    const places = SETTLEMENTS.filter(s => s.island === island.id);
    // Populate the wilderness between settlements, not the safe village centers.
    for (let i = 0; i < 28; i++) {
      const a = i / 28 * Math.PI * 2 + .37;
      const r = .43 + (i % 4) * .115;
      let x = island.x + Math.cos(a) * island.rx * r;
      let y = island.y + Math.sin(a) * island.ry * r;
      for (const place of places) {
        const dx=x-place.x,dy=y-place.y,d=Math.hypot(dx,dy);
        const safe=place.radius+310;
        if(d<safe){const k=safe/(d||1);x=place.x+dx*k;y=place.y+dy*k;}
      }
      const elite = i % 6 === 5;
      list.push(makeEnemy(island, elite ? 'Elite '+region.foe : region.foe, x, y, L + (elite?3:0), false, elite));
    }
    list.push(makeEnemy(island, region.boss, island.x + island.rx * .55, island.y - island.ry * .38, L + 5, true, true));
  }
  return list;
}

function makeEnemy(island, name, x, y, level, boss, elite = false) {
  const hp = Math.round((48 + level * 11) * (boss ? 7 : elite ? 2.25 : 1));
  return { island: island.id, name, boss, elite, level, x, y, homeX: x, homeY: y, hp, maxHp: hp,
    damage: (5 + level * .9) * (boss ? 1.7 : elite ? 1.35 : 1), alive: true, respawn: 0, windup: 0, cooldown: rand(.5, 1.5),
    slow: 0, flash: 0, facing: 0, moving: false, patrolPhase: rand(0,Math.PI*2), patrolRadius: elite ? 155 : 98 };
}

export function createGame(profile, hooks = {}) {
  const home = WORLD.landmarks[0];
  const game = {
    profile, time: 0, worldEvent: null, eventSequence: 0, nextEventAt: 105,
    player: { x: home.x, y: home.y + 90, vx: 0, vy: 0, facing: 0, moving: false, sailing: false, hp: 0, essence: 0,
      height: 0, rise: 0, swing: 0, attackWait: 0, dashWait: 0, dashTime: 0, invuln: 0, hurtAge: 9, cooldowns: [0, 0, 0], combo: 0, comboTime: 0 },
    enemies: spawnEnemies(), shots: [], effects: [], texts: [], strikes: [], loot: [], lootSequence: 0,
    notify: hooks.notify || (() => {}), changed: hooks.changed || (() => {})
  };
  const d = derived(profile);
  game.player.hp = d.maxHp; game.player.essence = d.maxEssence;
  return game;
}

export function nearestEnemy(game, range) {
  let best = null, bestD = range;
  for (const e of game.enemies) {
    if (!e.alive) continue;
    const d = distance(game.player, e);
    if (d < bestD) { best = e; bestD = d; }
  }
  return best;
}

function aim(game, range) {
  const p = game.player, t = nearestEnemy(game, range);
  if (t) p.facing = Math.atan2(t.y - p.y, t.x - p.x);
  return t;
}

export function hurtEnemy(game, e, amount, color = '#fff') {
  if (!e.alive) return;
  const dmg = Math.round(amount * rand(.9, 1.1));
  e.hp -= dmg; e.flash = .12;
  game.texts.push({ x: e.x + rand(-16, 16), y: e.y - 62, text: String(dmg), color, life: .8 });
  if (e.hp > 0) return;
  e.alive = false; e.respawn = e.boss ? 90 : 14;
  burst(game, e.x, e.y, 70, color);
  const profile = game.profile;
  const xp = Math.round((14 + e.level * 5) * (e.boss ? 8 : e.elite ? 2.4 : 1));
  const coins = Math.round((8 + e.level * 2) * (e.boss ? 10 : e.elite ? 2.2 : 1));
  profile.coins += coins;
  reward(game, xp);
  if (e.boss && !profile.bosses.includes(e.island)) { profile.bosses.push(e.island); game.notify(`BOSS DOWN: ${e.name}!`); }
  const q = profile.quest;
  if (q && q.island === e.island && !e.boss && ++q.done >= q.need) {
    profile.quest = null; profile.coins += q.coins; reward(game, q.xp);
    game.notify(`Quest complete! +${q.coins} coins`);
  }
  recordEventDefeat(game,e);
  for (const drop of createLootDrops(e)) game.loot.push({...drop,id:'loot-'+(++game.lootSequence),x:e.x,y:e.y,life:45});
  game.changed();
}

function reward(game, xp) {
  if (!gainXp(game.profile, xp)) return;
  const d = derived(game.profile);
  game.player.hp = d.maxHp; game.player.essence = d.maxEssence;
  game.notify(`LEVEL UP! Lv ${game.profile.level} · stat points ready`);
}

export function startQuest(game, islandId) {
  const island = WORLD.islands.find(i => i.id === islandId);
  game.profile.quest = { island: islandId, done: 0, need: 8, xp: 100 + island.level * 60, coins: 150 + island.level * 24 };
  game.notify(`Quest: defeat 8 ${REGIONS[islandId].foe}`);
  game.changed();
}

function burst(game, x, y, radius, color) { game.effects.push({ type: 'ring', x, y, r: 8, max: radius, life: .35, color }); }

export function attack(game) {
  const p = game.player;
  if (p.attackWait > 0 || p.sailing) return;
  const f = FIGHTERS[game.profile.fighter], d = derived(game.profile);
  p.combo = p.comboTime > 0 ? (p.combo + 1) % 3 : 0; p.comboTime = .8;
  p.attackWait = f.swing; p.swing = 1;
  aim(game, f.reach + 60);
  const finisher = p.combo === 2;
  for (const e of game.enemies) {
    if (!e.alive || distance(p, e) > f.reach + (e.boss ? 30 : 0)) continue;
    const diff = Math.atan2(Math.sin(Math.atan2(e.y - p.y, e.x - p.x) - p.facing), Math.cos(Math.atan2(e.y - p.y, e.x - p.x) - p.facing));
    if (Math.abs(diff) > 1.3) continue;
    hurtEnemy(game, e, d.melee * (finisher ? 1.8 : 1));
    if (!e.boss) { e.x += Math.cos(p.facing) * (finisher ? 55 : 14); e.y += Math.sin(p.facing) * (finisher ? 55 : 14); }
  }
  game.effects.push({ type: 'slash', x: p.x, y: p.y - 8, a: p.facing, r: f.reach, life: .18, color: finisher ? '#ffd166' : '#ffffff' });
}

export function dash(game) {
  const p = game.player;
  if (p.dashWait > 0) return;
  p.dashWait = 1.4; p.dashTime = .16; p.invuln = Math.max(p.invuln, .3);
  burst(game, p.x, p.y, 46, '#cfe8ff');
}

export function jump(game) {
  const p = game.player;
  if (p.height <= 0 && !p.sailing) p.rise = 13;
}

export function useSkill(game, index) {
  const p = game.player, profile = game.profile, core = CORES[profile.core], s = core.skills[index];
  if (!s || p.sailing) return false;
  if (profile.level < s.level) { game.notify(`${s.name} unlocks at Lv ${s.level}`); return false; }
  if (p.cooldowns[index] > 0) return false;
  if (p.essence < s.cost) { game.notify('Not enough essence'); return false; }
  p.essence -= s.cost; p.cooldowns[index] = s.cooldown; p.swing = 1;
  const damage = s.damage * derived(profile).skillScale, color = core.color;
  const target = aim(game, 560), a = p.facing;
  game.effects.push({ type: 'name', x: p.x, y: p.y - 85, text: s.name.toUpperCase(), life: .9, color });
  if (s.kind === 'shot') {
    for (let i = 0; i < s.count; i++) {
      const b = a + (i - (s.count - 1) / 2) * .18;
      game.shots.push({ x: p.x, y: p.y - 10, vx: Math.cos(b) * s.speed, vy: Math.sin(b) * s.speed, life: 620 / s.speed,
        size: s.size, damage, color, slow: s.slow || 0, pierce: s.pierce, hit: new Set() });
    }
  } else if (s.kind === 'nova') {
    burst(game, p.x, p.y, s.radius, color);
    area(game, p.x, p.y, s.radius, damage, color, s);
  } else if (s.kind === 'rain') {
    const cx = target ? target.x : p.x + Math.cos(a) * 220, cy = target ? target.y : p.y + Math.sin(a) * 220;
    for (let i = 0; i < s.count; i++) {
      const ang = i * 2.399, r = i ? s.spread * Math.sqrt(i / s.count) : 0;
      game.strikes.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r, delay: .25 + i * .09, radius: s.radius, damage, color, slow: s.slow || 0 });
    }
  } else {
    // beam and rush both hit everything along a line
    const width = s.width || 60, ux = Math.cos(a), uy = Math.sin(a), sx = p.x, sy = p.y;
    for (const e of game.enemies) {
      const rx = e.x - sx, ry = e.y - sy, along = rx * ux + ry * uy;
      if (e.alive && along > -30 && along < s.length + 30 && Math.abs(rx * uy - ry * ux) < width) hurtEnemy(game, e, damage, color);
    }
    game.effects.push({ type: 'beam', x: sx, y: sy - 10, a, length: s.length, width, life: .28, color });
    if (s.kind === 'rush') { Object.assign(p, clampWorld(sx + ux * s.length, sy + uy * s.length)); p.invuln = .45; }
  }
  return true;
}

function area(game, x, y, radius, damage, color, s) {
  for (const e of game.enemies) {
    const d = Math.hypot(e.x - x, e.y - y);
    if (!e.alive || d > radius + 20) continue;
    if (s.slow) e.slow = s.slow;
    if (s.pull && !e.boss && d > 1) { const m = Math.min(s.pull, d - 40); e.x += (x - e.x) / d * m; e.y += (y - e.y) / d * m; }
    hurtEnemy(game, e, damage, color);
  }
}

export function useConsumable(game,id) {
  const item=CONSUMABLES[id],p=game.player,d=derived(game.profile);
  if(!item)return false;
  const needsHealth=item.effect==='health'||item.effect==='both';
  const needsEssence=item.effect==='essence'||item.effect==='both';
  if((!needsHealth||p.hp>=d.maxHp)&&(!needsEssence||p.essence>=d.maxEssence)){
    game.notify('No recovery needed right now');return false;
  }
  if(!consumeConsumable(game.profile,id)){game.notify('No '+item.name+' available');return false;}
  if(needsHealth)p.hp=Math.min(d.maxHp,p.hp+d.maxHp*item.amount);
  if(needsEssence)p.essence=Math.min(d.maxEssence,p.essence+d.maxEssence*(item.effect==='both' ? .25 : item.amount));
  game.notify('Used '+item.name);
  game.changed();return true;
}

export function update(game, input, dt) {
  const p = game.player, profile = game.profile, d = derived(profile);
  game.time += dt;
  for (const k of ['attackWait', 'dashWait', 'dashTime', 'invuln', 'comboTime']) p[k] = Math.max(0, p[k] - dt);
  p.cooldowns = p.cooldowns.map(c => Math.max(0, c - dt));
  p.swing = Math.max(0, p.swing - dt * 5);
  p.hurtAge += dt;
  if (p.rise || p.height) {
    p.height = Math.max(0, p.height + p.rise * dt);
    p.rise = p.height > 0 ? p.rise - 36 * dt : 0;
  }

  const len = Math.hypot(input.x, input.y), m = len > 1 ? 1 / len : 1;
  p.moving = len > .1;
  if (p.moving) p.facing = Math.atan2(input.y, input.x);
  p.sailing = !islandAt(p.x, p.y);
  const speed = p.sailing ? 680 : d.speed * 1.18;
  const targetVX = p.dashTime > 0 ? Math.cos(p.facing) * 1100 : input.x * m * speed;
  const targetVY = p.dashTime > 0 ? Math.sin(p.facing) * 1100 : input.y * m * speed;
  const response = p.dashTime > 0 ? 22 : p.moving ? 10 : 13;
  const blend = Math.min(1, dt * response);
  p.vx += (targetVX - p.vx) * blend;
  p.vy += (targetVY - p.vy) * blend;
  const next = clampWorld(p.x + p.vx * dt, p.y + p.vy * dt);
  p.x = next.x; p.y = next.y;
  p.moving = len > .1 || Math.hypot(p.vx, p.vy) > 18;
  if (!p.moving && Math.hypot(p.vx, p.vy) < 2) p.vx = p.vy = 0;

  p.essence = Math.min(d.maxEssence, p.essence + d.regen * dt);
  if (p.hurtAge > 5) p.hp = Math.min(d.maxHp, p.hp + d.maxHp * .06 * dt);

  for (const e of game.enemies) updateEnemy(game, e, dt);

  for (const s of game.shots) {
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    for (const e of game.enemies) {
      if (!e.alive || s.hit.has(e) || Math.hypot(s.x - e.x, s.y - (e.y - 10)) > s.size + (e.boss ? 42 : 26)) continue;
      s.hit.add(e); if (s.slow) e.slow = s.slow;
      hurtEnemy(game, e, s.damage, s.color);
      if (!s.pierce) { s.life = 0; break; }
    }
  }
  game.shots = game.shots.filter(s => s.life > 0);

  for (const s of game.strikes) {
    s.delay -= dt;
    if (s.delay <= 0) { burst(game, s.x, s.y, s.radius, s.color); game.effects.push({ type: 'pillar', x: s.x, y: s.y, r: s.radius * .4, life: .25, color: s.color }); area(game, s.x, s.y, s.radius, s.damage, s.color, s); }
  }
  game.strikes = game.strikes.filter(s => s.delay > 0);

  for (const item of game.loot) {
    item.life -= dt;
    const lootDistance=distance(p,item);
    if(!item.collected&&lootDistance<165&&lootDistance>58){
      const pull=Math.min(1,dt*(7+(165-lootDistance)*.035));
      item.x+=(p.x-item.x)*pull;item.y+=(p.y-item.y)*pull;
    }
    if (!item.collected && lootDistance < 58) {
      addMaterial(profile,item.material,item.quantity);
      item.collected = true;
      game.notify('+' + item.quantity + ' ' + MATERIALS[item.material].name);
      game.changed();
    }
  }
  game.loot = game.loot.filter(item => item.life > 0 && !item.collected);

  for (const f of game.effects) { f.life -= dt; if (f.type === 'ring') f.r += (f.max - f.r) * Math.min(1, dt * 12); }
  game.effects = game.effects.filter(f => f.life > 0);
  for (const t of game.texts) { t.life -= dt; t.y -= 40 * dt; }
  game.texts = game.texts.filter(t => t.life > 0);

  const island = islandAt(p.x, p.y);
  if (island && !profile.seen.includes(island.id)) { profile.seen.push(island.id); game.notify(`Discovered ${island.name}`); game.changed(); }
  updateWorldEvents(game,dt);
}

function updateEnemy(game, e, dt) {
  const p = game.player;
  if (!e.alive) {
    e.respawn -= dt;
    if (e.respawn <= 0) Object.assign(e, { alive: true, hp: e.maxHp, x: e.homeX, y: e.homeY, windup: 0, slow: 0 });
    return;
  }
  e.flash = Math.max(0, e.flash - dt); e.slow = Math.max(0, e.slow - dt); e.cooldown = Math.max(0, e.cooldown - dt);
  const d = distance(p, e), leash = Math.hypot(e.x - e.homeX, e.y - e.homeY), reach = e.boss ? 112 : 62;
  e.moving = false;
  if (e.windup > 0) {
    e.windup -= dt;
    if (e.windup <= 0) {
      burst(game, e.x, e.y, reach + 15, '#ff5d6c');
      if (distance(p, e) < reach + 20 && p.invuln <= 0 && p.height < 1.2) damagePlayer(game, e.damage);
      e.cooldown = 1.4;
    }
    return;
  }
  const chase = !p.sailing && d < (e.boss ? 620 : 430) && leash < 820;
  if (chase && d < reach) { if (e.cooldown <= 0) e.windup = e.boss ? .75 : .5; return; }
  const tx = chase ? p.x : e.homeX + Math.cos(game.time * .32 + e.patrolPhase) * e.patrolRadius, ty = chase ? p.y : e.homeY + Math.sin(game.time * .25 + e.patrolPhase) * e.patrolRadius * .62, td = Math.hypot(tx - e.x, ty - e.y);
  if (td < 8) { if (!chase) e.hp = e.maxHp; return; }
  const speed = (chase ? (e.boss ? 150 : e.elite ? 142 : 130) : 38) * (e.slow > 0 ? .4 : 1);
  e.facing = Math.atan2(ty - e.y, tx - e.x); e.moving = true;
  e.x += (tx - e.x) / td * speed * dt; e.y += (ty - e.y) / td * speed * dt;
}

function damagePlayer(game, amount) {
  const p = game.player;
  p.hp -= amount * (1 - derived(game.profile).damageReduction); p.hurtAge = 0; p.invuln = .35;
  game.texts.push({ x: p.x, y: p.y - 70, text: '-' + Math.round(amount), color: '#ff6b7a', life: .8 });
  if (p.hp > 0) return;
  const home = WORLD.landmarks[0], d = derived(game.profile);
  Object.assign(p, { x: home.x, y: home.y + 90, hp: d.maxHp, essence: d.maxEssence, invuln: 2 });
  game.strikes = []; game.shots = [];
  game.notify('Knocked out! Back at Firstlight Village');
}
