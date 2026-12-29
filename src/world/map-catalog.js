export class MapCatalog {
  #maps = new Map();
  constructor(definitions=[]) { for (const definition of definitions) this.register(definition); }
  register(definition) {
    if (!definition?.id || !definition?.road || !definition?.environment) throw new Error('Map definition requires id, road and environment');
    if (this.#maps.has(definition.id)) throw new Error(`Duplicate map id: ${definition.id}`);
    if (!(definition.road.width>0) || !(definition.road.length>0)) throw new Error(`Map ${definition.id} has invalid road dimensions`);
    this.#maps.set(definition.id,Object.freeze(definition)); return definition;
  }
  get(id) { const map=this.#maps.get(id); if (!map) throw new Error(`Unknown map: ${id}`); return map; }
  list() { return [...this.#maps.values()]; }
}
