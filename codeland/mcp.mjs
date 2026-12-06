import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { callAtlas } from './atlas.mjs';
import { defineRoam } from './roams.mjs';
import { outlineArchitecture } from './outline.mjs';
import { defineTour, listTours } from './tour.mjs';
import { countWorld, loadRoams, publishWorld } from './publish.mjs';
import { repoRoot } from './paths.mjs';

const TOOLS = [
  {
    name: 'survey_repo',
    description: '只读勘察一个本地代码仓库，转调 Ontology Atlas 的 analyze_repo_structure。不写 vault，不按目录生成概念。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { repoPath: { type: 'string', description: '仓库的绝对路径' } },
      required: ['repoPath'],
    },
  },
  {
    name: 'write_concepts',
    description: '把调用方给出的概念原样交给 Ontology Atlas 的 add_concepts。CodeLand 不发明概念名称。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        concepts: { type: 'array', items: { type: 'object' }, description: 'Atlas add_concepts 的 concepts 数组' },
      },
      required: ['concepts'],
    },
  },
  {
    name: 'validate_vault',
    description: '转调 Ontology Atlas 的 validate_vault，检查当前 vault。',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
  },
  {
    name: 'outline_architecture',
    description: '只读一块大陆的架构大纲：区、镇、建筑的 slug、标题和摘要。project 可写 Foundation、基础平台或 base-platform。系统的前端区排在最前，其余区保持项目里的顺序。写「学习整个架构」的导览之前先调用它。不写 vault。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        project: { type: 'string', description: '项目 slug、uid、标题，或 Foundation' },
      },
    },
  },
  {
    name: 'define_tour',
    description: '保存一份导览脚本。say 是专业讲解，casual 是轻松讲解，都可以是 markdown，由调用方写，CodeLand 不编介绍。focus.ref 用 Atlas 的 slug 或 uid，focus.kind 是 project、domain、capability 或 element。gaze 可以是 near、down、side、out。未知概念会拒绝，并指出那一步。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string' },
        project: { type: 'string', description: '项目 slug 或 uid。步骤都属于同一个项目时可以省略。' },
        id: { type: 'string' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              say: { type: 'string', description: '专业风格。可以是 markdown。' },
              casual: { type: 'string', description: '轻松风格的 markdown，可以用 emoji。省略时播放器沿用 say。' },
              gaze: { type: 'string' },
              focus: {
                type: 'object',
                properties: {
                  kind: { type: 'string' },
                  ref: { type: 'string' },
                },
                required: ['kind'],
              },
            },
            required: ['say', 'focus'],
          },
        },
      },
      required: ['title', 'steps'],
    },
  },
  {
    name: 'list_tours',
    description: '列出已经保存的导览脚本。',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
  },
  {
    name: 'define_roam',
    description: '写一条声明顺序的漫游。capability 和 stops 用 Atlas 的 slug 或 uid。有一个不存在就拒绝，并指出那个 slug。这不是一次真实执行。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string' },
        capability: { type: 'string' },
        stops: { type: 'array', items: { type: 'string' } },
        id: { type: 'string' },
      },
      required: ['action', 'capability', 'stops'],
    },
  },
  {
    name: 'publish_world',
    description: '把 vault 里的项目编译成世界并记为一个新版本。传入 repoPath 时，只发布在该仓库里找得到代码文件的项目，已有项目的旧版本保留。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        repoPath: { type: 'string', description: '要发布的代码仓库绝对路径。不传则发布 vault 里的每一个项目。' },
      },
    },
  },
  {
    name: 'list_actions',
    description: '列出当前可以飞行的用户动作。',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
  },
];

async function dispatch(name, args) {
  if (name === 'survey_repo') {
    return callAtlas('analyze_repo_structure', {}, { repo: args.repoPath });
  }
  if (name === 'write_concepts') {
    return callAtlas('add_concepts', { concepts: args.concepts });
  }
  if (name === 'validate_vault') {
    return callAtlas('validate_vault', {}, { repo: repoRoot() || undefined });
  }
  if (name === 'outline_architecture') return outlineArchitecture({ project: args.project || '' });
  if (name === 'define_tour') return defineTour(args);
  if (name === 'list_tours') return { ok: true, tours: listTours() };
  if (name === 'define_roam') return defineRoam(args);
  if (name === 'publish_world') {
    const published = publishWorld({ repoRoot: args.repoPath || repoRoot() });
    if (!published.ok) return published;
    return {
      ok: true,
      url: published.url,
      file: published.file,
      counts: published.counts,
      gaps: published.world.gaps,
      published: published.published.map(({ projectId, title, version, publishedAt, counts }) => ({
        projectId, title, version, publishedAt, counts,
      })),
    };
  }
  if (name === 'list_actions') {
    return {
      ok: true,
      actions: loadRoams().map((roam) => ({
        id: roam.id,
        action: roam.action,
        capability: roam.capability,
        stops: roam.stops,
        source: 'declared',
      })),
    };
  }
  return { ok: false, error: `未知工具 ${name}` };
}

function resultMessage(id, payload) {
  const failed = payload?.ok === false;
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text: JSON.stringify(payload) }],
      structuredContent: payload,
      isError: failed,
    },
  };
}

async function handle(message) {
  if (!message || message.jsonrpc !== '2.0') return null;
  if (message.method === 'notifications/initialized' || message.method === 'initialized') return null;
  if (message.id === undefined) return null;
  if (message.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: message.id,
      result: {
        protocolVersion: message.params?.protocolVersion || '2025-11-25',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'codeland', version: '0.1.0' },
      },
    };
  }
  if (message.method === 'tools/list') {
    return { jsonrpc: '2.0', id: message.id, result: { tools: TOOLS } };
  }
  if (message.method === 'ping') return { jsonrpc: '2.0', id: message.id, result: {} };
  if (message.method === 'tools/call') {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};
    try {
      return resultMessage(message.id, await dispatch(name, args));
    } catch (error) {
      return resultMessage(message.id, { ok: false, error: error.message });
    }
  }
  return {
    jsonrpc: '2.0',
    id: message.id,
    error: { code: -32601, message: `未知方法 ${message.method}` },
  };
}

export function startServer(input = process.stdin, output = process.stdout) {
  let buffer = Buffer.alloc(0);
  input.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    buffer = drain(buffer, output);
  });
}

function drain(buffer, output) {
  while (buffer.length) {
    const headerEnd = buffer.indexOf('\r\n\r\n');
    const asText = buffer.toString('utf8');
    if (asText.startsWith('{') || asText.startsWith('[')) {
      const lineEnd = buffer.indexOf('\n');
      if (lineEnd === -1) return buffer;
      const line = buffer.slice(0, lineEnd).toString('utf8').trim();
      buffer = buffer.slice(lineEnd + 1);
      if (line) void reply(line, output);
      continue;
    }
    if (headerEnd === -1) return buffer;
    const header = buffer.slice(0, headerEnd).toString('utf8');
    const match = header.match(/Content-Length:\s*(\d+)/i);
    if (!match) {
      buffer = buffer.slice(headerEnd + 4);
      continue;
    }
    const length = Number(match[1]);
    const start = headerEnd + 4;
    if (buffer.length < start + length) return buffer;
    const body = buffer.slice(start, start + length).toString('utf8');
    buffer = buffer.slice(start + length);
    void reply(body, output);
  }
  return buffer;
}

async function reply(body, output) {
  let message;
  try {
    message = JSON.parse(body);
  } catch {
    return;
  }
  const response = await handle(message);
  if (!response) return;
  const json = JSON.stringify(response);
  output.write(`Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startServer();
}

export { TOOLS, countWorld };
