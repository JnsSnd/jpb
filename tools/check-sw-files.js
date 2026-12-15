/* Checks that every path in sw.js APP_FILES exists on disk (one 404 breaks cache.addAll).
 * Usage: node tools/check-sw-files.js   (from the repo root)
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const list = src.match(/const APP_FILES = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
let bad = 0;
for (const p of list) {
  const rel = p === './' ? 'index.html' : p.replace(/^\.\//, '');
  const ok = fs.existsSync(path.join(root, rel));
  if (!ok) bad++;
  console.log((ok ? 'OK   ' : 'MISSING ') + p);
}
console.log(`${list.length} entries, ${bad} missing`);
process.exit(bad ? 1 : 0);
