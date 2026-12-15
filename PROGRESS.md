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
