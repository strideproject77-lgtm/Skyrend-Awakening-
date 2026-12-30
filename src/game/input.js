import { clamp } from '../core/math.js';

const KEYS = {
  KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right', Space: 'handbrake', KeyE: 'shiftUp', KeyQ: 'shiftDown',
  KeyC: 'camera', KeyR: 'reset', KeyM: 'map', Escape: 'pause', KeyP: 'pause', KeyG: 'garage', KeyL: 'lights', Enter: 'interact'
};

export class Input {
  constructor(root) {
    this.held = new Set();
    this.pressed = new Set();
    this.pointers = new Map();
    this.steerTouch = null;
    this.steerValue = 0;
    this.padPrevious = [];
    addEventListener('keydown', e => {
      const action = KEYS[e.code];
      if (!action || e.target.matches?.('input, select')) return;
      e.preventDefault();
      if (!e.repeat) this.pressed.add(action);
      this.held.add(e.code);
    });
    addEventListener('keyup', e => this.held.delete(e.code));
    const clear = () => { this.held.clear(); this.pointers.clear(); this.steerTouch = null; };
    addEventListener('blur', clear);
    document.addEventListener('visibilitychange', () => document.hidden && clear());

    for (const button of root.querySelectorAll('[data-hold]')) {
      button.addEventListener('pointerdown', e => {
        e.preventDefault();
        button.setPointerCapture?.(e.pointerId);
        this.pointers.set(e.pointerId, button.dataset.hold);
        button.classList.add('pressed');
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, e => { this.pointers.delete(e.pointerId); button.classList.remove('pressed'); });
    }
    // Analogue steering slider for touch screens.
    const pad = root.querySelector('.steer-pad'), knob = pad.querySelector('i');
    const move = e => {
      const r = pad.getBoundingClientRect();
      this.steerTouch = clamp(((e.clientX - r.left) / r.width - 0.5) * 2.5, -1, 1);
      knob.style.transform = `translateX(${this.steerTouch * r.width * 0.34}px)`;
    };
    let active = null;
    pad.addEventListener('pointerdown', e => { e.preventDefault(); active = e.pointerId; pad.setPointerCapture?.(e.pointerId); move(e); });
    pad.addEventListener('pointermove', e => e.pointerId === active && move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, e => {
      if (e.pointerId !== active) return;
      active = null; this.steerTouch = null; knob.style.transform = '';
    });
  }

  // One-shot actions are consumed once per frame.
  consume(action) { return this.pressed.delete(action); }
  press(action) { this.pressed.add(action); }

  read(dt) {
    const down = new Set([...Array.from(this.held, code => KEYS[code]), ...this.pointers.values()]);
    let throttle = Number(down.has('throttle')), brake = Number(down.has('brake'));
    let handbrake = down.has('handbrake');
    const digital = Number(down.has('right')) - Number(down.has('left'));
    // Keys ramp in so a tap is a small correction.
    this.steerValue = digital ? clamp(this.steerValue + digital * dt * (Math.sign(this.steerValue) === -digital ? 9 : 3.6), -1, 1) : this.steerValue * Math.max(0, 1 - dt * 9);
    let steer = this.steerTouch ?? this.steerValue;

    const gamepad = navigator.getGamepads?.().find?.(Boolean);
    if (gamepad) {
      const axis = gamepad.axes[0] ?? 0;
      if (Math.abs(axis) > 0.09) steer = Math.sign(axis) * ((Math.abs(axis) - 0.09) / 0.91) ** 1.4;
      throttle = Math.max(throttle, gamepad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, gamepad.buttons[6]?.value ?? 0);
      handbrake ||= Boolean(gamepad.buttons[0]?.pressed);
      for (const [index, action] of [[5, 'shiftUp'], [4, 'shiftDown'], [3, 'camera'], [8, 'map'], [9, 'pause'], [1, 'reset']]) {
        const now = Boolean(gamepad.buttons[index]?.pressed);
        if (now && !this.padPrevious[index]) this.pressed.add(action);
        this.padPrevious[index] = now;
      }
    }
    return { throttle, brake, steer, handbrake, shiftUp: this.consume('shiftUp'), shiftDown: this.consume('shiftDown') };
  }
}
