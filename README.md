# Workout Tracker

Offline-first workout logger, built as a PWA. All data stays on the device in IndexedDB. See [PROJECT_BRIEF.md](PROJECT_BRIEF.md).

**Stack:** Vite + TypeScript, Dexie (IndexedDB), Chart.js, vite-plugin-pwa (manifest + Workbox service worker).

## Commands

```sh
npm install
npm run dev        # dev server, also exposed on the LAN (--host)
npm run build      # typecheck + production build to dist/
npm run preview    # serve dist/ (service worker active)
npm run icons      # regenerate PNG icons from public/icon.svg
```

## Layout

```
src/
  main.ts          entry: registers service worker, requests persistent storage, starts router
  db.ts            Dexie schema + types (exercises, workouts, sets, programs, food), default exercise seed
  router.ts        hash router (#/log, #/log/12, ...)
  lib/             shared logic: settings, units/formatting, analytics (e1RM, PRs), backup (JSON/CSV), DOM + UI helpers
  components/      reusable widgets (exercise picker, rest timer, ...) and vanilla ports of UI effects (moving-border)
  vendor/          third-party code kept in the repo (3D demo player)
  views/           one module per tab (log, program, progress, settings; history/ holds the past-workout list and detail used by log), with subfolders for larger tabs
  styles.css       theme tokens (auto dark mode), large tap targets
public/            icons (generated from icon.svg)
```

## Barcode scanning

Food → **Scan barcode** reads a product barcode with the camera and looks it up on [Open Food Facts](https://world.openfoodfacts.org) (ODbL). This is the only feature that contacts another service: it sends the barcode and nothing else. The product is saved to the food list with its barcode, so scanning it again works offline.

Reading the camera uses Chrome's built-in `BarcodeDetector` (Chrome on Android) and needs HTTPS or `localhost`. Other browsers get a field to type the number.

## Exercise demos

Exercises with a **▶ Demo** button open a 3D animation from [TalktoFit 3D Exercises](https://github.com/cihataykas/talktofit-3d-exercises) (MIT). An exercise gets its demo by name: `scripts/build-demos.mjs` lists the demos and the names they match, and copies the needed files into `public/demos` (male body only). To add one, extend that list and run `node scripts/build-demos.mjs <checkout of that repository>`.

The 3D code is a separate chunk that loads when a demo opens. Demo files are not in the app's precache: the service worker keeps each one after its first use, and Settings → Exercise demos downloads everything for the exercises on the phone. The player in `src/vendor/talktofit` is an unmodified copy.

## Testing on the phone

Service workers only run over HTTPS or on `localhost`, so a plain `http://<pc-ip>:5173` on the phone loads the app but **won't install it or work offline**. Options:

- **GitHub Pages (simplest):** push to `main` on GitHub, then set Settings → Pages → Source to "GitHub Actions". The workflow in `.github/workflows/deploy.yml` builds and deploys. Open the URL in Chrome on the phone, then use ⋮ → "Install app".
- **USB port forwarding:** enable USB debugging, open `chrome://inspect` → Port forwarding on the PC, forward `5173` → `localhost:5173`, then open `localhost:5173` on the phone.

WSL note: the dev server runs inside WSL, so LAN access may need port forwarding from Windows or WSL mirrored networking.
