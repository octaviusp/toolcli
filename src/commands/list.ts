/**
 * `call ls` — print every registered MCP plus its live tools.
 *
 * Always tries to spawn each MCP and enumerate tools. If a server fails
 * to start, it shows up in the table marked `(unreachable)` instead of
 * blocking the rest.
 */
import { section, table } from "../format.js";
import { loadMcps } from "../registry.js";
import { listMcpTools } from "../sandbox.js";

export function listAll(opts: { json?: boolean } = {}): void {
  const mcps = loadMcps({ expand: true });
  const names = Object.keys(mcps);

  if (names.length === 0) {
    if (opts.json) {
      process.stdout.write(JSON.stringify({ mcps: {} }) + "\n");
      return;
    }
    process.stdout.write(section("MCPS", "none — register one with `call add <name> <url|cmd>`") + "\n");
    return;
  }

  const info = listMcpTools(mcps);

  if (opts.json) {
    process.stdout.write(JSON.stringify({ mcps: info.servers }) + "\n");
    return;
  }

  const rows: string[][] = [];
  for (const server of names) {
    const tools = info.servers[server];
    if (!tools) {
      rows.push([server, "(unreachable)", "no response"]);
      continue;
    }
    if (!Array.isArray(tools)) {
      rows.push([server, "(unreachable)", tools.error]);
      continue;
    }
    if (tools.length === 0) {
      rows.push([server, "—", "(no tools)"]);
      continue;
    }
    for (const t of tools) {
      const desc = (t.description ?? "").split("\n")[0] ?? "";
      rows.push([`${server}.${t.name}`, "tool", desc.slice(0, 80)]);
    }
  }
  process.stdout.write(
    section("MCPS", table(["NAME", "TYPE", "DESCRIPTION"], rows)) + "\n",
  );
}
