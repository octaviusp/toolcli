/**
 * `toolcli mcp add/remove/inspect/import`.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { renderError, section, table, renderValue } from "../format.js";
import { expandTilde } from "../paths.js";
import { addMcp, loadMcps, removeMcp, McpEntry } from "../registry.js";
import { listMcpTools } from "../sandbox.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface AddOpts {
  header?: string[];
  env?: string[];
}

function parseHeaders(values: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of values) {
    const idx = h.indexOf(":");
    if (idx === -1) {
      process.stderr.write(renderError(`bad header (expected 'K: V'): ${h}`) + "\n");
      process.exit(2);
    }
    out[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
  }
  return out;
}

function parseEnvs(values: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of values) {
    const idx = e.indexOf("=");
    if (idx === -1) {
      process.stderr.write(renderError(`bad env (expected 'K=V'): ${e}`) + "\n");
      process.exit(2);
    }
    out[e.slice(0, idx).trim()] = e.slice(idx + 1);
  }
  return out;
}

export function mcpAdd(name: string, target: string[], opts: AddOpts): void {
  if (!target.length) {
    process.stderr.write(renderError("missing target — pass URL or `-- command...`") + "\n");
    process.exit(2);
  }
  const first = target[0];
  let entry: McpEntry;
  if (first.startsWith("http://") || first.startsWith("https://")) {
    if (target.length > 1) {
      process.stderr.write(renderError("HTTP add takes a single URL") + "\n");
      process.exit(2);
    }
    if (opts.env && opts.env.length > 0) {
      process.stderr.write(
        renderError(
          "--env is for stdio MCPs; HTTP MCPs use --header for auth (e.g. -H \"Authorization: Bearer ...\")",
        ) + "\n",
      );
      process.exit(2);
    }
    entry = {
      type: "http",
      url: first,
      headers: parseHeaders(opts.header),
    };
  } else {
    if (opts.header && opts.header.length > 0) {
      process.stderr.write(
        renderError(
          "--header is for HTTP MCPs; stdio MCPs use --env to pass secrets to the subprocess",
        ) + "\n",
      );
      process.exit(2);
    }
    entry = {
      type: "stdio",
      command: first,
      args: target.slice(1),
      env: parseEnvs(opts.env),
    };
  }
  const action = addMcp(name, entry);
  process.stdout.write(`${action} mcp server: ${name}\n`);
}

export function mcpRemove(name: string): void {
  if (removeMcp(name)) {
    process.stdout.write(`removed mcp server: ${name}\n`);
  } else {
    process.stderr.write(renderError(`no such mcp server: ${name}`) + "\n");
    process.exit(1);
  }
}

export function mcpInspect(target: string): void {
  if (!target.includes(".")) {
    process.stderr.write(
      renderError("expected <server>.<tool> (e.g. github.search_repositories)") + "\n",
    );
    process.exit(2);
  }
  const [server, tool] = target.split(/\.(.+)/);
  const mcps = loadMcps({ expand: true });
  if (!(server in mcps)) {
    process.stderr.write(renderError(`no such mcp server: ${server}`) + "\n");
    process.exit(1);
  }
  const info = listMcpTools({ [server]: mcps[server] });
  const srv = info.servers[server];
  if (!srv || (!Array.isArray(srv) && "error" in srv)) {
    process.stderr.write(
      renderError(
        `could not list tools from ${server}: ${
          (srv as { error: string } | undefined)?.error ?? "unknown"
        }`,
      ) + "\n",
    );
    process.exit(1);
  }
  const list = srv as Array<{ name: string; description: string; input_schema: unknown }>;
  const found = list.find((t) => t.name === tool);
  if (!found) {
    process.stderr.write(renderError(`tool not found: ${tool} on ${server}`) + "\n");
    process.exit(1);
  }
  process.stdout.write(section("TOOL", `${server}.${found.name}`) + "\n\n");
  process.stdout.write(section("DESCRIPTION", (found.description ?? "—").trim()) + "\n\n");
  process.stdout.write(section("INPUT", renderValue(found.input_schema, "", true)) + "\n");
}

export function mcpList(): void {
  const mcps = loadMcps();
  const rows = Object.entries(mcps).map(([name, e]) => {
    if (e.type === "http") return [name, "http", e.url];
    return [name, "stdio", [e.command, ...e.args].filter(Boolean).join(" ")];
  });
  if (!rows.length) {
    process.stdout.write(section("MCP SERVERS", "none") + "\n");
  } else {
    process.stdout.write(
      section("MCP SERVERS", table(["NAME", "SCOPE", "TARGET"], rows)) + "\n",
    );
  }
}

/**
 * Bulk-import MCP servers from a JSON file.
 *
 * Accepts both shapes:
 *   { "mcpServers": { "<name>": {...} } }   (Claude Code / .mcp.json)
 *   { "<name>": {...} }                      (flat)
 */
export function mcpImport(path: string): void {
  const expanded = resolve(expandTilde(path));
  if (!existsSync(expanded)) {
    process.stderr.write(renderError(`file not found: ${expanded}`) + "\n");
    process.exit(1);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(expanded, "utf8"));
  } catch (e) {
    process.stderr.write(
      renderError(`invalid JSON: ${(e as Error).message}`) + "\n",
    );
    process.exit(1);
  }
  const obj = raw as Record<string, unknown> | null;
  const servers = (obj && typeof obj === "object" && "mcpServers" in obj
    ? (obj.mcpServers as Record<string, unknown>)
    : (obj as Record<string, unknown>)) ?? {};
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) {
    process.stderr.write(
      renderError("expected { mcpServers: {...} } or { name: {...} }") + "\n",
    );
    process.exit(1);
  }

  const rows: string[][] = [];
  for (const [name, cfg] of Object.entries(servers)) {
    if (UNSAFE_KEYS.has(name)) {
      rows.push([name, "skipped", "unsafe key"]);
      continue;
    }
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
      rows.push([name, "skipped", "not an object"]);
      continue;
    }
    const c = cfg as Record<string, unknown>;
    let entry: McpEntry;
    if (c.type === "http" || typeof c.url === "string") {
      entry = {
        type: "http",
        url: String(c.url ?? ""),
        headers: (c.headers as Record<string, string>) ?? {},
      };
    } else if (typeof c.command === "string") {
      entry = {
        type: "stdio",
        command: c.command,
        args: (c.args as string[]) ?? [],
        env: (c.env as Record<string, string>) ?? {},
      };
    } else {
      rows.push([name, "skipped", "no url or command"]);
      continue;
    }
    const action = addMcp(name, entry);
    rows.push([name, action, entry.type]);
  }

  process.stdout.write(
    section(
      `IMPORTED FROM ${expanded}`,
      table(["NAME", "ACTION", "TYPE"], rows),
    ) + "\n",
  );
}
