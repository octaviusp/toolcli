/**
 * `toolcli list mcp/scripts/tools/all`.
 *
 * - mcp     — registered MCP servers (config-only, fast)
 * - scripts — cached named wrappers
 * - tools   — every tool of every MCP (live; spawns each server briefly)
 * - all     — combined capabilities table (default for `toolcli list`)
 */
import { section, table } from "../format.js";
import { loadMcps, loadScripts } from "../registry.js";
import { listMcpTools } from "../sandbox.js";

export function listMcp(): void {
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

export function listScripts(): void {
  const scripts = loadScripts();
  const rows = Object.values(scripts).map((s) => [
    s.name,
    s.desc || "—",
    s.deps.length ? s.deps.join(",") : "—",
  ]);
  if (!rows.length) {
    process.stdout.write(section("SCRIPTS", "none") + "\n");
  } else {
    process.stdout.write(
      section("SCRIPTS", table(["NAME", "DESCRIPTION", "DEPS"], rows)) + "\n",
    );
  }
}

export function listTools(): void {
  const mcps = loadMcps({ expand: true });
  if (!Object.keys(mcps).length) {
    process.stdout.write(section("TOOLS", "none") + "\n");
    return;
  }
  const info = listMcpTools(mcps);
  const rows: string[][] = [];
  for (const [server, tools] of Object.entries(info.servers)) {
    if (!Array.isArray(tools)) {
      rows.push([server, "<error>", tools.error]);
      continue;
    }
    for (const t of tools) {
      const desc = (t.description ?? "").split("\n")[0] ?? "";
      rows.push([`${server}.${t.name}`, "mcp", desc.slice(0, 80)]);
    }
  }
  if (!rows.length) {
    process.stdout.write(section("TOOLS", "none") + "\n");
  } else {
    process.stdout.write(
      section("TOOLS", table(["NAME", "TYPE", "DESCRIPTION"], rows)) + "\n",
    );
  }
}

export function listAll(opts: { live?: boolean } = {}): void {
  // listAll uses unexpanded entries for display, but if --live we expand
  // so the spawned MCPs actually see resolved tokens.
  const mcps = loadMcps({ expand: !!opts.live });
  const scripts = loadScripts();
  const rows: string[][] = [];

  if (opts.live && Object.keys(mcps).length) {
    const info = listMcpTools(mcps);
    for (const [server, tools] of Object.entries(info.servers)) {
      if (!Array.isArray(tools)) {
        rows.push([server, "<error>", tools.error]);
        continue;
      }
      for (const t of tools) {
        const desc = (t.description ?? "").split("\n")[0] ?? "";
        rows.push([`${server}.${t.name}`, "mcp", desc.slice(0, 80)]);
      }
    }
  } else {
    for (const [name, e] of Object.entries(mcps)) {
      const target =
        e.type === "http" ? e.url : [e.command, ...e.args].filter(Boolean).join(" ");
      rows.push([name, `mcp/${e.type}`, `(use --live for tools) ${target}`]);
    }
  }
  for (const s of Object.values(scripts)) {
    rows.push([s.name, "script", s.desc || "—"]);
  }
  if (!rows.length) {
    process.stdout.write(section("CAPABILITIES", "none") + "\n");
    return;
  }
  process.stdout.write(
    section("CAPABILITIES", table(["NAME", "TYPE", "DESCRIPTION"], rows)) + "\n",
  );
}
