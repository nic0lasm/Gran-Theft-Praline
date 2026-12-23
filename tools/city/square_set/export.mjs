// node export.mjs <web folder> <out.json> [date]
//
// Takes the triangles of place Bellecour out of the web game (its own geometry: statue of Louis XIV,
// Saint-Exupery column, 1852 pavilions, big wheel, kiosks, playground, metro) for build.py.
// Needs three, esbuild and playwright (NODE_PATH). date: the day the square is shown (default
// 2026-10-15, the first day of the Unreal game).

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(path.join(process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter)[0] : process.cwd(), 'x.js'));
const esbuild = require('esbuild');
const { chromium } = require('playwright');
const [web, out, date = '2026-10-15'] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));

// The festival of 5-8 December and its perimeter are not taken: empty stand-ins.
const left = { name: 'left-out', setup(b) {
  b.onResolve({ filter: /^web\// }, (a) => ({ path: path.resolve(web, 'src', a.path.slice(4)) }));
  b.onLoad({ filter: /(feteLumieres|fetePerimeter)\.js$/ }, () => ({ contents: 'export const buildFete = () => ({ update() {} }); export const buildPerimeter = buildFete;' }));
} };
const js = await esbuild.build({
  entryPoints: [path.join(here, 'page.js')], bundle: true, write: false, format: 'iife', logLevel: 'error', plugins: [left],
  nodePaths: (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
  define: { 'import.meta.env': '{"BASE_URL":"/"}', 'import.meta.url': '"http://localhost/"', 'import.meta.glob': 'NO_GLOB' },
  banner: { js: 'globalThis.NO_GLOB = () => ({});' },
});
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => { console.error(e.stack); process.exitCode = 1; });
await page.setContent('<html></html>');
await page.addScriptTag({ content: js.outputFiles[0].text });
console.log(await page.evaluate((d) => window.build(d), `${date}T14:00:00`));
fs.writeFileSync(out, await page.evaluate(() => JSON.stringify(window.result)));
await browser.close();
console.log(out, fs.statSync(out).size);
