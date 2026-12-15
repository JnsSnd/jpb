/* JNS Budget — app icon generator (helper only, not used by the app).
 * Python/Pillow was not available, so this is the Node + sharp equivalent.
 * Usage:  npm i sharp   then   node tools/make-icons.js   (from the repo root)
 * Design is on a 100x100 grid; each size is rendered at 4x and downscaled with Lanczos.
 */
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const OUT = path.join(__dirname, '..', 'assets', 'icons');
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#4DA8FF"/><stop offset="1" stop-color="#1A7AE6"/>
  </linearGradient></defs>
  <rect x="0" y="0" width="100" height="100" fill="url(#g)"/>
  <rect x="26" y="26" width="42" height="14" rx="4" ry="4" fill="#FFFFFF" fill-opacity="0.55"/>
  <rect x="22" y="33" width="56" height="40" rx="7" ry="7" fill="#FFFFFF"/>
  <rect x="56" y="46" width="22" height="14" rx="4" ry="4" fill="#2A8CF5"/>
  <circle cx="63" cy="53" r="2.8" fill="#FFFFFF"/>
</svg>`;

const FILES = [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512], // glyph already inside the 80% safe zone
  ['favicon-32.png', 32],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, size] of FILES) {
    const big = size * 4;
    await sharp(Buffer.from(SVG), { density: 72 * big / 100 })
      .resize(big, big)
      .resize(size, size, { kernel: 'lanczos3' })
      .flatten({ background: '#1A7AE6' })
      .removeAlpha()
      .png()
      .toFile(path.join(OUT, name));
    console.log('wrote', name, size + 'x' + size);
  }
})().catch(e => { console.error(e); process.exit(1); });
