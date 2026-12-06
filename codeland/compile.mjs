import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { firstParagraph, parseFrontmatter } from './frontmatter.mjs';

const KINDS = new Set(['project', 'domain', 'capability', 'element']);
const SKIP_DIRS = new Set(['node_modules', 'sources', 'wiki', '.git']);

/**
 * Project a confirmed Atlas vault and declared roam files into the viewer world.
 * `depends_on` is not a flight order. A file that is not an element does not become a building.
 */
export function owningProjectUid({ vaultDir, capability }) {
  const concepts = readVault(vaultDir);
  const bySlug = new Map(concepts.map((concept) => [concept.slug, concept]));
  const byUid = new Map(concepts.map((concept) => [concept.uid, concept]));
  const found = resolve(capability, bySlug, byUid);
  if (!found || found.kind !== 'capability') return '';
  const projects = concepts.filter((concept) => concept.kind === 'project');
  const owner = projects.find((project) => ownsDomain(project, found.domain, projects));
  return owner?.uid || '';
}

export function compileWorld({ vaultDir, roams = [], repoRoot = '', projectUid = '' }) {
  const concepts = readVault(vaultDir);
  const bySlug = new Map(concepts.map((concept) => [concept.slug, concept]));
  const byUid = new Map(concepts.map((concept) => [concept.uid, concept]));
  const errors = [];
  const gaps = {
    elementsWithoutTown: [],
    capabilitiesWithoutDomain: [],
    capabilitiesWithoutRoam: [],
  };

  const projects = concepts.filter((concept) => concept.kind === 'project');
  const project = chooseProject({ projects, projectUid, roams, bySlug, byUid, errors });
  const parentOf = new Map();
  if (project) {
    const domains = concepts.filter((concept) => concept.kind === 'domain');
    for (const domain of domainsOf(project, domains, projects, bySlug)) {
      parentOf.set(domain.uid, project.uid);
    }
  }

  for (const concept of concepts.filter((item) => item.kind === 'capability')) {
    const domain = bySlug.get(concept.domain);
    if (!domain || domain.kind !== 'domain') {
      gaps.capabilitiesWithoutDomain.push(concept.slug);
      continue;
    }
    if (!parentOf.has(domain.uid)) continue;
    parentOf.set(concept.uid, domain.uid);
  }

  const townClaims = new Map();
  for (const concept of concepts.filter((item) => item.kind === 'capability')) {
    if (!parentOf.has(concept.uid)) continue;
    for (const slug of concept.elements) {
      const claims = townClaims.get(slug) ?? [];
      claims.push(concept.slug);
      townClaims.set(slug, claims);
    }
  }

  for (const concept of concepts.filter((item) => item.kind === 'element')) {
    const claims = townClaims.get(concept.slug) ?? [];
    if (claims.length === 0) {
      const mentioned = concepts.some((item) => item.kind === 'capability' && item.elements.includes(concept.slug));
      if (!mentioned) gaps.elementsWithoutTown.push(concept.slug);
      continue;
    }
    if (claims.length > 1) {
      errors.push(`${concept.slug} 同时属于 ${claims.join(' 和 ')}`);
      continue;
    }
    parentOf.set(concept.uid, bySlug.get(claims[0]).uid);
  }

  const places = [];
  if (project) {
    for (const concept of concepts) {
      if (concept.kind === 'project') continue;
      if (!parentOf.has(concept.uid)) continue;
      places.push(placeFrom(concept, parentOf.get(concept.uid), repoRoot));
    }
  }

  const placed = new Set(places.map((place) => place.uid));
  const roamsOut = [];
  const seenActions = new Set();
  for (const roam of roams) {
    const capability = resolve(roam.capability, bySlug, byUid);
    if (!capability || capability.kind !== 'capability') {
      errors.push(`漫游引用了 vault 中不存在的 capability：${roam.capability}`);
      continue;
    }
    if (!placed.has(capability.uid)) {
      const elsewhere = projects.some((item) => item.uid !== project?.uid && ownsDomain(item, capability.domain, projects));
      if (elsewhere) continue;
      errors.push(`漫游引用了当前项目里没有的 capability：${roam.capability}`);
      continue;
    }
    if (seenActions.has(roam.action)) errors.push(`用户动作重复：${roam.action}`);
    seenActions.add(roam.action);
    const stops = [];
    for (const stop of roam.stops ?? []) {
      const element = resolve(stop, bySlug, byUid);
      if (!element || element.kind !== 'element' || !placed.has(element.uid)) {
        errors.push(`漫游引用了 vault 中不存在的 element：${stop}`);
        continue;
      }
      stops.push(element.uid);
    }
    if (stops.length === 0) errors.push(`漫游 ${roam.action} 没有可降落的建筑`);
    roamsOut.push({
      id: roam.id || capability.slug.split('/').pop(),
      action: roam.action,
      capabilityUid: capability.uid,
      source: 'declared',
      stops,
    });
  }

  const flown = new Set(roamsOut.map((roam) => roam.capabilityUid));
  for (const place of places) {
    if (place.kind === 'capability' && !flown.has(place.uid)) gaps.capabilitiesWithoutRoam.push(place.title);
  }

  return {
    ok: errors.length === 0,
    errors,
    world: {
      continent: project
        ? { uid: project.uid, kind: 'project', title: project.title, summary: project.summary }
        : null,
      places,
      roams: roamsOut,
      gaps,
    },
  };
}

export function readRoamFile(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed.action !== 'string' || !parsed.action.trim()) {
    throw new Error('漫游文件缺少 action');
  }
  if (typeof parsed.capability !== 'string' || !Array.isArray(parsed.stops)) {
    throw new Error('漫游文件需要 capability 和 stops');
  }
  return {
    id: typeof parsed.id === 'string' ? parsed.id : '',
    action: parsed.action.trim(),
    capability: parsed.capability.trim(),
    stops: parsed.stops.map((stop) => String(stop).trim()).filter(Boolean),
  };
}

function chooseProject({ projects, projectUid, roams, bySlug, byUid, errors }) {
  if (projectUid) {
    const project = projects.find((item) => item.uid === projectUid);
    if (!project) errors.push(`没有这个项目：${projectUid}`);
    return project ?? null;
  }
  if (projects.length === 0) {
    errors.push('vault 里没有 kind 为 project 的概念');
    return null;
  }
  if (projects.length === 1) return projects[0];
  const owners = new Set();
  for (const roam of roams) {
    const capability = resolve(roam.capability, bySlug, byUid);
    if (!capability || capability.kind !== 'capability') {
      errors.push(`漫游引用了 vault 中不存在的 capability：${roam.capability}`);
      continue;
    }
    const owner = projects.find((item) => ownsDomain(item, capability.domain, projects));
    if (!owner) errors.push(`${capability.slug} 没有挂在任何一个项目上`);
    else owners.add(owner);
  }
  if (errors.length) return null;
  if (owners.size === 1) return [...owners][0];
  errors.push(owners.size === 0 ? 'vault 里有多个 project，需要指定项目' : '一次编译里的漫游属于不同项目');
  return null;
}

function domainsOf(project, domains, projects, bySlug) {
  const listed = project.domains.map((slug) => bySlug.get(slug)).filter((domain) => domain?.kind === 'domain');
  if (projects.length > 1) return listed;
  const claimed = new Set(listed.map((domain) => domain.uid));
  return [...listed, ...domains.filter((domain) => !claimed.has(domain.uid))];
}

function ownsDomain(project, domainSlug, projects) {
  if (projects.length === 1) return project.uid === projects[0].uid;
  return project.domains.includes(domainSlug);
}

export function readVault(vaultDir) {
  const concepts = [];
  for (const file of walk(vaultDir)) {
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const frontmatter = parseFrontmatter(text);
    if (!frontmatter || !KINDS.has(frontmatter.kind)) continue;
    if (!frontmatter.uid || !frontmatter.slug || !frontmatter.title) continue;
    concepts.push({
      uid: String(frontmatter.uid),
      slug: String(frontmatter.slug),
      kind: frontmatter.kind,
      title: String(frontmatter.title),
      summary: firstParagraph(text),
      domain: stringOrEmpty(frontmatter.domain),
      path: stringOrEmpty(frontmatter.path),
      files: sourceFiles(frontmatter, text),
      elements: asList(frontmatter.elements),
      domains: asList(frontmatter.domains),
    });
  }
  return concepts;
}

function placeFrom(concept, parentUid, repoRoot) {
  const place = {
    uid: concept.uid,
    kind: concept.kind,
    title: concept.title,
    parentUid,
    summary: concept.summary,
  };
  if (concept.kind === 'element') {
    place.files = concept.files;
    place.path = concept.files[0] || concept.path;
    place.volume = volumeOf(repoRoot, place.files.length ? place.files : [place.path]);
    place.biome = biomeOf(place.path);
  }
  return place;
}

function sourceFiles(frontmatter, text) {
  const found = [];
  const add = (value) => {
    const file = looksLikePath(value);
    if (file && !found.includes(file)) found.push(file);
  };
  for (const item of asList(frontmatter.files)) add(item);
  const body = String(text).replace(/^---[\s\S]*?\n---\r?\n?/, '');
  for (const line of body.split(/\r?\n/)) {
    const item = line.match(/^\s*-\s+(.+)$/);
    if (item) add(item[1]);
  }
  add(frontmatter.path);
  return found;
}

function looksLikePath(value) {
  const text = String(value ?? '').trim().replace(/^[`"']+|[`"']+$/g, '').split(/\s/)[0];
  if (!text || text.includes('..') || text.includes('\\')) return '';
  if (!text.includes('/') && !/\.[a-z0-9]{1,8}$/i.test(text)) return '';
  return text;
}

function volumeOf(repoRoot, files) {
  const list = (Array.isArray(files) ? files : [files]).filter(Boolean);
  let lines = 0;
  let found = false;
  for (const relativePath of list) {
    const file = safeJoin(repoRoot, relativePath);
    if (!file) continue;
    try {
      lines += readFileSync(file, 'utf8').split(/\r?\n/).length;
      found = true;
    } catch { /* 缺文件时按最小体量 */ }
  }
  if (!found) return 2;
  if (lines > 800) return 6;
  if (lines > 300) return 5;
  if (lines > 120) return 4;
  if (lines > 40) return 3;
  return 2;
}

function biomeOf(relativePath) {
  const value = relativePath.toLowerCase();
  if (/\.(tsx|vue|svelte)$/.test(value) || /\/(pages|views|components)\//.test(value)) return 'shore';
  if (/\/(api|routes|handlers|controllers)\//.test(value) || /api|route|handler|controller/.test(value)) return 'harbor';
  if (/store|repo|schema|sql|database/.test(value)) return 'warehouse';
  return 'inland';
}

function safeJoin(root, relativePath) {
  if (!root || !relativePath || path.isAbsolute(relativePath)) return '';
  const base = path.resolve(root);
  const full = path.resolve(base, relativePath);
  if (full !== base && !full.startsWith(base + path.sep)) return '';
  return full;
}

function resolve(ref, bySlug, byUid) {
  return bySlug.get(ref) || byUid.get(ref) || null;
}

function asList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}

function stringOrEmpty(value) {
  return typeof value === 'string' ? value : '';
}

function* walk(dir) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(full);
      continue;
    }
    if (entry.isFile() && entry.name.endsWith('.md')) {
      try {
        if (statSync(full).isFile()) yield full;
      } catch {
        continue;
      }
    }
  }
}
