/**
 * `call add` and `call rm` — register / unregister MCP servers.
 */
import { renderError } from "../format.js";
import { addMcp, removeMcp, McpEntry } from "../registry.js";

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
  process.stdout.write(`${action} mcp: ${name}\n`);
}

export function mcpRemove(name: string): void {
  if (removeMcp(name)) {
    process.stdout.write(`removed mcp: ${name}\n`);
  } else {
    process.stderr.write(renderError(`no such mcp: ${name}`) + "\n");
    process.exit(1);
  }
}
