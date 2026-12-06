import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

// The city slice is read from the repository's processed geodata
// (assets/geo/processed), one level above this folder.
//
// The photographed blocks of the Presqu'île (src/world/sliceBlocks.js) are
// not part of the build: the site serves them beside the game under
// photos/<version>/. The dev and preview servers serve them from
// assets/geo/processed/photos/ (fetched by tools/facades/fetch.sh).
const PHOTOS = path.resolve(import.meta.dirname, '../assets/geo/processed/photos');
const serve = (req, res, next) => {
  const file = path.join(PHOTOS, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(PHOTOS + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
  res.setHeader('Content-Type', 'model/gltf-binary');
  fs.createReadStream(file).pipe(res);
};
const photos = () => ({
  name: 'photos',
  configureServer(server) { server.middlewares.use('/photos', serve); },
  configurePreviewServer(server) { server.middlewares.use('/photos', serve); },
});

export default defineConfig({
  base: './',
  plugins: [photos()],
  server: { fs: { allow: ['..'] } },
  build: { chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
});
