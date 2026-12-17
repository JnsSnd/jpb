# JNS Budget — iPhone PWA progress log

Branch: `feature/iphone-pwa` (from `main` @ 8a36f0f)
Started: 2026-12-15 10:04:08 +0800

## Phase 0 — Preflight: PASS
- Repo root confirmed (`index.html`, `assets/js/app.js` present).
- `git status`: clean on `main`.
- Created branch `feature/iphone-pwa`.
- Note: **Python is not installed** (only the Microsoft Store stub). Using the Node fallback (Node v24): `sharp` for icons, Playwright (JS) for the offline test.

## Phase 1 — App icons: PASS
- Created `tools/make-icons.js` (Node + sharp, the fallback for Pillow). It renders an SVG of the spec at 4× and downscales with Lanczos3, flattened to RGB.
- Output in `assets/icons/`: apple-touch-icon 180, icon-192, icon-512, icon-maskable-512, favicon-32.
- Self-test: sharp metadata shows all 5 files at their exact sizes, 3 channels, no alpha. I looked at icon-512 and the white wallet sits centered on the blue gradient.
- To rerun: `npm i sharp` then `node tools/make-icons.js` (sharp was installed outside the repo, so it doesn't end up in a commit).

## Phase 2 — Web app manifest: PASS
- Created `manifest.json` with the exact content from the spec.
- Self-test: `JSON.parse` succeeds (Node, since there's no Python) and all 3 icon paths exist.

## Phase 3 — Service worker: PASS
- Created `sw.js` with the exact content from the spec.
- Created `tools/check-sw-files.js`, which parses `APP_FILES` out of sw.js and checks each path on disk.
- Self-test: `node --check sw.js` passes. All 20 APP_FILES entries exist (0 missing). Every asset that index.html and the two CSS files reference is covered.
- Note: APP_FILES has **20** entries, not 21. See Phase 6 for what the cache actually holds.

## Phase 4 — index.html wiring: PASS
- Replaced the viewport meta (adds `maximum-scale=1.0, viewport-fit=cover`), inserted the PWA/iPhone `<head>` block after `<title>`, and added the SW registration script after `app.js`. The GSI script tag is unchanged.
- Self-test: `git diff index.html` shows 19 insertions and 1 deletion (the viewport line) and nothing else.

## Phase 5 — iPhone layout CSS: PASS
- Appended the safe-area / dvh block to the end of `assets/css/app.css`. No existing rules were changed.
- Self-test: `git diff` shows +17/-1. The "-1" is the old last line (`.spin{...}`). Its text is identical; git counts it as changed only because the file had no trailing newline and one was added before the block.

## Phase 6 — Offline verification: PASS (13/13)
- Created `tools/offline-test.js` (Node + Playwright, the fallback for offline-test.py). It starts a small Node static server on 127.0.0.1:8765 in place of `python -m http.server`, and uses an iPhone-like context (390×844, DPR 2, mobile, touch).
- Flow: load → `serviceWorker.ready` → reload → add the `OFFLINE TEST` transaction via `S.transactions.push(...)`/`persist()` → **kill the server** → `setOffline(true)` → reload.
- Results:
  - PASS: the SW controls the page after reload
  - PASS: cache `jns-budget-v1` holds all 20 APP_FILES entries, **21 keys in total**. The 21st is `bootstrap-icons.woff2?dd670306…`, written back by stale-while-revalidate, so the spec's 21 is correct.
  - PASS offline: title `JNS Budget`, `navigate` and `Chart` are functions, the OFFLINE TEST transaction persisted, the DM Sans and bootstrap-icons fonts loaded, the page is still SW-controlled
  - PASS: the transactions page shows OFFLINE TEST
  - PASS: no JS page errors, no failed requests other than Google's
- Screenshots `tools/offline_dash.png` and `tools/offline_tx.png` were checked by eye. The dashboard renders, the Month/2026/December selects are not truncated, icons are glyphs (not boxes), and the table shows OFFLINE TEST.
- To rerun: `npm i playwright && npx playwright install chromium`, then `node tools/offline-test.js`.

## Phase 7 — Docs: PASS
- Created `IPHONE-SETUP.md` (files table, GitHub Pages, iPhone install, data migration, updating, warnings). The UI labels in it ("Export JSON Backup", "Import JSON Backup", "Restore from Drive") were checked against index.html.

---

# Final summary
Finished: 2026-12-15 10:09:15 +0800

| Phase | Status | Commit |
|---|---|---|
| 0 Preflight | PASS | bec240e |
| 1 App icons | PASS | 6c4e6f0 |
| 2 Manifest | PASS | 79fab6f |
| 3 Service worker | PASS | 79012f0 |
| 4 index.html wiring | PASS | 79e2299 |
| 5 iPhone CSS | PASS | ec97270 |
| 6 Offline verification | PASS (13/13) | 06a31d9 |
| 7 Docs | PASS | 2b819dd |

## Files (`git diff --stat main...feature/iphone-pwa`)
```
 IPHONE-SETUP.md                    |  56 ++++++++++++++++
 PROGRESS.md                        |  46 +++++++++++++
 assets/css/app.css                 |  18 ++++-
 assets/icons/apple-touch-icon.png  | Bin 0 -> 3191 bytes
 assets/icons/favicon-32.png        | Bin 0 -> 725 bytes
 assets/icons/icon-192.png          | Bin 0 -> 3507 bytes
 assets/icons/icon-512.png          | Bin 0 -> 12805 bytes
 assets/icons/icon-maskable-512.png | Bin 0 -> 12805 bytes
 index.html                         |  20 +++++-
 manifest.json                      |  17 +++++
 sw.js                              |  75 +++++++++++++++++++++
 tools/check-sw-files.js            |  17 +++++
 tools/make-icons.js                |  43 ++++++++++++
 tools/offline-test.js              | 131 +++++++++++++++++++++++++++++++++++++
 tools/offline_dash.png             | Bin 0 -> 79895 bytes
 tools/offline_tx.png               | Bin 0 -> 70014 bytes
 16 files changed, 421 insertions(+), 2 deletions(-)
```
Protected files (`assets/js/*`, bootstrap-icons CSS, fonts, `.gitattributes`, `backup/`) are unchanged: 0 diffs.

## Phase 6 test results
13/13 checks passed. SW in control; cache holds 21 keys (20 APP_FILES plus the woff2 `?hash` key); offline reload with the server killed: title, `navigate`, `Chart`, the OFFLINE TEST transaction and both fonts all OK; no page errors. Screenshots verified.

## Open items for JNS
1. **Python not installed.** The helper scripts are Node versions (`tools/*.js`) instead of the planned `.py` files. Their npm deps (sharp, playwright) were installed outside the repo, and no `package.json` or `node_modules` was committed. Do you want a `tools/package.json`, or Python ports later?
2. **Screenshots committed** (`tools/offline_*.png`, ~150 KB) as test evidence. Delete them if you'd rather not keep them in the repo.
3. **Line endings:** git warns "LF will be replaced by CRLF" for new files (it follows the repo's `.gitattributes`/autocrlf). That's harmless, but check it matches what you want.
4. **Not tested on a real iPhone.** Safe-area padding (notch / home bar) only shows on a device; the headless test can't check it. Check it after install, especially the topbar under the status bar.
5. The dashboard filter row sits slightly further from the left edge than the one on Transactions. That comes from existing styles, not this branch; left as is.

**Branch NOT pushed. Review, merge to main, push, then enable GitHub Pages.**

---
---

# JNS Budget — Mobile UX upgrade progress log

Branch: `feature/ux-mobile` (from `feature/iphone-pwa` @ 380d9fc, which is identical to `main`)
Started: 2026-12-15 10:22:10 +0800

## Phase 0 — Preflight & harness: PASS
- Tree clean; `feature/iphone-pwa` exists; `sw.js` and `manifest.json` present. Created branch `feature/ux-mobile`.
- **Python is still not installed**, so the harness is Node + Playwright (`tools/ux-test.js`), not `ux-test.py`. The `python -m http.server` subprocess is replaced by an in-process Node static server. Because it's in-process, the Phase 2 test can serve a modified `sw.js` without touching the file on disk.
- `tools/seed.js`: 20 deterministic PHP transactions over the last 10 days (incl. today/yesterday), across 7 categories, income + expense.
- Harness: phone (390×844, DPR 2, mobile, touch) + desktop (1366×800) contexts, timezone Asia/Manila, **clock frozen at 2026-12-15 10:00** so screenshots compare cleanly. Google requests are aborted on purpose. Fails on any `pageerror`/`console.error`. `--phase X` runs the screenshots plus the assertions of every phase up to X (full regression each time).
- Baseline: 3/3 checks, 0 errors, 16 screenshots in `tools/shots/baseline/`. Only `baseline/` and `final/` are committed; the per-phase folders stay local.

## Phase 1 — Data safety: PASS (23/23)
- `app.js`: new helpers `esc()` (HTML escape) and `ymd()` (local YYYY-MM-DD). `exportData()` now uses the Share sheet (`navigator.canShare/share` with a File named `jns-budget-backup-YYYY-MM-DD.json`). It falls back to the old download when sharing is unavailable or fails with anything other than AbortError. A cancel saves nothing and shows no error. Success sets `jns_last_backup` and shows the toast "Backup saved". `gdriveSyncNow()` success (both code paths) also sets `jns_last_backup`. Startup calls `navigator.storage.persist()` once and logs the result to the console only.
- Backup reminder banner (`#backupBanner`, top of the dashboard; re-evaluated in `renderDashboard()`): shown when there is ≥1 transaction and there is no backup or the last one is >7 days old, unless snoozed. **Later** sets `jns_backup_snooze` = now + 24h.
- Settings → Data shows "Last backup: <date | Never>" (`#lastBackupInfo`).
- Tests: banner shown/hidden/"8 days ago"/Later persists over a reload. Download fallback (`expect download`, name `jns-budget-backup-2026-12-15.json`, JSON has all 20 txs). Stubbed share success sets the timestamp; AbortError saves nothing. Settings line correct. Desktop pages other than the dashboard are 0.000% different from the baseline.

## Phase 2 — "Update available" notice: PASS (32/32 cumulative)
- `index.html` SW script records whether the page had a controller at load. On `controllerchange` after such a load it calls `showUpdateBar()`: a fixed "New version ready" bar with **Refresh** (`location.reload()`) and ✕, above the safe area. On `visibilitychange` → visible it calls `registration.update()`, at most once per 60 min. `sw.js` is unchanged (still skipWaiting + clients.claim; CACHE_VERSION still v1).
- Tests (SW enabled, real clock): no bar on first-ever load or a plain reload. The test server then served a `sw.js` with an extra comment (in memory only; the file on disk is untouched) and called `update()`: the bar appears. Refresh reloads into a page with no bar. ✕ dismisses. Two visibilitychange events → exactly 1 `update()` call. Screenshot: `tools/shots/phase2/phone-update-bar.png`.

## Phase 3 — Bottom tab bar: PASS (46/46 cumulative)
- `index.html`: `<nav class="tabbar">` with Dashboard / Transactions / raised ➕ (`openTxModal()`) / Calendar / More (`toggleSidebar()`). Topbar Add button got `id="topbarAddBtn"`.
- `navigate()` also sets the active tab. Pages that live only in the sidebar (Budget Rule, Goals, Reports, Settings) light up **More**.
- CSS (≤640px only): 60px + safe-area bar, translucent `--surface` with blur (falls back to solid on browsers without `color-mix`), 56px accent ➕ with `--shadow-lg`. The topbar Add button is hidden. `.main` bottom padding clears the bar. Toast and update bar are lifted above it. Desktop: `.tabbar{display:none}`.
- **Bug found and fixed:** the hidden toast (opacity 0, shifted 60px down) sat on top of the tab bar and swallowed taps. Added `.toast{pointer-events:none}` / `.toast.show{pointer-events:auto}`. That doesn't change anything visually on desktop.
- Tests: bar fixed at the bottom (784–844). Each tab switches page + active state. Goals → More active. ➕ opens the modal. More opens the sidebar. Topbar Add hidden. End of the transactions page at y=760 < bar top 784. Toast above the bar. Desktop: bar hidden, Add button visible, 6 pages 0.000% different from the baseline.

## Phase 4 — Transactions as cards on phones: PASS (58/58 cumulative)
- `renderTransactions()` still builds the table and now also calls `renderTxCards(txs)` with the **same filtered/sorted array**. Cards are grouped by day with labels "Today" / "Yesterday" / "Sun, Dec 13" (year added if it differs), and each header shows that day's net on the right (+ green / − red). Rows: icon bubble tinted with the category color, bold one-line description (ellipsis) + category in `--text3`, signed amount. Tapping a row → `openTxModal(id)` (via `onTxRowTap`, which Phase 6 reuses).
- ≤640px: cards shown, `<table>` hidden. `#txEmpty` stays visible (only the table element is hidden). Desktop unchanged (0.000% vs baseline).
- Security: descriptions and category names are escaped in the cards **and in the existing table** (previously raw `${t.desc}`; no visual change).
- Tests: scrollWidth 390 (no horizontal scroll). Today/Yesterday/"Sat, Dec 12" headers. 20 cards = 20 table rows. Today net −₱293.00. Search "jeep" → 3 cards. No-match → empty state. Tapping a card opens the edit modal for that tx. `<img onerror>` description renders as text (no injection).

## Phase 5 — Quick-entry form: PASS (79/79 cumulative)
- Type: Expense | Income segmented toggle (red / green tint); hidden `#txType` kept in sync, so `saveTx()` reads it unchanged.
- Amount: large 28px field with the currency symbol, colored by type. Focused **synchronously** inside `openTxModal()` when adding (keyboard appears during the tap). Not focused when editing, so tapping a card doesn't pop the keyboard over the details. Removed `pattern="[0-9]*"`, which on iOS can force the digits-only keypad with no decimal point; `inputmode="decimal"` kept.
- Category: horizontally scrolling chips (icon bubble + name), hidden `#txCat` kept in sync. **Ordering note:** sorted by usage *for the current type*, then overall, then by name. Otherwise income-heavy categories like Salary would lead the expense form. Expense preselects the most-used expense category; income still preselects Salary (old behavior). The selected chip has an accent outline and is scrolled into view.
- Date: Today / Yesterday chips (from `getNow()`, local date), highlighted when they match. **Default date now uses the local date** (`ymd()`); the old `toISOString()` gave yesterday's date before 8am in PH.
- Description optional → category name. `saveTx()` now requires only amount + date.
- **Save & add another** (adding only): saves, keeps the modal open, clears amount + description, keeps type/category/date, refocuses amount, toast "Saved". It also works through the Wants-budget warning (`addAnother` flag is carried in `_pendingTxData` to `proceedAnyway()` → `commitSaveTx()`). Enter in amount/description saves.
- Fixes found by the tests: (1) `closeTxModal()` now blurs the focused input, so the iOS keyboard doesn't stay attached to a hidden field. (2) chip auto-scroll ran while the modal was still `display:none`, so it now runs after the modal opens.
- Phone footer: full-width Save on top, Cancel + Save & add another below. Desktop: same form inside the 460px modal (no overflow).
- Tests: quick add (150 + chip → 1 tx, today, desc "Transport", expense). Add-another ×2 (2 txs, modal open, amount empty + focused, category kept, toast "Saved"). Edit pre-fills toggle/chip/date with add-another hidden. Income toggle → Salary. Yesterday chip. Empty amount rejected. Budget warning: Proceed / add-another → Proceed / Cancel all correct. No errors.

## Phase 6 — Undo, in-app confirm, swipe: PASS (103/103 cumulative)
- `toast(msg,type,{actionLabel,onAction,duration})` stays backward compatible. With an action it renders a button, defaults to 5s, and tapping the rest of the toast dismisses it. **Bug fixed:** `toast()` never cleared the previous timer, so an earlier toast could hide a new one early (it would have cut Undo toasts short).
- Undoable deletes (no native dialog): transactions (`deleteTx`, `calDeleteTx`), goals, categories, needs items, wants items. Each snapshots exactly what it removes: the object and its index (`spliceWithUndo(key,i)`, which looks the array up on `S` again at undo time). It restores at the same index, then `persist()` + `refreshCurrentPage()` (re-renders without resetting filters). Reading the code: deleting a category only removes the category (transactions/goals keep their `catId`), so that's all Undo restores.
- `clearAllData()` and Drive restore use an in-app confirm modal (`confirmDialog()` → Promise) with a red "Delete everything" / "Restore" button and Cancel. Still confirm-first, no undo.
- Swipe left on transaction cards (touch events): locks horizontal only when |dx|>|dy| (vertical scrolling never blocked), threshold = half the 144px action width. Reveals **Edit** (accent) + **Delete** (red). Only one row open at a time; tapping elsewhere closes it without opening the editor. A plain tap still edits. Interval timing uses `performance.now()`.
- `grep -c "confirm(" assets/js/app.js` → **0**.
- Tests: tx delete → Undo restores same index + identical JSON + persisted. No Undo → still gone after reload. The Undo toast survives an earlier toast's timer. Goal, category, needs, wants undo exact. Clear-all modal: Cancel keeps data, confirm clears. Drive restore asks first. Swipe via real CDP touch events: Delete visible + hit-testable, one open at a time, tap-outside closes, vertical drag doesn't open, swipe Delete → Undo toast (auto-hides ~5s), swipe Edit opens the editor, plain tap edits. No errors.

## Phase 7 — Compact mobile dashboard: PASS (110/110 cumulative)
- `index.html`: KPI grid gets `dash-kpis`; net balance card `kpi-hero`; count card `kpi-count` (classes only, IDs untouched).
- ≤640px: 2-column KPI grid. Net balance is a full-width hero (icon left, 26px value) on top, then Total Income | Total Expenses, then a slim one-line Transactions count. Smaller padding, icons and value font; values wrap rather than overflow for big amounts. Filter selects on one tidy row (Month 92px | Year 84px | Month name fills the rest). The empty `#cutoffBadgeWrap` is hidden, which also fixes the old 20px indent of the select row on phones; when the CutOff badge shows, it takes its own line. Dashboard title 20px.
- Tests (phone, **with the backup banner showing**): net/income/expense bottoms at 363/497/497 < 784 (844 − tab bar). Selects on one row and not clipped; "September" fits (needs 102px, has 164). No horizontal scroll. Desktop dashboard without the banner: 0.000% vs baseline.
- **Harness fix:** Chart.js animates with `Date.now()`, which the harness freezes, so every chart stayed blank in screenshots. The harness now sets `Chart.defaults.animation=false` (init script). **Baseline regenerated** from the untouched pre-UX code (`feature/iphone-pwa` @ 380d9fc, via a temporary `git worktree` and the new `JNS_ROOT` override), so it's still a true "before" reference, now with charts drawn. All desktop comparisons are 0.000% against it.
- Spotted for Phase 9: the Reports bar charts pass `'var(--text3)'` / `'var(--border)'` strings to Chart.js, which can't resolve CSS variables, so ticks and grid lines come out solid black (bad in dark mode).

## Phase 8 — Favorites: PASS (128/128 cumulative)
- New state `S.favorites` = `[{id,desc,amount,catId,type}]` under the **new key `jns_favs`**. `loadState()` defaults to `[]`; `persist()` saves it. New `normalizeState()` runs after `importData()` and Drive restore, so backups made before this run (no `favorites`) load with `[]`. No existing key or `S` property was renamed or removed.
- Add form: a "★ Favorites" row of chips above the type toggle (adding only, hidden when there are none). Tapping one fills type, amount, category and description; the date stays as is (today). A "☆ Save as favorite" toggle under the description stores or updates the favorite on save. Dedupe key = description (case-insensitive) + category + type; a duplicate updates the amount and **keeps the original name**. Works through Save & add another and through the budget-warning path (flag carried in `_pendingTxData`).
- Settings: new **Favorites** tab, added at the end of the tab row. It lands on the existing second row, so nothing shifts on desktop (desktop settings 0.028% vs baseline). Each favorite has a delete button with the Phase 6 Undo toast.
- Tests: create via form; dedupe updates amount; income favorite via add-another; reopen ➕ shows "Jeep fare ₱15"; tap fills all fields and Save adds the tx; income favorite flips the toggle to Income/Salary; names escaped. Settings delete → Undo → persists after reload. Importing an old-format backup (no `favorites`) through the real file input: no errors, `favorites=[]`, `jns_favs="[]"`, empty states shown.

## Phase 9 — Theme follows the iPhone: PASS (145/145 cumulative)
- New key **`jns_theme`** (`'system' | 'light' | 'dark'`, missing → `'system'`) loaded into `S.theme` (`readThemePref()` accepts JSON or a plain value). `S.dark` stays the **resolved** boolean that existing code reads, and `jns_dark` is still saved. `normalizeState()` defaults the theme for imported backups.
- `applyDark()` resolves System via `matchMedia('(prefers-color-scheme: dark)')` and listens for live system changes while in System mode. Settings → new **Appearance** tab (end of the tab row): System / Light / Dark segmented control. The sidebar Dark Mode button now sets an explicit light/dark; its label and icon still update.
- Charts: on a theme flip the visible dashboard/reports charts are re-rendered. **Bug fixed:** the Reports bar charts and the CutOff comparison passed `'var(--text3)'`/`'var(--border)'` strings that Chart.js can't resolve, so ticks and grid lines were solid black (unreadable in dark). They now use `cssVar()`. The desktop Reports page in light differs 0.755% from the baseline because of this (grid lines black → intended light grey); still under the 1% bar.
- Fixed by the tests: `setTheme()`/`toggleDark()` saved `jns_dark` *before* re-resolving (stale value); the order is now applyDark → persist. The Undo button on the (light) dark-theme toast was 2.12:1 contrast, now a deeper blue.
- Tests: system dark/light + unset → dark/light. Light override with system dark survives reload. System again follows. Live `emulateMedia` switch follows, and the dashboard chart legend color changes. Sidebar toggle → explicit light/dark with correct label. Reports tick/grid colors resolved. Automated contrast check of 24 new-component text/background pairs in dark (all pass; primary text ≥4.5:1). Legacy `jns_dark=true` without `jns_theme` → System. Dark screenshots: `tools/shots/phase9/phone-dark-*.png`, `desktop-dark-*.png`.

## Phase 10 — Cache bump, final regression, docs: PASS (155/155 + 13/13)
- `sw.js`: `CACHE_VERSION = 'jns-budget-v2'`. No new asset files were added in this run (all new JS/CSS went into `app.js`/`app.css`), so `APP_FILES` is unchanged. Verified: the 19 distinct paths the app requested during the full run are all in `APP_FILES`, and all 20 entries exist on disk.
- `node tools/ux-test.js --phase final` → **155/155** (every Phase 1–9 assertion, phone + desktop, light + dark), plus a real-SW offline round-trip: cache `jns-budget-v2` holds all 20 files. With the server stopped and the browser offline, the reload shows title, functions, fonts and tab bar, 20 seeded tx and dashboard totals. ➕ adds a tx offline and it survives another offline reload. 0 page errors.
- `node tools/offline-test.js` (PWA run's test; now reads the cache name and file list from `sw.js` instead of hard-coding v1/21) → **13/13**.
- Desktop pixel diff vs baseline: transactions 0.000%, calendar 0.000%, split 0.000%, goals 0.000%, reports 0.755% (intentional chart-color fix, Phase 9), settings 0.067% (two new tabs on the existing 2nd row), dashboard without the banner 0.000%.
- `IPHONE-SETUP.md`: "What's new (v2)" section, "how the phone gets v2" (open online once → "New version ready" → Refresh), updated cache-bump instructions (next is v3), new test tools in the files table.
- Commit: this commit (`chore(ux): bump cache to v2, final regression, docs`).

---

# Final summary (mobile UX run)
Finished: 2026-12-15 10:57:43 +0800

| Phase | Status | Commit | Note |
|---|---|---|---|
| 0 Preflight & harness | PASS | 05a98dd | Node + Playwright harness (no Python), frozen clock, 16 baseline shots |
| 1 Data safety | PASS | b2416cd | Share-sheet backup, 7-day reminder banner + snooze, last-backup line, persistent storage |
| 2 Update notice | PASS | 81a6d14 | "New version ready" bar on SW controller change; update() on reopen, max 1/h |
| 3 Bottom tab bar | PASS | ceb79f7 | 5 slots + raised ➕; fixed hidden toast swallowing taps |
| 4 Transaction cards | PASS | 566ee04 | Grouped by day with day net; same filtered list as table; escaped |
| 5 Quick-entry form | PASS | a317761 | Toggle, big amount (sync focus), usage-sorted chips, Today/Yesterday, optional desc, Save & add another |
| 6 Undo / confirm / swipe | PASS | 3531a9a | 0 native confirm(); exact-index undo; in-app confirm; swipe Edit/Delete |
| 7 Compact dashboard | PASS | 9d1289c | Net hero + income/expense in first viewport; one-row selects; baseline regenerated with charts |
| 8 Favorites | PASS | 60db3a3 | jns_favs, chips in form, ☆ toggle, Settings list with undo, old backups OK |
| 9 System theme | PASS | f79f85d | jns_theme System/Light/Dark, live follow, charts recolor; fixed black chart ticks |
| 10 Final | PASS | (this commit) | v2 cache, 155/155 + 13/13, docs |

## Files changed (`git diff --stat feature/iphone-pwa...feature/ux-mobile`, screenshots excluded)
```
 IPHONE-SETUP.md        |  21 +-
 PROGRESS.md            |  77 +++++
 assets/css/app.css     | 157 ++++++++++
 assets/js/app.js       | 474 +++++++++++++++++++++++++----
 index.html             | 145 +++++++--
 sw.js                  |   2 +-
 tools/offline-test.js  |  14 +-
 tools/offline_dash.png | Bin 79895 -> 123183 bytes
 tools/offline_tx.png   | Bin 70014 -> 81942 bytes
 tools/seed.js          |  36 +++
 tools/ux-test.js       | 792 +++++++++++++++++++++++++++++++++++++++++++++++++
 11 files changed, 1628 insertions(+), 90 deletions(-)
```
Plus `tools/shots/baseline/` (16 PNGs) and `tools/shots/final/` (37 PNGs). Untouched as required: `manifest.json`, `chart.min.js`, `bootstrap-icons.min.css`, fonts, `assets/icons/*`, `.gitattributes`, `backup/` (0 diffs).

## Screenshots to review
- **`tools/shots/final/phone-*.png`**: every page plus `phone-quick-add`, `phone-favorites-modal`, `phone-swipe-open`, `phone-confirm-clear`, `phone-update-bar`, `phone-tabbar-transactions-end`, `phone-settings-favorites`, `phone-offline-transactions`
- `tools/shots/final/phone-dark-*.png`: dark mode, incl. `phone-dark-modal` and `phone-dark-toast-updatebar`
- `tools/shots/final/desktop-*.png` vs `tools/shots/baseline/desktop-*.png`: desktop unchanged apart from the banner, the new Add form and the Reports chart colors

## Open questions for JNS
1. **Existing dark-mode users:** per the spec, a missing `jns_theme` means **System**. If your phone is in Light mode but you had the app's Dark Mode on, the app will switch to light after the update until you pick Dark in Settings → Appearance (or tap the sidebar toggle). Should an existing `jns_dark=true` be migrated to an explicit Dark instead?
2. **Amount focus only when adding:** the keyboard pops up for ➕ but not when tapping a card to edit (so it doesn't cover the details). OK?
3. **Category chip order** is by usage *for the selected type* (expense vs income), and Expense now preselects your most-used expense category (it used to be the first one alphabetically). OK?
4. **Default date is now the local date.** The old code used UTC, which gave yesterday's date before 8am in PH. Other old spots still use `toISOString()` (needs "Mark Paid" date, rollover date, cutoff helpers); I left those alone. Fix them too?
5. **Favorites dedupe** (same name ignoring case + category + type) updates the amount and keeps the original name. OK?
6. **Pre-existing unescaped text** outside the new UI: the dashboard "Recent" list, calendar day modal, goals, category/needs/wants lists and the rollover modal still insert names/descriptions as raw HTML. Only you can enter that text (or an imported backup), so the risk is low. The new code and the transactions table are escaped. Escape the rest in a follow-up?
7. **Not verified on a real iPhone:** swipe was tested with emulated touch, and safe areas, tab-bar blur, the Share sheet and the decimal keypad still need a real-device check. Python is still not installed, so all tools are Node (`npm i playwright sharp`; deps were installed outside the repo).
8. The phone dashboard still shows the "Dashboard" heading under the identical topbar title. Hide it on phones to save another ~50px?

**Branch NOT pushed. Review screenshots → merge into main → push → open the app on iPhone online once.**

## Follow-up — Hide burger menu on phones: PASS (156/156)
- Requested by JNS: at ≤640px the topbar burger (`.menu-btn`) is hidden, because the tab bar's **More** opens the same sidebar. Added inside the tab-bar media block, so the original rule is untouched; desktop never showed the burger, so it is unaffected.
- New check: "burger menu button hidden on phone". Full regression `--phase final` → 156/156. `tools/shots/final/` refreshed.
- No cache bump needed: v2 has not been deployed yet, so this ships inside `jns-budget-v2`.

---

# Round 3: 2026-12-17T09:33+08:00
- Branch: `feature/ux-round3` (from `main` @ `6273be0`)
- Test deps: `playwright` + `sharp` installed outside the repo in `C:\Users\JONAS\jns-testdeps` → run with `NODE_PATH=C:/Users/JONAS/jns-testdeps/node_modules`.

## Phase 0: Preflight: PASS
- Tree was clean, `main` up to date. Added phases `r3-baseline, r3-p1 … r3-p5, r3-final` to `tools/ux-test.js`.
- `node tools/ux-test.js --phase r3-baseline` → **156/156**, 0 page errors. Reference shots: `tools/shots/r3-baseline/`.

## Phase 1: Category type (Income / Expense / Both): PASS
- **Data:** every category has `type`. `defaultCats()` and the Savings and Rollover auto-inject (plus `getRolloverCat()`) set it. `normalizeState()` fills in missing types (case-insensitive: `salary`→income, `others`→both, `_isRollover`→income, everything else→expense) and now also runs once at startup (it persists only if something changed), so existing phones and old imports both get types. `normalizeState()` now returns a "changed" flag.
- **UI:** the category modal has an Expense | Income | Both `.seg-toggle seg-3` (`#catTypeToggle` + hidden `#catType`, default Expense), the category list shows a type badge, and the category preview and list rows are now escaped.
- **Add/Edit:** `txCatOrder()`, the chips and the hidden `#txCat` show only `c.type===type||'both'`. The toggle keeps an allowed selection, otherwise it picks Salary (income) or the most-used allowed category. The edited transaction's category, or an applied favorite's, is kept visible and selected even if its type doesn't match (`_txKeepCatId`). The Transactions filter, Calendar, Reports and Budget Rule are not filtered.
- **Tests:** `--phase r3-p1` → **175/175** (19 new checks: seed types, chip sets per type, select in sync, Catering income, badges, mismatched edit and favorite, old localStorage, import without types).

## Phase 2: Formatted amount inputs: PASS
- **Inputs:** `#txAmount`, `#goalAmount`, `#needsAmount` and `#wantsAmount` are now `type="text" inputmode="decimal" autocomplete="off" data-money` (same classes and IDs). The non-money inputs (`brNeeds/brWants/brSavings`, `cutoffDayInput`, `periodStart`) stay `type="number"`. A grep found no other money inputs.
- **Helpers (app.js):** `formatAmountInput()` (digits + one decimal, max 2 decimals, leading zeros stripped, `.`→`0.`, integer part capped at 9 digits, grouped), `parseAmount()` (→ Number/NaN), `setAmountInput(el|id, n)` (2 decimals only when there are cents). These follow `S.currency.format` (`de` → `1.234.567,89`; a `.` typed from the keypad in `de` becomes the decimal comma).
- **Live formatting:** one delegated `input` listener on `input[data-money]` keeps the caret after the same significant char. Backspace/Delete over a group separator removes the neighbouring digit. A delegated `focusout` drops a trailing decimal separator.
- **Wired:** saveTx (+ Wants warning, Save & add another), edit prefill, applyFavorite, goal/needs/wants open and save. Needs/Wants now reject 0 like the other forms ("Fill all fields"). Stored values stay numbers. The favorite chip label shows 2 decimals when there are cents.
- **Tests:** `--phase r3-p2` → **203/203**; `offline-test.js` 13/13. The old P5 edit-prefill expectation changed from `2500` to `2,500` (intended by this phase).

## Phase 3: Budget tab + header More: PASS
- **Tab bar:** the 5th slot is now `data-tab="split"` (`bi-pie-chart`, "Budget", `navigate('split')`). The `data-tab="more"` button is gone and nothing references it any more.
- **Header:** `#topbarMoreBtn` (`btn btn-icon topbar-more`, `bi-three-dots`, `aria-label="More"`, `toggleSidebar()`) sits in `.topbar-actions`. It shows only at ≤640px (36×36 px), so the phone header is title left, More right. The burger and the topbar Add stay hidden on phones.
- **navigate():** dashboard, transactions, calendar and split highlight their tab. Goals, reports and settings highlight no tab and give More an `.active` accent state.
- **Desktop:** More is hidden. Desktop pages match `r3-baseline` (<1% px: dashboard, transactions, calendar, split, goals, reports).
- **Tests:** `--phase r3-p3` → **224/224**. The two old P3 checks that used the tab-bar "More" now use the header button (intended change). `compareToBaseline()` got an optional `base` folder argument.

## Phase 4: iOS-style grouped Settings: PASS
- **Markup:** the `.stabs` pill bar is removed. All `#panel-*` / `.spanel` markup and IDs are unchanged, now wrapped in `.settings-layout > (#settingsNav + .settings-content)`, with a `#spanelHead` ("‹ Settings" back + title) above the panels. The import input gained `id="importFile"`. The `.stabs`/`.stab` CSS was deleted (nothing else used it).
- **JS:** `SETTINGS_GROUPS` (12 rows) → `renderSettingsNav()`; plus `openSettingsPanel(key)`, `settingsBack()` and `stab(tab)` (kept as a wrapper). `renderSettings()` always starts on the list and keeps the last panel for desktop (Categories by default).
  - Budget setup: Categories, Needs Items, Wants Items, Budget Rule
  - Pay cycle: Period, CutOff, Rollover
  - Preferences: Currency, Appearance, Favorites (both have their own panels)
  - Data: Backup & Import, Cloud Sync
- **Summaries:** live and escaped, e.g. "9 categories", "3 items", "50/30/20", "Monthly · starts day 1", "Days 5, 20"/"Off", "Auto"/"Manual", "₱ · en", "System", "None"/"2 favorites", "Last backup Dec 15"/"Never", "Connected"/"Not connected".
- **Phone:** list of `.card`-style groups with inset hairlines, 28px colored icon tiles (white icon, 12 distinct colors), muted summary, chevron, rows 50px. Tapping a row shows only that panel under a sticky header pinned below the topbar (`top:-16px` = `.main` padding). Back restores the list scroll.
- **Desktop:** 232px rail (icon + title, active row `--accent-soft`) next to the panel.
- **Contrast:** dark `--text3` measured 2.3:1, so summaries (and dark group headers) use a new `--settings-muted` (#718094 light / #6A788C dark) → 3.95–4.25:1.
- **Tests:** `--phase r3-p4` → **261/261**. Old tests that clicked `.stab:has-text(...)` now tap `.settings-row[data-panel=...]`. The P1 desktop-vs-old-baseline comparison skips Settings from r3-p4 on (intended redesign). Screenshots: `phone-settings-list`, `phone-settings-panel-currency`, `phone-dark-settings-*`, `desktop-settings-rail`, `desktop-(dark-)settings-cloudsync`.
