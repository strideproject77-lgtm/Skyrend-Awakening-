import { HALF } from '../world/layout.js';
import { SURFACE } from '../world/terrain.js';

export function renderMapImage(terrain, size = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(size, size), k = (HALF * 2) / size;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i * k - HALF, z = j * k - HALF, h = terrain.groundHeight(x, z), s = terrain.surfaceAt(x, z);
    let c = h < 0 ? [22, 62, 88] : s === SURFACE.SAND ? [176, 152, 105] : s === SURFACE.SNOW ? [215, 222, 228] : s === SURFACE.ROCK ? [105, 100, 92] : s === SURFACE.PAVEMENT ? [95, 98, 102] : [58, 90, 56];
    if (h >= 0) { const shade = Math.max(0.65, Math.min(1.35, 1 + (h - terrain.groundHeight(x + 9, z + 9)) * 0.045)); c = c.map(v => v * shade); }
    image.data.set([c[0], c[1], c[2], 255], (j * size + i) * 4);
  }
  ctx.putImageData(image, 0, 0);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const road of terrain.roads) {
    ctx.strokeStyle = road.type === 'dirt' ? '#b98d5c' : road.type === 'highway' ? '#f1e7c8' : '#c6cbd0';
    ctx.lineWidth = Math.max(3, (road.width / k) * 0.8);
    ctx.beginPath();
    road.samples.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo']((p[0] + HALF) / k, (p[2] + HALF) / k));
    if (road.closed) ctx.closePath();
    ctx.stroke();
  }
  return canvas;
}
