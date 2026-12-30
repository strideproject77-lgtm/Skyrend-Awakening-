# SHINKAI — Open-World Driving

A browser driving and racing game: WebGL2 renderer and vehicle physics written for this project, no runtime 3D or physics libraries. All cars and brands are original fiction.

Play: https://strideproject77-lgtm.github.io/Skyrend-Awakening-/

## What is in it

- A procedural peninsula of about 4 × 4 km: city, village, forest, mountains, coast, off-road park, road network and a bridge.
- 9 original cars with their own bodies, specifications and synthesised engine sound.
- Suspension, tyre slip, gearbox, limited-slip differential, ABS, traction and stability assists, surface grip.
- 5 race events with AI rivals, drift scoring, landmark discovery and fast travel.
- Dealership, selling, paint, wheels, aero, upgrades and tuning. Progress is stored in the browser.
- Day cycle, clear / overcast / rain / fog, keyboard, touch and gamepad input.

## Controls

WASD or arrows drive, Space handbrake, Q / E shift (manual mode), C camera, M map, R reset, G garage, Esc menu.

## Development

Node.js 22 or newer.

```sh
npm run dev      # http://localhost:5173
npm test         # physics tests
npm run build    # static site in dist/
npm install && npx playwright install chromium && npm run test:e2e
```

## Not done yet

Online multiplayer and matchmaking, tunnels, visible crash damage, traffic, and photoreal art. Frame rate on real phones and desktop GPUs has not been measured.

## Native packaging — manual only

Android APK and iOS builds run only when started by hand (GitHub Actions / Codemagic). Capacitor packages `dist/`.
