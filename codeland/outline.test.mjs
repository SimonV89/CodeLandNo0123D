import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { outlineArchitecture } from './outline.mjs';

test('Foundation names the base platform and explains the front end first', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'codeland-outline-'));
  const vault = path.join(dir, 'atlas');
  writeConcept(vault, 'base.md', {
    uid: 'p1', slug: 'base-platform', kind: 'project', title: '基础平台', domains: ['domains/fd-edge', 'domains/fd-shell'],
  }, '给程序员看的架构。');
  writeConcept(vault, 'other.md', {
    uid: 'p2', slug: 'other', kind: 'project', title: '别的大陆', domains: [],
  }, '另一块。');
  writeConcept(vault, 'shell.md', {
    uid: 'd2', slug: 'domains/fd-shell', kind: 'domain', title: '插件化前端',
  }, '页面上的插件。');
  writeConcept(vault, 'edge.md', {
    uid: 'd1', slug: 'domains/fd-edge', kind: 'domain', title: '边缘入口',
  }, '请求从这里进来。');
  writeConcept(vault, 'gateway.md', {
    uid: 'c1', slug: 'capabilities/fd-gateway', kind: 'capability', title: '网关', domain: 'domains/fd-edge',
    elements: ['elements/fd-gateway-core'],
  }, '验签并转发。');
  writeConcept(vault, 'core.md', {
    uid: 'e1', slug: 'elements/fd-gateway-core', kind: 'element', title: '网关的实现',
  }, '这一组源码构成网关。');
  try {
    const outline = outlineArchitecture({ project: 'Foundation' }, { vaultDir: vault });
    assert.equal(outline.ok, true);
    assert.equal(outline.project.slug, 'base-platform');
    assert.deepEqual(outline.domains.map((domain) => domain.slug), ['domains/fd-shell', 'domains/fd-edge']);
    assert.equal(outline.domains[1].capabilities[0].elements[0].slug, 'elements/fd-gateway-core');
    assert.equal(outline.domains[1].summary, '请求从这里进来。');
    const missing = outlineArchitecture({ project: '不存在' }, { vaultDir: vault });
    assert.equal(missing.ok, false);
    assert.match(missing.errors.join('\n'), /不存在/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeConcept(vault, name, frontmatter, body) {
  mkdirSync(vault, { recursive: true });
  const lines = ['---', ...Object.entries(frontmatter).map(([key, value]) => `${key}: ${Array.isArray(value) ? `[${value.join(', ')}]` : value}`), '---', '', body, ''];
  writeFileSync(path.join(vault, name), lines.join('\n'));
}
