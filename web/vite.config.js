import { defineConfig } from 'vite';
import { existsSync, createReadStream, statSync } from 'fs';
import { resolve, extname } from 'path';

// Absolute path to the project-root models directory (sibling of web/)
const MODELS_DIR = resolve(__dirname, '../models');

const MIME_TYPES = {
  '.xml':  'text/xml',
  '.stl':  'model/stl',
  '.obj':  'text/plain',
  '.mtl':  'text/plain',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.wasm': 'application/wasm',
};

/**
 * Vite plugin that serves /models/* from the project-root models directory.
 * This lets the browser fetch model XML and STL files at runtime without
 * needing to copy or symlink them into the web/ directory.
 */
function modelsMiddleware(middlewares) {
  middlewares.use('/models', (req, res, next) => {
    const filePath = resolve(MODELS_DIR, '.' + (req.url || '/'));

    if (!filePath.startsWith(MODELS_DIR) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
      return next();
    }

    const mime = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    createReadStream(filePath).pipe(res);
  });
}

function serveModels() {
  return {
    name: 'serve-robot-models',
    configureServer(server)  { modelsMiddleware(server.middlewares); },
    configurePreviewServer(server) { modelsMiddleware(server.middlewares); },
  };
}

export default defineConfig({
  base: './',
  plugins: [serveModels()],

  server: {
    headers: {
      // Required for SharedArrayBuffer / WASM threads
      'Cross-Origin-Opener-Policy':   'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },

  optimizeDeps: {
    // mujoco-js ships its own WASM; exclude from Vite's pre-bundling
    exclude: ['mujoco-js'],
  },

  assetsInclude: ['**/*.wasm', '**/*.stl'],
});
