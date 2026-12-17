/* JNS Budget — mobile UX screenshot + assertion harness (helper only, not used by the app).
 * Node + Playwright equivalent of the planned ux-test.py (Python is not installed on this machine).
 *
 * Usage (from repo root):
 *   npm i playwright sharp && npx playwright install chromium
 *   node tools/ux-test.js --phase baseline      # reference screenshots only
 *   node tools/ux-test.js --phase phase3        # screenshots + assertions of phase1..phase3
 *   node tools/ux-test.js --phase final         # everything
 *
 * Screenshots: tools/shots/<phase>/<phone|desktop>-<page>.png (+ -modal.png)
 * Time is frozen at FIXED_TIME (Asia/Manila) so screenshots are comparable across runs.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const sharp = require('sharp');

// JNS_ROOT lets the baseline be shot from an older checkout (e.g. a git worktree of the pre-UX code)
const ROOT = process.env.JNS_ROOT ? path.resolve(process.env.JNS_ROOT) : path.join(__dirname, '..');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}/`;
const URL = BASE + 'index.html';
const FIXED_TIME = new Date('2026-12-15T10:00:00+08:00');
const TZ = 'Asia/Manila';
const PAGES = ['dashboard', 'transactions', 'calendar', 'split', 'goals', 'reports', 'settings'];
const PHASES = ['baseline', 'phase1', 'phase2', 'phase3', 'phase4', 'phase5', 'phase6', 'phase7', 'phase8', 'phase9', 'final', 'r3-baseline', 'r3-p1', 'r3-p2', 'r3-p3', 'r3-p4', 'r3-p5', 'r3-final'];
const SEED = fs.readFileSync(path.join(__dirname, 'seed.js'), 'utf8');

const argPhase = (process.argv.indexOf('--phase') > -1 ? process.argv[process.argv.indexOf('--phase') + 1] : 'baseline');
if (!PHASES.includes(argPhase)) { console.error('Unknown phase ' + argPhase + '. Use one of: ' + PHASES.join(', ')); process.exit(2); }
const SHOTS = path.join(__dirname, 'shots', argPhase);
fs.mkdirSync(SHOTS, { recursive: true });

// ───────────── static server (in-process; swSuffix lets tests serve a "new" sw.js) ─────────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
const server = { swSuffix: '', requests: new Set(), inst: null };
function startServer() {
  return new Promise(res => {
    server.inst = http.createServer((q, r) => {
      let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
      server.requests.add(p);
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); }
      fs.readFile(f, (e, d) => {
        if (e) { r.writeHead(404); return r.end('404'); }
        if (p === '/sw.js' && server.swSuffix) d = Buffer.concat([d, Buffer.from('\n' + server.swSuffix + '\n')]);
        r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        r.end(d);
      });
    }).listen(PORT, '127.0.0.1', res);
  });
}
function stopServer() { return new Promise(res => server.inst ? server.inst.close(() => res()) : res()); }

// ───────────── results ─────────────
const results = [];
function check(name, ok, info = '') {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
}

// ───────────── browser helpers ─────────────
let browser;
const PROFILES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1366, height: 800 } },
};
async function newContext(kind, opts = {}) {
  const ctx = await browser.newContext({
    ...PROFILES[kind], timezoneId: TZ, colorScheme: opts.colorScheme || 'light',
    serviceWorkers: opts.sw ? 'allow' : 'block', acceptDownloads: true,
  });
  await ctx.route(/accounts\.google\.com|googleapis\.com/, r => r.abort());
  // Chart.js animates with Date.now(), which is frozen here: turn its animation off so charts actually draw
  await ctx.addInitScript(() => {
    Object.defineProperty(window, 'Chart', { configurable: true, get() { return undefined; },
      set(v) { Object.defineProperty(window, 'Chart', { value: v, writable: true, configurable: true }); try { v.defaults.animation = false; } catch (e) {} } });
  });
  ctx._kind = kind;
  return ctx;
}
function isGoogleNoise(msg) { return /accounts\.google\.com|googleapis\.com|gsi/i.test(msg); }
async function newPage(ctx, { seed = true, fixedTime = true, clear = true } = {}) {
  const page = await ctx.newPage();
  page._errors = [];
  page.on('pageerror', e => page._errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const loc = (m.location() && m.location().url) || '';
    if (isGoogleNoise(m.text()) || isGoogleNoise(loc)) return;
    page._errors.push('console.error: ' + m.text());
  });
  if (fixedTime) await page.clock.setFixedTime(FIXED_TIME);
  await page.goto(URL, { waitUntil: 'load' });
  if (clear) { await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' }); }
  if (seed) { await page.evaluate(SEED); await page.reload({ waitUntil: 'load' }); }
  await settle(page);
  return page;
}
async function settle(page, ms = 350) { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(ms); }
async function go(page, name) { await page.evaluate(n => navigate(n), name); await settle(page, 450); }
async function shot(page, name) {
  const file = path.join(SHOTS, `${page.context()._kind}-${name}.png`);
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
  return file;
}
function reportErrors(page, label) {
  check(`${label}: no page/console errors`, page._errors.length === 0, page._errors.slice(0, 5).join(' | '));
  page._errors.length = 0;
}

// Pixel diff (share of pixels whose max channel delta > 24) vs the baseline shot
async function diffRatio(a, b) {
  if (!fs.existsSync(a) || !fs.existsSync(b)) return 1;
  const [ra, rb] = await Promise.all([sharp(a).removeAlpha().raw().toBuffer({ resolveWithObject: true }), sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true })]);
  if (ra.info.width !== rb.info.width || ra.info.height !== rb.info.height) return 1;
  let diff = 0; const n = ra.info.width * ra.info.height;
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    if (Math.max(Math.abs(ra.data[o] - rb.data[o]), Math.abs(ra.data[o + 1] - rb.data[o + 1]), Math.abs(ra.data[o + 2] - rb.data[o + 2])) > 24) diff++;
  }
  return diff / n;
}
async function compareToBaseline(kind, pages, limit = 0.01, base = 'baseline') {
  for (const p of pages) {
    const r = await diffRatio(path.join(__dirname, 'shots', base, `${kind}-${p}.png`), path.join(SHOTS, `${kind}-${p}.png`));
    check(`${kind} ${p} matches ${base} (<${(limit * 100).toFixed(1)}% px)`, r < limit, (r * 100).toFixed(3) + '% differ');
  }
}

// ───────────── phase assertions (added as phases progress) ─────────────
// Each receives the helper bag H and may open its own contexts/pages.
const ASSERT = {};
const bannerState = page => page.evaluate(() => { const b = document.querySelector('#backupBanner .backup-banner'); return b && b.offsetParent ? b.innerText.replace(/\s*\n\s*/g, ' | ') : null; });

ASSERT.phase1 = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await H.go(page, 'dashboard');
  let txt = await bannerState(page);
  H.check('P1 banner visible with data and no backup', txt && /haven't backed up yet/.test(txt), txt || 'hidden');
  await page.evaluate(() => { localStorage.setItem('jns_last_backup', getNow().toISOString()); renderDashboard(); });
  H.check('P1 banner hidden after backup today', (await bannerState(page)) === null);
  await page.evaluate(() => { localStorage.setItem('jns_last_backup', new Date(getNow() - 8 * 864e5).toISOString()); renderDashboard(); });
  txt = await bannerState(page);
  H.check('P1 banner shows "8 days ago"', txt && txt.includes('8 days ago'), txt || 'hidden');
  await page.click('#backupBanner button:has-text("Later")');
  H.check('P1 "Later" hides banner', (await bannerState(page)) === null);
  await page.reload({ waitUntil: 'load' }); await H.settle(page);
  H.check('P1 banner still hidden after reload (snoozed)', (await bannerState(page)) === null);
  const persisted = await page.evaluate(() => localStorage.getItem('jns_backup_snooze'));
  H.check('P1 snooze stored ~24h ahead', Math.abs(Number(persisted) - (H.FIXED_TIME.getTime() + 864e5)) < 5000, persisted);

  // exportData fallback → download (force no Web Share API so the fallback path is exercised)
  await page.evaluate(() => { localStorage.removeItem('jns_last_backup'); Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.evaluate(() => exportData())]);
  H.check('P1 exportData falls back to a download', !!dl, dl && dl.suggestedFilename());
  const expName = PHASES.indexOf(H.argPhase) >= PHASES.indexOf('r3-p5') ? 'jns-budget-backup.json' : 'jns-budget-backup-2026-12-15.json'; // round 3: one fixed name
  H.check('P1 backup file name (' + expName + ')', dl && dl.suggestedFilename() === expName, dl && dl.suggestedFilename());
  const dlPath = dl && await dl.path(); const body = dlPath ? JSON.parse(require('fs').readFileSync(dlPath, 'utf8')) : {};
  H.check('P1 backup JSON contains all transactions', Array.isArray(body.transactions) && body.transactions.length === 20, body.transactions && body.transactions.length);
  H.check('P1 jns_last_backup set after download', !!(await page.evaluate(() => localStorage.getItem('jns_last_backup'))));

  // Share path (stubbed): success saves timestamp; AbortError saves nothing and shows no error toast
  await page.evaluate(() => { localStorage.removeItem('jns_last_backup'); Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true }); Object.defineProperty(navigator, 'share', { value: async () => {}, configurable: true }); });
  await page.evaluate(() => exportData());
  H.check('P1 share success sets jns_last_backup', !!(await page.evaluate(() => localStorage.getItem('jns_last_backup'))));
  await page.evaluate(() => { localStorage.removeItem('jns_last_backup'); document.getElementById('toast').classList.remove('show'); Object.defineProperty(navigator, 'share', { value: async () => { throw new DOMException('cancel', 'AbortError'); }, configurable: true }); });
  await page.evaluate(() => exportData());
  const afterAbort = await page.evaluate(() => ({ t: localStorage.getItem('jns_last_backup'), toast: document.getElementById('toast').classList.contains('show') }));
  H.check('P1 share cancel (AbortError) saves nothing, no toast', afterAbort.t === null && !afterAbort.toast, JSON.stringify(afterAbort));

  // Settings shows last backup line
  await page.evaluate(() => markBackupDone(true)); await H.go(page, 'settings');
  const info = await page.evaluate(() => document.getElementById('lastBackupInfo').innerText);
  H.check('P1 settings shows "Last backup: <date>"', /Last backup: Dec 15, 2026/.test(info), info);
  H.reportErrors(page, 'P1 phone');
  await ctx.close();

  // Desktop pages other than dashboard unchanged (dashboard may differ by the banner; Settings was redesigned in round 3)
  await H.compareToBaseline('desktop', H.PAGES.filter(p => p !== 'dashboard' && !(PHASES.indexOf(H.argPhase) >= PHASES.indexOf('r3-p4') && p === 'settings')));
};

const updateBarVisible = page => page.evaluate(() => { const b = document.getElementById('updateBar'); return !!b && getComputedStyle(b).display !== 'none' && b.classList.contains('show'); });
ASSERT.phase2 = async H => {
  // Service workers allowed; real clock (the SW update flow must not depend on the frozen time)
  const ctx = await H.newContext('phone', { sw: true });
  H.server.swSuffix = '';
  const page = await H.newPage(ctx, { fixedTime: false, seed: false, clear: false });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(800);
  H.check('P2 first-ever load: no update bar', !(await updateBarVisible(page)));
  await page.reload({ waitUntil: 'load' });
  H.check('P2 page is SW-controlled after reload', await page.evaluate(() => !!navigator.serviceWorker.controller));
  H.check('P2 still no bar after plain reload', !(await updateBarVisible(page)));

  // "Deploy" a new sw.js (served with an extra comment; the file on disk is untouched)
  H.server.swSuffix = '// test-only update ' + Date.now();
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  await page.waitForFunction(() => document.getElementById('updateBar').classList.contains('show'), null, { timeout: 15000 }).catch(() => {});
  H.check('P2 update bar appears after a new SW takes control', await updateBarVisible(page));
  const barText = await page.evaluate(() => document.getElementById('updateBar').innerText);
  H.check('P2 bar says "New version ready" with Refresh', /New version ready/.test(barText) && /Refresh/.test(barText), barText.replace(/\n/g, ' '));

  // Refresh reloads; the fresh load shows no bar
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('#updateBar button:has-text("Refresh")')]);
  await page.waitForTimeout(800);
  H.check('P2 Refresh reloads and the fresh page has no bar', !(await updateBarVisible(page)));

  // Dismiss ✕ hides it
  await page.evaluate(() => showUpdateBar()); await page.waitForTimeout(300); await H.shot(page, 'update-bar'); await page.click('#updateBar .update-bar-close');
  H.check('P2 ✕ dismisses the bar', !(await updateBarVisible(page)));

  // visibilitychange → registration.update(), throttled to once per 60 minutes
  const calls = await page.evaluate(async () => {
    await navigator.serviceWorker.ready; let n = 0;
    _swReg = await navigator.serviceWorker.getRegistration(); _swReg.update = () => { n++; return Promise.resolve(); };
    _swLastCheck = 0; document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    return n;
  });
  H.check('P2 visibilitychange triggers update() once (60-min throttle)', calls === 1, 'calls=' + calls);
  H.server.swSuffix = '';
  H.reportErrors(page, 'P2 phone');
  await ctx.close();
};

ASSERT.phase3 = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  const bar = await page.evaluate(() => { const b = document.getElementById('tabbar'); const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return { display: cs.display, position: cs.position, top: r.top, bottom: r.bottom, h: r.height }; });
  H.check('P3 tab bar visible & fixed at bottom', bar.display === 'flex' && bar.position === 'fixed' && Math.round(bar.bottom) === 844, JSON.stringify(bar));
  for (const tab of ['transactions', 'calendar', 'dashboard']) {
    await page.click(`.tab-item[data-tab="${tab}"]`); await H.settle(page, 350);
    const st = await page.evaluate(t => ({ page: document.getElementById('page-' + t).classList.contains('active'), tab: document.querySelector(`.tab-item[data-tab="${t}"]`).classList.contains('active'), n: document.querySelectorAll('.tab-item.active').length }), tab);
    H.check(`P3 tap "${tab}" tab switches page + active state`, st.page && st.tab && st.n === 1, JSON.stringify(st));
  }
  await H.go(page, 'goals');
  H.check('P3 More-only page (goals) makes the header "More" active (round 3)', await page.evaluate(() => document.getElementById('topbarMoreBtn').classList.contains('active') && !document.querySelector('.tab-item.active')));
  await page.click('#tabAddBtn'); await H.settle(page, 300);
  H.check('P3 ➕ opens Add Transaction modal', await page.evaluate(() => document.getElementById('txModal').classList.contains('open') && document.getElementById('txModalTitle').textContent === 'Add Transaction'));
  await page.evaluate(() => closeTxModal());
  await page.click('#topbarMoreBtn'); await H.settle(page, 350);
  H.check('P3 More opens the sidebar', await page.evaluate(() => document.getElementById('sidebar').classList.contains('open')));
  await page.evaluate(() => closeSidebar());
  H.check('P3 topbar Add button hidden on phone', await page.evaluate(() => getComputedStyle(document.getElementById('topbarAddBtn')).display === 'none'));
  H.check('P3 burger menu button hidden on phone (More replaces it)', await page.evaluate(() => getComputedStyle(document.querySelector('.menu-btn')).display === 'none'));
  // Long page: last element scrolls fully above the tab bar
  await H.go(page, 'transactions');
  const clear = await page.evaluate(async () => {
    const m = document.querySelector('.main'); m.scrollTop = m.scrollHeight; await new Promise(r => setTimeout(r, 200));
    const els = [...document.querySelectorAll('#page-transactions > *')].filter(e => e.offsetParent);
    const last = els[els.length - 1].getBoundingClientRect().bottom;
    return { last, barTop: document.getElementById('tabbar').getBoundingClientRect().top };
  });
  H.check('P3 end of long page clears the tab bar', clear.last <= clear.barTop, JSON.stringify(clear));
  // toast is lifted above the bar
  await page.evaluate(() => toast('hello', 'info')); await page.waitForTimeout(400);
  const tb = await page.evaluate(() => ({ toast: document.getElementById('toast').getBoundingClientRect().bottom, barTop: document.getElementById('tabbar').getBoundingClientRect().top }));
  H.check('P3 toast sits above the tab bar', tb.toast <= tb.barTop, JSON.stringify(tb));
  await H.shot(page, 'tabbar-transactions-end');
  H.reportErrors(page, 'P3 phone');
  await ctx.close();

  const dctx = await H.newContext('desktop');
  const dpage = await H.newPage(dctx);
  H.check('P3 desktop: tab bar hidden', await dpage.evaluate(() => getComputedStyle(document.getElementById('tabbar')).display === 'none'));
  H.check('P3 desktop: topbar Add button visible', await dpage.evaluate(() => getComputedStyle(document.getElementById('topbarAddBtn')).display !== 'none'));
  H.reportErrors(dpage, 'P3 desktop');
  await dctx.close();
};

ASSERT.phase4 = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await H.go(page, 'transactions');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  H.check('P4 no horizontal scroll at 390px', sw <= 390, 'scrollWidth=' + sw);
  const heads = await page.evaluate(() => [...document.querySelectorAll('.tx-day-head span:first-child')].map(e => e.textContent));
  H.check('P4 "Today" and "Yesterday" headers exist', heads.includes('Today') && heads.includes('Yesterday'), heads.slice(0, 4).join(', '));
  H.check('P4 older day uses "Sat, Dec 12" style label', heads.includes('Sat, Dec 12'), heads.slice(2, 4).join(', '));
  const counts = await page.evaluate(() => ({ cards: document.querySelectorAll('#txCards .tx-row').length, rows: document.querySelectorAll('#txTableBody tr').length }));
  H.check('P4 card count equals table row count', counts.cards === counts.rows && counts.cards === 20, JSON.stringify(counts));
  const todayNet = await page.evaluate(() => document.querySelector('.tx-day-head span:last-child').textContent);
  H.check('P4 Today header shows day net (−₱293.00)', todayNet === '−₱293.00', todayNet);
  const vis = await page.evaluate(() => ({ cards: getComputedStyle(document.getElementById('txCards')).display, table: getComputedStyle(document.querySelector('.tx-table-wrap table')).display }));
  H.check('P4 phone shows cards, hides table', vis.cards === 'block' && vis.table === 'none', JSON.stringify(vis));
  await page.fill('#txSearch', 'jeep'); await H.settle(page, 200);
  const jeep = await page.evaluate(() => [...document.querySelectorAll('#txCards .tx-row-desc')].map(e => e.textContent));
  H.check('P4 search filters cards (3 × Jeep fare)', jeep.length === 3 && jeep.every(d => d === 'Jeep fare'), jeep.join(','));
  await page.fill('#txSearch', 'zzz-nothing'); await H.settle(page, 200);
  H.check('P4 empty state shows when nothing matches', await page.evaluate(() => document.getElementById('txEmpty').offsetParent !== null && document.querySelectorAll('#txCards .tx-row').length === 0));
  await page.fill('#txSearch', ''); await H.settle(page, 200);
  // Tap a card → edit modal with that transaction loaded
  const target = await page.evaluate(() => { const r = document.querySelectorAll('#txCards .tx-swipe')[4]; return { id: r.dataset.id, desc: r.querySelector('.tx-row-desc').textContent }; });
  await page.tap(`#txCards .tx-swipe[data-id="${target.id}"] .tx-row`); await H.settle(page, 300);
  const modal = await page.evaluate(() => ({ open: document.getElementById('txModal').classList.contains('open'), title: document.getElementById('txModalTitle').textContent, desc: document.getElementById('txDesc').value, editTxId }));
  H.check('P4 tapping a card opens edit modal with that tx', modal.open && modal.title === 'Edit Transaction' && modal.desc === target.desc && modal.editTxId === target.id, JSON.stringify(modal));
  await page.evaluate(() => closeTxModal());
  // XSS-safe rendering of descriptions
  await page.evaluate(() => { S.transactions.push({ id: 'xss1', type: 'expense', amount: 1, desc: '<img src=x onerror="window.__xss=1">', catId: S.categories[0].id, date: ymd() }); renderTransactions(); });
  await page.waitForTimeout(200);
  const xss = await page.evaluate(() => ({ fired: !!window.__xss, text: document.querySelector('#txCards .tx-swipe[data-id="xss1"] .tx-row-desc')?.textContent || '', tableImg: !!document.querySelector('#txTableBody img') }));
  H.check('P4 descriptions are escaped (no HTML injection)', !xss.fired && xss.text.startsWith('<img') && !xss.tableImg, JSON.stringify(xss));
  await page.evaluate(() => { S.transactions = S.transactions.filter(t => t.id !== 'xss1'); renderTransactions(); });
  H.reportErrors(page, 'P4 phone');
  await ctx.close();
  const dctx = await H.newContext('desktop'); const dpage = await H.newPage(dctx); await H.go(dpage, 'transactions');
  H.check('P4 desktop hides cards, shows table', await dpage.evaluate(() => getComputedStyle(document.getElementById('txCards')).display === 'none' && getComputedStyle(document.querySelector('.tx-table-wrap table')).display !== 'none'));
  await dctx.close();
};

const catIdByName = (page, n) => page.evaluate(n => S.categories.find(c => c.name === n).id, n);
const noWarnRule = page => page.evaluate(() => { S.budgetRule = { needs: 0, wants: 100, savings: 0 }; persist(); }); // Wants budget large enough → no warning
ASSERT.phase5 = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await noWarnRule(page);
  const n0 = await page.evaluate(() => S.transactions.length);
  const transport = await catIdByName(page, 'Transport'), food = await catIdByName(page, 'Food & Dining');

  // 1) ➕ → amount focused → 150 → tap chip → Save
  await page.tap('#tabAddBtn');
  H.check('P5 amount field focused when the modal opens', await page.evaluate(() => document.activeElement && document.activeElement.id === 'txAmount'));
  const hidden = await page.evaluate(() => ({ type: getComputedStyle(document.getElementById('txType')).display, cat: getComputedStyle(document.getElementById('txCat')).display, chips: document.querySelectorAll('#txCatChips .cat-chip').length, todayActive: document.getElementById('txDateToday').classList.contains('active') }));
  H.check('P5 selects hidden, chips rendered, Today chip active', hidden.type === 'none' && hidden.cat === 'none' && hidden.chips > 5 && hidden.todayActive, JSON.stringify(hidden));
  const order = await page.evaluate(() => [...document.querySelectorAll('#txCatChips .cat-chip')].slice(0, 2).map(c => c.innerText.trim()));
  H.check('P5 chips sorted by usage (expense: Transport ×5, Food & Dining ×4 first)', order[0] === 'Transport' && order[1] === 'Food & Dining', order.join(', '));
  await page.keyboard.type('150');
  await page.tap(`#txCatChips .cat-chip[data-cat="${transport}"]`);
  await page.tap('#txSaveBtn'); await H.settle(page, 300);
  const t1 = await page.evaluate(() => ({ n: S.transactions.length, last: S.transactions[S.transactions.length - 1], open: document.getElementById('txModal').classList.contains('open') }));
  H.check('P5 quick add saved 1 tx (150, today, desc=category, expense)', t1.n === n0 + 1 && t1.last.amount === 150 && t1.last.date === '2026-12-15' && t1.last.desc === 'Transport' && t1.last.type === 'expense' && t1.last.catId === transport && !t1.open, JSON.stringify(t1.last));

  // 2) Save & add another ×2
  await page.tap('#tabAddBtn');
  H.check('P5 "Save & add another" visible when adding', await page.evaluate(() => getComputedStyle(document.getElementById('txSaveAnother')).display !== 'none'));
  await page.tap(`#txCatChips .cat-chip[data-cat="${food}"]`);
  await page.fill('#txAmount', '50'); await page.tap('#txSaveAnother'); await page.waitForTimeout(200);
  await page.fill('#txAmount', '60'); await page.tap('#txSaveAnother'); await page.waitForTimeout(200);
  const t2 = await page.evaluate(() => ({ n: S.transactions.length, open: document.getElementById('txModal').classList.contains('open'), amt: document.getElementById('txAmount').value, focus: document.activeElement.id, cat: document.getElementById('txCat').value, chipSel: document.querySelector('#txCatChips .cat-chip.selected')?.dataset.cat, last2: S.transactions.slice(-2).map(t => t.amount + '/' + t.desc), toast: document.getElementById('toast').innerText.trim() }));
  H.check('P5 add-another ×2 → 2 txs, modal open, amount empty+focused, category kept', t2.n === n0 + 3 && t2.open && t2.amt === '' && t2.focus === 'txAmount' && t2.cat === food && t2.chipSel === food && t2.last2.join() === '50/Food & Dining,60/Food & Dining', JSON.stringify(t2));
  H.check('P5 add-another shows "Saved" toast', t2.toast === 'Saved', t2.toast);
  await page.evaluate(() => closeTxModal());

  // 3) Edit pre-fills toggle, chip, date; add-another hidden
  const inc = await page.evaluate(() => S.transactions.find(t => t.desc === 'Freelance logo design'));
  await page.evaluate(id => openTxModal(id), inc.id);
  const ed = await page.evaluate(() => ({ seg: document.querySelector('#txTypeToggle .seg.active').dataset.type, chip: document.querySelector('#txCatChips .cat-chip.selected')?.dataset.cat, date: document.getElementById('txDate').value, yest: document.getElementById('txDateYesterday').classList.contains('active'), another: getComputedStyle(document.getElementById('txSaveAnother')).display, amt: document.getElementById('txAmount').value, focus: document.activeElement.id }));
  H.check('P5 edit pre-fills Income toggle, Salary chip, date + Yesterday chip', ed.seg === 'income' && ed.chip === inc.catId && ed.date === inc.date && ed.yest && ed.amt === '2,500', JSON.stringify(ed));
  H.check('P5 edit hides "Save & add another" and does not pop the keyboard', ed.another === 'none' && ed.focus !== 'txAmount', JSON.stringify(ed));
  await page.tap('#txSaveBtn'); await H.settle(page, 200);
  H.check('P5 saving an edit keeps the count and updates in place', await page.evaluate(n => S.transactions.length === n, n0 + 3));
  // toggle → income switches default category to Salary
  await page.tap('#tabAddBtn'); await page.tap('#txTypeToggle .seg-income');
  H.check('P5 switching to Income preselects Salary', await page.evaluate(() => getCat(document.getElementById('txCat').value).name === 'Salary' && document.getElementById('txModalBox').dataset.type === 'income'));
  await page.tap('#txDateYesterday');
  H.check('P5 Yesterday chip sets the date', await page.evaluate(() => document.getElementById('txDate').value === '2026-12-14' && document.getElementById('txDateYesterday').classList.contains('active') && !document.getElementById('txDateToday').classList.contains('active')));
  await page.tap('#txSaveBtn'); await page.waitForTimeout(200);
  H.check('P5 empty amount is rejected (only amount + date required)', await page.evaluate(n => S.transactions.length === n && document.getElementById('txModal').classList.contains('open'), n0 + 3));
  await page.evaluate(() => closeTxModal());

  // 4) Wants-budget warning: Proceed, and Save & add another → Proceed
  await page.evaluate(() => { S.budgetRule = { needs: 90, wants: 5, savings: 5 }; persist(); });
  await page.tap('#tabAddBtn'); await page.fill('#txAmount', '100'); await page.tap(`#txCatChips .cat-chip[data-cat="${transport}"]`);
  await page.tap('#txSaveBtn'); await page.waitForTimeout(250);
  H.check('P5 warning modal appears over budget', await page.evaluate(() => document.getElementById('warnBudgetModal').classList.contains('open')));
  await page.click('#warnBudgetModal button:has-text("Proceed")'); await page.waitForTimeout(250);
  const w1 = await page.evaluate(() => ({ n: S.transactions.length, last: S.transactions[S.transactions.length - 1], open: document.getElementById('txModal').classList.contains('open') }));
  H.check('P5 Proceed saves and closes the form', w1.n === n0 + 4 && w1.last.amount === 100 && !w1.open, JSON.stringify({ n: w1.n, a: w1.last.amount, open: w1.open }));
  await page.tap('#tabAddBtn'); await page.fill('#txAmount', '70'); await page.tap(`#txCatChips .cat-chip[data-cat="${food}"]`);
  await page.tap('#txSaveAnother'); await page.waitForTimeout(250);
  await page.click('#warnBudgetModal button:has-text("Proceed")'); await page.waitForTimeout(250);
  const w2 = await page.evaluate(() => ({ n: S.transactions.length, last: S.transactions[S.transactions.length - 1], open: document.getElementById('txModal').classList.contains('open'), amt: document.getElementById('txAmount').value, focus: document.activeElement.id, cat: document.getElementById('txCat').value }));
  H.check('P5 add-another → Proceed saves, keeps form open & reset', w2.n === n0 + 5 && w2.last.amount === 70 && w2.open && w2.amt === '' && w2.focus === 'txAmount' && w2.cat === food, JSON.stringify({ n: w2.n, a: w2.last.amount, open: w2.open, amt: w2.amt, focus: w2.focus }));
  await page.evaluate(() => closeTxModal());
  await page.tap('#tabAddBtn'); await page.fill('#txAmount', '80');
  await page.tap('#txSaveBtn'); await page.waitForTimeout(250);
  await page.click('#warnBudgetModal button:has-text("Cancel")'); await page.waitForTimeout(200);
  H.check('P5 warning Cancel saves nothing', await page.evaluate(n => S.transactions.length === n, n0 + 5));
  await page.evaluate(() => closeTxModal());
  await page.tap('#tabAddBtn'); await H.settle(page, 300); await H.shot(page, 'quick-add');
  const chipVis = await page.evaluate(() => { const el = document.getElementById('txCatChips'), s = el.querySelector('.selected'); const a = el.getBoundingClientRect(), b = s.getBoundingClientRect(); return { inView: b.left >= a.left - 1 && b.right <= a.right + 1, sel: s.innerText.trim() }; });
  H.check('P5 preselected chip is scrolled into view on reopen', chipVis.inView, JSON.stringify(chipVis));
  await page.evaluate(() => closeTxModal());
  H.reportErrors(page, 'P5 phone');
  await ctx.close();

  // Desktop: form fits the 460px modal
  const dctx = await H.newContext('desktop'); const dpage = await H.newPage(dctx);
  await dpage.click('#topbarAddBtn'); await H.settle(dpage, 300);
  const fit = await dpage.evaluate(() => { const m = document.getElementById('txModalBox'); return { w: m.getBoundingClientRect().width, sw: m.scrollWidth, cw: m.clientWidth, h: m.getBoundingClientRect().height }; });
  H.check('P5 desktop form fits the 460px modal (no horizontal overflow)', fit.w <= 460 && fit.sw <= fit.cw, JSON.stringify(fit));
  H.reportErrors(dpage, 'P5 desktop');
  await dctx.close();
};

const toastInfo = page => page.evaluate(() => { const t = document.getElementById('toast'); return { show: t.classList.contains('show'), text: t.querySelector('.toast-msg')?.textContent || '', action: t.querySelector('.toast-action')?.textContent || '' }; });
async function touchSwipe(page, cdp, x0, y0, x1, y1, steps = 8) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(350);
}
ASSERT.phase6 = async H => {
  const fs = require('fs');
  const src = fs.readFileSync(require('path').join(H.ROOT, 'assets/js/app.js'), 'utf8');
  const nConfirm = (src.match(/confirm\(/g) || []).length;
  H.check('P6 grep "confirm(" in app.js = 0', nConfirm === 0, 'count=' + nConfirm);

  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await H.go(page, 'transactions');
  // Transaction: delete → Undo restores same position & data
  const before = await page.evaluate(() => ({ i: 7, tx: JSON.stringify(S.transactions[7]), n: S.transactions.length, id: S.transactions[7].id }));
  await page.evaluate(id => deleteTx(id), before.id); await page.waitForTimeout(150);
  let ti = await toastInfo(page);
  const gone = await page.evaluate(id => !S.transactions.some(t => t.id === id) && !document.querySelector(`.tx-swipe[data-id="${id}"]`), before.id);
  H.check('P6 tx delete is immediate (no native dialog) and toast offers Undo', gone && ti.show && ti.text === 'Deleted' && ti.action === 'Undo', JSON.stringify(ti));
  await page.click('#toast .toast-action'); await page.waitForTimeout(200);
  const back = await page.evaluate(b => ({ same: JSON.stringify(S.transactions[b.i]) === b.tx, n: S.transactions.length, card: !!document.querySelector(`.tx-swipe[data-id="${b.id}"]`), saved: JSON.parse(localStorage.getItem('jns_tx')).some(t => t.id === b.id) }), before);
  H.check('P6 Undo restores tx at same index with same data (+persisted, re-rendered)', back.same && back.n === before.n && back.card && back.saved, JSON.stringify(back));
  await page.evaluate(id => deleteTx(id), before.id);
  await page.reload({ waitUntil: 'load' }); await H.settle(page);
  H.check('P6 without Undo the tx stays deleted after reload', await page.evaluate(id => !S.transactions.some(t => t.id === id) && S.transactions.length === 19, before.id));

  // Toast timing: an earlier toast's timer must not cut the 5s Undo toast short
  await page.evaluate(() => toast('first', 'info')); await page.waitForTimeout(1500);
  await page.evaluate(() => { const g = S.goals; }); // no-op
  // Goal
  await page.evaluate(() => { S.goals.push({ id: 'g1', catId: S.categories[0].id, limit: 1000 }, { id: 'g2', catId: S.categories[1].id, limit: 500 }); persist(); });
  await H.go(page, 'goals');
  const g0 = await page.evaluate(() => JSON.stringify(S.goals));
  await page.evaluate(() => deleteGoal('g1')); await page.waitForTimeout(1300);
  ti = await toastInfo(page);
  H.check('P6 Undo toast still visible 1.3s later (old toast timer cleared)', ti.show && ti.action === 'Undo', JSON.stringify(ti));
  H.check('P6 goal removed + goals page re-rendered', await page.evaluate(() => !S.goals.some(g => g.id === 'g1') && document.querySelectorAll('#goalsList .goal-card').length === 1));
  await page.click('#toast .toast-action'); await page.waitForTimeout(200);
  H.check('P6 goal Undo restores order + data', await page.evaluate(g0 => JSON.stringify(S.goals) === g0 && document.querySelectorAll('#goalsList .goal-card').length === 2, g0));
  // Category
  await H.go(page, 'settings');
  const c0 = await page.evaluate(() => ({ json: JSON.stringify(S.categories), id: S.categories[3].id, name: S.categories[3].name }));
  await page.evaluate(id => deleteCat(id), c0.id); await page.waitForTimeout(150);
  H.check('P6 category removed from list', await page.evaluate(c => !S.categories.some(x => x.id === c.id) && !document.getElementById('catList').innerText.includes(c.name), c0));
  await page.click('#toast .toast-action'); await page.waitForTimeout(200);
  H.check('P6 category Undo restores exact array + list', await page.evaluate(c => JSON.stringify(S.categories) === c.json && document.getElementById('catList').innerText.includes(c.name), c0));
  // Needs + wants
  const nw = await page.evaluate(async () => {
    const n0 = JSON.stringify(S.needsItems), w0 = JSON.stringify(S.wantsItems);
    deleteNeedsItem(S.needsItems[1].id); const nDel = S.needsItems.length; document.querySelector('#toast .toast-action').click();
    deleteWantsItem(S.wantsItems[0].id); const wDel = S.wantsItems.length; document.querySelector('#toast .toast-action').click();
    return { needs: nDel === 2 && JSON.stringify(S.needsItems) === n0, wants: wDel === 1 && JSON.stringify(S.wantsItems) === w0 };
  });
  H.check('P6 needs & wants delete + Undo restore exactly', nw.needs && nw.wants, JSON.stringify(nw));

  // Clear-all: in-app modal, Cancel keeps data, confirm clears
  await page.evaluate(() => { clearAllData(); }); await page.waitForTimeout(200);
  const cm = await page.evaluate(() => ({ open: document.getElementById('confirmModal').classList.contains('open'), ok: document.getElementById('confirmOk').innerText.trim(), title: document.getElementById('confirmTitle').innerText.trim() }));
  H.check('P6 Clear All opens the in-app confirm modal ("Delete everything")', cm.open && cm.ok === 'Delete everything', JSON.stringify(cm));
  await H.shot(page, 'confirm-clear');
  await page.click('#confirmCancel'); await page.waitForTimeout(200);
  H.check('P6 Cancel keeps the data', await page.evaluate(() => S.transactions.length === 19 && !document.getElementById('confirmModal').classList.contains('open')));
  await page.evaluate(() => { clearAllData(); }); await page.waitForTimeout(150);
  await page.click('#confirmOk'); await page.waitForTimeout(300);
  H.check('P6 confirming clears all data', await page.evaluate(() => S.transactions.length === 0 && !localStorage.getItem('jns_tx')));
  // Drive restore asks first (no network call when cancelled)
  await page.evaluate(() => { gdriveToken = 'test'; gdriveRestore(); }); await page.waitForTimeout(150);
  const dr = await page.evaluate(() => ({ open: document.getElementById('confirmModal').classList.contains('open'), ok: document.getElementById('confirmOk').innerText.trim() }));
  H.check('P6 Drive restore uses the in-app confirm ("Restore")', dr.open && dr.ok === 'Restore', JSON.stringify(dr));
  await page.click('#confirmCancel'); await page.evaluate(() => { gdriveToken = null; });
  H.reportErrors(page, 'P6 phone (undo/confirm)');
  await ctx.close();

  // Swipe (real touch events via CDP)
  const sctx = await H.newContext('phone');
  const sp = await H.newPage(sctx);
  const cdp = await sctx.newCDPSession(sp);
  await H.go(sp, 'transactions');
  const rowBox = async i => sp.evaluate(i => { const r = document.querySelectorAll('#txCards .tx-swipe')[i].getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, i);
  let b = await rowBox(1);
  await touchSwipe(sp, cdp, b.x + b.w - 30, b.y + b.h / 2, b.x + b.w - 230, b.y + b.h / 2 + 6);
  const sw1 = await sp.evaluate(() => { const s = document.querySelectorAll('#txCards .tx-swipe')[1]; const d = s.querySelector('.tx-act-del').getBoundingClientRect(); const hit = document.elementFromPoint(d.left + d.width / 2, d.top + d.height / 2); return { open: s.classList.contains('open'), delVisible: !!hit && !!hit.closest('.tx-act-del'), modal: document.getElementById('txModal').classList.contains('open') }; });
  H.check('P6 swipe left reveals Delete (visible, hit-testable), no edit modal', sw1.open && sw1.delVisible && !sw1.modal, JSON.stringify(sw1));
  await H.shot(sp, 'swipe-open');
  // Only one open at a time
  b = await rowBox(3);
  await touchSwipe(sp, cdp, b.x + b.w - 30, b.y + b.h / 2, b.x + b.w - 230, b.y + b.h / 2);
  H.check('P6 only one row open at a time', await sp.evaluate(() => { const o = document.querySelectorAll('#txCards .tx-swipe.open'); return o.length === 1 && o[0] === document.querySelectorAll('#txCards .tx-swipe')[3]; }));
  // Tap elsewhere closes it without opening the editor
  b = await rowBox(6);
  await sp.touchscreen.tap(b.x + 100, b.y + b.h / 2); await sp.waitForTimeout(300);
  H.check('P6 tapping elsewhere closes the open row (no editor)', await sp.evaluate(() => document.querySelectorAll('#txCards .tx-swipe.open').length === 0 && !document.getElementById('txModal').classList.contains('open')));
  // Vertical drag does not open a row
  b = await rowBox(2);
  await touchSwipe(sp, cdp, b.x + 200, b.y + b.h / 2, b.x + 185, b.y + b.h / 2 - 120);
  H.check('P6 vertical drag does not open a row', await sp.evaluate(() => document.querySelectorAll('#txCards .tx-swipe.open').length === 0));
  // Swipe → Delete button → removed + Undo
  b = await rowBox(1);
  const delId = await sp.evaluate(() => document.querySelectorAll('#txCards .tx-swipe')[1].dataset.id);
  await touchSwipe(sp, cdp, b.x + b.w - 30, b.y + b.h / 2, b.x + b.w - 230, b.y + b.h / 2);
  await sp.tap(`.tx-swipe[data-id="${delId}"] .tx-act-del`); await sp.waitForTimeout(250);
  const sd = await sp.evaluate(id => ({ gone: !S.transactions.some(t => t.id === id), undo: document.querySelector('#toast .toast-action')?.textContent }), delId);
  H.check('P6 swipe Delete removes the tx with an Undo toast', sd.gone && sd.undo === 'Undo', JSON.stringify(sd));
  await sp.waitForTimeout(5300);
  H.check('P6 Undo toast auto-hides after ~5s', !(await toastInfo(sp)).show);
  // Swipe → Edit
  b = await rowBox(0);
  await touchSwipe(sp, cdp, b.x + b.w - 30, b.y + b.h / 2, b.x + b.w - 230, b.y + b.h / 2);
  const editId = await sp.evaluate(() => document.querySelectorAll('#txCards .tx-swipe')[0].dataset.id);
  await sp.tap(`.tx-swipe[data-id="${editId}"] .tx-act-edit`); await sp.waitForTimeout(250);
  H.check('P6 swipe Edit opens the editor for that tx', await sp.evaluate(id => document.getElementById('txModal').classList.contains('open') && editTxId === id, editId));
  await sp.evaluate(() => closeTxModal());
  // Plain tap still opens edit
  b = await rowBox(2); await sp.waitForTimeout(450);
  await sp.touchscreen.tap(b.x + 120, b.y + b.h / 2); await sp.waitForTimeout(250);
  H.check('P6 plain tap on a card still opens edit', await sp.evaluate(() => document.getElementById('txModal').classList.contains('open') && !!editTxId));
  await sp.evaluate(() => closeTxModal());
  H.reportErrors(sp, 'P6 phone (swipe)');
  await sctx.close();
};

ASSERT.phase7 = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx); // banner is visible (no backup yet) — worst case
  await H.go(page, 'dashboard');
  const m = await page.evaluate(() => {
    const bar = document.getElementById('tabbar').getBoundingClientRect().height;
    const b = id => document.getElementById(id).getBoundingClientRect().bottom;
    const sels = ['dashFilterMode', 'dashFilterYear', 'dashFilterMonth'].map(id => { const e = document.getElementById(id); const r = e.getBoundingClientRect(); return { id, sw: e.scrollWidth, cw: e.clientWidth, w: Math.round(r.width), top: Math.round(r.top), text: e.options[e.selectedIndex].text }; });
    return { limit: 844 - bar, income: b('dashIncome'), expense: b('dashExpense'), balance: b('dashBalance'), banner: !!document.querySelector('#backupBanner .backup-banner'), sels };
  });
  H.check('P7 income/expense/net visible in first viewport (banner showing)', m.banner && Math.max(m.income, m.expense, m.balance) < m.limit, JSON.stringify({ limit: m.limit, i: Math.round(m.income), e: Math.round(m.expense), b: Math.round(m.balance) }));
  H.check('P7 filter selects on one row', new Set(m.sels.map(s => s.top)).size === 1, m.sels.map(s => s.id + '@' + s.top).join(' '));
  H.check('P7 select text not clipped (scrollWidth <= clientWidth)', m.sels.every(s => s.sw <= s.cw), m.sels.map(s => `${s.text}:${s.sw}/${s.cw}`).join(' '));
  // the longest month name must also fit
  const sep = await page.evaluate(() => { const e = document.getElementById('dashFilterMonth'); e.value = '8'; const c = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(e); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; const need = c.measureText('September').width + parseFloat(cs.paddingLeft) + 20; return { need: Math.round(need), have: e.clientWidth }; });
  H.check('P7 "September" fits in the month select', sep.need <= sep.have, JSON.stringify(sep));
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  H.check('P7 no horizontal scroll on dashboard', sw <= 390, 'scrollWidth=' + sw);
  await page.evaluate(() => { document.getElementById('dashFilterMonth').value = '11'; });
  H.reportErrors(page, 'P7 phone');
  await ctx.close();
  // Desktop dashboard: identical to baseline once the banner is out of the way
  const dctx = await H.newContext('desktop'); const dpage = await H.newPage(dctx);
  await dpage.evaluate(() => { localStorage.setItem('jns_last_backup', getNow().toISOString()); }); await dpage.reload({ waitUntil: 'load' }); await H.settle(dpage);
  await H.go(dpage, 'dashboard');
  await dpage.screenshot({ path: require('path').join(H.SHOTS, 'desktop-dashboard-nobanner.png'), animations: 'disabled', caret: 'hide' });
  const r = await H.diffRatio(require('path').join(H.ROOT, 'tools/shots/baseline/desktop-dashboard.png'), require('path').join(H.SHOTS, 'desktop-dashboard-nobanner.png'));
  H.check('P7 desktop dashboard matches baseline apart from the banner (<1% px)', r < 0.01, (r * 100).toFixed(3) + '% differ');
  await dctx.close();
};

ASSERT.phase8 = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await noWarnRule(page);
  const transport = await catIdByName(page, 'Transport'), salary = await catIdByName(page, 'Salary');
  await page.tap('#tabAddBtn');
  H.check('P8 no favorites → favorites row hidden', await page.evaluate(() => getComputedStyle(document.getElementById('txFavRow')).display === 'none'));
  // Create a favorite through the form
  await page.fill('#txAmount', '13'); await page.tap(`#txCatChips .cat-chip[data-cat="${transport}"]`);
  await page.fill('#txDesc', 'Jeep fare'); await page.tap('label.fav-toggle');
  H.check('P8 "Save as favorite" toggle checks', await page.evaluate(() => document.getElementById('txSaveFav').checked));
  await page.tap('#txSaveBtn'); await page.waitForTimeout(200);
  let favs = await page.evaluate(() => S.favorites);
  H.check('P8 saving with the toggle creates a favorite', favs.length === 1 && favs[0].desc === 'Jeep fare' && favs[0].amount === 13 && favs[0].catId === transport && favs[0].type === 'expense', JSON.stringify(favs));
  // Dedupe (desc case-insensitive + catId + type) updates the amount
  await page.tap('#tabAddBtn'); await page.fill('#txAmount', '15'); await page.tap(`#txCatChips .cat-chip[data-cat="${transport}"]`);
  await page.fill('#txDesc', 'jeep fare'); await page.tap('label.fav-toggle'); await page.tap('#txSaveBtn'); await page.waitForTimeout(200);
  favs = await page.evaluate(() => S.favorites);
  H.check('P8 same desc+category+type updates instead of duplicating', favs.length === 1 && favs[0].amount === 15 && favs[0].desc === 'Jeep fare', JSON.stringify(favs));
  // Income favorite via Save & add another (also exercises the add-another path)
  await page.tap('#tabAddBtn'); await page.tap('#txTypeToggle .seg-income'); await page.fill('#txAmount', '500');
  await page.fill('#txDesc', 'Allowance <b>x</b>'); await page.tap('label.fav-toggle'); await page.tap('#txSaveAnother'); await page.waitForTimeout(200);
  const afterAnother = await page.evaluate(() => ({ n: S.favorites.length, chips: document.querySelectorAll('#txFavRow .fav-chip').length, fav: document.getElementById('txSaveFav').checked }));
  H.check('P8 add-another stores favorite, refreshes chips, resets toggle', afterAnother.n === 2 && afterAnother.chips === 2 && !afterAnother.fav, JSON.stringify(afterAnother));
  await page.evaluate(() => closeTxModal());
  // Reopen ➕ → chips shown → tap fills everything → Save adds the tx
  await page.tap('#tabAddBtn');
  const chips = await page.evaluate(() => [...document.querySelectorAll('#txFavRow .fav-chip')].map(c => c.innerText.replace(/\s+/g, ' ').trim()));
  H.check('P8 reopening ➕ shows favorite chips ("Jeep fare ₱15")', chips[0] === 'Jeep fare ₱15' && chips.length === 2, chips.join(' | '));
  H.check('P8 favorite names are escaped', await page.evaluate(() => !document.querySelector('#txFavRow b') && document.querySelectorAll('#txFavRow .fav-chip')[1].innerText.includes('<b>x</b>')));
  const n0 = await page.evaluate(() => S.transactions.length);
  await page.tap('#txFavRow .fav-chip >> nth=0');
  const filled = await page.evaluate(() => ({ type: document.getElementById('txType').value, amt: document.getElementById('txAmount').value, cat: document.getElementById('txCat').value, desc: document.getElementById('txDesc').value, date: document.getElementById('txDate').value, seg: document.querySelector('#txTypeToggle .seg.active').dataset.type }));
  H.check('P8 tapping a favorite fills type, amount, category, description (date today)', filled.type === 'expense' && filled.seg === 'expense' && filled.amt === '15' && filled.cat === transport && filled.desc === 'Jeep fare' && filled.date === '2026-12-15', JSON.stringify(filled));
  await page.tap('#txSaveBtn'); await page.waitForTimeout(200);
  const added = await page.evaluate(() => S.transactions[S.transactions.length - 1]);
  H.check('P8 Save adds the favorite transaction', (await page.evaluate(() => S.transactions.length)) === n0 + 1 && added.amount === 15 && added.catId === transport && added.desc === 'Jeep fare', JSON.stringify(added));
  // Income favorite switches the toggle
  await page.tap('#tabAddBtn'); await page.tap('#txFavRow .fav-chip >> nth=1');
  H.check('P8 income favorite switches toggle to Income + Salary', await page.evaluate(s => document.getElementById('txType').value === 'income' && document.getElementById('txCat').value === s && document.getElementById('txAmount').value === '500', salary));
  await page.evaluate(() => closeTxModal());
  await page.tap('#tabAddBtn'); await H.settle(page, 250); await H.shot(page, 'favorites-modal'); await page.evaluate(() => closeTxModal());
  // Settings list → delete → Undo; persistence
  await H.go(page, 'settings'); await page.click('.settings-row[data-panel="favorites"]'); await H.settle(page, 200);
  H.check('P8 Settings → Favorites lists 2', await page.evaluate(() => document.querySelectorAll('#favList .fav-list-row').length === 2));
  await H.shot(page, 'settings-favorites');
  await page.click('#favList .fav-list-row >> nth=0 >> button'); await page.waitForTimeout(150);
  H.check('P8 delete favorite → removed with Undo toast', await page.evaluate(() => S.favorites.length === 1 && document.querySelectorAll('#favList .fav-list-row').length === 1 && document.querySelector('#toast .toast-action')?.textContent === 'Undo'));
  await page.click('#toast .toast-action'); await page.waitForTimeout(200);
  H.check('P8 Undo restores the favorite in place', await page.evaluate(() => S.favorites.length === 2 && S.favorites[0].desc === 'Jeep fare' && document.querySelectorAll('#favList .fav-list-row').length === 2));
  await page.reload({ waitUntil: 'load' }); await H.settle(page);
  H.check('P8 favorites persist after reload (jns_favs)', await page.evaluate(() => S.favorites.length === 2 && JSON.parse(localStorage.getItem('jns_favs')).length === 2));
  // Import an old-format backup (no favorites key)
  const oldBackup = await page.evaluate(() => { const o = JSON.parse(JSON.stringify(S)); delete o.favorites; o.transactions = o.transactions.slice(0, 5); return JSON.stringify(o); });
  await H.go(page, 'settings'); await page.click('.settings-row[data-panel="data"]');
  await importFile(H, page, oldBackup, 'old-backup.json'); // confirms the round-3 restore preview when it appears
  const imp = await page.evaluate(() => ({ favs: S.favorites, n: S.transactions.length, ls: localStorage.getItem('jns_favs') }));
  H.check('P8 old backup without favorites imports cleanly → favorites = []', Array.isArray(imp.favs) && imp.favs.length === 0 && imp.n === 5 && imp.ls === '[]', JSON.stringify(imp));
  await page.tap('#tabAddBtn');
  H.check('P8 after import: no favorites row, form works', await page.evaluate(() => getComputedStyle(document.getElementById('txFavRow')).display === 'none'));
  await page.evaluate(() => closeTxModal());
  await H.go(page, 'settings'); await page.click('.settings-row[data-panel="favorites"]');
  H.check('P8 after import: settings list shows empty state', await page.evaluate(() => /No favorites yet/.test(document.getElementById('favList').innerText)));
  H.reportErrors(page, 'P8 phone');
  await ctx.close();
};

// Contrast of an element's text vs its effective (composited) background
const contrastOf = (page, sel) => page.evaluate(sel => {
  const el = document.querySelector(sel); if (!el) return null;
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const layers = []; let n = el;
  while (n && n.nodeType === 1) { const c = parse(getComputedStyle(n).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; n = n.parentElement; }
  let bg = [255, 255, 255]; if (!n) bg = parse(getComputedStyle(document.body).backgroundColor).slice(0, 3);
  for (let i = layers.length - 1; i >= 0; i--) { const [r, g, b, a] = layers[i]; bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)]; }
  const fg = parse(getComputedStyle(el).color);
  const lum = c => { const v = c.slice(0, 3).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const f = [fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]), fg[2] * fg[3] + bg[2] * (1 - fg[3])];
  const L1 = lum(f), L2 = lum(bg);
  return +((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)).toFixed(2);
}, sel);
ASSERT.phase9 = async H => {
  const theme = p => p.evaluate(() => document.documentElement.getAttribute('data-theme'));
  // System dark, no jns_theme → dark
  const dctx = await H.newContext('phone', { colorScheme: 'dark' });
  const dp = await H.newPage(dctx);
  H.check('P9 system dark + jns_theme unset → data-theme="dark"', (await theme(dp)) === 'dark' && (await dp.evaluate(() => S.theme === 'system' && localStorage.getItem('jns_theme') !== '"light"')));
  // Choose Light in Settings → stays light after reload
  await H.go(dp, 'settings'); await dp.click('.settings-row[data-panel="appearance"]');
  H.check('P9 Settings segmented control shows "System" active', await dp.evaluate(() => document.querySelector('#themeToggle .seg.active')?.dataset.themeOpt === 'system'));
  await dp.click('#themeToggle .seg[data-theme-opt="light"]');
  H.check('P9 choosing Light with system dark → light', (await theme(dp)) === 'light');
  await dp.reload({ waitUntil: 'load' }); await H.settle(dp);
  H.check('P9 Light override survives reload', (await theme(dp)) === 'light' && (await dp.evaluate(() => S.theme === 'light' && localStorage.getItem('jns_dark') === 'false')));
  await H.go(dp, 'settings'); await dp.click('.settings-row[data-panel="appearance"]');
  await dp.click('#themeToggle .seg[data-theme-opt="system"]');
  H.check('P9 choosing System again follows the system (dark)', (await theme(dp)) === 'dark' && (await dp.evaluate(() => localStorage.getItem('jns_dark') === 'true')));
  // Live system change while in System mode; charts redraw with theme colors
  await H.go(dp, 'dashboard');
  const legendDark = await dp.evaluate(() => pieInst.options.plugins.legend.labels.color.trim());
  await dp.emulateMedia({ colorScheme: 'light' }); await dp.waitForTimeout(300);
  const live = await dp.evaluate(() => ({ t: document.documentElement.getAttribute('data-theme'), legend: pieInst.options.plugins.legend.labels.color.trim(), text2: getComputedStyle(document.documentElement).getPropertyValue('--text2').trim() }));
  H.check('P9 system switches to light live → app follows', live.t === 'light');
  H.check('P9 dashboard chart re-rendered with new theme colors', live.legend === live.text2 && live.legend !== legendDark, JSON.stringify({ before: legendDark, after: live.legend }));
  await dp.emulateMedia({ colorScheme: 'dark' }); await dp.waitForTimeout(300);
  // Sidebar toggle still works (explicit override) and its label/icon update
  await dp.evaluate(() => toggleDark());
  const sb = await dp.evaluate(() => ({ t: document.documentElement.getAttribute('data-theme'), theme: S.theme, label: document.getElementById('darkLabel').textContent }));
  H.check('P9 sidebar toggle sets explicit light (label "Dark Mode")', sb.t === 'light' && sb.theme === 'light' && sb.label === 'Dark Mode', JSON.stringify(sb));
  await dp.evaluate(() => toggleDark());
  H.check('P9 sidebar toggle back → explicit dark (label "Light Mode")', await dp.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark' && S.theme === 'dark' && document.getElementById('darkLabel').textContent === 'Light Mode'));
  // Reports chart colors resolve to real colors (not black) in dark
  await H.go(dp, 'reports');
  const rc = await dp.evaluate(() => ({ tick: trendInst.options.scales.y.ticks.color, grid: trendInst.options.scales.y.grid.color, text3: getComputedStyle(document.documentElement).getPropertyValue('--text3').trim() }));
  H.check('P9 reports chart ticks/grid use resolved theme colors', rc.tick === rc.text3 && /^#/.test(rc.grid), JSON.stringify(rc));
  // Dark screenshots + contrast of the new components
  await dp.evaluate(() => setTheme('system'));
  for (const p of H.PAGES) { await H.go(dp, p); await H.shot(dp, 'dark-' + p); }
  await H.go(dp, 'transactions');
  const checks = [['.tx-row-desc', 4.5], ['.tx-row-amt', 3], ['.tx-day-head span:last-child', 3], ['.tx-row-cat', 2], ['.tab-item.active span', 3], ['.tab-item:not(.active) span', 2], ['#tabAddBtn i', 2.5], ['.page-header-left h2', 4.5]];
  await H.go(dp, 'dashboard');
  const dashChecks = [['.backup-banner-text strong', 4.5], ['.backup-banner-text span', 3], ['#dashBalance', 3], ['#dashIncome', 3], ['#dashExpense', 3]];
  const res = [];
  for (const [s, min] of dashChecks) { const c = await contrastOf(dp, s); res.push([s, c, min]); }
  await H.go(dp, 'transactions');
  for (const [s, min] of checks) { const c = await contrastOf(dp, s); res.push([s, c, min]); }
  await dp.tap('#tabAddBtn'); await H.settle(dp, 250);
  for (const [s, min] of [['#txTypeToggle .seg.active', 3], ['#txTypeToggle .seg:not(.active)', 3], ['.cat-chip.selected span:last-child', 4.5], ['.cat-chip:not(.selected) span:last-child', 3], ['.date-chip.active', 3], ['.fav-toggle span', 3], ['#txAmount', 3]]) { const c = await contrastOf(dp, s); res.push([s, c, min]); }
  await H.shot(dp, 'dark-modal');
  await dp.evaluate(() => closeTxModal());
  await dp.evaluate(() => toast('Deleted', 'success', { actionLabel: 'Undo', onAction() {} })); await dp.waitForTimeout(350);
  for (const [s, min] of [['#toast .toast-msg', 4.5], ['#toast .toast-action', 3]]) { const c = await contrastOf(dp, s); res.push([s, c, min]); }
  await dp.evaluate(() => showUpdateBar()); await dp.waitForTimeout(300);
  res.push(['.update-bar-text', await contrastOf(dp, '.update-bar-text'), 4.5]);
  await H.shot(dp, 'dark-toast-updatebar');
  const bad = res.filter(([, c, min]) => c === null || c < min);
  H.check('P9 dark mode: new components have readable contrast', bad.length === 0, bad.length ? bad.map(([s, c, m]) => `${s}=${c}<${m}`).join(', ') : res.map(([s, c]) => s.split(' ')[0] + ':' + c).slice(0, 8).join(' '));
  H.reportErrors(dp, 'P9 phone dark');
  await dctx.close();
  // System light, unset → light
  const lctx = await H.newContext('phone', { colorScheme: 'light' });
  const lp = await H.newPage(lctx);
  H.check('P9 system light + jns_theme unset → data-theme="light"', (await theme(lp)) === 'light');
  // Old data: jns_dark=true but no jns_theme → 'system' (spec), so it follows the phone
  await lp.evaluate(() => { localStorage.setItem('jns_dark', 'true'); localStorage.removeItem('jns_theme'); }); await lp.reload({ waitUntil: 'load' }); await H.settle(lp);
  H.check('P9 legacy jns_dark=true without jns_theme → System (follows phone: light)', await lp.evaluate(() => S.theme === 'system' && document.documentElement.getAttribute('data-theme') === 'light'));
  // Plain (non-JSON) jns_theme value is accepted
  await lp.evaluate(() => localStorage.setItem('jns_theme', 'dark')); await lp.reload({ waitUntil: 'load' }); await H.settle(lp);
  H.check('P9 plain jns_theme="dark" accepted', (await theme(lp)) === 'dark');
  H.reportErrors(lp, 'P9 phone light');
  await lctx.close();
  // Desktop in dark for review
  const ddc = await H.newContext('desktop', { colorScheme: 'dark' }); const ddp = await H.newPage(ddc);
  for (const p of ['dashboard', 'transactions', 'reports']) { await H.go(ddp, p); await H.shot(ddp, 'dark-' + p); }
  H.reportErrors(ddp, 'P9 desktop dark');
  await ddc.close();
};

ASSERT.final = async H => {
  const fs = require('fs'), path = require('path');
  const swSrc = fs.readFileSync(path.join(H.ROOT, 'sw.js'), 'utf8');
  const cacheName = swSrc.match(/const CACHE_VERSION = '([^']+)'/)[1];
  const appFiles = swSrc.match(/const APP_FILES = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  H.check('F CACHE_VERSION bumped to jns-budget-v2', cacheName === 'jns-budget-v2', cacheName);
  // Every file the app requested during this whole run must be precached
  const listed = new Set(appFiles.map(p => p === './' ? '/' : p.replace(/^\./, '')));
  const requested = [...H.server.requests].filter(p => p !== '/sw.js');
  const notCached = requested.filter(p => !listed.has(p));
  H.check('F every requested app file is in APP_FILES', notCached.length === 0, notCached.length ? notCached.join(', ') : requested.length + ' distinct paths requested, all listed');
  const missingOnDisk = appFiles.filter(p => !fs.existsSync(path.join(H.ROOT, p === './' ? 'index.html' : p)));
  H.check('F every APP_FILES path exists on disk', missingOnDisk.length === 0, missingOnDisk.join(', '));

  // Offline round-trip with the real service worker
  const ctx = await H.newContext('phone', { sw: true });
  const page = await H.newPage(ctx, { fixedTime: false });
  await noWarnRule(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'load' }); await H.settle(page, 1500);
  H.check('F SW controls the page', await page.evaluate(() => !!navigator.serviceWorker.controller));
  const cached = await page.evaluate(async n => (await (await caches.open(n)).keys()).map(r => new URL(r.url).pathname), cacheName);
  const notInCache = [...listed].filter(p => !cached.includes(p));
  H.check(`F cache ${cacheName} holds all ${appFiles.length} APP_FILES`, notInCache.length === 0, notInCache.join(', ') || cached.length + ' keys');
  await H.stopServer(); await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' }); await H.settle(page, 600);
  const off = await page.evaluate(() => ({ title: document.title, nav: typeof navigate === 'function', chart: typeof Chart === 'function', n: S.transactions.length, dm: document.fonts.check('16px "DM Sans"'), bi: document.fonts.check('16px bootstrap-icons'), tabbar: getComputedStyle(document.getElementById('tabbar')).display, income: document.getElementById('dashIncome').textContent }));
  H.check('F offline: app loads (title, navigate, Chart, fonts, tab bar)', off.title === 'JNS Budget' && off.nav && off.chart && off.dm && off.bi && off.tabbar === 'flex', JSON.stringify(off));
  H.check('F offline: seed data present (20 tx, dashboard totals)', off.n === 20 && off.income === '₱21,250.00', `${off.n} tx, income ${off.income}`);
  await page.tap('#tabAddBtn'); await page.fill('#txAmount', '42');
  await page.tap('#txCatChips .cat-chip >> nth=0'); await page.fill('#txDesc', 'Offline add'); await page.tap('#txSaveBtn'); await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'load' }); await H.settle(page, 400);
  H.check('F offline: ➕ adds a transaction that survives an offline reload', await page.evaluate(() => S.transactions.length === 21 && S.transactions.some(t => t.desc === 'Offline add' && t.amount === 42)));
  await H.go(page, 'transactions'); await H.shot(page, 'offline-transactions');
  H.check('F offline: new tx visible in the card list', await page.evaluate(() => [...document.querySelectorAll('#txCards .tx-row-desc')].some(e => e.textContent === 'Offline add')));
  H.reportErrors(page, 'F offline phone');
  await ctx.setOffline(false); await ctx.close();
  await H.startServer();
};

// ───────────── Round 3 ─────────────
const chipNames = page => page.evaluate(() => [...document.querySelectorAll('#txCatChips .cat-chip')].map(c => c.innerText.trim()));
const selectNames = page => page.evaluate(() => [...document.getElementById('txCat').options].map(o => o.text));
const sameSet = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');
// Import through the real file input; from Phase 5 on a preview dialog asks first → confirm it
async function importFile(H, page, obj, name = 'backup.json', confirm = true) {
  await page.evaluate(() => { const i = document.getElementById('importFile') || document.querySelector('#panel-data input[type=file]'); i.id = i.id || 'importFile'; });
  await page.setInputFiles('#importFile', { name, mimeType: 'application/json', buffer: Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)) });
  await page.waitForTimeout(400);
  const dlg = await page.evaluate(() => document.getElementById('confirmModal').classList.contains('open'));
  if (dlg && confirm) { await page.click('#confirmOk'); await page.waitForTimeout(400); }
  return dlg;
}
ASSERT['r3-p1'] = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await noWarnRule(page);
  const types = await page.evaluate(() => Object.fromEntries(S.categories.map(c => [c.name, c.type])));
  H.check('R3P1 seed types: Salary income, Others both, Food & Dining + Savings expense', types.Salary === 'income' && types.Others === 'both' && types['Food & Dining'] === 'expense' && types.Savings === 'expense', JSON.stringify(types));
  const expected = await page.evaluate(() => ({ exp: S.categories.filter(c => c.type !== 'income').map(c => c.name), inc: S.categories.filter(c => c.type !== 'expense').map(c => c.name) }));
  await page.tap('#tabAddBtn'); await H.settle(page, 200);
  let chips = await chipNames(page);
  H.check('R3P1 Expense chips = expense + both, no Salary', sameSet(chips, expected.exp) && !chips.includes('Salary') && chips.includes('Others'), chips.join(', '));
  H.check('R3P1 hidden #txCat has the same filtered list (expense)', sameSet(await selectNames(page), chips));
  await page.tap('#txTypeToggle .seg-income');
  chips = await chipNames(page);
  const sel = await page.evaluate(() => getCat(document.getElementById('txCat').value).name);
  H.check('R3P1 Income chips = Salary + Others only, Salary selected', sameSet(chips, ['Salary', 'Others']) && sel === 'Salary', chips.join(', ') + ' / sel=' + sel);
  H.check('R3P1 hidden #txCat has the same filtered list (income)', sameSet(await selectNames(page), chips));
  // Others (both) stays selected when switching type
  await page.tap('#txCatChips .cat-chip:has-text("Others")'); await page.tap('#txTypeToggle .seg-expense');
  H.check('R3P1 a "both" category stays selected across the toggle', await page.evaluate(() => getCat(document.getElementById('txCat').value).name === 'Others'));
  await page.tap('#txTypeToggle .seg-income'); await page.tap('#txCatChips .cat-chip:has-text("Salary")'); await page.tap('#txTypeToggle .seg-expense');
  const afterSwitch = await page.evaluate(() => ({ n: getCat(document.getElementById('txCat').value).name, chip: document.querySelector('#txCatChips .cat-chip.selected')?.innerText.trim() }));
  H.check('R3P1 disallowed category is replaced by the first allowed one', afterSwitch.n !== 'Salary' && afterSwitch.n === afterSwitch.chip, JSON.stringify(afterSwitch));
  await page.evaluate(() => closeTxModal());

  // New category "Catering" (Income) through the modal
  await page.evaluate(() => { navigate('settings'); openCatModal(); });
  H.check('R3P1 new category defaults to Expense', await page.evaluate(() => document.querySelector('#catTypeToggle .seg.active')?.dataset.catType === 'expense' && document.getElementById('catType').value === 'expense'));
  await page.fill('#catName', 'Catering'); await page.click('#catTypeToggle .seg[data-cat-type="income"]');
  await page.click('#catModal .modal-footer .btn-primary'); await page.waitForTimeout(200);
  const cat = await page.evaluate(() => S.categories.find(c => c.name === 'Catering'));
  H.check('R3P1 Catering saved with type income', cat && cat.type === 'income', JSON.stringify(cat));
  const badge = await page.evaluate(() => [...document.querySelectorAll('#catList > div')].map(r => [...r.querySelectorAll('span')].map(x => x.textContent.trim()).join(' ')).find(t => t.startsWith('Catering')));
  H.check('R3P1 category list shows a type badge (Catering Income)', /^Catering Income/.test(badge || ''), badge);
  const badgeColors = await page.evaluate(() => ({ inc: !!document.querySelector('#catList .cat-type-badge.badge-income'), exp: !!document.querySelector('#catList .cat-type-badge.badge-expense'), both: !!document.querySelector('#catList .cat-type-badge.badge-neutral') }));
  H.check('R3P1 badges: income green, expense red, both neutral', badgeColors.inc && badgeColors.exp && badgeColors.both, JSON.stringify(badgeColors));
  await page.evaluate(id => openCatModal(id), cat.id);
  H.check('R3P1 editing a category shows its type', await page.evaluate(() => document.querySelector('#catTypeToggle .seg.active')?.dataset.catType === 'income'));
  await H.shot(page, 'cat-modal'); await page.evaluate(() => closeCatModal());
  await page.tap('#tabAddBtn');
  const expChips = await chipNames(page); await page.tap('#txTypeToggle .seg-income'); const incChips = await chipNames(page);
  H.check('R3P1 Catering under Income, not under Expense', incChips.includes('Catering') && !expChips.includes('Catering'), incChips.join(', '));
  await page.evaluate(() => closeTxModal());

  // Editing old data: expense category on an income transaction stays visible + selected
  const transport = await catIdByName(page, 'Transport');
  const txId = await page.evaluate(() => { const t = S.transactions.find(t => t.desc === 'Jeep fare'); t.type = 'income'; persist(); return t.id; });
  await page.evaluate(id => openTxModal(id), txId); await H.settle(page, 200);
  const ed = await page.evaluate(() => ({ seg: document.querySelector('#txTypeToggle .seg.active').dataset.type, cat: document.getElementById('txCat').value, chip: document.querySelector('#txCatChips .cat-chip.selected')?.dataset.cat, chips: [...document.querySelectorAll('#txCatChips .cat-chip')].map(c => c.innerText.trim()) }));
  H.check('R3P1 edit: mismatched category still shown + selected', ed.seg === 'income' && ed.cat === transport && ed.chip === transport && ed.chips.includes('Salary'), JSON.stringify(ed));
  await page.tap('#txSaveBtn'); await page.waitForTimeout(200);
  H.check('R3P1 edit save keeps the category unchanged', await page.evaluate(([id, c]) => S.transactions.find(t => t.id === id).catId === c, [txId, transport]));
  // Favorite with a mismatched category keeps it
  await page.evaluate(c => { S.favorites = [{ id: 'fx1', desc: 'Odd one', amount: 5, catId: c, type: 'income' }]; persist(); }, transport);
  await page.tap('#tabAddBtn'); await page.tap('#txFavRow .fav-chip >> nth=0');
  const fv = await page.evaluate(() => ({ type: document.getElementById('txType').value, cat: document.getElementById('txCat').value, chip: document.querySelector('#txCatChips .cat-chip.selected')?.dataset.cat }));
  H.check('R3P1 favorite keeps its (mismatched) category', fv.type === 'income' && fv.cat === transport && fv.chip === transport, JSON.stringify(fv));
  await page.evaluate(() => { closeTxModal(); S.favorites = []; persist(); });

  // Old localStorage without types → assigned at startup and persisted
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('jns_cats')); c.forEach(x => delete x.type); c.push({ id: 'roll1', name: 'Budget Rollover', color: '#8B5CF6', icon: 'bi-arrow-repeat', _isRollover: true }); localStorage.setItem('jns_cats', JSON.stringify(c)); });
  await page.reload({ waitUntil: 'load' }); await H.settle(page);
  const st = await page.evaluate(() => ({ t: Object.fromEntries(S.categories.map(c => [c.name, c.type])), saved: JSON.parse(localStorage.getItem('jns_cats')).every(c => c.type) }));
  H.check('R3P1 old stored categories get types on load (Catering → expense by rule, rollover → income)', st.t.Salary === 'income' && st.t.Others === 'both' && st.t.Catering === 'expense' && st.t['Budget Rollover'] === 'income' && st.saved, JSON.stringify(st.t));

  // Import a backup whose categories have no type
  const old = await page.evaluate(() => { const o = JSON.parse(JSON.stringify(S)); o.categories.forEach(c => delete c.type); delete o.favorites; delete o.theme; return o; });
  old.categories.push({ id: 'cat-income-x', name: 'SALARY', color: '#10B981', icon: 'bi-briefcase' });
  await H.go(page, 'settings');
  await importFile(H, page, old, 'old-no-types.json');
  const it = await page.evaluate(() => S.categories.map(c => c.name + ':' + c.type));
  H.check('R3P1 import without types → typed by the rules (case-insensitive)', it.includes('Salary:income') && it.includes('SALARY:income') && it.includes('Others:both') && it.includes('Food & Dining:expense') && it.every(s => /:(income|expense|both)$/.test(s)), it.join(', '));
  H.reportErrors(page, 'R3P1 phone');
  await ctx.close();
};

const amtState = (page, id = 'txAmount') => page.evaluate(id => { const e = document.getElementById(id); return { v: e.value, c: e.selectionStart }; }, id);
// Large test amounts exceed the Wants budget: accept the warning when it shows
async function proceedIfWarned(page) { await page.waitForTimeout(150); if (await page.evaluate(() => document.getElementById('warnBudgetModal').classList.contains('open'))) { await page.click('#warnBudgetModal button:has-text("Proceed")'); await page.waitForTimeout(200); } }
async function typeInto(page, id, text, clear = true) {
  if (clear) await page.evaluate(id => { const e = document.getElementById(id); e.focus(); setAmountInput(e, ''); }, id);
  await page.locator('#' + id).pressSequentially(text);
}
ASSERT['r3-p2'] = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await noWarnRule(page);
  const attrs = await page.evaluate(() => ['txAmount', 'goalAmount', 'needsAmount', 'wantsAmount'].map(id => { const e = document.getElementById(id); return id + ':' + e.type + '/' + e.inputMode + '/' + e.autocomplete; }));
  H.check('R3P2 money inputs are type=text inputmode=decimal autocomplete=off', attrs.every(a => a.endsWith(':text/decimal/off')), attrs.join(' '));
  const nonMoney = await page.evaluate(() => { navigate('settings'); return ['brNeeds', 'brWants', 'brSavings', 'cutoffDayInput', 'periodStart'].map(id => document.getElementById(id)?.type); });
  H.check('R3P2 budget-rule %, cutoff day, period start stay type=number', nonMoney.every(t => t === 'number'), nonMoney.join(','));
  await H.go(page, 'dashboard');
  await page.tap('#tabAddBtn');
  await typeInto(page, 'txAmount', '1234567.891');
  let st = await amtState(page);
  H.check('R3P2 typing 1234567.891 shows 1,234,567.89', st.v === '1,234,567.89', st.v);
  // caret in the middle
  await typeInto(page, 'txAmount', '1234');
  await page.evaluate(() => document.getElementById('txAmount').setSelectionRange(1, 1));
  await page.keyboard.type('5'); st = await amtState(page);
  H.check('R3P2 insert mid-number keeps caret after the new digit (1|,234 + 5 → 15|,234)', st.v === '15,234' && st.c === 2, JSON.stringify(st));
  await page.evaluate(() => document.getElementById('txAmount').setSelectionRange(4, 4)); // 15,2|34
  await page.keyboard.type('9'); st = await amtState(page);
  H.check('R3P2 insert after a comma group (15,2|34 + 9 → 152,9|34)', st.v === '152,934' && st.v[st.c - 1] === '9' && st.c === 5, JSON.stringify(st));
  // backspace over a comma deletes the digit before it
  await typeInto(page, 'txAmount', '1234');
  await page.evaluate(() => document.getElementById('txAmount').setSelectionRange(2, 2)); // 1,|234
  await page.keyboard.press('Backspace'); st = await amtState(page);
  H.check('R3P2 backspace over the comma removes the digit before it (1,|234 → |234)', st.v === '234' && st.c === 0, JSON.stringify(st));
  await typeInto(page, 'txAmount', 'abc-'); st = await amtState(page);
  H.check('R3P2 typing abc- changes nothing (empty stays empty)', st.v === '', JSON.stringify(st));
  await typeInto(page, 'txAmount', '12'); await page.keyboard.type('abc-'); st = await amtState(page);
  H.check('R3P2 typing abc- after 12 keeps 12', st.v === '12' && st.c === 2, JSON.stringify(st));
  await page.evaluate(() => { const e = document.getElementById('txAmount'); setAmountInput(e, ''); e.focus(); });
  await page.keyboard.insertText('₱12,345.678abc'); st = await amtState(page);
  H.check('R3P2 paste ₱12,345.678abc → 12,345.67', st.v === '12,345.67', st.v);
  await typeInto(page, 'txAmount', '.'); st = await amtState(page);
  H.check('R3P2 leading "." becomes "0."', st.v === '0.' && st.c === 2, JSON.stringify(st));
  await page.keyboard.type('5'); st = await amtState(page);
  H.check('R3P2 then typing 5 → 0.5', st.v === '0.5', st.v);
  await typeInto(page, 'txAmount', '0007'); st = await amtState(page);
  H.check('R3P2 leading zeros stripped (0007 → 7)', st.v === '7', st.v);
  await typeInto(page, 'txAmount', '9999999999.99'); st = await amtState(page);
  H.check('R3P2 integer part capped at 9 digits', st.v === '999,999,999.99', st.v);
  await typeInto(page, 'txAmount', '12.'); await page.evaluate(() => document.getElementById('txDesc').focus()); st = await amtState(page);
  H.check('R3P2 blur removes a trailing "."', st.v === '12', st.v);
  // validation
  const n0 = await page.evaluate(() => S.transactions.length);
  for (const bad of ['', '0']) {
    await page.evaluate(v => setAmountInput('txAmount', v === '' ? '' : 0), bad); await page.tap('#txSaveBtn'); await page.waitForTimeout(150);
    H.check(`R3P2 amount "${bad}" is rejected`, await page.evaluate(n => S.transactions.length === n && document.getElementById('txModal').classList.contains('open'), n0));
  }
  // save → number
  await typeInto(page, 'txAmount', '1234567.89'); await page.fill('#txDesc', 'Big one'); await page.tap('#txSaveBtn'); await proceedIfWarned(page);
  const saved = await page.evaluate(() => S.transactions[S.transactions.length - 1]);
  H.check('R3P2 save stores amount === 1234567.89 (number)', saved.amount === 1234567.89 && typeof saved.amount === 'number' && saved.desc === 'Big one', JSON.stringify(saved));
  H.check('R3P2 stored JSON has a plain number', await page.evaluate(() => JSON.parse(localStorage.getItem('jns_tx')).some(t => t.amount === 1234567.89)));
  await page.evaluate(id => openTxModal(id), saved.id); st = await amtState(page);
  H.check('R3P2 edit prefills 1,234,567.89', st.v === '1,234,567.89', st.v);
  await page.evaluate(() => closeTxModal());
  // Save & add another resets to empty
  await page.tap('#tabAddBtn'); await typeInto(page, 'txAmount', '2500'); await page.tap('#txSaveAnother'); await proceedIfWarned(page);
  const aa = await page.evaluate(() => ({ last: S.transactions[S.transactions.length - 1].amount, v: document.getElementById('txAmount').value }));
  H.check('R3P2 Save & add another saves 2500 and clears the field', aa.last === 2500 && aa.v === '', JSON.stringify(aa));
  await page.evaluate(() => closeTxModal());
  // favorite fills a formatted value; favorite stores a number
  await page.evaluate(() => { S.favorites = [{ id: 'fz', desc: 'Rent', amount: 15000.5, catId: S.categories[0].id, type: 'expense' }]; persist(); });
  await page.tap('#tabAddBtn'); await page.tap('#txFavRow .fav-chip >> nth=0'); st = await amtState(page);
  H.check('R3P2 favorite fills 15,000.50', st.v === '15,000.50', st.v);
  await typeInto(page, 'txAmount', '1999.5'); await page.tap('label.fav-toggle'); await page.tap('#txSaveBtn'); await proceedIfWarned(page);
  const fav = await page.evaluate(() => S.favorites[0]);
  H.check('R3P2 favorite update stores a number (1999.5)', fav.amount === 1999.5, JSON.stringify(fav));
  // goal / needs / wants
  const gnw = await page.evaluate(async () => {
    const type = (id, s) => { const e = document.getElementById(id); setAmountInput(e, ''); e.focus(); for (const ch of s) { const p = e.selectionStart; e.value = e.value.slice(0, p) + ch + e.value.slice(p); e.setSelectionRange(p + 1, p + 1); e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch })); } return e.value; };
    const out = {};
    openGoalModal(); out.goalShown = type('goalAmount', '25000.50'); saveGoal(); out.goal = S.goals[S.goals.length - 1].limit;
    openNeedsModal(); document.getElementById('needsName').value = 'Rent'; out.needsShown = type('needsAmount', '25000.50'); saveNeedsItem(); out.needs = S.needsItems[S.needsItems.length - 1].amount;
    openWantsModal(); document.getElementById('wantsName').value = 'Games'; out.wantsShown = type('wantsAmount', '25000.50'); saveWantsItem(); out.wants = S.wantsItems[S.wantsItems.length - 1].amount;
    openNeedsModal(S.needsItems[S.needsItems.length - 1].id); out.needsEdit = document.getElementById('needsAmount').value; closeNeedsModal();
    openGoalModal(S.goals[S.goals.length - 1].id); out.goalEdit = document.getElementById('goalAmount').value; closeGoalModal();
    const nn = S.needsItems.length; openNeedsModal(); document.getElementById('needsName').value = 'Zero'; setAmountInput('needsAmount', 0); saveNeedsItem(); out.zeroRejected = S.needsItems.length === nn; closeNeedsModal();
    return out;
  });
  H.check('R3P2 goal/needs/wants show 25,000.50 and store 25000.5', gnw.goalShown === '25,000.50' && gnw.needsShown === '25,000.50' && gnw.wantsShown === '25,000.50' && gnw.goal === 25000.5 && gnw.needs === 25000.5 && gnw.wants === 25000.5, JSON.stringify(gnw));
  H.check('R3P2 needs/goal edit prefill formatted; 0 rejected', gnw.needsEdit === '25,000.50' && gnw.goalEdit === '25,000.50' && gnw.zeroRejected, JSON.stringify(gnw));
  // de format
  await page.evaluate(() => { S.currency.format = 'de'; persist(); });
  await page.tap('#tabAddBtn'); await typeInto(page, 'txAmount', '1234,5'); st = await amtState(page);
  H.check('R3P2 de: typing 1234,5 shows 1.234,5', st.v === '1.234,5', st.v);
  await typeInto(page, 'txAmount', '12.5'); st = await amtState(page);
  H.check('R3P2 de: a "." typed from the keypad becomes the decimal comma', st.v === '12,5', st.v);
  await typeInto(page, 'txAmount', '1234567,89'); await page.tap('#txSaveBtn'); await proceedIfWarned(page);
  H.check('R3P2 de: saves 1234567.89', await page.evaluate(() => S.transactions[S.transactions.length - 1].amount === 1234567.89));
  await page.evaluate(() => { S.currency.format = 'en'; persist(); });
  await page.tap('#tabAddBtn'); await typeInto(page, 'txAmount', '1234567.89'); await H.settle(page, 100); await H.shot(page, 'amount-formatted'); await page.evaluate(() => closeTxModal());
  H.reportErrors(page, 'R3P2 phone');
  await ctx.close();
};

ASSERT['r3-p3'] = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  const labels = await page.evaluate(() => [...document.querySelectorAll('#tabbar .tab-item span, #tabbar .tab-add')].map(e => e.classList.contains('tab-add') ? '➕' : e.textContent.trim()));
  H.check('R3P3 tab labels: Dashboard, Transactions, ➕, Calendar, Budget', labels.join(',') === 'Dashboard,Transactions,➕,Calendar,Budget', labels.join(','));
  H.check('R3P3 no tab-bar button for "more" left', await page.evaluate(() => !document.querySelector('[data-tab="more"]')));
  await page.tap('.tab-item[data-tab="split"]'); await H.settle(page, 300);
  const sp = await page.evaluate(() => ({ page: document.getElementById('page-split').classList.contains('active'), tab: document.querySelector('.tab-item[data-tab="split"]').classList.contains('active'), n: document.querySelectorAll('.tab-item.active').length, more: document.getElementById('topbarMoreBtn').classList.contains('active'), title: document.getElementById('topbarTitle').textContent }));
  H.check('R3P3 Budget tab opens Budget Rule and is the only active tab', sp.page && sp.tab && sp.n === 1 && !sp.more && sp.title === 'Budget Rule', JSON.stringify(sp));
  const hdr = await page.evaluate(() => { const b = document.getElementById('topbarMoreBtn'), t = document.getElementById('topbarTitle'); const rb = b.getBoundingClientRect(), rt = t.getBoundingClientRect(); return { vis: getComputedStyle(b).display !== 'none' && rb.width > 0, right: Math.round(390 - rb.right), titleLeft: Math.round(rt.left), sameRow: Math.abs((rb.top + rb.bottom) / 2 - (rt.top + rt.bottom) / 2) < 4, size: Math.round(rb.width) + 'x' + Math.round(rb.height), add: getComputedStyle(document.getElementById('topbarAddBtn')).display, burger: getComputedStyle(document.querySelector('.menu-btn')).display, label: b.getAttribute('aria-label') }; });
  H.check('R3P3 header More visible top-right, title left, Add + burger hidden', hdr.vis && hdr.right <= 20 && hdr.titleLeft <= 20 && hdr.sameRow && hdr.add === 'none' && hdr.burger === 'none' && hdr.label === 'More', JSON.stringify(hdr));
  await page.tap('#topbarMoreBtn'); await page.waitForTimeout(300);
  H.check('R3P3 header More opens the sidebar', await page.evaluate(() => document.getElementById('sidebar').classList.contains('open')));
  await page.click('#sidebar .nav-item:has-text("Budget Goals")'); await H.settle(page, 300);
  const g = await page.evaluate(() => ({ page: document.getElementById('page-goals').classList.contains('active'), tabs: document.querySelectorAll('.tab-item.active').length, more: document.getElementById('topbarMoreBtn').classList.contains('active'), sb: document.getElementById('sidebar').classList.contains('open') }));
  H.check('R3P3 Goals from the sidebar: no tab active, More active, sidebar closed', g.page && g.tabs === 0 && g.more && !g.sb, JSON.stringify(g));
  for (const p of ['reports', 'settings']) { await H.go(page, p); H.check(`R3P3 ${p}: More active, no tab`, await page.evaluate(() => document.getElementById('topbarMoreBtn').classList.contains('active') && document.querySelectorAll('.tab-item.active').length === 0)); }
  await H.shot(page, 'header-more-active');
  for (const p of ['dashboard', 'transactions', 'calendar']) { await H.go(page, p); H.check(`R3P3 ${p}: its tab active, More not active`, await page.evaluate(p => document.querySelector(`.tab-item[data-tab="${p}"]`).classList.contains('active') && !document.getElementById('topbarMoreBtn').classList.contains('active'), p)); }
  const trunc = await page.evaluate(() => [...document.querySelectorAll('#tabbar .tab-item span')].map(s => ({ t: s.textContent, sw: s.scrollWidth, cw: s.clientWidth, w: Math.round(s.getBoundingClientRect().width), tab: Math.round(s.parentElement.getBoundingClientRect().width) })));
  H.check('R3P3 no tab label truncated', trunc.every(x => x.sw <= x.cw && x.w <= x.tab), trunc.map(x => `${x.t}:${x.sw}/${x.cw}`).join(' '));
  await H.shot(page, 'tabbar-budget');
  // dark contrast of the active header button
  H.reportErrors(page, 'R3P3 phone');
  await ctx.close();
  const dctx = await H.newContext('desktop'); const dp = await H.newPage(dctx);
  H.check('R3P3 desktop: header More hidden, tab bar hidden, Add visible', await dp.evaluate(() => getComputedStyle(document.getElementById('topbarMoreBtn')).display === 'none' && getComputedStyle(document.getElementById('tabbar')).display === 'none' && getComputedStyle(document.getElementById('topbarAddBtn')).display !== 'none'));
  H.reportErrors(dp, 'R3P3 desktop');
  await dctx.close();
  await H.compareToBaseline('desktop', ['dashboard', 'transactions', 'calendar', 'split', 'goals', 'reports'], 0.01, 'r3-baseline');
};

const settingsState = page => page.evaluate(() => ({
  list: document.getElementById('settingsNav').offsetParent !== null,
  visiblePanels: [...document.querySelectorAll('.spanel')].filter(p => p.offsetParent !== null).map(p => p.id.replace('panel-', '')),
  head: document.getElementById('spanelHead').offsetParent !== null,
  title: document.getElementById('spanelTitle').textContent,
  pageHeader: document.querySelector('#page-settings > .page-header').offsetParent !== null,
}));
const rowSum = (page, key) => page.evaluate(k => document.querySelector(`.settings-row[data-panel="${k}"] .settings-row-sum`).textContent, key);
ASSERT['r3-p4'] = async H => {
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await H.go(page, 'settings');
  const groups = await page.evaluate(() => [...document.querySelectorAll('.settings-group-label')].map(e => e.textContent));
  const rows = await page.evaluate(() => [...document.querySelectorAll('.settings-row')].map(r => ({ key: r.dataset.panel, title: r.querySelector('.settings-row-title').textContent, h: r.getBoundingClientRect().height, tile: getComputedStyle(r.querySelector('.settings-icon')).backgroundColor, icon: getComputedStyle(r.querySelector('.settings-icon i')).color, chev: getComputedStyle(r.querySelector('.settings-row-chev')).display })));
  H.check('R3P4 phone: 4 group headers (Budget setup, Pay cycle, Preferences, Data)', groups.join('|') === 'Budget setup|Pay cycle|Preferences|Data', groups.join('|'));
  H.check('R3P4 phone: 10+ rows, each ≥44px with a chevron', rows.length >= 10 && rows.every(r => r.h >= 44 && r.chev !== 'none'), rows.length + ' rows, min h ' + Math.min(...rows.map(r => r.h)));
  H.check('R3P4 phone: one solid icon-tile color per row, white icons', new Set(rows.map(r => r.tile)).size === rows.length && rows.every(r => r.icon === 'rgb(255, 255, 255)'), rows.map(r => r.tile).join(' '));
  const upper = await page.evaluate(() => getComputedStyle(document.querySelector('.settings-group-label')).textTransform);
  H.check('R3P4 group headers are uppercase', upper === 'uppercase');
  let st = await settingsState(page);
  H.check('R3P4 phone list view: no panel content visible', st.list && st.visiblePanels.length === 0 && !st.head, JSON.stringify(st));
  // summaries
  const sums = {}; for (const k of ['categories', 'needs', 'wants', 'budgetrule', 'period', 'cutoff', 'rollover', 'currency', 'appearance', 'favorites', 'data', 'cloudsync']) sums[k] = await rowSum(page, k);
  H.check('R3P4 live summaries', sums.categories === '9 categories' && sums.needs === '3 items' && sums.wants === '2 items' && sums.budgetrule === '50/30/20' && sums.period === 'Monthly · starts day 1' && sums.cutoff === 'Off' && sums.currency === '₱ · en' && sums.appearance === 'System' && sums.favorites === 'None' && sums.data === 'Never' && sums.cloudsync === 'Not connected', JSON.stringify(sums));
  await H.shot(page, 'settings-list');
  // every row opens only its panel; Back returns
  for (const r of rows) {
    await page.tap(`.settings-row[data-panel="${r.key}"]`); await page.waitForTimeout(120);
    st = await settingsState(page);
    const ok = !st.list && st.visiblePanels.length === 1 && st.visiblePanels[0] === r.key && st.head && st.title === r.title && !st.pageHeader;
    if (!ok || r.key === 'currency') await H.shot(page, 'settings-panel-' + r.key);
    await page.tap('.spanel-back'); await page.waitForTimeout(120);
    const back = await settingsState(page);
    H.check(`R3P4 row "${r.title}" → only its panel + header; Back → list`, ok && back.list && back.visiblePanels.length === 0, JSON.stringify({ st, back: back.list }));
  }
  // Back restores the list scroll position
  const sc = await page.evaluate(async () => { const m = document.querySelector('.main'); m.scrollTop = 260; await new Promise(r => setTimeout(r, 50)); const before = m.scrollTop; document.querySelector('.settings-row[data-panel="cloudsync"]').click(); const inPanel = m.scrollTop; settingsBack(); return { before, inPanel, after: m.scrollTop }; });
  H.check('R3P4 Back restores the list scroll position', sc.before > 100 && sc.inPanel === 0 && Math.abs(sc.after - sc.before) <= 1, JSON.stringify(sc));
  // sticky header in a long panel
  await page.tap('.settings-row[data-panel="rollover"]');
  const sticky = await page.evaluate(async () => { const m = document.querySelector('.main'); m.scrollTop = 400; await new Promise(r => setTimeout(r, 80)); const t = document.getElementById('spanelHead').getBoundingClientRect().top; const top = document.querySelector('.topbar').getBoundingClientRect().bottom; return { t: Math.round(t), top: Math.round(top), scrolled: m.scrollTop }; });
  H.check('R3P4 panel header stays pinned under the topbar while scrolling', sticky.scrolled > 100 && Math.abs(sticky.t - sticky.top) <= 1, JSON.stringify(sticky));
  await page.tap('.spanel-back');
  // categories add/edit from its panel
  await page.tap('.settings-row[data-panel="categories"]');
  await page.click('#panel-categories button:has-text("Add")'); await page.waitForTimeout(150);
  await page.fill('#catName', 'Pets'); await page.click('#catModal .modal-footer .btn-primary'); await page.waitForTimeout(200);
  H.check('R3P4 add a category from the Categories panel', await page.evaluate(() => S.categories.some(c => c.name === 'Pets' && c.type === 'expense') && document.getElementById('catList').innerText.includes('Pets')));
  const petsId = await catIdByName(page, 'Pets');
  await page.click(`#catList button[onclick="openCatModal('${petsId}')"]`); await page.waitForTimeout(150);
  await page.fill('#catName', 'Pets & Vet'); await page.click('#catModal .modal-footer .btn-primary'); await page.waitForTimeout(200);
  H.check('R3P4 edit a category from the Categories panel', await page.evaluate(() => S.categories.some(c => c.name === 'Pets & Vet') && document.getElementById('catList').innerText.includes('Pets & Vet')));
  await page.tap('.spanel-back');
  H.check('R3P4 summary refreshed after Back (10 categories)', (await rowSum(page, 'categories')) === '10 categories');
  // Data → Export calls exportData
  await page.evaluate(() => { window.__exp = 0; window.exportData = () => { window.__exp++; }; });
  await page.tap('.settings-row[data-panel="data"]');
  await page.click('#panel-data button:has-text("Export")');
  H.check('R3P4 Data → Export calls exportData()', await page.evaluate(() => window.__exp === 1));
  // leaving + reopening Settings always shows the list
  await H.go(page, 'dashboard'); await H.go(page, 'settings');
  st = await settingsState(page);
  H.check('R3P4 reopening Settings shows the list', st.list && st.visiblePanels.length === 0, JSON.stringify(st));
  // old stab() still works
  await page.evaluate(() => stab('currency'));
  st = await settingsState(page);
  H.check('R3P4 stab("currency") still opens the Currency panel', st.visiblePanels.join() === 'currency' && st.title === 'Currency', JSON.stringify(st));
  // summaries update + escaping
  await page.evaluate(() => { S.currency = { symbol: '<b>x</b>', format: 'de' }; S.budgetRule = { needs: 60, wants: 20, savings: 20 }; S.cutoff = { enabled: true, days: [5, 20] }; markBackupDone(true); settingsBack(); });
  const s2 = { cur: await rowSum(page, 'currency'), br: await rowSum(page, 'budgetrule'), co: await rowSum(page, 'cutoff'), data: await rowSum(page, 'data'), bold: await page.evaluate(() => !!document.querySelector('#settingsNav b')) };
  H.check('R3P4 summaries follow state and are escaped', s2.cur === '<b>x</b> · de' && !s2.bold && s2.br === '60/20/20' && s2.co === 'Days 5, 20' && s2.data === 'Last backup Dec 15', JSON.stringify(s2));
  H.reportErrors(page, 'R3P4 phone');
  await ctx.close();

  // Phone dark: screenshots + contrast
  const dk = await H.newContext('phone', { colorScheme: 'dark' }); const dpg = await H.newPage(dk);
  await H.go(dpg, 'settings'); await H.shot(dpg, 'dark-settings-list');
  const res = [];
  for (const [s, min] of [['.settings-row-title', 4.5], ['.settings-row-sum', 3], ['.settings-group-label', 3]]) res.push([s, await contrastOf(dpg, s), min]);
  await dpg.tap('.settings-row[data-panel="categories"]'); await H.settle(dpg, 150); await H.shot(dpg, 'dark-settings-panel');
  for (const [s, min] of [['.spanel-back', 3], ['.spanel-title', 4.5]]) res.push([s, await contrastOf(dpg, s), min]);
  const bad = res.filter(([, c, m]) => c === null || c < m);
  H.check('R3P4 dark: settings text contrast', bad.length === 0, res.map(([s, c]) => s + ':' + c).join(' '));
  H.reportErrors(dpg, 'R3P4 phone dark');
  await dk.close();

  // Desktop: rail + panel
  for (const scheme of ['light', 'dark']) {
    const dctx = await H.newContext('desktop', { colorScheme: scheme }); const dp = await H.newPage(dctx);
    await H.go(dp, 'settings');
    const d = await dp.evaluate(() => ({ rail: document.getElementById('settingsNav').offsetParent !== null && document.getElementById('settingsNav').getBoundingClientRect().width > 150, panels: [...document.querySelectorAll('.spanel')].filter(p => p.offsetParent !== null).map(p => p.id), active: [...document.querySelectorAll('.settings-row.active')].map(r => r.dataset.panel), head: document.getElementById('spanelHead').offsetParent !== null, sum: getComputedStyle(document.querySelector('.settings-row-sum')).display, bg: getComputedStyle(document.querySelector('.settings-row.active')).backgroundColor, side: (() => { const a = document.getElementById('settingsNav').getBoundingClientRect(), b = document.getElementById('panel-categories').getBoundingClientRect(); return b.left > a.right && Math.abs(a.top - b.top) < 40; })() }));
    H.check(`R3P4 desktop ${scheme}: rail visible, Categories active by default, side by side, no back header`, d.rail && d.panels.join() === 'panel-categories' && d.active.join() === 'categories' && !d.head && d.sum === 'none' && d.side && d.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(d));
    if (scheme === 'light') await H.shot(dp, 'settings-rail');
    await dp.click('.settings-row[data-panel="cloudsync"]'); await dp.waitForTimeout(150);
    const c = await dp.evaluate(() => ({ panels: [...document.querySelectorAll('.spanel')].filter(p => p.offsetParent !== null).map(p => p.id), active: [...document.querySelectorAll('.settings-row.active')].map(r => r.dataset.panel), rail: document.getElementById('settingsNav').offsetParent !== null }));
    H.check(`R3P4 desktop ${scheme}: clicking Cloud Sync shows only that panel`, c.panels.join() === 'panel-cloudsync' && c.active.join() === 'cloudsync' && c.rail, JSON.stringify(c));
    await H.shot(dp, (scheme === 'dark' ? 'dark-' : '') + 'settings-cloudsync');
    await H.go(dp, 'dashboard'); await H.go(dp, 'settings');
    H.check(`R3P4 desktop ${scheme}: returning keeps the last panel`, await dp.evaluate(() => document.getElementById('panel-cloudsync').offsetParent !== null));
    H.reportErrors(dp, `R3P4 desktop ${scheme}`);
    await dctx.close();
  }
};

ASSERT['r3-p5'] = async H => {
  const fs = require('fs');
  const ctx = await H.newContext('phone');
  const page = await H.newPage(ctx);
  await noWarnRule(page);
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }));
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.evaluate(() => exportData())]);
  const name = dl && dl.suggestedFilename();
  const body = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  H.check('R3P5 export file name is exactly jns-budget-backup.json', name === 'jns-budget-backup.json', name);
  H.check('R3P5 backup has _backup {app, exportedAt, txCount 20, catCount 9, goalCount 0}', body._backup && body._backup.app === 'JNS Budget' && body._backup.exportedAt === H.FIXED_TIME.toISOString() && body._backup.txCount === 20 && body._backup.catCount === 9 && body._backup.goalCount === 0 && body.transactions.length === 20, JSON.stringify(body._backup));
  H.check('R3P5 S has no _backup key; storage neither', await page.evaluate(() => !('_backup' in S) && !Object.keys(localStorage).some(k => (localStorage.getItem(k) || '').includes('_backup'))));
  H.check('R3P5 CSV export name unchanged', await page.evaluate(() => /a\.download='jns-budget-export\.csv'/.test(exportCSV.toString())));
  const share = await page.evaluate(async () => { let got = null; Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true }); Object.defineProperty(navigator, 'share', { value: async d => { got = d.files[0].name; }, configurable: true }); localStorage.removeItem('jns_last_backup'); await exportData(); return { got, marked: !!localStorage.getItem('jns_last_backup') }; });
  H.check('R3P5 Share-sheet path uses the same name + marks backup done', share.got === 'jns-budget-backup.json' && share.marked, JSON.stringify(share));
  const before = await page.evaluate(() => JSON.stringify(S.transactions));
  // 1) same file → date, no warning, confirm → same data
  await H.go(page, 'settings'); await page.tap('.settings-row[data-panel="data"]');
  let dlg = await importFile(H, page, body, name, false);
  let d = await page.evaluate(() => ({ open: document.getElementById('confirmModal').classList.contains('open'), title: document.getElementById('confirmTitle').innerText.trim(), msg: document.getElementById('confirmMsg').innerText, ok: document.getElementById('confirmOk').innerText.trim(), danger: document.getElementById('confirmOk').classList.contains('btn-danger-solid'), warn: document.querySelectorAll('#confirmMsg .restore-warn').length, val: document.getElementById('importFile').value }));
  H.check('R3P5 same file → "Restore this backup?" with date, counts, no warning, non-danger', dlg && d.title === 'Restore this backup?' && /Backup from Dec 15, 2026, 10:00 AM/.test(d.msg) && /Transactions\s+20\s+20/.test(d.msg) && d.warn === 0 && !d.danger && d.ok === 'Replace my data', JSON.stringify(d));
  H.check('R3P5 file input value reset after picking', d.val === '');
  await H.shot(page, 'restore-same');
  await page.click('#confirmOk'); await page.waitForTimeout(300);
  H.check('R3P5 confirm → data identical, no _backup in S', await page.evaluate(b => JSON.stringify(S.transactions) === b && !('_backup' in S) && document.getElementById('page-dashboard').classList.contains('active'), before));
  // 2) add 2 tx → import earlier file → warning
  await page.evaluate(() => { const c = S.categories[0].id; S.transactions.push({ id: uid(), type: 'expense', amount: 11, desc: 'New A', catId: c, date: ymd() }, { id: uid(), type: 'expense', amount: 22, desc: 'New B', catId: c, date: ymd() }); persist(); });
  await H.go(page, 'settings'); await page.tap('.settings-row[data-panel="data"]');
  dlg = await importFile(H, page, body, name, false);
  d = await page.evaluate(() => ({ msg: document.getElementById('confirmMsg').innerText, danger: document.getElementById('confirmOk').classList.contains('btn-danger-solid'), warn: [...document.querySelectorAll('#confirmMsg .restore-warn')].map(w => w.textContent) }));
  H.check('R3P5 2 new tx → red warning "2 transactions … will be removed", danger button', dlg && d.warn.some(w => /⚠ 2 transactions on this device are not in this backup and will be removed\./.test(w)) && d.danger && /Transactions\s+20\s+22/.test(d.msg), JSON.stringify(d));
  await H.shot(page, 'restore-warning');
  await page.click('#confirmCancel'); await page.waitForTimeout(200);
  H.check('R3P5 Cancel keeps the 2 new transactions', await page.evaluate(() => S.transactions.length === 22 && JSON.parse(localStorage.getItem('jns_tx')).length === 22));
  // same file again → dialog again (input was reset), confirm → gone
  dlg = await importFile(H, page, body, name, false);
  H.check('R3P5 picking the same file again opens the dialog again', dlg);
  await page.click('#confirmOk'); await page.waitForTimeout(300);
  H.check('R3P5 confirm → the 2 new transactions are gone', await page.evaluate(() => S.transactions.length === 20 && !S.transactions.some(t => /^New [AB]$/.test(t.desc))));
  // 3) device newer than the backup (created later) → extra warning
  const later = { ...body, _backup: { ...body._backup, exportedAt: new Date(H.FIXED_TIME.getTime() - 3 * 864e5).toISOString() } };
  await H.go(page, 'settings'); await page.tap('.settings-row[data-panel="data"]');
  await importFile(H, page, later, name, false);
  d = await page.evaluate(() => [...document.querySelectorAll('#confirmMsg .restore-warn')].map(w => w.textContent));
  H.check('R3P5 backup older than device changes → "changes from … after this backup" warning', d.length === 1 && /after this backup was made/.test(d[0]), JSON.stringify(d));
  await page.click('#confirmCancel'); await page.waitForTimeout(150);
  // 4) old-format backup
  const old = JSON.parse(JSON.stringify(body)); delete old._backup; old.categories.forEach(c => delete c.type); delete old.favorites;
  await importFile(H, page, old, 'jns-budget-backup-2026-11-01.json', false);
  d = await page.evaluate(() => ({ msg: document.getElementById('confirmMsg').innerText, warn: document.querySelectorAll('#confirmMsg .restore-warn').length }));
  H.check('R3P5 old backup → "Unknown date (older backup)", no warning', /Unknown date \(older backup\)/.test(d.msg) && d.warn === 0, JSON.stringify(d));
  await page.click('#confirmOk'); await page.waitForTimeout(300);
  const t = await page.evaluate(() => ({ n: S.transactions.length, types: S.categories.map(c => c.name + ':' + c.type), favs: S.favorites }));
  H.check('R3P5 old backup imports, categories typed by the rules', t.n === 20 && t.types.includes('Salary:income') && t.types.includes('Others:both') && t.types.includes('Savings:expense') && Array.isArray(t.favs), JSON.stringify(t.types));
  // invalid file
  await H.go(page, 'settings'); await page.tap('.settings-row[data-panel="data"]');
  dlg = await importFile(H, page, '{"nope":1}', 'bad.json', false);
  H.check('R3P5 invalid file → error toast, no dialog', !dlg && await page.evaluate(() => /Invalid backup file/.test(document.getElementById('toast').innerText)));
  // older destructive confirms keep their red style
  await page.evaluate(() => clearAllData()); await page.waitForTimeout(150);
  H.check('R3P5 Clear All confirm still red (danger default)', await page.evaluate(() => document.getElementById('confirmOk').classList.contains('btn-danger-solid')));
  await page.click('#confirmCancel');
  H.reportErrors(page, 'R3P5 phone');
  await ctx.close();
  // dark screenshot of the warning dialog
  const dk = await H.newContext('phone', { colorScheme: 'dark' }); const dp = await H.newPage(dk);
  await dp.evaluate(() => { const b = backupPayload(); S.transactions.push({ id: uid(), type: 'expense', amount: 5, desc: 'x', catId: S.categories[0].id, date: ymd() }); confirmImport(b); }); await dp.waitForTimeout(300);
  const c = await contrastOf(dp, '.restore-warn');
  H.check('R3P5 dark: warning text readable', c >= 3, 'contrast ' + c);
  await H.shot(dp, 'dark-restore-warning');
  H.reportErrors(dp, 'R3P5 phone dark');
  await dk.close();
};

// ───────────── main ─────────────
(async () => {
  await startServer();
  browser = await chromium.launch();
  try {
    // 1) Screenshots of every page in both profiles
    for (const kind of ['phone', 'desktop']) {
      const ctx = await newContext(kind);
      const page = await newPage(ctx);
      for (const p of PAGES) { await go(page, p); await shot(page, p); }
      await go(page, 'dashboard');
      await page.evaluate(() => openTxModal()); await settle(page, 400);
      await shot(page, 'modal');
      await page.evaluate(() => closeTxModal());
      reportErrors(page, `${kind} screenshots`);
      await ctx.close();
    }
    const n = fs.readdirSync(SHOTS).filter(f => f.endsWith('.png')).length;
    check(`screenshots written to tools/shots/${argPhase}`, n >= 16, n + ' files');

    // 2) Assertions for every phase up to the requested one (full regression each time)
    const upTo = PHASES.indexOf(argPhase);
    const H = { check, newContext, newPage, settle, go, shot, reportErrors, compareToBaseline, diffRatio, server, startServer, stopServer, URL, BASE, SHOTS, ROOT, PAGES, FIXED_TIME, SEED, argPhase };
    for (const ph of PHASES.slice(1, upTo + 1)) {
      if (!ASSERT[ph]) continue;
      console.log(`\n── ${ph} assertions ──`);
      try { await ASSERT[ph](H); } catch (e) { check(`${ph} assertions ran without exception`, false, e.message.split('\n')[0]); }
    }
  } catch (e) {
    check('harness ran without exception', false, e.stack);
  } finally {
    await browser.close();
    await stopServer();
  }
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed (phase ${argPhase})`);
  if (failed.length) { console.log('FAILED:\n - ' + failed.map(f => f.name + (f.info ? ' (' + f.info + ')' : '')).join('\n - ')); }
  process.exit(failed.length ? 1 : 0);
})();
