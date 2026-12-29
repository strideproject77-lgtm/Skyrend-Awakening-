import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { PlayerVehicle } from './vehicle.js';
import { createGameRuntime } from './game/create-game-runtime.js';
import { createWorld } from './world.js';
import { createControls } from './controls.js';
import './style.css';

const app = document.querySelector('#app');
app.innerHTML = `
  <canvas id="viewport" tabindex="0" aria-label="SHINKAI driving world"></canvas>
  <header class="topbar">
    <div class="brand"><span class="brand-mark">S</span><div><strong>SHINKAI</strong><small>OPEN ROAD // AUTOMOTIVE SIMULATOR</small></div></div>
    <div class="status"><span class="live-dot"></span><span>LIVE SIMULATION</span></div>
  </header>
  <section class="telemetry" aria-label="Vehicle telemetry">
    <div><small>SPEED</small><strong id="speed">000</strong><em>KM/H</em></div>
    <i></i>
    <div><small>ENGINE</small><strong id="rpm">0950</strong><em>RPM</em></div>
    <i></i>
    <div><small>GEAR</small><strong id="gear">1</strong><em>DCT</em></div>
  </section>
  <div class="hint"><b>W A S D</b> / ARROWS <span>Q / E SHIFT</span><button class="camera-toggle" data-control="camera" aria-label="Switch camera view">CAM: CHASE</button></div>
  <section class="mobile-controls" aria-label="Driving controls">
    <div class="steering"><button data-control="left" aria-label="Steer left">◀</button><button data-control="right" aria-label="Steer right">▶</button></div>
    <div class="pedals"><button data-control="brake" class="brake">BRAKE</button><button data-control="throttle" class="accelerate">THROTTLE</button><button data-control="handbrake" class="handbrake">E-BRAKE</button></div>
  </section>
  <footer class="footer"><span>JAPAN // KANTO COASTLINE</span><span>V12-RS · 7-SPEED DCT</span></footer>
  <div class="corner-mark">SHINKAI <span>DRIVING EXPERIENCE</span></div>
`;

const canvas = document.querySelector('#viewport');
const isTouchDevice = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
  stencil: false, depth: true
});
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isTouchDevice ? 1.65 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = true;
renderer.info.autoReset = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.setClearColor(0x91b5c5, 1);

const runtime = createGameRuntime();
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.1, 1800);
const physics = new CANNON.World();
const mapDefinition = runtime.maps.get('kanto-coastal-test');
const worldVisuals = createWorld(scene, physics, mapDefinition);
const selectedVehicle = runtime.vehicles.get(runtime.garage.getSelectedVehicleId());
const car = new PlayerVehicle(physics, scene, selectedVehicle);
const controls = createControls(app);
const speedEl = document.querySelector('#speed');
const rpmEl = document.querySelector('#rpm');
const gearEl = document.querySelector('#gear');
const cameraToggle = document.querySelector('.camera-toggle');
const cameraTarget = new THREE.Vector3();
const cameraPosition = new THREE.Vector3();
const clock = new THREE.Clock();
let accumulator = 0;
const fixedStep = 1 / 60;
let latestInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false, cameraToggle: false };
let cameraMode = 'chase';
let cameraToggleLatch = false;
let cameraShake = 0;

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isTouchDevice ? 1.5 : 2));
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

function updateCamera(dt) {
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(car.mesh.quaternion);
  const up = new THREE.Vector3(0, 1, 0);
  const speedBlend = THREE.MathUtils.smoothstep(car.speedKmh, 0, 220);
  if (cameraMode === 'hood') {
    cameraPosition.copy(car.mesh.position).addScaledVector(forward, 0.55).addScaledVector(up, 1.28);
    cameraTarget.copy(car.mesh.position).addScaledVector(forward, 24).addScaledVector(up, 0.95);
  } else {
    const chaseDistance = 8.4 + speedBlend * 3.8;
    const chaseHeight = 3.35 + speedBlend * 0.8;
    cameraPosition.copy(car.mesh.position).addScaledVector(forward, -chaseDistance).addScaledVector(up, chaseHeight);
    cameraTarget.copy(car.mesh.position).addScaledVector(forward, 5.8 + speedBlend * 2.2);
    cameraTarget.y += 0.55;
  }
  cameraShake = THREE.MathUtils.damp(cameraShake, car.speedKmh > 150 ? 0.018 : 0, dt, 5);
  const shake = Math.sin(clock.elapsedTime * 31) * cameraShake;
  cameraPosition.y += shake;
  camera.position.lerp(cameraPosition, 1 - Math.exp(-dt * (cameraMode === 'hood' ? 7.5 : 3.8 + speedBlend)));
  camera.lookAt(cameraTarget);
  camera.fov = THREE.MathUtils.lerp(camera.fov, (cameraMode === 'hood' ? 78 : 64) + speedBlend * 8, 1 - Math.exp(-dt * 1.8));
  camera.updateProjectionMatrix();
}

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  accumulator += dt;
  const input = controls.read();
  latestInput = { ...input };
  if (input.cameraToggle && !cameraToggleLatch) {
    cameraMode = cameraMode === 'chase' ? 'hood' : 'chase';
    cameraToggle.textContent = cameraMode === 'chase' ? 'CAM: CHASE' : 'CAM: HOOD';
  }
  cameraToggleLatch = input.cameraToggle;
  while (accumulator >= fixedStep) {
    car.update(input, fixedStep);
    physics.step(fixedStep);
    accumulator -= fixedStep;
  }
  car.syncVisuals();
  worldVisuals.update(clock.elapsedTime);
  updateCamera(dt);
  speedEl.textContent = String(Math.round(car.speedKmh)).padStart(3, '0');
  rpmEl.textContent = String(Math.round(car.rpm)).padStart(4, '0');
  gearEl.textContent = car.isReverse ? 'R' : String(car.gear);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// Mobile Safari gesture guards: CSS handles touch-action; these handlers cover
// Safari's page-level gesture and double-tap defaults without blocking controls.
const preventBrowserGesture = event => event.preventDefault();
document.addEventListener('gesturestart', preventBrowserGesture, { passive: false });
document.addEventListener('gesturechange', preventBrowserGesture, { passive: false });
document.addEventListener('gestureend', preventBrowserGesture, { passive: false });
document.addEventListener('dblclick', preventBrowserGesture, { passive: false });
document.addEventListener('selectstart', preventBrowserGesture, { passive: false });
document.addEventListener('contextmenu', preventBrowserGesture, { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', event => {
  const now = performance.now();
  if (now - lastTouchEnd < 320) event.preventDefault();
  lastTouchEnd = now;
}, { passive: false });
document.addEventListener('visibilitychange', () => { if (document.hidden) accumulator = 0; });
requestAnimationFrame(frame);

if (import.meta.hot) import.meta.hot.dispose(() => {
  controls.dispose();
  renderer.dispose();
  document.removeEventListener('gesturestart', preventBrowserGesture);
  document.removeEventListener('gesturechange', preventBrowserGesture);
  document.removeEventListener('gestureend', preventBrowserGesture);
  document.removeEventListener('dblclick', preventBrowserGesture);
  document.removeEventListener('selectstart', preventBrowserGesture);
  document.removeEventListener('contextmenu', preventBrowserGesture);
});

// Read-only telemetry used by real Chromium gameplay tests.
Object.defineProperty(window, '__SHINKAI_DIAGNOSTICS__', {
  configurable: false,
  enumerable: false,
  value: Object.freeze({
    snapshot: () => ({
      speedKmh: car.speedKmh, rpm: car.rpm, cameraMode, gear: car.isReverse ? 'R' : car.gear,
      steerInput: car.steerInput, engineLoad: car.engineLoad, input: { ...latestInput },
      position: { x: car.body.position.x, y: car.body.position.y, z: car.body.position.z },
      velocity: { x: car.body.velocity.x, y: car.body.velocity.y, z: car.body.velocity.z },
      wheelContacts: car.vehicle.wheelInfos.filter(wheel => wheel.isInContact).length,
      wheels: car.vehicle.wheelInfos.map(wheel => ({
        contact: wheel.isInContact, suspensionLength: wheel.suspensionLength,
        rayDistance: wheel.raycastResult.distance, hasGroundBody: Boolean(wheel.raycastResult.body),
        connection: { x: wheel.chassisConnectionPointWorld.x, y: wheel.chassisConnectionPointWorld.y, z: wheel.chassisConnectionPointWorld.z },
        direction: { x: wheel.directionWorld.x, y: wheel.directionWorld.y, z: wheel.directionWorld.z }
      })),
      rearEngineForce: car.vehicle.wheelInfos.slice(2).map(wheel => wheel.engineForce),
      canvas: { width: canvas.width, height: canvas.height },
      renderer: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }
    })
  })
});
