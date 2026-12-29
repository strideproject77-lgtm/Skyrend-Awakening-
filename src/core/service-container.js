export class ServiceContainer {
  #services = new Map();
  register(name, service) {
    if (!name || this.#services.has(name)) throw new Error(`Service already registered or invalid: ${name}`);
    this.#services.set(name, service); return service;
  }
  get(name) {
    if (!this.#services.has(name)) throw new Error(`Unknown service: ${name}`);
    return this.#services.get(name);
  }
  has(name) { return this.#services.has(name); }
  dispose() {
    for (const service of [...this.#services.values()].reverse()) service?.dispose?.();
    this.#services.clear();
  }
}
