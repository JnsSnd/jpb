/* JNS Budget — headless offline verification (helper only, not used by the app).
 * Node + Playwright equivalent of the planned offline-test.py (Python was not available).
 * Usage (from the repo root):
 *   npm i playwright && npx playwright install chromium
 *   node tools/offline-test.js
 * Writes tools/offline_dash.png and tools/offline_tx.png.
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PORT = 8765;
const URL = `http://127.0.0.1:${PORT}/index.html`;

// Tiny static file server (stand-in for `python -m http.server 8765 --bind 127.0.0.1`)
const SERVER = `
const http=require('http'),fs=require('fs'),path=require('path');
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json',
'.png':'image/png','.woff2':'font/woff2','.woff':'font/woff','.svg':'image/svg+xml'};
const root=process.argv[1];
http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';
const f=path.join(root,p);if(!f.startsWith(root)){r.writeHead(403);return r.end();}
fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end('404');}
r.writeHead(200,{'Content-Type':T[path.extname(f)]||'application/octet-stream'});r.end(d);});
}).listen(${PORT},'127.0.0.1',()=>console.log('listening'));`;

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['-e', SERVER, ROOT], { stdio: ['ignore', 'pipe', 'inherit'] });
    proc.stdout.once('data', () => resolve(proc));
    proc.once('error', reject);
  });
}

const results = [];
function check(name, ok, info = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
}

(async () => {
  let server = await startServer();
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const page = await context.newPage();
  const pageErrors = [];
  const failedReqs = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('requestfailed', r => failedReqs.push(r.url()));

  try {
    // 1) Online first visit: install SW, reload so it controls the page
    await page.goto(URL, { waitUntil: 'load' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload({ waitUntil: 'load' });
    const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
    check('SW controls the page after reload', controlled);

    // Let stale-while-revalidate writes settle, then inspect the cache
    await page.waitForTimeout(1500);
    // Version and file list are read from sw.js, so this test keeps working after CACHE_VERSION bumps
    const swSrc = require('fs').readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const cacheName = swSrc.match(/const CACHE_VERSION = '([^']+)'/)[1];
    const appFiles = swSrc.match(/const APP_FILES = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
    const cache = await page.evaluate(async name => {
      const c = await caches.open(name);
      return (await c.keys()).map(r => r.url);
    }, cacheName);
    const base = `http://127.0.0.1:${PORT}/`;
    const missing = appFiles.map(p => new globalThis.URL(p, base).href).filter(u => !cache.includes(u));
    check(`cache ${cacheName} holds every APP_FILES entry`, missing.length === 0,
      `${cache.length} entries in cache, ${appFiles.length} in APP_FILES${missing.length ? ', missing: ' + missing.join(', ') : ''}`);
    const extra = cache.filter(u => !appFiles.map(p => new globalThis.URL(p, base).href).includes(u));
    if (extra.length) console.log('      extra cache keys:', extra.join(', '));
    check('cache holds APP_FILES + the bootstrap-icons ?hash font key', cache.length === appFiles.length + 1, `actual ${cache.length}, expected ${appFiles.length + 1}`);

    // 2) Add a test transaction through the app's own state
    await page.evaluate(() => {
      S.transactions.push({ id: uid(), type: 'expense', amount: 123, desc: 'OFFLINE TEST',
        date: new Date().toISOString().slice(0, 10), catId: S.categories[0].id });
      persist();
    });

    // 3) Kill server, go offline, reload
    server.kill(); server = null;
    await new Promise(r => setTimeout(r, 300));
    await context.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800);

    const s = await page.evaluate(() => ({
      title: document.title,
      nav: typeof navigate === 'function',
      chart: typeof Chart === 'function',
      tx: S.transactions.some(t => t.desc === 'OFFLINE TEST'),
      dm: document.fonts.check('16px "DM Sans"'),
      bi: document.fonts.check('16px bootstrap-icons'),
      controlled: !!navigator.serviceWorker.controller,
    }));
    check('offline: title is "JNS Budget"', s.title === 'JNS Budget', s.title);
    check('offline: navigate() defined', s.nav);
    check('offline: Chart defined', s.chart);
    check('offline: OFFLINE TEST transaction persisted', s.tx);
    check('offline: DM Sans font loaded', s.dm);
    check('offline: bootstrap-icons font loaded', s.bi);
    check('offline: still SW-controlled', s.controlled);

    await page.screenshot({ path: path.join(__dirname, 'offline_dash.png') });
    await page.evaluate(() => navigate('transactions'));
    await page.waitForTimeout(600);
    const txVisible = await page.evaluate(() => document.body.innerText.includes('OFFLINE TEST'));
    check('offline: transactions page shows OFFLINE TEST', txVisible);
    await page.screenshot({ path: path.join(__dirname, 'offline_tx.png') });

    check('no JS page errors', pageErrors.length === 0, pageErrors.join(' | '));
    const unexpectedFails = failedReqs.filter(u => !/accounts\.google\.com|googleapis\.com/.test(u));
    console.log('Page errors:', pageErrors.length ? pageErrors : 'none');
    console.log('Failed requests (Google ones are expected offline):', failedReqs.length ? failedReqs : 'none');
    check('no unexpected failed requests', unexpectedFails.length === 0, unexpectedFails.join(', '));
  } catch (e) {
    check('test run completed', false, e.message);
  } finally {
    await browser.close();
    if (server) server.kill();
  }
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
