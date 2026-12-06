import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import { parseFrontmatter } from './codeland/frontmatter.mjs';

function publishedWorld() {
  const root = path.resolve('world');
  const tourRoot = path.resolve('codeland', 'tours');
  const atlasRoot = path.resolve('atlas');
  return {
    name: 'codeland-world',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url?.split('?')[0];
        if (url === '/tours/index.json' || url === '/tours/names.json' || url?.startsWith('/tours/')) {
          serveTour(url, tourRoot, atlasRoot, response);
          return;
        }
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

function serveTour(url, tourRoot, atlasRoot, response) {
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'no-store');
  if (url === '/tours/index.json') {
    response.end(JSON.stringify(tourIndex(tourRoot)));
    return;
  }
  if (url === '/tours/names.json') {
    response.end(JSON.stringify(conceptNames(atlasRoot)));
    return;
  }
  const name = decodeURIComponent(url.slice('/tours/'.length));
  if (!name.endsWith('.json') || name.includes('/') || name.includes('\\') || name.includes('..')) {
    response.statusCode = 404;
    response.end('{}');
    return;
  }
  const file = path.resolve(tourRoot, name);
  if (!file.startsWith(tourRoot + path.sep) || !existsSync(file)) {
    response.statusCode = 404;
    response.end('{}');
    return;
  }
  response.end(readFileSync(file));
}

function tourIndex(tourRoot) {
  if (!existsSync(tourRoot)) return [];
  const listed = [];
  for (const name of readdirSync(tourRoot).filter((item) => item.endsWith('.json')).sort()) {
    try {
      const tour = JSON.parse(readFileSync(path.join(tourRoot, name), 'utf8'));
      listed.push({
        id: tour.id || name.replace(/\.json$/, ''),
        title: tour.title || name,
        projectUid: tour.projectUid || '',
        file: name,
        steps: Array.isArray(tour.steps) ? tour.steps.length : 0,
      });
    } catch { /* 一份坏脚本不挡住其余导览 */ }
  }
  return listed;
}

function conceptNames(atlasRoot) {
  const names = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      try {
        if (!statSync(full).isFile()) continue;
        const frontmatter = parseFrontmatter(readFileSync(full, 'utf8'));
        if (!frontmatter?.uid || !frontmatter.slug || !frontmatter.kind) continue;
        names.push({ uid: String(frontmatter.uid), slug: String(frontmatter.slug), kind: String(frontmatter.kind) });
      } catch { /* 跳过读不到的概念文件 */ }
    }
  };
  walk(atlasRoot);
  return names;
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
