const REQUIRED = ['id','displayName','mass','wheelRadius','finalDrive','gearRatios','torqueCurve','maxRpm'];
export function validateVehicleDefinition(definition) {
  if (!definition || typeof definition !== 'object') throw new TypeError('Vehicle definition must be an object');
  for (const field of REQUIRED) if (definition[field] === undefined || definition[field] === null) throw new Error(`Vehicle ${definition.id ?? '<unknown>'} is missing ${field}`);
  if (!/^[a-z0-9-]+$/.test(definition.id)) throw new Error('Vehicle id must be lowercase kebab-case');
  if (!(definition.mass > 0) || !(definition.wheelRadius > 0) || !(definition.finalDrive > 0)) throw new Error(`Vehicle ${definition.id} has invalid physical dimensions or gearing`);
  if (!Array.isArray(definition.gearRatios) || !definition.gearRatios.length || definition.gearRatios.some(r => !(r > 0))) throw new Error(`Vehicle ${definition.id} has invalid gear ratios`);
  if (!Array.isArray(definition.torqueCurve) || definition.torqueCurve.length < 2 || definition.torqueCurve.some(p => !Array.isArray(p) || p.length !== 2 || p.some(v => !Number.isFinite(v)))) throw new Error(`Vehicle ${definition.id} has invalid torque curve`);
  for (let i=1;i<definition.torqueCurve.length;i++) if (definition.torqueCurve[i][0] <= definition.torqueCurve[i-1][0]) throw new Error(`Vehicle ${definition.id} torque curve RPM must be strictly increasing`);
  return definition;
}
export class VehicleCatalog {
  #definitions = new Map();
  constructor(definitions=[]) { for (const definition of definitions) this.register(definition); }
  register(definition) {
    validateVehicleDefinition(definition);
    if (this.#definitions.has(definition.id)) throw new Error(`Duplicate vehicle id: ${definition.id}`);
    this.#definitions.set(definition.id, Object.freeze(definition)); return definition;
  }
  get(id) { const item=this.#definitions.get(id); if (!item) throw new Error(`Unknown vehicle: ${id}`); return item; }
  list() { return [...this.#definitions.values()]; }
}
