import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compileWorld } from './compile.mjs';
import { archiveWorld, readCatalog } from './library.mjs';

test('the same project keeps an older version when published again', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'codeland-library-'));
  const previous = process.env.CODELAND_ROOT;
  process.env.CODELAND_ROOT = root;
  try {
    const world = {
      continent: { uid: 'project-a', kind: 'project', title: '甲', summary: '' },
      places: [],
      roams: [],
      gaps: {},
    };
    const first = archiveWorld(world, { domains: 1, capabilities: 0, elements: 0, roams: 0 });
    const second = archiveWorld({ ...world, continent: { ...world.continent, title: '甲二' } }, { domains: 1, capabilities: 1, elements: 2, roams: 1 });
    assert.equal(first.version, 1);
    assert.equal(second.version, 2);
    const catalog = readCatalog();
    assert.equal(catalog.projects.length, 1);
    assert.deepEqual(catalog.projects[0].versions.map((item) => item.version), [1, 2]);
    assert.equal(JSON.parse(readFileSync(first.file, 'utf8')).continent.title, '甲');
    assert.equal(JSON.parse(readFileSync(second.file, 'utf8')).continent.title, '甲二');
  } finally {
    if (previous === undefined) delete process.env.CODELAND_ROOT;
    else process.env.CODELAND_ROOT = previous;
    rmSync(root, { recursive: true, force: true });
  }
});

test('two projects compile as separate continents', () => {
  const vault = mkdtempSync(path.join(tmpdir(), 'codeland-two-'));
  const write = (relative, frontmatter, body) => {
    const file = path.join(vault, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    const lines = Object.entries(frontmatter).map(([key, value]) => `${key}: ${Array.isArray(value) ? `[${value.join(', ')}]` : value}`);
    writeFileSync(file, `---\n${lines.join('\n')}\n---\n\n${body}\n`);
  };
  write('one.md', { uid: 'p1', slug: 'one', kind: 'project', title: '甲', domains: ['domains/one'] }, '甲的大陆。');
  write('two.md', { uid: 'p2', slug: 'two', kind: 'project', title: '乙', domains: ['domains/two'] }, '乙的大陆。');
  write('domains/one.md', { uid: 'd1', slug: 'domains/one', kind: 'domain', title: '甲区' }, '甲的区。');
  write('domains/two.md', { uid: 'd2', slug: 'domains/two', kind: 'domain', title: '乙区' }, '乙的区。');
  write('capabilities/one.md', { uid: 'c1', slug: 'capabilities/one', kind: 'capability', title: '做甲', domain: 'domains/one', elements: ['elements/one'] }, '甲的能力。');
  write('capabilities/two.md', { uid: 'c2', slug: 'capabilities/two', kind: 'capability', title: '做乙', domain: 'domains/two', elements: ['elements/two'] }, '乙的能力。');
  write('elements/one.md', { uid: 'e1', slug: 'elements/one', kind: 'element', title: '甲楼', path: 'a.js' }, '甲的楼。');
  write('elements/two.md', { uid: 'e2', slug: 'elements/two', kind: 'element', title: '乙楼', path: 'b.js' }, '乙的楼。');
  const first = compileWorld({
    vaultDir: vault,
    projectUid: 'p1',
    roams: [
      { action: '看甲', capability: 'capabilities/one', stops: ['elements/one'] },
      { action: '看乙', capability: 'capabilities/two', stops: ['elements/two'] },
    ],
  });
  assert.equal(first.ok, true, first.errors.join('\n'));
  assert.equal(first.world.continent.title, '甲');
  assert.equal(first.world.places.some((place) => place.title === '乙楼'), false);
  assert.deepEqual(first.world.roams.map((roam) => roam.action), ['看甲']);
  rmSync(vault, { recursive: true, force: true });
});
