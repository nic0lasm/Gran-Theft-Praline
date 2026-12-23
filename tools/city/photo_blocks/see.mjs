// node see.mjs <folder of build.py>: which triangles of scene.bin a walker sees, written to seen.json.
// Needs esbuild, three and playwright (NODE_PATH).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const [folder] = process.argv.slice(2);
const here = path.dirname(new URL(import.meta.url).pathname);
const plan = JSON.parse(fs.readFileSync(path.join(folder, 'scene.json')));
const code = require('esbuild').buildSync({ entryPoints: [path.join(here, 'see.js')], bundle: true, write: false,
  nodePaths: (process.env.NODE_PATH || '').split(':') }).outputFiles[0].text;
const server = http.createServer((q, r) => {
  if (q.url === '/scene.bin') fs.createReadStream(path.join(folder, 'scene.bin')).pipe(r);
  else r.end('<body></body>');
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const browser = await require('playwright').chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e));
const home = `http://127.0.0.1:${server.address().port}/`;
await page.goto(home);
await page.addScriptTag({ content: code });
await page.evaluate(([u, n]) => window.open3d(u, n), [home + 'scene.bin', plan.triangles]);
const seen = new Set();
const t0 = Date.now();
for (let i = 0; i < plan.eyes.length; i += 4) {
  for (const n of await page.evaluate((e) => window.look(e), plan.eyes.slice(i, i + 4))) if (n < plan.wanted) seen.add(n);
  if (i % 40 === 0) console.log(i, seen.size, Math.round((Date.now() - t0) / 1000) + ' s');
}
fs.writeFileSync(path.join(folder, 'seen.json'), JSON.stringify([...seen].sort((a, b) => a - b)));
console.log('seen', seen.size, 'of', plan.wanted);
await browser.close();
server.close();
