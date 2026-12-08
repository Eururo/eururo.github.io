import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Keep the small loading screen independent from the WebGL bundle, as in the approved release.
function loadingScreen() {
  const source = () =>
    readFileSync(new URL('./src/ui/loading/loading-screen.js', import.meta.url), 'utf8');
  const filename =
    'assets/js/loading-screen-' +
    createHash('sha256').update(source()).digest('hex').slice(0, 8) +
    '.js';
  let base;
  return {
    name: 'minive-loading-screen',
    configResolved(config) {
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0].endsWith('/' + filename)) {
          res.setHeader('Content-Type', 'text/javascript');
          res.end(source());
        } else next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: filename, source: source() });
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        html = html.replace(
          /<script type="module"(?![^>]*data-game-entry)/g,
          '<script type="module" data-game-entry',
        );
        return {
          html,
          tags: [{ tag: 'script', attrs: { src: base + filename, defer: true }, injectTo: 'head' }],
        };
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [loadingScreen()],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1300,
    rolldownOptions: {
      output: {
        entryFileNames: 'assets/js/[name]-[hash].js',
        chunkFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: (asset) => {
          if (asset.names?.some((name) => name.includes('basis_transcoder'))) {
            return 'decoders/basis/[name]-[hash][extname]';
          }
          return asset.names?.some((name) => name.endsWith('.css'))
            ? 'assets/css/[name]-[hash][extname]'
            : 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
});
