/**
 * Filesystem layout for `call` configuration.
 *
 *   ~/.call/
 *     .mcp.json        — Claude Code-compatible MCP server registry
 *
 * Legacy `~/.toolcli/.mcp.json` is migrated automatically on first use.
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function migrateLegacyIfNeeded(target: string): void {
  // Idempotent: once `target` exists this is a no-op, so we don't
  // need a one-shot flag (which broke tests that swap $HOME).
  if (existsSync(target)) return;
  // homedir() is read lazily so tests can swap $HOME before import
  const legacyHome = join(homedir(), ".toolcli");
  if (!existsSync(legacyHome)) return;
  const legacyMcp = join(legacyHome, ".mcp.json");
  if (!existsSync(legacyMcp)) return;
  try {
    mkdirSync(target, { recursive: true, mode: 0o700 });
    const targetMcp = join(target, ".mcp.json");
    copyFileSync(legacyMcp, targetMcp);
    chmodSync(targetMcp, 0o600);
    process.stderr.write(
      "[call] migrated MCPs from ~/.toolcli/.mcp.json → ~/.call/.mcp.json\n",
    );
  } catch {
    /* best effort — caller will create dir below */
  }
}

export function home(): string {
  const h = process.env.CALL_HOME
    ? resolve(process.env.CALL_HOME)
    : join(homedir(), ".call");
  migrateLegacyIfNeeded(h);
  mkdirSync(h, { recursive: true, mode: 0o700 });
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
