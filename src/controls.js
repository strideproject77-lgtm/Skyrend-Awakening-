export function createControls(root) {
  const state = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false, cameraToggle: false };
  const keys = new Set();
  const keyMap = {
    ArrowUp: 'throttle', KeyW: 'throttle',
    ArrowDown: 'brake', KeyS: 'brake',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'handbrake', KeyE: 'shiftUp', KeyQ: 'shiftDown', KeyC: 'camera'
  };
  const onKeyDown = event => {
    if (event.repeat && (event.code === 'KeyE' || event.code === 'KeyQ')) return;
    if (!keyMap[event.code]) return;
    event.preventDefault();
    keys.add(event.code);
  };
  const onKeyUp = event => {
    if (keyMap[event.code]) {
      event.preventDefault();
      keys.delete(event.code);
    }
  };
  const onBlur = () => keys.clear();
  const onVisibility = () => { if (document.hidden) keys.clear(); };
  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp, { passive: false });
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);

  const pointers = new Map();
  const releasePointer = event => {
    pointers.delete(event.pointerId);
    event.currentTarget?.classList.remove('pressed');
  };
  root.querySelectorAll('[data-control]').forEach(button => {
    const action = button.dataset.control;
    button.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      button.focus({ preventScroll: true });
      button.setPointerCapture?.(event.pointerId);
      pointers.set(event.pointerId, action);
      button.classList.add('pressed');
    }, { passive: false });
    button.addEventListener('pointerup', releasePointer);
    button.addEventListener('pointercancel', releasePointer);
    button.addEventListener('lostpointercapture', releasePointer);
    button.addEventListener('contextmenu', event => event.preventDefault());
  });

  return {
    read() {
      // Keyboard keys are physical KeyboardEvent.code values. Resolve them
      // through keyMap before combining them with on-screen pointer actions.
      const active = new Set([...Array.from(keys, code => keyMap[code]), ...pointers.values()]);
      state.throttle = Number(active.has('throttle'));
      state.brake = Number(active.has('brake'));
      // Screen-left and physical left input produce a positive steering command; the vehicle's
      // wheel-angle convention is opposite to the UI's intuitive left/right labels.
      state.steer = Number(active.has('left')) - Number(active.has('right'));
      state.handbrake = active.has('handbrake');
      state.shiftUp = active.has('shiftUp');
      state.shiftDown = active.has('shiftDown');
      state.cameraToggle = active.has('camera');
      return state;
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      pointers.clear();
      keys.clear();
    }
  };
}
