import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { atlasNodeOk, binaryCurrent, ensureCodelandMcp, planAtlas } from './setup.mjs';

test('Atlas is configured for Node 24, and a missing program is not current', () => {
  assert.equal(atlasNodeOk('v24.22.2'), true);
  assert.equal(atlasNodeOk('v22.14.0'), false);
  assert.equal(binaryCurrent(null, 10), false);
  assert.equal(binaryCurrent(20, 10), true);
  assert.equal(binaryCurrent(5, 10), false);
});

test('a current engine is ready, and a missing one asks only for the tool that is absent', () => {
  assert.equal(planAtlas({ state: 'current', nodeOk: false, hasPnpm: false, hasRust: false }), 'ready');
  assert.equal(planAtlas({ state: 'missing', nodeOk: false, hasPnpm: true, hasRust: true }), 'need-node');
  assert.equal(planAtlas({ state: 'stale', nodeOk: true, hasPnpm: false, hasRust: true }), 'need-pnpm');
  assert.equal(planAtlas({ state: 'stale', nodeOk: true, hasPnpm: true, hasRust: false }), 'need-rust');
  assert.equal(planAtlas({ state: 'missing', nodeOk: true, hasPnpm: true, hasRust: true }), 'build');
  assert.equal(planAtlas({ state: 'missing-checkout', nodeOk: true, hasPnpm: true, hasRust: true }), 'clone');
});

test('codeland is added to an existing MCP file without removing other servers', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'codeland-setup-'));
  const file = path.join(root, '.cursor', 'mcp.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ mcpServers: { other: { command: 'other' } } }));
  assert.equal(ensureCodelandMcp(root), 'written');
  assert.equal(ensureCodelandMcp(root), 'present');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(saved.mcpServers.other.command, 'other');
  assert.deepEqual(saved.mcpServers.codeland, { command: 'node', args: ['codeland/mcp.mjs'] });
  rmSync(root, { recursive: true, force: true });
});
