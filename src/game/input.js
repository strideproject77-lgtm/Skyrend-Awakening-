// Keyboard, gamepad and touch input unified into a driver-intent object with
// smooth progressive steering, configurable sensitivity and dead zones.
export class Input {
  constructor(root) {
    this.keys = new Set();
    this.pressed = new Set();
    this.touch = { throttle: 0, brake: 0, steer: 0, steerActive: false };
    this.settings = { steeringSensitivity: 1.0, gamepadDeadzone: 0.12, invertSteer: false, steerAssist: 0.5 };
    this.steer = 0;
    this.gamepadIndex = null;
    this.vibration = 0;
    this.isTouch = matchMedia('(pointer: coarse)').matches;
    this._bindKeyboard();
    this._bindTouch(root);
    addEventListener('gamepadconnected', e => { this.gamepadIndex = e.gamepad.index; });
    addEventListener('gamepaddisconnected', e => { if (this.gamepadIndex === e.gamepad.index) this.gamepadIndex = null; });
  }

  _bindKeyboard() {
    const map = { KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'handbrake', KeyE: 'shiftUp', KeyQ: 'shiftDown' };
    addEventListener('keydown', e => {
      if (e.code === 'Escape' || e.code === 'Enter' || e.code.startsWith('Key') || e.code.startsWith('Arrow') || e.code === 'Space') {
        if (!this.keys.has(e.code)) this.pressed.add(e.code);
      }
      if (map[e.code]) { this.keys.add(map[e.code]); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); }
    });
    addEventListener('keyup', e => this.keys.delete(map[e.code]));
    addEventListener('blur', () => this.keys.clear());
  }

  _bindTouch(root) {
    const wheel = root.querySelector('#touch-wheel');
    const gas = root.querySelector('[data-hold="throttle"]');
    const brake = root.querySelector('[data-hold="brake"]');
    const hb = root.querySelector('[data-hold="handbrake"]');
    if (!wheel || !gas || !brake) return;
    // Steering wheel: horizontal drag on the wheel area, proportional to displacement.
    let activeId = null, startX = 0, startSteer = 0;
    const wheelRadius = () => wheel.getBoundingClientRect().width / 2;
    const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* synthetic or already released pointer */ } };
    wheel.addEventListener('pointerdown', e => { activeId = e.pointerId; startX = e.clientX; startSteer = this.touch.steer; capture(wheel, e.pointerId); });
    wheel.addEventListener('pointermove', e => {
      if (e.pointerId !== activeId) return;
      const dx = (e.clientX - startX) / (wheelRadius() * 0.9);
      this.touch.steer = Math.max(-1, Math.min(1, startSteer + dx * this.settings.steeringSensitivity));
      this.touch.steerActive = true;
    });
    const release = e => { if (e.pointerId === activeId) { activeId = null; this.touch.steerActive = false; } };
    wheel.addEventListener('pointerup', release); wheel.addEventListener('pointercancel', release);
    // Pedals: binary hold, ramped by the car.
    const hold = (el, key) => {
      if (!el) return;
      el.addEventListener('pointerdown', e => { this.touch[key] = 1; capture(el, e.pointerId); el.classList.add('active'); });
      const up = () => { this.touch[key] = 0; el.classList.remove('active'); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
    };
    hold(gas, 'throttle'); hold(brake, 'brake'); hold(hb, 'handbrake');
    // Tilt steering (device orientation), used when enabled in settings.
    this.tilt = { enabled: false, value: 0 };
    window.addEventListener('deviceorientation', e => {
      if (e.gamma !== null) this.tilt.value = Math.max(-1, Math.min(1, (e.gamma - this.tilt.offset) / 25));
    });
  }

  consume(code) { const had = this.pressed.has(code); this.pressed.delete(code); return had; }

  // Returns { throttle, brake, steer, handbrake, shiftUp, shiftDown, gamepad }.
  read(dt) {
    let throttle = 0, brake = 0, left = false, right = false, handbrake = false, shiftUp = false, shiftDown = false;
    let gamepad = null;
    if (this.gamepadIndex !== null && navigator.getGamepads) {
      const gp = navigator.getGamepads()[this.gamepadIndex];
      if (gp && gp.connected) {
        gamepad = gp;
        const dz = this.settings.gamepadDeadzone;
        const axis = gp.axes[0] ?? 0;
        const mag = Math.abs(axis);
        const steerAxis = mag < dz ? 0 : Math.sign(axis) * ((mag - dz) / (1 - dz));
        this.steer = this.settings.invertSteer ? -steerAxis : steerAxis;
        throttle = gp.buttons[7]?.value ?? 0;
        brake = gp.buttons[6]?.value ?? 0;
        handbrake = !!(gp.buttons[0]?.pressed || gp.buttons[5]?.pressed);
        shiftUp = !!gp.buttons[3]?.pressed; shiftDown = !!gp.buttons[2]?.pressed;
        if (gp.buttons[1]?.pressed) this.pressed.add('KeyC');
      }
    }
    if (!gamepad) {
      // Keyboard: ramp steering toward the target for progressive input.
      if (this.keys.has('throttle')) throttle = 1;
      if (this.keys.has('brake')) brake = 1;
      left = this.keys.has('left'); right = this.keys.has('right');
      handbrake = this.keys.has('handbrake');
      const target = (right ? 1 : 0) - (left ? 1 : 0);
      const rate = target !== 0 ? 3.2 * this.settings.steeringSensitivity : 5.5;
      this.steer += MathUtils.clamp(target - this.steer, -rate * dt, rate * dt);
      // Touch overrides when active.
      if (this.touch.steerActive || this.touch.throttle || this.touch.brake) {
        this.steer = this.touch.steerActive ? this.touch.steer : this.steer;
        throttle = Math.max(throttle, this.touch.throttle);
        brake = Math.max(brake, this.touch.brake);
        handbrake = handbrake || !!this.touch.handbrake;
        if (!this.touch.steerActive && !this.keys.has('left') && !this.keys.has('right')) this.steer += MathUtils.clamp(0 - this.steer, -6 * dt, 6 * dt);
      }
      if (this.tilt.enabled) this.steer = this.tilt.value * this.settings.steeringSensitivity;
    }
    shiftUp = shiftUp || this.consume('KeyE');
    shiftDown = shiftDown || this.consume('KeyQ');
    return { throttle, brake, steer: this.steer, handbrake, shiftUp, shiftDown, gamepad };
  }

  // Rumble helper; strength 0..1.
  rumble(strength, ms = 120) {
    if (this.gamepadIndex === null) return;
    const gp = navigator.getGamepads?.()[this.gamepadIndex];
    gp?.vibrationActuator?.playEffect?.('dual-rumble', { startDelay: 0, duration: ms, weakMagnitude: strength, strongMagnitude: strength });
  }
}

const MathUtils = { clamp: (v, a, b) => Math.max(a, Math.min(b, v)) };
