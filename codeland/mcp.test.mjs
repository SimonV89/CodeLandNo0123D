import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('MCP lists tools and refuses an unknown roam slug', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'codeland-mcp-'));
  const vault = path.join(dir, 'atlas');
  mkdirSync(vault, { recursive: true });
  writeFileSync(path.join(vault, 'store.md'), [
    '---',
    'uid: p1',
    'slug: store',
    'kind: project',
    'title: 店面',
    '---',
    '',
    '说明。',
    '',
  ].join('\n'));
  const child = spawn(process.execPath, [path.join(root, 'codeland', 'mcp.mjs')], {
    env: {
      ...process.env,
      CODELAND_ROOT: dir,
      CODELAND_VAULT: vault,
      CODELAND_ROAMS: path.join(dir, 'roams'),
      CODELAND_REPO: dir,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let buffer = Buffer.alloc(0);
  let nextId = 1;
  child.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const header = buffer.slice(0, headerEnd).toString('utf8');
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        buffer = buffer.slice(headerEnd + 4);
        continue;
      }
      const length = Number(match[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + length) return;
      const message = JSON.parse(buffer.slice(start, start + length).toString('utf8'));
      buffer = buffer.slice(start + length);
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  });
  const call = (method, params) => new Promise((resolve) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, resolve);
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  });
  try {
    const init = await call('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'codeland');
    const listed = await call('tools/list', {});
    assert.deepEqual(listed.result.tools.map((tool) => tool.name), [
      'survey_repo', 'write_concepts', 'validate_vault', 'outline_architecture', 'define_tour', 'list_tours', 'define_roam', 'publish_world', 'list_actions',
    ]);
    const refused = await call('tools/call', {
      name: 'define_roam',
      arguments: { action: '提交结账', capability: 'capabilities/missing', stops: ['elements/missing'] },
    });
    const payload = JSON.parse(refused.result.content[0].text);
    assert.equal(payload.ok, false);
    assert.match(payload.errors.join('\n'), /capabilities\/missing/);
    const actions = await call('tools/call', { name: 'list_actions', arguments: {} });
    assert.deepEqual(JSON.parse(actions.result.content[0].text).actions, []);
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
