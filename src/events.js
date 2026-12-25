// Dynamic wilderness encounters. Events only begin away from settlement safe zones.
import { WORLD, REGIONS, islandAt, clampWorld } from './world.js';
import { SETTLEMENTS } from './atlas.js';
import { gainXp, derived } from './combat.js';

const EVENT_TYPES = [
  {name:'Rift Surge',enemy:'Rift Stalker',goal:'Defeat the rift guards',reward:260,xp:180,color:'#b79cff'},
  {name:'Bandit Ambush',enemy:'Veteran Raider',goal:'Break the ambush',reward:220,xp:150,color:'#ff9b75'},
  {name:'Soulstorm',enemy:'Hollow Acolyte',goal:'Disperse the corrupted souls',reward:310,xp:210,color:'#75dce8'}
];

export function startWorldEvent(game,islandId= islandAt(game.player.x,game.player.y)?.id,origin=game.player) {
  if(game.worldEvent?.status==='active')return null;
  const island=WORLD.islands.find(i=>i.id===islandId);
  if(!island)return null;
  const type=EVENT_TYPES[game.eventSequence%EVENT_TYPES.length];
  const id='event-'+(++game.eventSequence);
  const enemies=[];
  for(let i=0;i<5;i++){
    const angle=i/5*Math.PI*2+.35;
    const radius=150+(i%2)*75;
    const point=clampWorld(origin.x+Math.cos(angle)*radius,origin.y+Math.sin(angle)*radius);
    const level=island.level+3;
    const hp=Math.round((62+level*12)*2.1);
    const enemy={
      island:island.id,name:type.enemy+' '+(i+1),boss:false,elite:true,eventId:id,level,
      x:point.x,y:point.y,homeX:point.x,homeY:point.y,hp,maxHp:hp,
      damage:(7+level)*1.2,alive:true,respawn:0,windup:0,cooldown:.65+i*.17,
      slow:0,flash:0,facing:0,moving:false,patrolPhase:i*1.2,patrolRadius:28
    };
    enemies.push(enemy);game.enemies.push(enemy);
  }
  game.worldEvent={id,island:island.id,name:type.name,enemy:type.enemy,goal:type.goal,color:type.color,
    reward:type.reward+island.level*12,xp:type.xp+island.level*8,remaining:95,defeated:0,target:enemies.length,status:'active'};
  game.notify('WORLD EVENT: '+type.name);
  return game.worldEvent;
}

function safeSettlementDistance(player) {
  let nearest=Infinity;
  for(const place of SETTLEMENTS)nearest=Math.min(nearest,Math.hypot(player.x-place.x,player.y-place.y));
  return nearest;
}

export function updateWorldEvents(game,dt) {
  const event=game.worldEvent;
  if(event?.status==='active'){
    event.remaining=Math.max(0,event.remaining-dt);
    if(event.remaining<=0){
      event.status='failed';event.remaining=4;
      game.notify('WORLD EVENT FAILED: '+event.name);
    }
    return;
  }
  if(event){
    event.remaining-=dt;
    if(event.remaining<=0){
      game.enemies=game.enemies.filter(e=>e.eventId!==event.id);
      game.worldEvent=null;game.nextEventAt=game.time+105;
    }
    return;
  }
  if(game.time<game.nextEventAt)return;
  const island=islandAt(game.player.x,game.player.y);
  if(!island||safeSettlementDistance(game.player)<470){
    game.nextEventAt=game.time+12;return;
  }
  startWorldEvent(game,island.id,game.player);
}

export function recordEventDefeat(game,enemy) {
  const event=game.worldEvent;
  if(!event||event.status!=='active'||enemy.eventId!==event.id)return false;
  event.defeated++;
  if(event.defeated>=event.target){
    event.status='complete';event.remaining=5;
    game.profile.coins+=event.reward;
    const levels=gainXp(game.profile,event.xp);
    if(levels){const stats=derived(game.profile);game.player.hp=stats.maxHp;game.player.essence=stats.maxEssence;}
    game.notify('EVENT COMPLETE: +'+event.reward+' coins');
    game.changed();
  }
  return true;
}

export function eventTypes() { return EVENT_TYPES.map(({name,enemy,goal})=>({name,enemy,goal})); }
