// Every car spec bundled at build time so the garage and traffic can use any of them offline.
export const CAR_SPECS = {};
const modules = import.meta.glob('../vehicle/cars/*.json', { eager: true });
for (const [path, mod] of Object.entries(modules)) { const spec = mod.default; CAR_SPECS[spec.id] = spec; }
export const CAR_IDS = Object.keys(CAR_SPECS);
export const fullName = id => `${CAR_SPECS[id].maker} ${CAR_SPECS[id].model}`;
