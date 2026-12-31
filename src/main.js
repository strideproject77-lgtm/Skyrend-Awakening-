// Boot: load with a progress bar, then run the game on the renderer's animation loop.
import { Game } from './game/game.js';
import { initGarageUI } from './ui/garage.js';
import './style.css';
import './ui/modals.css';

function boot() {
  const root = document.querySelector('#app');
  const fail = error => {
    console.error(error);
    const el = root.querySelector('#loading') ?? root;
    el.hidden = false;
    el.innerHTML = '<h1>SHINKAI</h1><p></p><button onclick="location.reload()">RELOAD</button>';
    el.querySelector('p').textContent = `Something went wrong: ${error?.message ?? error}`;
  };
  const text = root.querySelector('#loading-text');
  const fill = root.querySelector('#loading-fill');
  const paint = () => new Promise(resolve => { requestAnimationFrame(() => setTimeout(resolve, 0)); setTimeout(resolve, 120); });
  const progress = async (label, percent) => { text.textContent = `${label}… ${percent}%`; fill.style.width = `${percent}%`; await paint(); };
  const t0 = performance.now();
  Game.create(root, progress).then(game => {
    root.querySelector('#loading').hidden = true;
    game.garageUI = initGarageUI(game);
    document.body.classList.toggle('weather-rain', game.profile.settings.weather === 'rain');
    root.querySelector('#title-car').textContent = game.visual ? `${game.profile.cars[game.profile.selected] ? '' : ''}${game.car.spec.maker} ${game.car.spec.model}` : '';
    document.body.classList.toggle('touch-device', game.input.isTouch);
    if (!game.params.has('debug')) game.hud.showScreen('title');
    let last = performance.now(), failed = false;
    game.engine.renderer.setAnimationLoop(() => {
      if (failed) return;
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      try { game.frame(dt); } catch (error) { failed = true; fail(error); }
    });
    window.__SHINKAI__ = Object.freeze({ snapshot: () => game.diagnostics(), loadMs: performance.now() - t0 });
    if (new URLSearchParams(location.search).has('debug')) window.__game = game;
    for (const type of ['gesturestart', 'dblclick', 'contextmenu', 'selectstart']) document.addEventListener(type, e => e.preventDefault(), { passive: false });
    root.querySelector('#view').addEventListener('webglcontextlost', e => { e.preventDefault(); failed = true; fail(new Error('The graphics context was lost. Reload to continue.')); });
  }).catch(fail);
}
boot();
