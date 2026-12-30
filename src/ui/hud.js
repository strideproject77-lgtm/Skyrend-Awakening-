// HUD, minimap, touch controls and the title / pause screens.
import { CAR_SPECS, fullName } from '../game/cars.js';

const $ = (sel, root = document) => root.querySelector(sel);

export class HUD {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.screen = 'title';
    this.el = {
      speed: $('#speed', root), unit: $('#unit', root), gear: $('#gear', root), rpm: $('#rpm-fill', root), rpmText: $('#rpm-text', root),
      car: $('#car-name', root), clock: $('#clock', root), drift: $('#drift', root), toast: $('#toast', root), stats: $('#stats', root),
      minimap: $('#minimap', root), banner: $('#banner', root), hint: $('#hint', root)
    };
    this.mm = this.el.minimap.getContext('2d');
    this.toastTimer = 0;
    this.showScreen('title');
    this.el.car.textContent = fullName(game.profile.selected);
    root.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => this.action(b.dataset.act, b.dataset.arg)));
    this.mapOpen = false;
  }

  action(act, arg) {
    const g = this.game;
    switch (act) {
      case 'drive': case 'resume': g.resume(); break;
      case 'pause': g.pause(); break;
      case 'camera': g.rig.cycle(); break;
      case 'reset': g.resetCar(); break;
      case 'quality': g.profile.settings.quality = arg; g.save(); location.reload(); break;
    }
  }

  showScreen(name) {
    this.screen = name;
    for (const s of ['title', 'pause']) this.root.querySelector(`#${s}`).hidden = s !== name;
    this.root.querySelector('#hud').hidden = name === 'title';
    this.root.querySelector('#touch').hidden = !(name === null && this.game.input?.isTouch);
  }

  toggleMap() { this.mapOpen = !this.mapOpen; this.el.minimap.classList.toggle('large', this.mapOpen); }

  toast(text) { this.el.toast.textContent = text; this.el.toast.classList.add('show'); this.toastTimer = 3; }

  update(dt) {
    const g = this.game, c = g.car;
    if (this.toastTimer > 0) { this.toastTimer -= dt; if (this.toastTimer <= 0) this.el.toast.classList.remove('show'); }
    if (this.screen === 'title') { this.drawMinimap(); return; }
    const mph = g.profile.settings.units === 'mph';
    this.el.speed.textContent = Math.round(c.speedKmh * (mph ? 0.621371 : 1));
    this.el.unit.textContent = mph ? 'MPH' : 'KM/H';
    this.el.gear.textContent = c.reversing ? 'R' : c.spec.electric ? 'D' : c.gear;
    const rpmFrac = Math.min(1, c.rpm / c.spec.redline);
    this.el.rpm.style.width = `${rpmFrac * 100}%`;
    this.el.rpm.classList.toggle('redline', rpmFrac > 0.92);
    this.el.rpmText.textContent = c.spec.electric ? `${Math.round(c.rpm / 1000)}kW`.replace('kW', '') : `${Math.round(c.rpm / 100) * 100}`;
    const h = Math.floor(g.sky.hour), m = Math.floor((g.sky.hour % 1) * 60);
    this.el.clock.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    this.el.drift.textContent = g.drift.score > 40 ? `DRIFT ${Math.round(g.drift.score)}` : '';
    this.drawMinimap();
    if (g.showStats) {
      const s = g.engine.stats;
      this.el.stats.hidden = false;
      this.el.stats.textContent = `${s.backend} · ${s.quality} · ${s.fps} fps · ${s.draws} draws · ${(s.tris / 1000).toFixed(0)}k tris · scale ${s.scale} · cpu ${s.cpuMs} ms`;
    } else this.el.stats.hidden = true;
  }

  drawMinimap() {
    const g = this.game, c = g.car;
    const canvas = this.el.minimap;
    const size = canvas.width;
    const ctx = this.mm;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(10,16,22,0.72)';
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.fill();
    const scale = this.mapOpen ? size / 2600 : size / 700;
    const cx = c.position.x, cz = c.position.z;
    const toMap = (x, z) => [size / 2 + (x - cx) * scale, size / 2 + (z - cz) * scale];
    ctx.save();
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = 'rgba(220,225,230,0.85)'; ctx.lineWidth = Math.max(2, 8 * scale * 4);
    ctx.lineCap = 'round';
    for (const road of g.world.roads) {
      ctx.beginPath();
      road.samples.forEach((s, i) => { const [x, y] = toMap(s.x, s.z); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      if (road.closed) ctx.closePath();
      ctx.stroke();
    }
    // Player arrow.
    const [px, py] = toMap(cx, cz);
    ctx.translate(px, py);
    ctx.rotate(-c.heading);
    ctx.fillStyle = '#ffb347';
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 4); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
