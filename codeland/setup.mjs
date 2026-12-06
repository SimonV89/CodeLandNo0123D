import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { projectRoot } from './paths.mjs';

const ATLAS_REPO = 'https://github.com/wlsdks/ontology-atlas.git';
export const VIEWER_URL = 'http://127.0.0.1:4173/';

const CODELAND_MCP = {
  command: 'node',
  args: ['codeland/mcp.mjs'],
};

export function nodeMajor(version = process.version) {
  const match = /^v(\d+)/.exec(version);
  return match ? Number(match[1]) : 0;
}

/** Ontology Atlas publishes its engine for Node 24 only. */
export function atlasNodeOk(version = process.version) {
  return nodeMajor(version) === 24;
}

/** Same freshness rule as Ontology Atlas's launcher: a missing program is not current. */
export function binaryCurrent(builtMs, newestMs) {
  return builtMs !== null && (newestMs === null || builtMs >= newestMs);
}

/**
 * What to do about the engine. `state` is current, stale, missing, unsupported, or missing-checkout.
 * A current program is usable even when this Node is not 24.
 */
export function planAtlas({ state, nodeOk, hasPnpm, hasRust }) {
  if (state === 'current') return 'ready';
  if (state === 'unsupported') return 'unsupported';
  if (state === 'missing-checkout') return 'clone';
  if (!nodeOk) return 'need-node';
  if (!hasPnpm) return 'need-pnpm';
  if (!hasRust) return 'need-rust';
  return 'build';
}

export function ensureCodelandMcp(root) {
  const file = path.join(root, '.cursor', 'mcp.json');
  const json = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : { mcpServers: {} };
  json.mcpServers ??= {};
  const current = json.mcpServers.codeland;
  const same = current
    && current.command === CODELAND_MCP.command
    && Array.isArray(current.args)
    && current.args.length === CODELAND_MCP.args.length
    && current.args.every((arg, index) => arg === CODELAND_MCP.args[index]);
  if (same) return 'present';
  json.mcpServers.codeland = { ...CODELAND_MCP };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
  return 'written';
}

function hasCommand(name) {
  const result = spawnSync(name, ['--version'], { encoding: 'utf8' });
  return !result.error && result.status === 0;
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  return result.status === 0;
}

async function atlasState(checkout) {
  const entry = path.join(checkout, 'mcp', 'src', 'index.js');
  if (!existsSync(path.join(checkout, 'package.json')) || !existsSync(entry)) return 'missing-checkout';
  const mod = await import(pathToFileURL(entry).href);
  const program = mod.programPath(checkout);
  if (!program) return 'unsupported';
  if (!existsSync(program)) return 'missing';
  const inputs = mod.serverBuildInputs(checkout);
  const newest = inputs.length === 0
    ? null
    : Math.max(...inputs.map((file) => statSync(file).mtimeMs));
  return binaryCurrent(statSync(program).mtimeMs, newest) ? 'current' : 'stale';
}

async function viewerUp(url = VIEWER_URL) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return response.status < 500;
  } catch {
    return false;
  }
}

async function waitForViewer(url, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await viewerUp(url)) return true;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

function startViewer(root) {
  const log = path.join(root, 'node_modules', '.codeland-dev.log');
  mkdirSync(path.dirname(log), { recursive: true });
  const fd = openSync(log, 'a');
  const child = spawn('npm', ['run', 'dev'], {
    cwd: root,
    detached: true,
    stdio: ['ignore', fd, fd],
    shell: process.platform === 'win32',
  });
  child.unref();
  closeSync(fd);
  return log;
}

export async function setup(root = projectRoot()) {
  const lines = [];
  if (!run('npm', ['install'], root)) {
    lines.push('查看器依赖没有装上。');
    return { code: 1, lines };
  }

  const mcp = ensureCodelandMcp(root);
  lines.push(mcp === 'written'
    ? '已写入 .cursor/mcp.json 里的 codeland。'
    : '.cursor/mcp.json 里已有 codeland。');

  const checkout = path.join(root, 'ontology-atlas');
  let state = await atlasState(checkout);
  if (state === 'missing-checkout') {
    if (!hasCommand('git')) {
      lines.push('没有 git，克隆不了 Ontology Atlas。');
    } else if (!run('git', ['clone', '--depth', '1', ATLAS_REPO, 'ontology-atlas'], root)) {
      lines.push('克隆 Ontology Atlas 失败。');
    } else {
      state = await atlasState(checkout);
    }
  }

  const plan = planAtlas({
    state,
    nodeOk: atlasNodeOk(),
    hasPnpm: hasCommand('pnpm'),
    hasRust: hasCommand('rustc'),
  });
  let mcpReady = plan === 'ready';

  if (plan === 'ready') {
    lines.push('Ontology Atlas 的 MCP 程序可以直接用。');
  } else if (plan === 'build') {
    const installed = run('pnpm', ['install'], checkout);
    const built = installed && run('pnpm', ['mcp:build-binary'], checkout);
    mcpReady = built && (await atlasState(checkout)) === 'current';
    lines.push(mcpReady
      ? '已编译 Ontology Atlas 的 MCP 程序。'
      : '编译 Ontology Atlas 的 MCP 程序没有完成。在 ontology-atlas 目录查看上面的输出。');
  } else if (plan === 'need-node') {
    lines.push(`本机是 Node ${process.version}。查看器可以用。编译 Ontology Atlas 需要 Node.js 24。`);
  } else if (plan === 'need-pnpm') {
    lines.push('编译 Ontology Atlas 还需要 pnpm。装好后重新执行 npm run setup。');
  } else if (plan === 'need-rust') {
    lines.push('编译 Ontology Atlas 还需要 Rust。从 https://rustup.rs 安装后重新执行 npm run setup。');
  } else if (plan === 'unsupported') {
    lines.push(`Ontology Atlas 的 MCP 程序还不支持 ${process.platform} ${process.arch}。`);
  } else if (plan === 'clone') {
    lines.push('Ontology Atlas 还没放到 ontology-atlas/。');
  }

  let viewer = await viewerUp();
  if (viewer) {
    lines.push(`查看器已在 ${VIEWER_URL}`);
  } else {
    const log = startViewer(root);
    viewer = await waitForViewer(VIEWER_URL, 25_000);
    lines.push(viewer
      ? `查看器已启动：${VIEWER_URL}`
      : `查看器没有在 ${VIEWER_URL} 起来。日志在 ${log}`);
  }

  const code = viewer ? (mcpReady ? 0 : 2) : 1;
  return { code, lines };
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = await setup();
  for (const line of result.lines) console.log(line);
  process.exit(result.code);
}
