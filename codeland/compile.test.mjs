import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileWorld } from './compile.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { defineRoam } from './roams.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const atlasVault = path.join(root, 'ontology-atlas', 'docs', 'ontology');

test('reads a real Atlas concept file', () => {
  const text = readFileSync(path.join(atlasVault, 'domains', 'meaning-layer.md'), 'utf8');
  const frontmatter = parseFrontmatter(text);
  assert.equal(frontmatter.kind, 'domain');
  assert.equal(frontmatter.slug, 'domains/meaning-layer');
  assert.ok(frontmatter.elements.includes('elements/frontmatter-parser'));
});

test('places Atlas elements under the capability that owns them', () => {
  const compiled = compileWorld({ vaultDir: atlasVault, roams: [] });
  assert.equal(compiled.ok, true);
  assert.equal(compiled.world.continent.title, 'Ontology Atlas');
  const town = compiled.world.places.find((place) => place.title === 'Vault validation');
  const owned = compiled.world.places.find((place) => place.parentUid === town.uid);
  assert.equal(town.kind, 'capability');
  assert.equal(owned.kind, 'element');
  assert.equal(owned.title, 'Meaning gap findings');
  assert.equal(compiled.world.roams.length, 0);
  assert.equal(compiled.world.places.some((place) => place.kind === 'document'), false);
});

test('a roam that names a missing slug is refused and the slug is named', () => {
  const compiled = compileWorld({
    vaultDir: atlasVault,
    roams: [{
      action: '核对图谱',
      capability: 'capabilities/vault-validation',
      stops: ['elements/does-not-exist'],
    }],
  });
  assert.equal(compiled.ok, false);
  assert.match(compiled.errors.join('\n'), /elements\/does-not-exist/);
});

test('a declared roam resolves slugs to stable uids', () => {
  const compiled = compileWorld({
    vaultDir: atlasVault,
    roams: [{
      action: '核对图谱',
      capability: 'capabilities/vault-validation',
      stops: ['elements/meaning-gap-findings'],
    }],
  });
  assert.equal(compiled.ok, true);
  assert.equal(compiled.world.roams[0].source, 'declared');
  assert.equal(compiled.world.roams[0].action, '核对图谱');
  assert.equal(compiled.world.roams[0].stops.length, 1);
  const building = compiled.world.places.find((place) => place.uid === compiled.world.roams[0].stops[0]);
  assert.equal(building.kind, 'element');
  assert.equal(building.parentUid, compiled.world.roams[0].capabilityUid);
});

test('define_roam writes only after the slugs exist', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'codeland-'));
  const vault = path.join(dir, 'atlas');
  const roams = path.join(dir, 'roams');
  mkdirSync(path.join(vault, 'domains'), { recursive: true });
  mkdirSync(path.join(vault, 'capabilities'), { recursive: true });
  mkdirSync(path.join(vault, 'elements'), { recursive: true });
  writeConcept(vault, 'store.md', { uid: 'p1', slug: 'store', kind: 'project', title: '店面', domains: ['domains/checkout'] });
  writeConcept(path.join(vault, 'domains'), 'checkout.md', { uid: 'd1', slug: 'domains/checkout', kind: 'domain', title: '结账' });
  writeConcept(path.join(vault, 'capabilities'), 'submit.md', {
    uid: 'c1', slug: 'capabilities/submit-checkout', kind: 'capability', title: '提交结账', domain: 'domains/checkout', elements: ['elements/cart-page'],
  });
  writeConcept(path.join(vault, 'elements'), 'cart.md', {
    uid: 'e1', slug: 'elements/cart-page', kind: 'element', title: '购物车页面', path: 'src/Cart.tsx',
  });
  process.env.CODELAND_VAULT = vault;
  process.env.CODELAND_ROAMS = roams;
  process.env.CODELAND_REPO = dir;
  try {
    const missing = defineRoam({ action: '提交结账', capability: 'capabilities/submit-checkout', stops: ['elements/missing'] });
    assert.equal(missing.ok, false);
    assert.match(missing.errors.join('\n'), /elements\/missing/);
    const written = defineRoam({ action: '提交结账', capability: 'capabilities/submit-checkout', stops: ['elements/cart-page'] });
    assert.equal(written.ok, true);
    const compiled = compileWorld({ vaultDir: vault, roams: [{ ...written.roam }], repoRoot: dir });
    assert.equal(compiled.world.places.find((place) => place.uid === 'e1').biome, 'shore');
  } finally {
    delete process.env.CODELAND_VAULT;
    delete process.env.CODELAND_ROAMS;
    delete process.env.CODELAND_REPO;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('one building keeps every file that expresses the same role', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'codeland-files-'));
  const vault = path.join(dir, 'atlas');
  mkdirSync(path.join(vault, 'domains'), { recursive: true });
  mkdirSync(path.join(vault, 'capabilities'), { recursive: true });
  mkdirSync(path.join(vault, 'elements'), { recursive: true });
  mkdirSync(path.join(dir, 'src', 'checkout'), { recursive: true });
  writeFileSync(path.join(dir, 'src', 'checkout', 'CartPage.tsx'), `${'line\n'.repeat(30)}view\n`);
  writeFileSync(path.join(dir, 'src', 'checkout', 'useCart.ts'), `${'line\n'.repeat(20)}state\n`);
  writeConcept(vault, 'store.md', { uid: 'p1', slug: 'store', kind: 'project', title: '店面', domains: ['domains/checkout'] });
  writeConcept(path.join(vault, 'domains'), 'checkout.md', { uid: 'd1', slug: 'domains/checkout', kind: 'domain', title: '结账' });
  writeConcept(path.join(vault, 'capabilities'), 'submit.md', {
    uid: 'c1', slug: 'capabilities/submit-checkout', kind: 'capability', title: '提交结账', domain: 'domains/checkout', elements: ['elements/cart-page'],
  });
  writeFileSync(path.join(vault, 'elements', 'cart.md'), `---
uid: e1
slug: elements/cart-page
kind: element
title: 购物车页面
path: src/checkout/CartPage.tsx
---

展示待结算的商品和金额。

- src/checkout/CartPage.tsx
- src/checkout/useCart.ts
`);
  const compiled = compileWorld({ vaultDir: vault, roams: [], repoRoot: dir });
  const place = compiled.world.places.find((item) => item.uid === 'e1');
  assert.deepEqual(place.files, ['src/checkout/CartPage.tsx', 'src/checkout/useCart.ts']);
  assert.equal(place.path, 'src/checkout/CartPage.tsx');
  assert.ok(place.volume >= 3);
  rmSync(dir, { recursive: true, force: true });
});

function writeConcept(dir, name, fields) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    lines.push(Array.isArray(value) ? `${key}: [${value.join(', ')}]` : `${key}: ${value}`);
  }
  lines.push('---', '', '一段说明。');
  writeFileSync(path.join(dir, name), `${lines.join('\n')}\n`);
}
