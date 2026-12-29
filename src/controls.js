export function createControls(root) {
  const state = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };
  const keys = new Set();
  const keyMap = { ArrowUp: 'throttle', KeyW: 'throttle', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'handbrake', KeyE: 'shiftUp', KeyQ: 'shiftDown' };
  const onKeyDown = e => {
    if (!keyMap[e.code]) return;
    e.preventDefault();
    keys.add(e.code);
  };
  const onKeyUp = e => keys.delete(e.code);
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  const pointers = new Map();
  root.querySelectorAll('[data-control]').forEach(button => {
    const action = button.dataset.control;
    button.addEventListener('pointerdown', e => {
      e.preventDefault();
      button.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, action);
      button.classList.add('pressed');
    });
    const release = e => {
      pointers.delete(e.pointerId);
      button.classList.remove('pressed');
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  });

  return {
    read() {
      const active = new Set([...keys, ...pointers.values()]);
      state.throttle = Number(active.has('throttle'));
      state.brake = Number(active.has('brake'));
      state.steer = Number(active.has('left')) * -1 + Number(active.has('right'));
      state.handbrake = active.has('handbrake');
      state.shiftUp = active.has('shiftUp');
      state.shiftDown = active.has('shiftDown');
      return state;
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    }
  };
}