import { VEHICLES, MAKERS, UPGRADES, MAX_LEVEL, effectiveSpec, performanceIndex, fullName, getVehicle } from '../vehicle/specs.js';
import { upgradeCost, resaleValue, level } from '../game/save.js';
import { EVENTS } from '../game/race.js';
import { LANDMARKS, DISTRICTS, HALF } from '../world/layout.js';
import { WEATHER } from '../game/environment.js';

export const SHELL = `
<canvas id="view" tabindex="0" aria-label="SHINKAI driving world"></canvas>
<div id="loading"><h1>SHINKAI</h1><p id="loading-text">Building the peninsula…</p></div>
<div id="hud" hidden>
  <div class="topleft"><canvas id="minimap" width="180" height="180"></canvas><div><b id="district"></b><span id="wallet"></span></div></div>
  <div class="topright"><button data-ui="map">MAP</button><button data-ui="camera">CAM</button><button data-ui="reset">RESET</button><button data-ui="pause">MENU</button></div>
  <div id="race" hidden><b id="race-pos"></b><span id="race-lap"></span><span id="race-time"></span></div>
  <div id="banner"></div><div id="toast"></div><div id="drift"></div>
  <div class="cluster">
    <canvas id="dial" width="220" height="220"></canvas>
    <div class="readout"><strong id="speed">0</strong><small id="unit">KM/H</small><em id="gear">1</em><span id="rpm">0</span></div>
  </div>
  <div class="touch">
    <div class="steer-pad" aria-label="Steering"><span>◀</span><i></i><span>▶</span></div>
    <div class="pedals"><button data-hold="handbrake">DRIFT</button><button data-hold="brake">BRAKE</button><button data-hold="throttle" class="go">GAS</button></div>
  </div>
</div>
<div id="menu" hidden></div>`;

const money = n => `${Math.round(n).toLocaleString('en-US')} CR`;
const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
export { money, clock };

export class UI {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.$ = id => root.querySelector(`#${id}`);
    this.screen = null;
    this.menu = this.$('menu');
    this.menu.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      this.game.action(b.dataset.act, b.dataset.arg);
    });
    this.menu.addEventListener('input', e => {
      const el = e.target.closest('[data-set]');
      if (el) this.game.change(el.dataset.set, el.type === 'checkbox' ? el.checked : el.value, e.type);
    });
    root.querySelectorAll('[data-ui]').forEach(b => b.addEventListener('click', () => { this.game.input.press(b.dataset.ui); b.blur(); }));
  }

  show(name) {
    const scroll = this.screen === name ? this.menu.querySelector('.panel')?.scrollTop : 0;
    this.screen = name;
    this.menu.hidden = !name;
    this.menu.className = name ?? '';
    if (!name) { this.menu.innerHTML = ''; this.$('view').focus({ preventScroll: true }); return; }
    this.menu.innerHTML = this[name]();
    const panel = this.menu.querySelector('.panel');
    if (panel && scroll) panel.scrollTop = scroll;
    if (name === 'map') this.bindMap();
  }

  refresh() { if (this.screen) this.show(this.screen); }

  title() {
    return `<div class="panel hero"><h1>SHINKAI</h1><p>Open-road driving on the Shinkai peninsula</p>
      <button class="primary" data-act="drive">START DRIVING</button>
      <button data-act="open" data-arg="garage">GARAGE &amp; DEALERSHIP</button>
      <button data-act="open" data-arg="events">RACE EVENTS</button>
      <button data-act="open" data-arg="settings">SETTINGS</button>
      <small>WASD / arrows drive · Space drift · C camera · M map · R reset · Esc menu · gamepad supported</small></div>`;
  }

  pause() {
    const p = this.game.profile;
    return `<div class="panel hero"><h2>PAUSED</h2><p>Driver level ${level(p.xp)} · ${money(p.credits)} · ${(p.odometer / 1000).toFixed(1)} km driven</p>
      <button class="primary" data-act="resume">RESUME</button>
      ${this.game.race ? '<button data-act="quit-race">ABANDON RACE</button>' : '<button data-act="open" data-arg="garage">GARAGE</button><button data-act="open" data-arg="events">EVENTS</button>'}
      <button data-act="open" data-arg="map">MAP</button><button data-act="open" data-arg="settings">SETTINGS</button></div>`;
  }

  events() {
    const rec = this.game.profile.records;
    return `<div class="panel"><header><h2>RACE EVENTS</h2><button data-act="back">✕</button></header><div class="cards">${EVENTS.map(e => `
      <article><small>${e.kind} · ${e.laps} lap${e.laps > 1 ? 's' : ''} · ${e.rivals} rivals</small><h3>${e.name}</h3>
      <p>Winner: ${money(e.reward)}${rec[e.id] ? ` · best ${clock(rec[e.id])}` : ''}</p><button class="primary" data-act="race" data-arg="${e.id}">RACE</button></article>`).join('')}</div></div>`;
  }

  garage() {
    const g = this.game, p = g.profile, id = g.viewing, v = getVehicle(id), owned = p.cars[id];
    const spec = effectiveSpec(v, owned), tab = g.garageTab;
    const bar = (label, value, max) => `<div class="stat"><span>${label}</span><i><b style="width:${Math.min(100, (value / max) * 100)}%"></b></i></div>`;
    const list = VEHICLES.map(c => `<button data-act="view" data-arg="${c.id}" class="${c.id === id ? 'on' : ''}"><b>${fullName(c)}</b><small>${c.className} · ${p.cars[c.id] ? (p.selected === c.id ? 'DRIVING' : 'OWNED') : money(c.price)}</small></button>`).join('');
    let body = `<p>${MAKERS[v.maker].origin} ${v.className.toLowerCase()} · ${Math.round(spec.power)} hp · ${Math.round(spec.torque)} Nm · ${Math.round(spec.mass)} kg · ${spec.drive.toUpperCase()} · PI ${performanceIndex(spec)}</p>
      ${bar('Power', spec.power / spec.mass, 0.7)}${bar('Grip', spec.grip - 0.8, 0.75)}${bar('Braking', spec.brake, 1.6)}${bar('Aero', spec.downforce, 4)}`;
    if (!owned) body += `<button class="primary" data-act="buy" data-arg="${id}" ${p.credits < v.price ? 'disabled' : ''}>BUY · ${money(v.price)}</button>`;
    else {
      const tabs = ['overview', 'paint', 'body', 'upgrades', 'tuning'].map(t => `<button data-act="tab" data-arg="${t}" class="${t === tab ? 'on' : ''}">${t}</button>`).join('');
      body += `<nav>${tabs}</nav>`;
      const swatch = (field, c) => `<button class="swatch ${owned[field] === c ? 'on' : ''}" style="background:#${c.toString(16).padStart(6, '0')}" data-act="${field}" data-arg="${c}" aria-label="colour"></button>`;
      const choice = (field, values) => values.map(x => `<button data-act="${field}" data-arg="${x}" class="${owned[field] === x ? 'on' : ''}">${x}</button>`).join('');
      if (tab === 'overview') body += `${p.selected === id ? '<button disabled>CURRENT CAR</button>' : `<button class="primary" data-act="select" data-arg="${id}">DRIVE THIS CAR</button>`}
        <button data-act="sell" data-arg="${id}" ${Object.keys(p.cars).length < 2 ? 'disabled' : ''}>SELL · ${money(resaleValue(p, id))}</button>`;
      if (tab === 'paint') body += `<h4>Body colour</h4><div class="row">${[v.colour, 0xd7261e, 0xf2b705, 0x1456c8, 0x0f4a36, 0x6a1fb0, 0xff6a00, 0xe8ecef, 0x8d959d, 0x141518, 0x12b5b0, 0xd9467a].map(c => swatch('colour', c)).join('')}
        <input type="color" data-set="customColour" value="#${owned.colour.toString(16).padStart(6, '0')}" aria-label="Custom colour"></div><h4>Finish</h4><div class="row">${choice('finish', ['metallic', 'gloss', 'matte', 'chrome'])}</div>`;
      if (tab === 'body') body += `<h4>Wheels</h4><div class="row">${choice('rim', ['five', 'six', 'multi', 'split', 'turbine', 'beadlock'])}</div>
        <h4>Wheel colour</h4><div class="row">${[0x9aa4ad, 0x22252a, 0xc9a227, 0xf0f0ee, 0x8a1c1c].map(c => swatch('rimColour', c)).join('')}</div>
        <h4>Rear aero</h4><div class="row">${choice('spoiler', ['none', 'lip', 'wing', 'roof'])}</div>
        <label>Ride height<input type="range" min="-0.03" max="0.09" step="0.01" value="${owned.ride}" data-set="ride"></label>`;
      if (tab === 'upgrades') body += Object.entries(UPGRADES).map(([k, u]) => {
        const l = owned.upgrades[k], cost = l < MAX_LEVEL ? upgradeCost(id, k, l) : 0;
        return `<div class="upgrade"><div><b>${u.label}</b><small>${u.note} · level ${l}/${MAX_LEVEL}</small></div><button data-act="upgrade" data-arg="${k}" ${l >= MAX_LEVEL || p.credits < cost ? 'disabled' : ''}>${l >= MAX_LEVEL ? 'MAX' : money(cost)}</button></div>`;
      }).join('');
      if (tab === 'tuning') body += [['finalDrive', 'Final drive (short ↔ long: higher accelerates harder)', 0.8, 1.2, 0.02], ['stiffness', 'Suspension stiffness', 0.7, 1.4, 0.05], ['brakeBias', 'Front brake bias', 0.5, 0.75, 0.01], ['downforce', 'Downforce', 0.5, 1.6, 0.05], ['diff', 'Differential lock', 0, 1, 0.05]]
        .map(([k, label, min, max, step]) => `<label>${label} <em>${(+owned.tune[k]).toFixed(2)}</em><input type="range" min="${min}" max="${max}" step="${step}" value="${owned.tune[k]}" data-set="tune.${k}"></label>`).join('');
    }
    return `<div class="list">${list}</div><div class="panel"><header><div><h2>${fullName(v)}</h2><small>${money(p.credits)}</small></div><button data-act="back">✕</button></header>${body}</div>`;
  }

  settings() {
    const s = this.game.profile.settings;
    const select = (key, label, options) => `<label>${label}<select data-set="${key}">${options.map(([v, t]) => `<option value="${v}" ${String(s[key]) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    const check = (key, label) => `<label class="check"><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}> ${label}</label>`;
    return `<div class="panel"><header><h2>SETTINGS</h2><button data-act="back">✕</button></header>
      ${select('quality', 'Graphics', [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}
      ${select('weather', 'Weather', Object.entries(WEATHER).map(([k, w]) => [k, w.label]))}
      ${select('timeOfDay', 'Time of day', [['cycle', 'Day cycle'], ['dawn', 'Dawn'], ['noon', 'Noon'], ['sunset', 'Sunset'], ['night', 'Night']])}
      ${select('units', 'Speed units', [['kmh', 'km/h'], ['mph', 'mph']])}
      <label>Volume<input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-set="volume"></label>
      ${check('autoGears', 'Automatic gearbox (off: Q / E)')}${check('abs', 'Anti-lock brakes')}${check('tcs', 'Traction control (off for big drifts)')}${check('stability', 'Stability and counter-steer assist')}</div>`;
  }

  map() {
    return `<div class="panel wide"><header><div><h2>PENINSULA MAP</h2><small>Tap a discovered place to fast travel</small></div><button data-act="back">✕</button></header><canvas id="bigmap" width="900" height="900"></canvas></div>`;
  }

  bindMap() {
    const canvas = this.menu.querySelector('#bigmap'), ctx = canvas.getContext('2d'), k = canvas.width / (HALF * 2);
    const P = (x, z) => [(x + HALF) * k, (z + HALF) * k];
    ctx.drawImage(this.game.mapImage, 0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center'; ctx.font = '600 17px system-ui';
    for (const d of DISTRICTS) { ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillText(d.name.toUpperCase(), ...P(d.x, d.z - 90)); }
    for (const l of LANDMARKS) {
      const found = this.game.profile.discovered.includes(l.id), [x, y] = P(l.x, l.z);
      ctx.fillStyle = found ? '#29d3c4' : '#6b7480'; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(found ? l.name : '?', x, y + 27);
    }
    const c = this.game.car, [x, y] = P(c.p[0], c.p[2]);
    ctx.save(); ctx.translate(x, y); ctx.rotate(-c.heading);
    ctx.fillStyle = '#ffb020'; ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(10, 11); ctx.lineTo(-10, 11); ctx.fill(); ctx.restore();
    canvas.addEventListener('click', e => {
      const r = canvas.getBoundingClientRect(), wx = ((e.clientX - r.left) / r.width) * HALF * 2 - HALF, wz = ((e.clientY - r.top) / r.height) * HALF * 2 - HALF;
      const hit = LANDMARKS.find(l => Math.hypot(l.x - wx, l.z - wz) < 90 && this.game.profile.discovered.includes(l.id));
      if (hit) this.game.action('travel', hit.id);
    });
  }

  toast(text) {
    const el = this.$('toast');
    el.textContent = text; el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  dial(rpm, redline) {
    const ctx = (this.dialCtx ??= this.$('dial').getContext('2d'));
    ctx.clearRect(0, 0, 220, 220);
    const start = Math.PI * 0.75, span = Math.PI * 1.5, k = Math.min(1, rpm / redline);
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.beginPath(); ctx.arc(110, 110, 96, start, start + span); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,60,60,.55)'; ctx.beginPath(); ctx.arc(110, 110, 96, start + span * 0.88, start + span); ctx.stroke();
    ctx.strokeStyle = k > 0.88 ? '#ff4a4a' : '#29d3c4'; ctx.beginPath(); ctx.arc(110, 110, 96, start, start + span * k); ctx.stroke();
  }

  minimap(car, markers) {
    const ctx = (this.miniCtx ??= this.$('minimap').getContext('2d'));
    const img = this.game.mapImage, k = img.width / (HALF * 2), view = 520 * k;
    ctx.save();
    ctx.clearRect(0, 0, 180, 180);
    ctx.beginPath(); ctx.arc(90, 90, 88, 0, 7); ctx.clip();
    ctx.fillStyle = '#123'; ctx.fillRect(0, 0, 180, 180);
    ctx.translate(90, 90); ctx.rotate(car.heading); ctx.scale(180 / view, 180 / view);
    ctx.translate(-(car.p[0] + HALF) * k, -(car.p[2] + HALF) * k);
    ctx.drawImage(img, 0, 0);
    for (const m of markers) { ctx.fillStyle = m.colour; ctx.beginPath(); ctx.arc((m.x + HALF) * k, (m.z + HALF) * k, m.r * k, 0, 7); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = '#ffb020'; ctx.beginPath(); ctx.moveTo(90, 80); ctx.lineTo(97, 98); ctx.lineTo(83, 98); ctx.fill();
  }
}
