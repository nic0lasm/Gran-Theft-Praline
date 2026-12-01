import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

const REPO = path.resolve(import.meta.dirname, '..');
const TILES = path.join(REPO, 'assets/geo/processed/photomesh');

// In development, /tuiles/<zone>/… is served from the converted photomesh
// (tools/photomesh, kept out of Git and out of the build). In production the
// same files are published next to the game by the site.
function serveTiles() {
  return {
    name: 'serve-photomesh-tiles',
    configureServer(server) {
      server.middlewares.use('/tuiles', (req, res, next) => {
        const [zone, ...rest] = decodeURIComponent(req.url.split('?')[0]).split('/').filter(Boolean);
        const file = path.join(TILES, zone || '', 'tiles', ...rest);
        if (!file.startsWith(TILES) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return next();
        res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'model/gltf-binary');
        res.setHeader('Cache-Control', 'max-age=3600');
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serveTiles()],
  // Modules shared with web/ import 'three': give them the WebGPU build, once.
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }], dedupe: ['three'] },
  server: { fs: { allow: [REPO] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 },
});
