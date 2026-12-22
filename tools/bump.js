// Bump the ?v=N cache-bust version across all HTML files, and the service
// worker's VERSION with it (that is what retires the old offline cache).
//   node tools/bump.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = fs.readdirSync(root).filter((f) => f.endsWith('.html')).sort();
if (!files.length) { console.error('no *.html files found'); process.exit(1); }

const swPath = path.join(root, 'sw.js');
const swSrc = fs.readFileSync(swPath, 'utf8');
const swMatch = swSrc.match(/const VERSION = (\d+);/);
if (!swMatch) { console.error('no VERSION in sw.js'); process.exit(1); }
const current = +swMatch[1];
const next = current + 1;

const ASSET_TAG = /(?:src|href)="((?:js|css)\/[^"]+)"/g;
const updates = [];
const errors = [];

for (const f of files) {
  const p = path.join(root, f);
  const src = fs.readFileSync(p, 'utf8');
  const tags = [...src.matchAll(ASSET_TAG)];
  for (const m of tags) {
    if (!/\?v=\d+$/.test(m[1])) errors.push(`${f}: local asset missing ?v=N -> ${m[1]}`);
  }
  let count = 0;
  const out = src.replace(/((?:src|href)="(?:js|css)\/[^"?]+)\?v=\d+"/g, (_, pre) => {
    count++;
    return `${pre}?v=${next}"`;
  });
  if (count === 0) errors.push(`${f}: 0 versioned js/ or css/ tags replaced`);
  updates.push([p, out]);
}

if (errors.length) {
  for (const e of errors) console.error('ERROR:', e);
  process.exit(1);
}

for (const [p, out] of updates) fs.writeFileSync(p, out);
fs.writeFileSync(swPath, swSrc.replace(/const VERSION = \d+;/, `const VERSION = ${next};`));
console.log(`v=${current} -> v=${next} in ${files.join(', ')}, sw.js`);
