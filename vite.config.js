import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

function publishedWorld() {
  const root = path.resolve('world');
  return {
    name: 'codeland-world',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url?.split('?')[0];
        const published = url === '/world/catalog.json' || url === '/world/current.json' || url?.startsWith('/world/projects/');
        if (!published || !url.endsWith('.json')) return next();
        const relative = decodeURIComponent(url.slice('/world/'.length));
        const file = path.resolve(root, relative);
        const inside = file === root || file.startsWith(root + path.sep);
        if (!inside || !existsSync(file)) {
          response.statusCode = 404;
          response.end('{}');
          return;
        }
        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Cache-Control', 'no-store');
        response.end(readFileSync(file));
      });
    },
  };
}

export default defineConfig({
  plugins: [publishedWorld()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    watch: { ignored: ['**/ontology-atlas/**', '**/world/**'] },
  },
  build: {
    target: 'es2022',
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
  },
});
