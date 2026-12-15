# JNS Budget on iPhone (offline PWA)

JNS Budget can be installed on the iPhone home screen as an app and runs **fully offline**. All data stays on the phone in `localStorage`. Only the optional Google Drive Backup needs internet.

## What was added

| File | Purpose |
|---|---|
| `manifest.json` | Web app manifest: name, colours, standalone display, icons |
| `sw.js` | Service worker. Saves every app file on the device on first visit and serves them offline. Google sign-in and Drive requests go straight to the network |
| `assets/icons/*.png` | Home-screen icons: apple-touch-icon 180, icon-192, icon-512, maskable 512, favicon 32 |
| `index.html` *(changed)* | Viewport now has `maximum-scale=1.0, viewport-fit=cover`. Adds the iPhone/PWA `<head>` meta tags and the service worker registration |
| `assets/css/app.css` *(changed)* | Block appended at the end: notch/home-bar safe-area padding, `100dvh` full height, no overscroll bounce |
| `tools/make-icons.js` | Regenerates the icons (`npm i sharp`, then `node tools/make-icons.js`) |
| `tools/check-sw-files.js` | Checks that every path in `sw.js` `APP_FILES` exists (one missing file breaks offline install) |
| `tools/offline-test.js` | Headless offline test (`npm i playwright && npx playwright install chromium`, then `node tools/offline-test.js`) |

Helper scripts in `tools/` are not used by the app.

## 1. Host on GitHub Pages

1. Merge `feature/iphone-pwa` into `main` and push.
2. On GitHub: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**.
3. After a minute the app is live at **https://jnssnd.github.io/jpb/**

Every path is relative, so the app works from the `/jpb/` subfolder.

## 2. Install on iPhone

1. Open **https://jnssnd.github.io/jpb/** in **Safari** while online.
2. Wait for the page to load fully. This is when the service worker saves the app files.
3. Tap **Share → Add to Home Screen**. Keep **"Open as Web App"** on and tap **Add**.
4. Open the new **JNS Budget** icon once while still online.
5. Test it: turn on **Airplane Mode** and open the app again. It should load with your data.

## 3. Move your existing data

The home-screen app has **its own separate storage**. It does not see data from Safari, another browser or another computer. To bring your data over:

- **Backup file:** in the old copy go to **Settings → Backup & Restore → Export JSON Backup**. Then in the home-screen app use **Import JSON Backup** and pick that file (for example from the Files app or iCloud Drive).
- **Google Drive:** connect **Google Drive Backup** in the old copy and sync. Then connect it in the home-screen app (online) and use **Restore from Drive**.

## 4. Updating the app

After you change **any** app file (HTML, CSS, JS, fonts, icons):

1. Open `sw.js` and bump `CACHE_VERSION`, for example `'jns-budget-v1'` → `'jns-budget-v2'`.
2. If you added a new asset file, add its path to `APP_FILES` (as `./path/to/file`). Run `node tools/check-sw-files.js` to confirm every path exists.
3. Push to `main`. The next time the phone opens the app online it downloads the new files and deletes the old cache. You may need to close and reopen the app once.

## ⚠️ Warnings

- **Deleting the home-screen icon deletes all its data.** Export a backup or sync to Drive first.
- **Only Google Drive Backup needs internet.** Everything else works offline.
- **`backup/` is not cached.** Nothing in that folder is available offline.
- iOS may clear storage for web apps you haven't opened in a long time. Export a backup or sync to Drive regularly.
