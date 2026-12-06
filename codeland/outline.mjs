import { readVault } from './compile.mjs';
import { vaultDir } from './paths.mjs';

/** Read one continent as districts, subsystems, and buildings. Does not write the vault. */
export function outlineArchitecture({ project = '' } = {}, options = {}) {
  const concepts = readVault(options.vaultDir || vaultDir());
  const projects = concepts.filter((concept) => concept.kind === 'project');
  const query = String(project || '').trim();
  let chosen = null;
  if (!query) {
    if (projects.length !== 1) {
      return {
        ok: false,
        errors: [projects.length === 0 ? 'vault 里没有项目' : 'vault 里有多个项目，需要指定项目'],
        projects: projects.map(publicProject),
      };
    }
    chosen = projects[0];
  } else {
    chosen = projects.find((item) => sameProject(item, query));
    if (!chosen) return { ok: false, errors: [`没有这个项目：${query}`] };
  }

  const listed = chosen.domains
    .map((ref) => concepts.find((concept) => concept.kind === 'domain' && (concept.slug === ref || concept.uid === ref)))
    .filter(Boolean);
  const seen = new Set(listed.map((domain) => domain.uid));
  const domains = frontFirst(projects.length === 1
    ? [...listed, ...concepts.filter((concept) => concept.kind === 'domain' && !seen.has(concept.uid))]
    : listed);

  return {
    ok: true,
    project: publicProject(chosen),
    domains: domains.map((domain) => ({
      slug: domain.slug,
      uid: domain.uid,
      title: domain.title,
      summary: domain.summary,
      capabilities: concepts
        .filter((concept) => concept.kind === 'capability' && (concept.domain === domain.slug || concept.domain === domain.uid))
        .sort((a, b) => a.slug.localeCompare(b.slug))
        .map((capability) => ({
          slug: capability.slug,
          uid: capability.uid,
          title: capability.title,
          summary: capability.summary,
          elements: capability.elements
            .map((ref) => concepts.find((concept) => concept.kind === 'element' && (concept.slug === ref || concept.uid === ref)))
            .filter(Boolean)
            .map((element) => ({
              slug: element.slug,
              uid: element.uid,
              title: element.title,
              summary: element.summary,
            })),
        })),
    })),
  };
}

function frontFirst(domains) {
  const front = [];
  const rest = [];
  for (const domain of domains) (isFrontDistrict(domain) ? front : rest).push(domain);
  return [...front, ...rest];
}

function isFrontDistrict(domain) {
  const title = domain.title || '';
  const slug = domain.slug || '';
  if (title.includes('前端')) return true;
  return /(^|\/|-)(shell|frontend|front-end)($|-)/i.test(slug);
}

function publicProject(project) {
  return { slug: project.slug, uid: project.uid, title: project.title, summary: project.summary };
}

function sameProject(project, query) {
  if (project.slug === query || project.uid === query || project.title === query) return true;
  const folded = query.toLowerCase();
  if ((folded === 'foundation' || query === '基础平台') && (project.slug === 'base-platform' || project.title === '基础平台')) return true;
  return project.slug.toLowerCase() === folded || project.title.toLowerCase() === folded;
}
