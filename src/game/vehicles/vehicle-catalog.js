const REQUIRED = ['id', 'displayName', 'drivetrain', 'physics', 'powertrain', 'visual'];
export function validateVehicleDefinition(definition) {
  if (!definition || typeof definition !== 'object') throw new TypeError('Vehicle definition must be an object');
  for (const field of REQUIRED) if (definition[field] === undefined || definition[field] === null) throw new Error('Vehicle ' + (definition.id ?? '<unknown>') + ' is missing ' + field);
  if (!/^[a-z0-9-]+$/.test(definition.id)) throw new Error('Vehicle id must be lowercase kebab-case');
  const p = definition.physics, e = definition.powertrain;
  for (const field of ['mass','length','width','wheelbase','trackWidth','wheelRadius','tireWidth','maxSteeringAngle']) if (!(Number.isFinite(p[field]) && p[field] > 0)) throw new Error('Vehicle ' + definition.id + ' has invalid physics.' + field);
  if (p.wheelbase >= p.length || p.trackWidth >= p.width * 1.1) throw new Error('Vehicle ' + definition.id + ' has inconsistent chassis dimensions');
  if (!Array.isArray(e.gearRatios) || !e.gearRatios.length || e.gearRatios.some(r => !(Number.isFinite(r) && r > 0))) throw new Error('Vehicle ' + definition.id + ' has invalid gear ratios');
  if (!(e.maxRpm > e.idleRpm) || !(e.finalDrive > 0) || !(e.maxWheelForce > 0)) throw new Error('Vehicle ' + definition.id + ' has invalid powertrain limits');
  if (!Array.isArray(e.torqueCurve) || e.torqueCurve.length < 2 || e.torqueCurve.some(point => !Array.isArray(point) || point.length !== 2 || point.some(value => !Number.isFinite(value)))) throw new Error('Vehicle ' + definition.id + ' has invalid torque curve');
  for (let i = 1; i < e.torqueCurve.length; i++) if (e.torqueCurve[i][0] <= e.torqueCurve[i - 1][0]) throw new Error('Vehicle ' + definition.id + ' torque curve RPM must be strictly increasing');
  if (e.torqueCurve[0][0] > e.idleRpm || e.torqueCurve.at(-1)[0] !== e.maxRpm) throw new Error('Vehicle ' + definition.id + ' torque curve must span idle-to-redline');
  for (const color of ['bodyColor','glassColor','carbonColor','wheelColor']) if (!Number.isInteger(definition.visual[color])) throw new Error('Vehicle ' + definition.id + ' is missing visual.' + color);
  return definition;
}
export class VehicleCatalog {
  #definitions = new Map();
  constructor(definitions = []) { for (const definition of definitions) this.register(definition); }
  register(definition) {
    validateVehicleDefinition(definition);
    if (this.#definitions.has(definition.id)) throw new Error('Duplicate vehicle id: ' + definition.id);
    this.#definitions.set(definition.id, Object.freeze(definition));
    return definition;
  }
  get(id) {
    const item = this.#definitions.get(id);
    if (!item) throw new Error('Unknown vehicle: ' + id);
    return item;
  }
  list() { return [...this.#definitions.values()]; }
}
