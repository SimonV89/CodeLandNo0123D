import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compileWorld, owningProjectUid } from './compile.mjs';
import { loadRoams } from './publish.mjs';
import { repoRoot, roamsDir, vaultDir } from './paths.mjs';

/** Record one declared flight. Unknown slugs are refused before any file is written. */
export function defineRoam({ action, capability, stops, id = '' }) {
  const candidate = {
    id: id || safeId(capability),
    action: String(action || '').trim(),
    capability: String(capability || '').trim(),
    stops: Array.isArray(stops) ? stops.map((stop) => String(stop).trim()).filter(Boolean) : [],
  };
  if (!candidate.action) return { ok: false, errors: ['缺少用户动作'] };
  if (!candidate.capability || candidate.stops.length === 0) {
    return { ok: false, errors: ['漫游需要 capability 和至少一站 stops'] };
  }
  const others = loadRoams().filter((roam) => roam.capability !== candidate.capability && roam.id !== candidate.id);
  const projectUid = owningProjectUid({ vaultDir: vaultDir(), capability: candidate.capability });
  const compiled = compileWorld({
    vaultDir: vaultDir(),
    roams: [...others, candidate],
    repoRoot: repoRoot(),
    projectUid,
  });
  const ownErrors = compiled.errors.filter((error) => error.includes(candidate.capability) || candidate.stops.some((stop) => error.includes(stop)) || error.includes(candidate.action));
  if (ownErrors.length) return { ok: false, errors: ownErrors };
  if (!compiled.ok) return { ok: false, errors: compiled.errors };
  const dir = roamsDir();
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${candidate.id}.json`);
  writeFileSync(file, `${JSON.stringify({
    id: candidate.id,
    action: candidate.action,
    capability: candidate.capability,
    source: 'declared',
    stops: candidate.stops,
  }, null, 2)}\n`);
  return { ok: true, file, roam: candidate };
}

function safeId(capability) {
  const tail = String(capability).split('/').pop() || 'roam';
  const cleaned = tail.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-|-$/g, '');
  return cleaned || 'roam';
}
