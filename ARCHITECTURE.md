# Architecture

| Folder | Responsibility |
|---|---|
| `src/core` | Vector, quaternion, matrix and noise helpers |
| `src/gfx` | WebGL2 renderer, shaders, mesh builder, particles and tyre marks |
| `src/world` | Map layout, heightfield and roads, scenery, colliders, chunk streaming |
| `src/vehicle` | Car data, physics, procedural car models |
| `src/game` | Input, races and AI, save and economy, weather and time |
| `src/ui`, `src/audio` | HUD and menus; synthesised sound |

Rules: physics runs at a fixed 240 Hz; rendering and physics read the same triangulated heightfield; world placement is deterministic; a new car is one entry in `src/vehicle/specs.js`; a new road is one entry in `src/world/layout.js`.
