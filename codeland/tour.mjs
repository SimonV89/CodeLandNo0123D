import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readVault } from './compile.mjs';
import { toursDir, vaultDir } from './paths.mjs';

export {
  jumpTour,
  previousTour,
  renderSay,
  resolveTour,
  skipTour,
  spokenText,
  stepDuration,
  tickTour,
  typedText,
} from '../src/tour.js';

const GAZES = new Set(['near', 'down', 'side', 'out']);
const KINDS = new Set(['project', 'domain', 'capability', 'element']);

/** Save a script whose every focus exists in the Atlas vault. The say text is kept as given. */
export function defineTour({ title, project = '', id = '', steps } = {}, options = {}) {
  const concepts = readVault(options.vaultDir || vaultDir());
  const byKey = new Map();
  for (const concept of concepts) {
    byKey.set(concept.uid, concept);
    byKey.set(concept.slug, concept);
  }
  const errors = [];
  const heading = typeof title === 'string' ? title.trim() : '';
  if (!heading) errors.push('导览缺少 title');
  if (!Array.isArray(steps) || steps.length === 0) errors.push('导览至少需要一步');

  const resolved = [];
  const owners = new Set();
  for (const [index, step] of (Array.isArray(steps) ? steps : []).entries()) {
    const where = `第 ${index + 1} 步`;
    const say = typeof step?.say === 'string' ? step.say.trim() : '';
    if (!say) errors.push(`${where}缺少 say`);
    const gaze = step?.gaze || 'down';
    if (!GAZES.has(gaze)) errors.push(`${where}的视角无效：${step?.gaze}`);
    const focus = step?.focus ?? {};
    if (!KINDS.has(focus.kind)) {
      errors.push(`${where}的 focus.kind 无效`);
      continue;
    }
    const ref = String(focus.ref || focus.uid || '').trim();
    const found = ref ? byKey.get(ref) : focus.kind === 'project' ? null : null;
    if (!ref || !found) {
      errors.push(`${where}引用了 vault 中不存在的概念：${ref || '（空）'}`);
      continue;
    }
    if (found.kind !== focus.kind) {
      errors.push(`${where}把 ${ref} 当成了 ${focus.kind}，它是 ${found.kind}`);
      continue;
    }
    const owner = projectOf(found, concepts);
    if (!owner) errors.push(`${where}的 ${ref} 没有挂在任何一个项目上`);
    else owners.add(owner.uid);
    const casual = typeof step?.casual === 'string' ? step.casual.trim() : '';
    resolved.push({
      say,
      ...(casual ? { casual } : {}),
      gaze,
      focus: { kind: found.kind, ref: found.slug, uid: found.uid },
    });
  }

  let owner = null;
  const requested = String(project || '').trim();
  if (requested) {
    const named = byKey.get(requested);
    if (!named || named.kind !== 'project') errors.push(`没有这个项目：${requested}`);
    else if ([...owners].some((uid) => uid !== named.uid)) errors.push(`这些步骤不全属于 ${named.slug}`);
    else owner = named;
  } else if (owners.size > 1) {
    errors.push('一次导览里的步骤属于不同项目');
  } else if (owners.size === 1) {
    owner = concepts.find((concept) => concept.uid === [...owners][0]) || null;
  }

  if (errors.length || !owner) return { ok: false, errors: errors.length ? errors : ['导览没有可播放的步骤'] };

  const tourId = safeId(id || heading);
  const tour = {
    id: tourId,
    title: heading,
    project: owner.slug,
    projectUid: owner.uid,
    steps: resolved,
  };
  const dir = options.toursDir || toursDir();
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${tourId}.json`);
  writeFileSync(file, `${JSON.stringify(tour, null, 2)}\n`);
  return { ok: true, file, tour };
}

export function listTours(dir = toursDir()) {
  let names = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  return names.sort().map((name) => {
    const tour = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
    return {
      id: tour.id || name.replace(/\.json$/, ''),
      title: tour.title || '',
      project: tour.project || '',
      projectUid: tour.projectUid || '',
      file: name,
      steps: Array.isArray(tour.steps) ? tour.steps.length : 0,
    };
  });
}

function projectOf(concept, concepts) {
  const projects = concepts.filter((item) => item.kind === 'project');
  if (concept.kind === 'project') return concept;
  if (concept.kind === 'element') {
    const town = concepts.find((item) => item.kind === 'capability' && item.elements.includes(concept.slug));
    return town ? projectOf(town, concepts) : null;
  }
  const domain = concept.kind === 'domain'
    ? concept
    : concepts.find((item) => item.kind === 'domain' && (item.slug === concept.domain || item.uid === concept.domain));
  if (!domain) return null;
  if (projects.length <= 1) return projects[0] || null;
  return projects.find((item) => item.domains.includes(domain.slug) || item.domains.includes(domain.uid)) || null;
}

function safeId(value) {
  const cleaned = String(value || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  if (cleaned) return cleaned;
  let hash = 2166136261;
  for (const char of String(value || 'tour')) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `tour-${(hash >>> 0).toString(16)}`;
}
