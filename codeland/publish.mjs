import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileWorld, readRoamFile } from './compile.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { archiveWorld } from './library.mjs';
import { repoRoot, roamsDir, vaultDir, worldFile } from './paths.mjs';

export function loadRoams(dir = roamsDir()) {
  let names = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  return names.sort().map((name) => {
    const roam = readRoamFile(readFileSync(path.join(dir, name), 'utf8'));
    roam.id = roam.id || name.replace(/\.json$/, '');
    return roam;
  });
}

export function publishWorld({ repoRoot: root = repoRoot() } = {}) {
  const source = vaultDir();
  const projects = projectConcepts(source);
  if (projects.length === 0) {
    return compileWorld({ vaultDir: source, roams: loadRoams(), repoRoot: root });
  }
  const published = [];
  for (const project of projects) {
    const compiled = compileWorld({
      vaultDir: source,
      roams: loadRoams(),
      repoRoot: root,
      projectUid: project.uid,
    });
    if (!compiled.ok) return compiled;
    if (root && !worldTouchesRepo(compiled.world, root)) continue;
    const counts = countWorld(compiled.world);
    const archived = archiveWorld(compiled.world, counts);
    published.push({
      projectId: project.uid,
      title: compiled.world.continent.title,
      version: archived.version,
      publishedAt: archived.publishedAt,
      file: archived.file,
      counts,
      gaps: compiled.world.gaps,
      world: compiled.world,
    });
  }
  if (published.length === 0) {
    return { ok: false, errors: [`仓库里没有这些概念声明的代码文件：${root}`] };
  }
  const latest = published[published.length - 1];
  const file = worldFile();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(latest.world, null, 2)}\n`);
  return {
    ok: true,
    errors: [],
    world: latest.world,
    file,
    url: 'http://127.0.0.1:4173',
    counts: latest.counts,
    published,
  };
}

function projectConcepts(dir) {
  const projects = [];
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return projects;
  }
  for (const name of names) {
    const full = path.join(dir, name);
    if (!name.endsWith('.md')) continue;
    try {
      const frontmatter = parseFrontmatter(readFileSync(full, 'utf8'));
      if (frontmatter?.kind === 'project' && frontmatter.uid) projects.push(frontmatter);
    } catch {
      continue;
    }
  }
  return projects;
}

function worldTouchesRepo(world, root) {
  const elements = world.places.filter((place) => place.kind === 'element' && place.path);
  if (elements.length === 0) return true;
  return elements.some((place) => {
    const relative = place.path;
    if (!relative || path.isAbsolute(relative)) return false;
    const full = path.resolve(root, relative);
    const base = path.resolve(root);
    return (full === base || full.startsWith(base + path.sep)) && existsSync(full);
  });
}

export function countWorld(world) {
  const count = (kind) => world.places.filter((place) => place.kind === kind).length;
  return {
    domains: count('domain'),
    capabilities: count('capability'),
    elements: count('element'),
    roams: world.roams.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const published = publishWorld();
  if (!published.ok) {
    console.error(published.errors.join('\n'));
    process.exit(1);
  }
  console.log(JSON.stringify({ url: published.url, file: published.file, counts: published.counts, gaps: published.world.gaps }, null, 2));
}
