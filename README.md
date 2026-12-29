# New Game Project

This repository is a clean starting point for a new game. The previous game implementation has been removed; the deployment and native build pipelines are retained.

## Live web URL

https://strideproject77-lgtm.github.io/Skyrend-Awakening-/

Pushes to `main` automatically build and deploy the web project to the same GitHub Pages URL.

## Development

Requirements: Node.js 22 or newer.

```sh
npm install
npm test
npm run dev
```

Create a production web build with `npm run build`; static output is written to `dist/`.

## Android APK

Start the GitHub Actions Android workflow manually from the Actions tab. It builds the web app, creates and syncs the Capacitor Android project, builds a debug APK, and uploads it as an artifact.

## iOS

The GitHub Actions iOS workflow performs an unsigned iPhone-device build for compile verification. An unsigned build is not directly installable.

The retained Codemagic workflow `skyrend-ios-ipa` builds and exports an Ad Hoc signed IPA. It requires a matching Apple signing certificate and provisioning profile in the Codemagic team.

## Build infrastructure retained

- GitHub Pages automatic deployment and stable web URL.
- Manual Android APK build and artifact upload.
- Manual iOS device compile verification.
- Codemagic signed iOS IPA workflow.
- Capacitor configuration and Vite build setup.

The new game can be added without replacing these delivery pipelines.
