import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export function projectRoot() {
  return process.env.CODELAND_ROOT
    ? path.resolve(process.env.CODELAND_ROOT)
    : path.resolve(here, '..');
}

export function vaultDir() {
  return process.env.CODELAND_VAULT
    ? path.resolve(process.env.CODELAND_VAULT)
    : path.join(projectRoot(), 'atlas');
}

export function toursDir() {
  return process.env.CODELAND_TOURS
    ? path.resolve(process.env.CODELAND_TOURS)
    : path.join(projectRoot(), 'codeland', 'tours');
}

export function roamsDir() {
  return process.env.CODELAND_ROAMS
    ? path.resolve(process.env.CODELAND_ROAMS)
    : path.join(projectRoot(), 'codeland', 'roams');
}

export function worldFile() {
  return process.env.CODELAND_WORLD
    ? path.resolve(process.env.CODELAND_WORLD)
    : path.join(projectRoot(), 'world', 'current.json');
}

export function repoRoot() {
  return process.env.CODELAND_REPO ? path.resolve(process.env.CODELAND_REPO) : '';
}

export function atlasCheckout() {
  return process.env.CODELAND_ATLAS
    ? path.resolve(process.env.CODELAND_ATLAS)
    : path.join(projectRoot(), 'ontology-atlas');
}
