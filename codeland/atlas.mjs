import path from 'node:path';
import { atlasCheckout, repoRoot, vaultDir } from './paths.mjs';

const BUILD_HINT = '在 ontology-atlas 目录执行 pnpm mcp:build-binary，然后再调用。CodeLand 不自己实现本体规则。';

/** Forward one tool call to the Ontology Atlas MCP bundled in this checkout. */
export async function callAtlas(tool, args = {}, options = {}) {
  const checkout = atlasCheckout();
  const entry = path.join(checkout, 'mcp', 'scripts', 'call-tool.mjs');
  let callMcpTool;
  try {
    ({ callMcpTool } = await import(entry));
  } catch (error) {
    return { ok: false, error: `找不到 Ontology Atlas 的调用入口：${error.message}` };
  }
  const vault = options.vault || vaultDir();
  const repo = options.repo || repoRoot();
  try {
    const result = await callMcpTool(vault, tool, args, {
      repoRoot: repo || undefined,
      timeoutMs: options.timeoutMs ?? 120_000,
    });
    return { ok: true, result };
  } catch (error) {
    const message = error?.message || String(error);
    const missing = /build-binary|not built|Could not start|does not exist/i.test(message);
    return { ok: false, error: missing ? `${message}\n${BUILD_HINT}` : message };
  }
}
