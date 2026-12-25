// NPC positions and the 2D minimap / world map.
import { WORLD } from './world.js';

// Quest masters stand next to each island landmark; the Core dealer lives in the first village.
export const NPCS = [
  ...WORLD.landmarks.map((l, i) => ({ type: 'quest', island: WORLD.islands[i].id, x: l.x - 110, y: l.y + 10, name: 'Quest Master' })),
  { type: 'dealer', x: WORLD.landmarks[0].x + 130, y: WORLD.landmarks[0].y + 20, name: 'Core Dealer' }
];

export function drawMap(ctx, game, w, h, detailed) {
  const sx = w / WORLD.width, sy = h / WORLD.height, TAU = Math.PI * 2;
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#0d3b56'; ctx.fillRect(0, 0, w, h);
  for (const i of WORLD.islands) {
    ctx.fillStyle = game.profile.seen.includes(i.id) ? i.color : '#3c4a5c';
    ctx.beginPath(); ctx.ellipse(i.x * sx, i.y * sy, i.rx * sx, i.ry * sy, 0, 0, TAU); ctx.fill();
    if (detailed) {
      ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.max(9, w / 55)}px system-ui`; ctx.textAlign = 'center';
      ctx.fillText(`${i.name} (${i.level}+)`, i.x * sx, i.y * sy);
    }
  }
  ctx.fillStyle = '#ffe45e'; ctx.beginPath(); ctx.arc(game.player.x * sx, game.player.y * sy, detailed ? 6 : 3, 0, TAU); ctx.fill();
}
