# Skyrend: Awakening

Skyrend: Awakening is an original anime-style open-world action RPG.

**Play:** https://strideproject77-lgtm.github.io/Skyrend-Awakening-/

## What is playable now

- Three anime-style fighters (Kaito, Riku, Yuna) with their own stats and weapons.
- Five Soul Cores (Ember, Frost, Volt, Gravity, Dragon), three skills each.
- Melee combo, dash, levels, stat points, coins and a Core dealer.
- Six islands with enemies, a boss each and repeatable quests.
- Boat travel, minimap, world map fast travel and local save.

Controls: WASD move, J/Space attack, Shift dash, 1-3 skills, E talk, M map. Touch controls are on screen.

Single player only for now. Online multiplayer and audio are not built yet.

## Run on the web

Requirements: Node.js 22 or newer.

```sh
npm install
npm test
npm run dev
```

Vite prints the local URL. Build a static web release with `npm run build`; output is in `dist/`.

## Android

```sh
npm install
npm run build
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

The GitHub Actions Android workflow performs this on every push to `main` and uploads the debug APK artifact.

## iOS

```sh
npm install
npm run build
npx cap add ios
npx cap sync ios
```

Open `ios/App/App.xcworkspace` in Xcode to configure signing and archive an installable IPA. The GitHub Actions macOS workflow also performs an unsigned iPhone-device compile as a build verification; an unsigned app is not directly installable. Codemagic's `skyrend-ios-ipa` workflow is configured for Ad Hoc signing and requires the matching Apple signing certificate and provisioning profile to be added to the Codemagic team.

## Targets

- Web: Vite static build / GitHub Pages.
- Android: Capacitor native shell, Android Gradle build.
- iOS: Capacitor native shell, Xcode device build and Codemagic signed IPA.

All targets use the same game source under `src/`.
