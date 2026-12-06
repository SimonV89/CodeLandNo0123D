import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.mjs';

function worldRoot() {
  return path.join(projectRoot(), 'world');
}

export function catalogFile() {
  return path.join(worldRoot(), 'catalog.json');
}

export function readCatalog() {
  try {
    const catalog = JSON.parse(readFileSync(catalogFile(), 'utf8'));
    if (!catalog || !Array.isArray(catalog.projects)) return { projects: [] };
    return catalog;
  } catch {
    return { projects: [] };
  }
}

function safeId(id) {
  const cleaned = String(id).replace(/[^A-Za-z0-9._-]+/g, '');
  return cleaned || 'project';
}

/** Keep one published continent as the next version of its project. Older versions stay. */
export function archiveWorld(world, counts) {
  const id = world?.continent?.uid;
  if (!id) throw new Error('世界缺少大陆 uid');
  const catalog = readCatalog();
  let project = catalog.projects.find((item) => item.id === id);
  if (!project) {
    project = { id, title: world.continent.title, versions: [] };
    catalog.projects.push(project);
  }
  project.title = world.continent.title;
  const version = project.versions.reduce((max, item) => Math.max(max, item.version), 0) + 1;
  const publishedAt = new Date().toISOString();
  const relative = path.posix.join('projects', safeId(id), `${version}.json`);
  const file = path.join(worldRoot(), ...relative.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...world, version, publishedAt }, null, 2)}\n`);
  project.versions.push({ version, publishedAt, file: relative, counts });
  mkdirSync(worldRoot(), { recursive: true });
  writeFileSync(catalogFile(), `${JSON.stringify(catalog, null, 2)}\n`);
  return { version, publishedAt, file, relative, catalog };
}

export function seedCatalogFromCurrent() {
  if (existsSync(catalogFile())) return readCatalog();
  const current = path.join(worldRoot(), 'current.json');
  if (!existsSync(current)) return { projects: [] };
  const world = JSON.parse(readFileSync(current, 'utf8'));
  if (!world?.continent?.uid) return { projects: [] };
  const counts = {
    domains: world.places.filter((place) => place.kind === 'domain').length,
    capabilities: world.places.filter((place) => place.kind === 'capability').length,
    elements: world.places.filter((place) => place.kind === 'element').length,
    roams: Array.isArray(world.roams) ? world.roams.length : 0,
  };
  return archiveWorld(world, counts).catalog;
}
