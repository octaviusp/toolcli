/**
 * Read/write ~/.toolcli/.mcp.json and ~/.toolcli/scripts.json.
 *
 * .mcp.json shape matches Claude Code / project .mcp.json convention:
 *   { "mcpServers": { "<name>": { ... } } }
 *
 * Each MCP entry is one of:
 *   { "command": "uv", "args": [...], "env": {...} }   (stdio)
 *   { "type": "http", "url": "...", "headers": {...} } (http)
 */
import {
  chmodSync,
  existsSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { mcpConfigPath, scriptsDir, scriptsIndexPath } from "./paths.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeKey(k: string): boolean {
  return !UNSAFE_KEYS.has(k);
}

export interface McpStdio {
  type: "stdio";
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface McpHttp {
  type: "http";
  url: string;
  headers: Record<string, string>;
}

export type McpEntry = McpStdio | McpHttp;

export interface ScriptEntry {
  name: string;
  path: string;
  desc: string;
  deps: string[];
}

const ENV_RX = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

function expandEnv(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(ENV_RX, (_, k) => process.env[k] ?? `\${${k}}`);
  }
  if (Array.isArray(value)) return value.map(expandEnv);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(value)) {
      if (!isSafeKey(k)) continue;
      out[k] = expandEnv(v);
    }
    return out;
  }
  return value;
}

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

/**
 * Atomic, secret-safe write: tmp + rename, mode 0600.
 *
 * MCP entries can carry Bearer tokens (HTTP headers) and stdio env
 * (API keys). Default umask leaves files world-readable on multi-user
 * boxes — set 0600 explicitly. Atomic rename means a Ctrl-C mid-write
 * never truncates the registry.
 */
function writeJson(path: string, data: unknown): void {
  const tmp = `${path}.tmp.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
  try { chmodSync(tmp, 0o600); } catch { /* best effort */ }
  renameSync(tmp, path);
  try { chmodSync(path, 0o600); } catch { /* best effort */ }
}

// --------------------------------------------------------- mcp

interface McpFileShape {
  mcpServers: Record<string, Record<string, unknown>>;
}

function parseEntry(raw: Record<string, unknown>): McpEntry {
  if (raw.type === "http" || typeof raw.url === "string") {
    return {
      type: "http",
      url: String(raw.url ?? ""),
      headers: (raw.headers as Record<string, string>) ?? {},
    };
  }
  return {
    type: "stdio",
    command: String(raw.command ?? ""),
    args: (raw.args as string[]) ?? [],
    env: (raw.env as Record<string, string>) ?? {},
  };
}

function entryToJson(e: McpEntry): Record<string, unknown> {
  if (e.type === "http") {
    const out: Record<string, unknown> = { type: "http", url: e.url };
    if (Object.keys(e.headers).length) out.headers = e.headers;
    return out;
  }
  const out: Record<string, unknown> = { command: e.command };
  if (e.args.length) out.args = e.args;
  if (Object.keys(e.env).length) out.env = e.env;
  return out;
}

export function loadMcps(opts: { expand?: boolean } = {}): Record<string, McpEntry> {
  const { expand = false } = opts;
  const file = readJson<McpFileShape>(mcpConfigPath(), { mcpServers: {} });
  const out: Record<string, McpEntry> = Object.create(null);
  const servers = (file.mcpServers ?? {}) as Record<string, unknown>;
  for (const [name, raw] of Object.entries(servers)) {
    if (!isSafeKey(name) || !raw || typeof raw !== "object") continue;
    const cfg = expand
      ? (expandEnv(raw) as Record<string, unknown>)
      : (raw as Record<string, unknown>);
    out[name] = parseEntry(cfg);
  }
  return out;
}

function saveMcps(mcps: Record<string, McpEntry>): void {
  const data: McpFileShape = { mcpServers: Object.create(null) };
  for (const [name, e] of Object.entries(mcps)) {
    if (!isSafeKey(name)) continue;
    data.mcpServers[name] = entryToJson(e);
  }
  writeJson(mcpConfigPath(), data);
}

export function addMcp(name: string, entry: McpEntry): "added" | "updated" {
  const mcps = loadMcps({ expand: false });
  const action = name in mcps ? "updated" : "added";
  mcps[name] = entry;
  saveMcps(mcps);
  return action;
}

export function removeMcp(name: string): boolean {
  const mcps = loadMcps({ expand: false });
  if (!(name in mcps)) return false;
  delete mcps[name];
  saveMcps(mcps);
  return true;
}

// --------------------------------------------------------- scripts

interface ScriptIndexEntry {
  path: string;
  desc?: string;
  deps?: string[];
}

export function loadScripts(): Record<string, ScriptEntry> {
  const file = readJson<Record<string, ScriptIndexEntry>>(
    scriptsIndexPath(),
    {},
  );
  const out: Record<string, ScriptEntry> = {};
  for (const [name, e] of Object.entries(file)) {
    out[name] = {
      name,
      path: e.path,
      desc: e.desc ?? "",
      deps: e.deps ?? [],
    };
  }
  return out;
}

function saveScripts(scripts: Record<string, ScriptEntry>): void {
  const data: Record<string, ScriptIndexEntry> = {};
  for (const [name, e] of Object.entries(scripts)) {
    const entry: ScriptIndexEntry = { path: e.path };
    if (e.desc) entry.desc = e.desc;
    if (e.deps.length) entry.deps = e.deps;
    data[name] = entry;
  }
  writeJson(scriptsIndexPath(), data);
}

export function addScriptInline(
  name: string,
  code: string,
  desc: string,
  deps: string[] = [],
): { action: "added" | "updated"; path: string } {
  const dest = join(scriptsDir(), `${name}.py`);
  writeFileSync(dest, code, "utf8");
  const scripts = loadScripts();
  const action = name in scripts ? "updated" : "added";
  scripts[name] = { name, path: dest, desc, deps };
  saveScripts(scripts);
  return { action, path: dest };
}

export function removeScript(name: string): boolean {
  const scripts = loadScripts();
  if (!(name in scripts)) return false;
  const entry = scripts[name];
  if (existsSync(entry.path)) {
    try { unlinkSync(entry.path); } catch { /* best effort */ }
  }
  delete scripts[name];
  saveScripts(scripts);
  return true;
}

export function getScript(name: string): ScriptEntry | undefined {
  return loadScripts()[name];
}
