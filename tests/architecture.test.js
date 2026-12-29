import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../src/core/event-bus.js';
import { ServiceContainer } from '../src/core/service-container.js';
import { VehicleCatalog } from '../src/game/vehicles/vehicle-catalog.js';
import { GarageService } from '../src/game/garage/garage-service.js';
import { MapCatalog } from '../src/world/map-catalog.js';
import { createGameRuntime } from '../src/game/create-game-runtime.js';

const vehicle = {
  id: 'test-car', displayName: 'Test Car', drivetrain: 'rwd',
  physics: { mass: 1200, length: 4.2, width: 1.9, wheelbase: 2.5, trackWidth: 1.6, wheelRadius: .34, tireWidth: .28, maxSteeringAngle: .5 },
  powertrain: { idleRpm: 900, maxRpm: 6500, finalDrive: 3.8, maxWheelForce: 8000, gearRatios: [3.2, 2.1], torqueCurve: [[900, 100], [6500, 200]] },
  visual: { bodyColor: 1, glassColor: 2, carbonColor: 3, wheelColor: 4 }
};
const map = { id: 'test-map', road: { width: 20, length: 500 }, environment: {} };

test('event bus supports unsubscribe', () => {
  const bus = new EventBus(); let n = 0;
  const off = bus.on('tick', () => n++); bus.emit('tick'); off(); bus.emit('tick');
  assert.equal(n, 1);
});
test('service container rejects duplicates and missing names', () => {
  const s = new ServiceContainer(); s.register('events', new EventBus());
  assert.throws(() => s.register('events', new EventBus()), /already registered/);
  assert.throws(() => s.get('missing'), /Unknown service/);
});
test('vehicle catalog validates physics, powertrain and duplicate IDs', () => {
  const c = new VehicleCatalog([vehicle]);
  assert.equal(c.get('test-car').physics.mass, 1200);
  assert.throws(() => c.register(vehicle), /Duplicate vehicle/);
  assert.throws(() => new VehicleCatalog([{ ...vehicle, powertrain: { ...vehicle.powertrain, gearRatios: [] } }]), /gear ratios/);
});
test('garage only selects owned vehicles', () => {
  const c = new VehicleCatalog([vehicle]);
  const g = new GarageService({ vehicleCatalog: c, eventBus: new EventBus(), initialVehicleIds: ['test-car'] });
  assert.equal(g.getSelectedVehicleId(), 'test-car');
  assert.throws(() => g.selectVehicle('missing'), /not owned/);
  assert.equal(g.getOwnedVehicles().length, 1);
});
test('map catalog rejects invalid dimensions and duplicates', () => {
  const c = new MapCatalog([map]); assert.equal(c.get('test-map').road.width, 20);
  assert.throws(() => c.register(map), /Duplicate map/);
  assert.throws(() => new MapCatalog([{ ...map, road: { width: 0, length: 20 } }]), /invalid road/);
});
test('runtime registers the Aetherion and active map', () => {
  const r = createGameRuntime();
  assert.equal(r.garage.getSelectedVehicleId(), 'aetherion-v12-rs');
  assert.equal(r.vehicles.get('aetherion-v12-rs').drivetrain, 'rwd');
  assert.equal(r.vehicles.get('aetherion-v12-rs').powertrain.gearRatios.length, 7);
  assert.equal(r.maps.get('kanto-coastal-test').region, 'kanto-coast');
});
