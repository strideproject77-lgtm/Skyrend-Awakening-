// Browser shell: input, HUD, menus and saving.
import { WORLD, REGIONS, islandAt, distance } from './world.js';
import { CORES, FIGHTERS, STATS } from './data.js';
import { newProfile, normalizeProfile, derived, xpToNext, spendPoint, buyCore, GEAR, gearCost, upgradeGear, equipmentScore } from './combat.js';
import { SETTLEMENTS, REGION_ACTIVITIES, regionalDiscovery } from './atlas.js';
import { materialStacks, inventoryCount, MATERIALS, CONSUMABLES, canCraft, craftConsumable, addMaterial } from './loot.js';
import { islandProgress, nearestSettlement } from './world.js';
import { createGame, update, attack, dash, jump, useSkill, startQuest, useConsumable } from './game.js';
import { drawMap, NPCS, updateNpcs, nearestNpc } from './map.js';
import { createScene } from './scene.js';
import './style.css';

const SAVE = 'skyrend-save-v1';
const $ = s => document.querySelector(s);
const canvas = $('#world');
const scene = createScene(canvas, $('#labels'));
const mini = $('#minimap'), miniCtx = mini.getContext('2d');
const keys = new Set(), touch = { x: 0, y: 0 };
let game = null, last = 0, paused = true, toastTimer = 0, attackHeld = false, saveClock = 0;

function load() {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE));
    return p && FIGHTERS[p.fighter] && CORES[p.core] ? normalizeProfile(p) : null;
  } catch { return null; }
}
function save() { try { if (game) localStorage.setItem(SAVE, JSON.stringify(game.profile)); } catch { /* storage unavailable */ } }

function notify(message) {
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

const resize = () => scene.resize(innerWidth, innerHeight);
addEventListener('resize', resize);

function start(profile) {
  game = createGame(profile, { notify, changed: () => { save(); buildSkills(); } });
  scene.view.yaw = Math.PI;
  closePanel(); buildSkills(); save();
  notify('Talk to the Quest Master to begin!');
}

// ---------- panels ----------
function openPanel(title, html) {
  paused = true; keys.clear(); attackHeld = false; releaseStick();
  $('#panelTitle').textContent = title; $('#panelBody').innerHTML = html; $('#panel').hidden = false;
}
function closePanel() { $('#panel').hidden = true; paused = false; }
$('#closePanel').onclick = () => { if (game) closePanel(); };

function chooseFighter() {
  openPanel('Choose your fighter', `<div class="cards">${Object.entries(FIGHTERS).map(([id, f]) =>
    `<button class="card" data-fighter="${id}"><img src="${scene.portrait(f)}" alt="${f.name}"><b>${f.name}</b><small>${f.title}</small><small>HP ${f.hp} · SPD ${f.speed} · ATK ${f.melee}</small></button>`).join('')}</div>`);
  $('#closePanel').hidden = true;
  document.querySelectorAll('[data-fighter]').forEach(b => b.onclick = () => { $('#closePanel').hidden = false; start(newProfile(b.dataset.fighter)); });
}

function statsPanel() {
  const p = game.profile, d = derived(p);
  openPanel(`Lv ${p.level} ${FIGHTERS[p.fighter].name}`, `<p>Stat points: <b>${p.points}</b> · XP ${p.xp}/${xpToNext(p.level)}</p>
    ${Object.entries(STATS).map(([id, name]) => `<div class="row"><span>${name}<small>${p.stats[id]} points</small></span><button data-stat="${id}" ${p.points ? '' : 'disabled'}>+1</button></div>`).join('')}
    <p><small>HP ${Math.round(d.maxHp)} · Melee ${Math.round(d.melee)} · Core x${d.skillScale.toFixed(2)} · Essence ${d.maxEssence}</small></p>
    <button class="danger" id="reset">New game</button>`);
  document.querySelectorAll('[data-stat]').forEach(b => b.onclick = () => { spendPoint(p, b.dataset.stat); save(); statsPanel(); });
  $('#reset').onclick = e => {
    if (e.target.dataset.sure) { try { localStorage.removeItem(SAVE); } catch { /* ignore */ } game = null; chooseFighter(); }
    else { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to erase progress'; }
  };
}

function corePanel(shop) {
  const p = game.profile;
  openPanel(shop ? 'Soul Core Dealer' : 'Your Soul Cores', `<p>Coins: <b>${p.coins}</b></p>${Object.entries(CORES).map(([id, c]) => {
    const owned = p.owned.includes(id), action = p.core === id ? 'Equipped' : owned ? 'Equip' : shop ? `${c.price} 🪙` : 'Visit dealer';
    const off = p.core === id || (!owned && (!shop || p.level < c.level || p.coins < c.price));
    return `<div class="row"><span><b style="color:${c.color}">${c.icon} ${c.name}</b><small>Lv ${c.level}+ · ${c.skills.map(s => s.name).join(', ')}</small></span><button data-core="${id}" ${off ? 'disabled' : ''}>${action}</button></div>`;
  }).join('')}`);
  document.querySelectorAll('[data-core]').forEach(b => b.onclick = () => {
    buyCore(p, b.dataset.core); game.player.cooldowns = [0, 0, 0]; save(); buildSkills(); corePanel(shop);
  });
}

function questPanel(npc) {
  const p = game.profile, island = WORLD.islands.find(i => i.id === npc.island), q = p.quest;
  openPanel(`${island.name} quest`, `<p>Defeat <b>8 ${REGIONS[npc.island].foe}</b> (Lv ${island.level}).</p>
    ${p.level < island.level ? `<p class="warn">Recommended level ${island.level}. You are ${p.level}.</p>` : ''}
    ${q && q.island === npc.island ? `<p>In progress: ${q.done}/${q.need}</p>` : '<button class="big" id="accept">Accept quest</button>'}`);
  const accept = $('#accept');
  if (accept) accept.onclick = () => { startQuest(game, npc.island); closePanel(); };
}

function mapPanel() {
  const p=game.profile;
  const places=SETTLEMENTS.filter(place=>p.discovered.includes(place.id)||(place.kind==='capital'&&p.seen.includes(place.island)));
  openPanel('World map', `<canvas id="bigmap" width="640" height="480"></canvas><p><small>Fast travel to a discovered settlement or regional capital:</small></p>
    <div class="travel">${places.map(place=>`<button data-place="${place.id}">${place.name}</button>`).join('')}</div>`);
  drawMap($('#bigmap').getContext('2d'), game, 640, 480, true);
  document.querySelectorAll('[data-place]').forEach(button=>button.onclick=()=>{
    const place=SETTLEMENTS.find(item=>item.id===button.dataset.place);
    if(!place)return;
    Object.assign(game.player,{x:place.x,y:place.y+65,invuln:1.5,vx:0,vy:0});
    closePanel();notify('Travelled to '+place.name);
  });
}

const nearbyNpc = () => nearestNpc(game.player,125);
function interact() {
  const n=nearbyNpc(); if(!n)return;
  if(n.type==='quest')return questPanel(n);
  if(n.type==='dealer')return corePanel(true);
  if(n.type==='blacksmith')return gearPanel();
  if(n.type==='guide')return mapPanel();
  if(n.type==='scout'||n.type==='guard')return scoutPanel(n);
  if(n.type==='merchant')return merchantPanel(n);
  if(n.type==='lore')return lorePanel(n);
}

function gearPanel() {
  const p=game.profile,d=derived(p);
  let html='<p>Permanent upgrades. Each tier improves your build and costs coins.</p>';
  html+='<div class="equipment-summary"><b>Combat rating '+Math.round(d.melee+d.maxHp*.12+d.skillScale*20)+'</b><span>◈ '+p.coins+' coins</span></div>';
  for(const [slot,g] of Object.entries(GEAR)){
    const level=p.gear?.[slot]||0,cost=gearCost(p,slot),max=level>=8;
    const effect=slot==='weapon'?'Melee +'+(level*8.5)+'%':slot==='armor'?'HP +'+(level*7.5)+'% · Damage reduction '+Math.round(d.damageReduction*100)+'%':'Essence +'+(level*12)+' · Regen +'+(level*.8).toFixed(1);
    const tiers=Array.from({length:8},(_,i)=>'<i class="'+(i<level?'filled':'')+'"></i>').join('');
    html+='<div class="gear-card"><div class="gear-icon">'+g.icon+'</div><div class="gear-copy"><b>'+g.name+' <small>Tier '+level+'/8</small></b><span>'+g.description+'</span><em>'+effect+'</em><div class="tier-track">'+tiers+'</div></div><button data-gear="'+slot+'" '+(max||p.coins<cost?'disabled':'')+'>'+(max?'MAX':cost+' ◈')+'</button></div>';
  }
  openPanel('Forge · Equipment',html);
  document.querySelectorAll('[data-gear]').forEach(b=>b.onclick=()=>{
    const result=upgradeGear(p,b.dataset.gear);
    if(result==='upgraded'){const stats=derived(p);game.player.hp=Math.min(stats.maxHp,game.player.hp+stats.maxHp*.12);game.player.essence=Math.min(stats.maxEssence,game.player.essence+stats.maxEssence*.12);save();}
    gearPanel();
  });
}
function scoutPanel(npc) {
  const island=WORLD.islands.find(i=>i.id===npc.island),activities=REGION_ACTIVITIES[npc.island]||[];
  let html='<p>'+npc.name+' has mapped the dangerous routes around <b>'+island.name+'</b>.</p>';
  html+='<div class="intel-card"><small>REGIONAL THREATS</small><b>'+REGIONS[npc.island].foe+' patrols</b><span>Recommended level '+island.level+' · Elite patrols roam beyond settlements.</span></div>';
  html+='<div class="intel-card"><small>KNOWN ACTIVITIES</small>'+activities.map((a,i)=>'<span>'+(i+1)+'. '+a+'</span>').join('')+'</div><button class="big" id="scoutContract">Take patrol contract</button>';
  openPanel(npc.name+' · Field Intel',html);
  $('#scoutContract').onclick=()=>{startQuest(game,npc.island);closePanel();};
}
function merchantPanel(npc) {
  const island=WORLD.islands.find(i=>i.id===npc.island);
  openPanel(npc.name+' · Field Supplies','<p>'+npc.name+' trades in regional knowledge and supply routes.</p><div class="intel-card"><small>LOCAL REGION</small><b>'+island.name+'</b><span>'+REGIONS[npc.island].weather+' · '+REGIONS[npc.island].title+'</span></div><p>Explore the island to uncover its trade routes and hidden locations.</p><button class="big" id="merchantMap">View discovered routes</button>');
  $('#merchantMap').onclick=mapPanel;
}
function lorePanel(npc) {
  const island=WORLD.islands.find(i=>i.id===npc.island),place=SETTLEMENTS.find(s=>s.id===npc.settlement);
  openPanel(npc.name+' · Regional Chronicle','<div class="intel-card"><small>ARCHIVE ENTRY · '+island.name.toUpperCase()+'</small><b>'+(place?.name||island.name)+'</b><span>'+(place?.description||REGIONS[npc.island].title)+'</span></div><p>'+REGIONS[npc.island].title+' is shaped by the old Soul Core currents. The people here have adapted their homes, defenses and traditions to '+REGIONS[npc.island].weather.toLowerCase()+'.</p><p>Explore settlements, shrines and ruins to uncover the region’s history.</p>');
}
function inventoryPanel() {
  const p=game.profile,stacks=materialStacks(p),total=inventoryCount(p);
  let html='<div class="inventory-summary"><b>'+total+'</b><span>REGIONAL MATERIALS COLLECTED</span></div>';
  html+='<div class="inventory-grid">'+stacks.map(item=>'<div class="material-card"><div class="material-icon" style="--material:'+item.color+'">'+item.icon+'</div><div><b>'+item.name+'</b><small>'+item.region+'</small></div><strong>'+item.count+'</strong></div>').join('')+'</div>';
  html+='<h3>Field Consumables</h3><div class="consumable-grid">';
  for(const [id,item] of Object.entries(CONSUMABLES)){
    const count=p.inventory?.consumables?.[id]||0;
    const recipe=Object.entries(item.recipe).map(([material,qty])=>qty+' '+MATERIALS[material].name).join(' + ');
    html+='<div class="consumable-card"><div class="consumable-heading"><span style="color:'+item.color+'">'+item.icon+'</span><b>'+item.name+'</b><strong>'+count+' owned</strong></div><p>'+item.description+'</p><small>Recipe: '+recipe+'</small><div class="consumable-actions"><button data-craft="'+id+'" '+(!canCraft(p,id)?'disabled':'')+'>Craft</button><button data-use="'+id+'" '+(count<1?'disabled':'')+'>Use</button></div></div>';
  }
  html+='</div><p class="inventory-note">Defeat enemies and walk over glowing drops to collect regional materials. Elite enemies and guardians have better drop rates. Craft recovery items before entering dangerous regions.</p>';
  openPanel('Adventurer Inventory',html);
  document.querySelectorAll('[data-craft]').forEach(b=>b.onclick=()=>{const result=craftConsumable(p,b.dataset.craft);if(result==='crafted')save();inventoryPanel();});
  document.querySelectorAll('[data-use]').forEach(b=>b.onclick=()=>{useConsumable(game,b.dataset.use);save();inventoryPanel();});
}

function journalPanel() {
  const p=game.profile;
  let html='<div class="journal-overview"><div><b>'+p.seen.length+'/6</b><small>REGIONS FOUND</small></div><div><b>'+p.bosses.length+'/6</b><small>GUARDIANS DEFEATED</small></div><div><b>'+p.level+'</b><small>ADVENTURER LEVEL</small></div></div><h3>Regional Atlas</h3>';
  html+=WORLD.islands.map(i=>{
    const places=regionalDiscovery(p,i.id);
    return '<div class="region-row"><div><b>'+(p.seen.includes(i.id)?i.name:'Undiscovered Region')+'</b><small>Lv '+i.level+' · '+places.found+'/'+places.total+' settlements · '+(p.bosses.includes(i.id)?'Guardian defeated':p.seen.includes(i.id)?'Exploration underway':'Not discovered')+'</small></div><div class="region-progress"><i style="width:'+places.percent+'%"></i></div></div>';
  }).join('');
  html+='<h3>Current Contract</h3><p>'+(p.quest?REGIONS[p.quest.island].foe+': '+p.quest.done+'/'+p.quest.need:'No active contract. Find a Quest Keeper or Scout.')+'</p><h3>Settlement Discoveries</h3><div class="poi-directory">';
  html+=SETTLEMENTS.map(place=>'<div class="poi-entry"><span>'+(p.discovered.includes(place.id)?'✦':'◇')+'</span><div><b>'+(p.discovered.includes(place.id)?place.name:'Unknown location')+'</b><small>'+place.kind.toUpperCase()+' · '+WORLD.islands.find(i=>i.id===place.island).name+'</small></div><strong>'+(p.discovered.includes(place.id)?'FOUND':'?')+'</strong></div>').join('');
  html+='</div><h3>Regional Completion</h3><p>'+(p.completedRegions.length? p.completedRegions.map(id=>WORLD.islands.find(i=>i.id===id).name).join(' · '):'Map every settlement in a region to earn a Core Fragment and a regional coin bonus.')+'</p>';
  html+='<h3>Discoveries</h3><p>'+(p.discovered.length?p.discovered.join(' · '):'No hidden discoveries recorded yet.')+'</p>';
  openPanel('Adventurer Journal',html);
}

// ---------- HUD ----------
function buildSkills() {
  const core = CORES[game.profile.core];
  $('#skills').innerHTML = core.skills.map((s, i) => `<button class="skill" data-skill="${i}" style="--c:${core.color}"><span>${core.icon}</span><small>${s.name}</small><em></em></button>`).join('');
  document.querySelectorAll('[data-skill]').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); useSkill(game, Number(b.dataset.skill)); }));
}

function hud() {
  const p = game.player, pr = game.profile, d = derived(pr), island = islandAt(p.x, p.y), core = CORES[pr.core];
  $('#name').textContent = FIGHTERS[pr.fighter].name; $('#title').textContent=FIGHTERS[pr.fighter].title; $('#level').textContent = 'Lv ' + pr.level; $('#coins').textContent = '◈ ' + pr.coins; $('#hpText').textContent=Math.ceil(p.hp)+' / '+Math.round(d.maxHp); $('#energyText').textContent=Math.ceil(p.essence)+' / '+Math.round(d.maxEssence); $('#gearScore').textContent='GEAR '+equipmentScore(pr);
  $('#health').style.width = Math.max(0, p.hp / d.maxHp * 100) + '%';
  $('#energy').style.width = p.essence / d.maxEssence * 100 + '%';
  $('#xp').style.width = pr.xp / xpToNext(pr.level) * 100 + '%';
  $('#realmName').textContent = island?.name || 'Open Sea'; const place=nearestSettlement(p.x,p.y); $('#locationName').textContent=place&&place.distance<650?place.name:(island?REGIONS[island.id].title:'Ocean Crossing');
  $('#regionHud').hidden=!island;
  if(island){
    const progress=regionalDiscovery(pr,island.id);
    $('#regionLevel').textContent='REGION · RECOMMENDED LV '+island.level;
    $('#regionLabel').textContent=island.name;
    $('#regionProgress').style.width=progress.percent+'%';
    $('#regionProgressText').textContent=progress.found+' / '+progress.total+' settlements discovered · '+progress.percent+'%';
  }
  const q = pr.quest;
  const event=game.worldEvent;
  $('#objective').innerHTML=event?.status==='active'?'<small>WORLD EVENT · '+event.island.toUpperCase()+'</small><b>'+event.name+' · '+event.defeated+'/'+event.target+'</b>':q?'<small>ACTIVE CONTRACT · '+q.island.toUpperCase()+'</small><b>Defeat '+REGIONS[q.island].foe+' · '+q.done+'/'+q.need+'</b>':'<small>WORLD OBJECTIVE</small><b>Explore settlements and find a Quest Keeper</b>';
  $('#eventHud').hidden=!(event&&event.status==='active');
  if(event&&event.status==='active'){
    $('#eventName').textContent=event.name;
    $('#eventObjective').textContent=event.goal+' · '+event.defeated+'/'+event.target;
    $('#eventProgress').style.width=(event.defeated/event.target*100)+'%';
    $('#eventTimer').textContent=Math.ceil(event.remaining)+'s remaining';
  }
  $('#statsBtn').classList.toggle('alert', pr.points > 0);
  document.querySelectorAll('[data-skill]').forEach(b => {
    const i = Number(b.dataset.skill), s = core.skills[i], locked = pr.level < s.level, cd = p.cooldowns[i];
    b.classList.toggle('off', locked || cd > 0 || p.essence < s.cost);
    b.querySelector('em').textContent = locked ? '🔒' + s.level : cd > 0 ? Math.ceil(cd) : '';
  });
  const npc = nearbyNpc(), talk = $('#talk'); talk.hidden = !npc; if(npc){const verbs={quest:'Talk',dealer:'Trade Soul Cores',blacksmith:'Upgrade Equipment',guide:'Travel',scout:'Get Field Intel',merchant:'Trade Supplies',lore:'Read Chronicle',guard:'Request Patrol'};talk.textContent=npc.name+' · '+(verbs[npc.type]||'Interact');}
  const boss=game.enemies.filter(e=>e.boss&&e.alive&&distance(p,e)<1500).sort((a,b)=>distance(p,a)-distance(p,b))[0]; $('#bossHud').hidden=!boss; if(boss){$('#bossName').textContent=boss.name;$('#bossLevel').textContent='Lv '+boss.level;$('#bossHealth').style.width=Math.max(0,boss.hp/boss.maxHp*100)+'%';} $('#compass').style.setProperty('--heading',(-scene.view.yaw*180/Math.PI)+'deg');
  drawMap(miniCtx, game, mini.width, mini.height, false);
}

// ---------- input ----------
const MOVE = { w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0], arrowup: [0, -1], arrowleft: [-1, 0], arrowdown: [0, 1], arrowright: [1, 0] };
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'escape' && game) return closePanel();
  if (paused || !game) return;
  if (MOVE[k] || k === 'q' || k === 'r') { e.preventDefault(); keys.add(k); }
  if (k === 'j') attack(game);
  if (k === ' ') { e.preventDefault(); jump(game); }
  if (k === 'shift' || k === 'k') dash(game);
  if (['1', '2', '3'].includes(k)) useSkill(game, Number(k) - 1);
  if (k === 'e') interact();
  if (k === 'm') mapPanel();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); attackHeld = false; });
const stick = $('#stick'); let pointer = null;
function moveStick(e) {
  const r = stick.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
  const len = Math.hypot(dx, dy) || 1, m = Math.min(1, len / 40);
  touch.x = dx / len * m; touch.y = dy / len * m;
  stick.style.setProperty('--dx', touch.x * 30 + 'px'); stick.style.setProperty('--dy', touch.y * 30 + 'px');
}
function releaseStick() { pointer = null; touch.x = touch.y = 0; stick.style.setProperty('--dx', '0px'); stick.style.setProperty('--dy', '0px'); }
stick.addEventListener('pointerdown', e => { pointer = e.pointerId; stick.setPointerCapture(pointer); moveStick(e); });
stick.addEventListener('pointermove', e => { if (e.pointerId === pointer) moveStick(e); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => stick.addEventListener(n, releaseStick));
$('#attack').addEventListener('pointerdown', e => { e.preventDefault(); attackHeld = true; });
['pointerup', 'pointercancel'].forEach(n => $('#attack').addEventListener(n, () => { attackHeld = false; }));
$('#dash').addEventListener('pointerdown', e => { e.preventDefault(); dash(game); });
$('#jump').addEventListener('pointerdown', e => { e.preventDefault(); jump(game); });
let look = null, pinchDistance = 0;
const cameraPointers = new Map();
const pointerGap = () => {
  const points=[...cameraPointers.values()];
  return points.length<2?0:Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);
};
canvas.addEventListener('pointerdown', e => {
  e.preventDefault();canvas.setPointerCapture(e.pointerId);
  cameraPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(cameraPointers.size>=2){look=null;pinchDistance=pointerGap();}
  else look={id:e.pointerId,x:e.clientX,y:e.clientY};
});
canvas.addEventListener('dblclick', e => e.preventDefault());
document.addEventListener('contextmenu', e => { if (e.target.closest('#app')) e.preventDefault(); });
canvas.addEventListener('pointermove', e => {
  if(!cameraPointers.has(e.pointerId))return;
  cameraPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(cameraPointers.size>=2){
    const next=pointerGap();
    if(pinchDistance>0)scene.view.dist=Math.max(5,Math.min(22,scene.view.dist+(pinchDistance-next)*.025));
    pinchDistance=next;return;
  }
  if(!look||look.id!==e.pointerId)return;
  const v=scene.view;
  v.yaw-=(e.clientX-look.x)*.007;
  v.pitch=Math.max(.02,Math.min(.9,v.pitch+(e.clientY-look.y)*.004));
  look.x=e.clientX;look.y=e.clientY;
});
['pointerup','pointercancel','lostpointercapture'].forEach(n=>canvas.addEventListener(n,e=>{
  cameraPointers.delete(e.pointerId);
  if(look?.id===e.pointerId)look=null;
  if(cameraPointers.size<2)pinchDistance=0;
  if(cameraPointers.size===1){const [id,p]=[...cameraPointers.entries()][0];look={id,x:p.x,y:p.y};}
}));
canvas.addEventListener('wheel', e => { scene.view.dist = Math.max(6, Math.min(18, scene.view.dist + e.deltaY * .01)); }, { passive: true });
$('#talk').onclick = interact;
$('#statsBtn').onclick = statsPanel;
$('#coreBtn').onclick = () => corePanel(false);
$('#mapBtn').onclick = mapPanel;
$('#gearBtn').onclick = gearPanel;
$('#journalBtn').onclick = journalPanel;
$('#inventoryBtn').onclick = inventoryPanel;

function frame(now) {
  const dt = Math.min(.04, (now - last) / 1000 || 0); last = now;
  if (game) {
    if (!paused) {
      if (attackHeld) attack(game);
      let x = touch.x, y = touch.y;
      for (const k of keys) if (MOVE[k]) { x += MOVE[k][0]; y += MOVE[k][1]; }
      const sin = Math.sin(scene.view.yaw), cos = Math.cos(scene.view.yaw);
      update(game, { x: -cos * x - sin * y, y: sin * x - cos * y }, dt);
      updateNpcs(dt, game.time);
      const discovered=nearestSettlement(game.player.x,game.player.y);
      if(discovered&&discovered.distance<72&&!game.profile.discovered.includes(discovered.id)){
        const profile=game.profile,region=WORLD.islands.find(i=>i.id===discovered.island);
        const reward=35+(region?.level||0)*3;
        profile.discovered.push(discovered.id);profile.coins+=reward;
        const regionalPlaces=SETTLEMENTS.filter(place=>place.island===discovered.island);
        let message='Discovered '+discovered.name+' · +'+reward+' coins';
        if(regionalPlaces.every(place=>profile.discovered.includes(place.id))&&!profile.completedRegions.includes(discovered.island)){
          profile.completedRegions.push(discovered.island);
          const bonus=250+(region?.level||0)*20;profile.coins+=bonus;
          addMaterial(profile,'corefragment',1);
          message='REGION MAPPED: '+region.name+' · +'+(reward+bonus)+' coins · Core Fragment';
        }
        notify(message);game.changed();
      }
      if (keys.has('q')) scene.view.yaw += dt * 2.2;
      if (keys.has('r')) scene.view.yaw -= dt * 2.2;
      if ((saveClock += dt) > 5) { saveClock = 0; save(); }
    }
    scene.render(game); hud();
  }
  requestAnimationFrame(frame);
}

resize();
const saved = load();
saved ? start(saved) : chooseFighter();
requestAnimationFrame(frame);
