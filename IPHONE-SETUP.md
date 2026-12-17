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
| `tools/ux-test.js`, `tools/seed.js` | v2 phone + desktop screenshot and regression suite (`npm i playwright sharp`, then `node tools/ux-test.js --phase final`). Screenshots go to `tools/shots/` |

Helper scripts in `tools/` are not used by the app.

## What's new (v2)

v2 makes the app feel like a native phone app at phone widths (≤640px). On a computer, everything looks and works as before, apart from the backup reminder and the improved Add form.

- **Backup reminders.** The dashboard shows a "Back up your data" banner when you have never backed up, or your last backup is more than 7 days old. **Back up now** opens the iPhone **Share sheet**, so you can Save to Files, iCloud Drive or send it in Messenger. **Later** hides the banner for 24 hours. Settings → Data shows when you last backed up, and a Google Drive sync counts as a backup too. The app also asks iOS to keep its storage (persistent storage).
- **"New version ready".** When an update has downloaded, a bar appears with a **Refresh** button. The app checks for updates each time you reopen it (at most once an hour).
- **Bottom tabs.** Dashboard · Transactions · **➕** · Calendar · More. The big ➕ in the middle adds a transaction. More opens the menu (Budget Rule, Goals, Reports, Settings).
- **Quick add.** Tap Expense/Income, type the amount (the number keypad opens straight away), tap a category chip (your most-used are first), then tap Save. Today/Yesterday buttons set the date. Description is optional (it defaults to the category name). **Save & add another** keeps the form open for the next entry.
- **Transactions as cards.** Grouped by day (Today, Yesterday, Sat, Dec 13…) with each day's total. Tap a card to edit it. **Swipe left** to show **Edit** and **Delete**.
- **Undo.** Deleting a transaction, goal, category, needs/wants item or favorite happens right away, with an **Undo** button for 5 seconds. "Clear All Data" and "Restore from Drive" still ask first, in an in-app dialog.
- **Favorites.** Tick **☆ Save as favorite** when saving something you repeat (Jeep fare ₱13, lunch…). It then appears as a one-tap chip at the top of Add Transaction. Manage favorites in Settings → Favorites.
- **Dark mode follows your iPhone.** Settings → Appearance: **System** (default) / Light / Dark. The sidebar Dark Mode button still works as a manual switch. Charts now use readable colors in both themes.
- **Compact dashboard on phones.** Net balance, income and expenses are visible without scrolling.

**Getting v2 on your iPhone:** after the update is pushed to GitHub Pages, open the app **once while online**. It downloads v2 in the background (`CACHE_VERSION` is now `jns-budget-v2`) and shows the **"New version ready"** bar. Tap **Refresh**. Your data is not affected: all old data and old backup files still load.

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

- **Backup file:** in the old copy go to **Settings → Backup & Import → Export JSON Backup**. Then in the home-screen app use **Settings → Backup & Import → Import JSON Backup** and pick that file (for example from the Files app or iCloud Drive).
- **Google Drive:** connect **Google Drive Backup** in the old copy and sync. Then connect it in the home-screen app (online) and use **Restore from Drive**.

## 4. Updating the app

After you change **any** app file (HTML, CSS, JS, fonts, icons):

1. Open `sw.js` and bump `CACHE_VERSION`. It is currently `'jns-budget-v2'`, so the next one is `'jns-budget-v3'`.
2. If you added a new asset file, add its path to `APP_FILES` (as `./path/to/file`). Run `node tools/check-sw-files.js` to confirm every path exists.
3. Push to `main`. The next time the phone opens the app online, it downloads the new files, deletes the old cache and shows the **"New version ready"** bar. Tap **Refresh**.

## Backups

- The backup file is **always called `jns-budget-backup.json`** (no date in the name), so you keep one up-to-date copy instead of a pile of dated files.
- **On iPhone:** tap **Back up now** (dashboard banner) or **Settings → Backup & Import → Export JSON Backup** → **Save to Files** → pick **the same folder every time** (e.g. iCloud Drive › JNS Budget) → when iOS says the file already exists, tap **Replace**.
- The file also records when it was made and how many transactions, categories and goals it holds.
- **Restoring** (Import JSON Backup) never replaces your data straight away. A dialog first shows the backup's date (or "Unknown date (older backup)" for files made before v3) and the counts in the backup vs. on this phone. It warns in red if **transactions on this phone are not in the backup and would be removed**, or if the phone has changes newer than the backup. Only **Replace my data** restores. Cancel changes nothing.
- **Google Drive Cloud Sync** already keeps one always-latest copy (`jns-budget-cloud.json`) automatically when Auto-sync is on.

## ⚠️ Warnings

- **Deleting the home-screen icon deletes all its data.** Export a backup or sync to Drive first.
- **Only Google Drive Backup needs internet.** Everything else works offline.
- **`backup/` is not cached.** Nothing in that folder is available offline.
- iOS may clear storage for web apps you haven't opened in a long time. Export a backup or sync to Drive regularly.
