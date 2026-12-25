// Atlas-driven NPC population, regional patrols and world-map rendering.
import { WORLD, islandAt, distance } from './world.js';
import { SETTLEMENTS, buildSettlementNpcs } from './atlas.js';

export const NPCS = buildSettlementNpcs();

export function updateNpcs(dt, time) {
  for (const npc of NPCS) {
    const radius = npc.patrol || 24;
    const phase = time * (npc.type === 'guard' || npc.type === 'scout' ? .23 : .34) + npc.phase;
    const nextX = npc.homeX + Math.cos(phase) * radius;
    const nextY = npc.homeY + Math.sin(phase * .78) * radius * .62;
    npc.moving = Math.hypot(nextX - npc.x, nextY - npc.y) > .025;
    if (npc.moving) npc.facing = Math.atan2(nextY - npc.y, nextX - npc.x);
    npc.x = nextX; npc.y = nextY;
  }
}

export function drawMap(ctx, game, w, h, detailed) {
  const sx = w / WORLD.width, sy = h / WORLD.height, TAU = Math.PI * 2;
  ctx.clearRect(0, 0, w, h);
  const sea = ctx.createLinearGradient(0,0,w,h);
  sea.addColorStop(0,'#092b49'); sea.addColorStop(.55,'#0b4964'); sea.addColorStop(1,'#102e50');
  ctx.fillStyle = sea; ctx.fillRect(0,0,w,h);
  ctx.save();
  ctx.globalAlpha=.12; ctx.strokeStyle='#b8edff'; ctx.lineWidth=1;
  for(let x=0;x<w;x+=Math.max(18,w/22)){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
  for(let y=0;y<h;y+=Math.max(18,h/18)){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
  ctx.restore();
  for (const island of WORLD.islands) {
    const discovered=game.profile.seen.includes(island.id);
    const x=island.x*sx,y=island.y*sy,rx=island.rx*sx,ry=island.ry*sy;
    ctx.save(); ctx.translate(x,y); ctx.scale(1.05,1.05);
    ctx.fillStyle='#061d2d'; ctx.beginPath(); ctx.ellipse(0,0,rx*1.06,ry*1.06,0,0,TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle=discovered?island.color:'#34485b';
    ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,TAU);ctx.fill();
    ctx.strokeStyle=discovered?(island.accent||'#d9f5ff'):'#617184';ctx.lineWidth=Math.max(1,w/480);
    ctx.stroke();
    if(detailed){
      ctx.fillStyle='#ffffff';ctx.font=`800 ${Math.max(10,w/55)}px system-ui`;ctx.textAlign='center';
      ctx.shadowColor='#061321';ctx.shadowBlur=5;
      ctx.fillText(island.name,x,y-ry*.66);
      ctx.font=`600 ${Math.max(8,w/90)}px system-ui`;ctx.fillText(`LEVEL ${island.level}+`,x,y-ry*.66+14);
      ctx.shadowBlur=0;
    }
  }
  for(const place of SETTLEMENTS){
    const x=place.x*sx,y=place.y*sy,known=game.profile.seen.includes(place.island);
    if(!known&&!detailed) continue;
    const size=place.kind==='capital'?5:place.kind==='dungeon'?4:3;
    ctx.fillStyle=place.kind==='dungeon'?'#ff7b74':place.kind==='shrine'?'#d6a8ff':place.kind==='outpost'?'#ffc66d':'#f4f1df';
    ctx.beginPath();ctx.arc(x,y,size*(detailed?1.25:1),0,TAU);ctx.fill();
    if(detailed){ctx.font='600 10px system-ui';ctx.textAlign='left';ctx.fillStyle='#fff';ctx.fillText(place.name,x+7,y+3);}
  }
  if(game.profile.quest){
    const q=SETTLEMENTS.find(s=>s.island===game.profile.quest.island&&s.kind==='capital');
    if(q){ctx.strokeStyle='#ffd166';ctx.lineWidth=2;ctx.beginPath();ctx.arc(q.x*sx,q.y*sy,10,0,TAU);ctx.stroke();}
  }
  const p=game.player,px=p.x*sx,py=p.y*sy;
  ctx.fillStyle='#ffe45e';ctx.strokeStyle='#241b3d';ctx.lineWidth=2;
  ctx.beginPath();ctx.arc(px,py,detailed?6:3.5,0,TAU);ctx.fill();ctx.stroke();
  if(detailed){
    ctx.save();ctx.translate(px,py);ctx.rotate(p.facing);
    ctx.fillStyle='#fff5bc';ctx.beginPath();ctx.moveTo(12,0);ctx.lineTo(-5,-5);ctx.lineTo(-5,5);ctx.closePath();ctx.fill();ctx.restore();
  }
}

export function nearestNpc(player,range=125) {
  let best=null,bestDistance=range;
  for(const npc of NPCS){
    const d=distance(player,npc);
    if(d<bestDistance){best=npc;bestDistance=d;}
  }
  return best;
}
export function npcsAtSettlement(settlementId) {
  return NPCS.filter(npc=>npc.settlement===settlementId);
}
export function settlementServiceSummary(settlementId) {
  return npcsAtSettlement(settlementId).map(npc=>({id:npc.id,type:npc.type,name:npc.name,title:npc.title}));
}
