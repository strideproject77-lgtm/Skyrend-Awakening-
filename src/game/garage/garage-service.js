export class GarageService {
  #owned = new Set(); #selected = null;
  constructor({ vehicleCatalog, eventBus, initialVehicleIds=[] }) {
    this.vehicleCatalog=vehicleCatalog; this.events=eventBus;
    for (const id of initialVehicleIds) this.addVehicle(id);
    if (this.#owned.size) this.#selected=this.#owned.values().next().value;
  }
  addVehicle(vehicleId) {
    this.vehicleCatalog.get(vehicleId);
    if (this.#owned.has(vehicleId)) return false;
    this.#owned.add(vehicleId); this.events.emit('garage:vehicle-added',{vehicleId});
    if (!this.#selected) this.selectVehicle(vehicleId);
    return true;
  }
  selectVehicle(vehicleId) {
    if (!this.#owned.has(vehicleId)) throw new Error(`Vehicle is not owned: ${vehicleId}`);
    if (this.#selected===vehicleId) return false;
    const previousVehicleId=this.#selected; this.#selected=vehicleId;
    this.events.emit('garage:vehicle-selected',{vehicleId,previousVehicleId}); return true;
  }
  getSelectedVehicleId() { if (!this.#selected) throw new Error('Garage has no selected vehicle'); return this.#selected; }
  getOwnedVehicles() { return [...this.#owned].map(id=>this.vehicleCatalog.get(id)); }
}
