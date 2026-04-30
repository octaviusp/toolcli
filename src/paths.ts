/**
 * Filesystem layout for toolcli configuration.
 *
 *   ~/.toolcli/
 *     .mcp.json        — Claude Code-compatible MCP server registry
 *     scripts.json     — index of cached scripts
 *     scripts/         — script bodies, one .py per name
 */
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_HOME = join(homedir(), ".toolcli");

export function home(): string {
  const h = process.env.TOOLCLI_HOME
    ? resolve(process.env.TOOLCLI_HOME)
    : DEFAULT_HOME;
  mkdirSync(h, { recursive: true, mode: 0o700 });
  mkdirSync(join(h, "scripts"), { recursive: true, mode: 0o700 });
  return h;
}

/**
 * Expand a leading `~` to the user's home directory. Returns absolute path.
 * No-op for paths that don't start with `~`.
 */
export function expandTilde(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return resolve(homedir(), p.slice(2));
  return p;
}

export function mcpConfigPath(): string {
  return join(home(), ".mcp.json");
}

export function scriptsIndexPath(): string {
  return join(home(), "scripts.json");
}

export function scriptsDir(): string {
  return join(home(), "scripts");
}

/**
 * Locate the bundled Python runner. In production, this CLI is published
 * with `runner/main.py` next to `dist/`. In dev (tsx), it's at the repo
 * root one level up from `src/`.
 */
export function runnerPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // dist/ → ../runner/main.py     (production)
  // src/  → ../runner/main.py     (dev with tsx)
  return resolve(here, "..", "runner", "main.py");
}
