# SHINKAI Engineering Architecture

SHINKAI uses four strict boundaries: engine technology, gameplay rules, content data/assets, and presentation. Engine code must not contain individual car IDs or map names. Gameplay systems consume engine capabilities and publish domain events. Content definitions are validated before runtime registration. UI reads gameplay services and never owns simulation rules.

## Extension points

| Feature | Add here | Registration point |
|---|---|---|
| New car | `content/vehicles/<id>.js` | `content/vehicles/index.js` |
| Vehicle simulation | `src/game/vehicles/` | Vehicle runtime |
| Garage ownership/upgrades | `src/game/garage/` | Garage service/events |
| New map/region | `content/maps/`, later `world/regions/` | `MapCatalog` |
| Map rendering/streaming | `src/world/`, later `engine/streaming/` | World runtime |
| HUD/menu | `ui/` | Gameplay services/events |

## Rules
- No per-car or per-map conditionals in the main loop.
- Stable kebab-case IDs; display names are not identifiers.
- Validate all content before runtime registration.
- Simulation state is authoritative; UI state is derived.
- Physics uses a fixed timestep; rendering never owns simulation time.
- Multiplayer must replicate authoritative simulation state, not UI events.
- Every registry/service/simulation contract gets tests.
- Large assets use a versioned asset pipeline, not embedded JS.

## Current maturity
This is a modular foundation, not a completed AAA engine. Advanced physics, asset streaming, world partitioning, multiplayer authority, persistence, telemetry and production content pipelines remain to be engineered and verified.