import { EventBus } from '../core/event-bus.js';
import { ServiceContainer } from '../core/service-container.js';
import { vehicleDefinitions } from '../../content/vehicles/index.js';
import { mapDefinitions } from '../../content/maps/index.js';
import { VehicleCatalog } from './vehicles/vehicle-catalog.js';
import { GarageService } from './garage/garage-service.js';
import { MapCatalog } from '../world/map-catalog.js';
export function createGameRuntime() {
  const services=new ServiceContainer();
  const events=services.register('events',new EventBus());
  const vehicles=services.register('vehicles',new VehicleCatalog(vehicleDefinitions));
  const maps=services.register('maps',new MapCatalog(mapDefinitions));
  const garage=services.register('garage',new GarageService({vehicleCatalog:vehicles,eventBus:events,initialVehicleIds:['aetherion-v12-rs']}));
  return Object.freeze({services,events,vehicles,maps,garage});
}
