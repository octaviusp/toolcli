#!/usr/bin/env node
/**
 * toolcli — Advanced Programmatic Tool Calling, command-line edition.
 *
 *   toolcli code "<py>" [--payload '<json>'] [--with pkg]...
 *   toolcli mcp add <name> <url> [--header "K: V"]
 *   toolcli mcp add <name> -- <cmd> [args...]
 *   toolcli mcp remove <name>
 *   toolcli mcp inspect <server>.<tool>
 *   toolcli list mcp | scripts | tools
 *   toolcli script add <name> "<code>" "<desc>" [--deps a,b]
 *   toolcli script remove <name>
 *   toolcli script execute <name> [--payload '<json>']
 *   toolcli script show <name>
 *
 * Output: ASCII only. Never JSON. Designed for agent consumption.
 */
import { Command, Option } from "commander";

import { runCode } from "./commands/code.js";
import { printAgentGuide } from "./commands/help.js";
import { listAll, listMcp, listScripts, listTools } from "./commands/list.js";
import {
  mcpAdd,
  mcpImport,
  mcpInspect,
  mcpList,
  mcpRemove,
} from "./commands/mcp.js";
import {
  scriptAdd,
  scriptExecute,
  scriptList,
  scriptRemove,
  scriptShow,
} from "./commands/script.js";

const program = new Command();
program
  .name("toolcli")
  .description("Advanced Programmatic Tool Calling — agent-first runtime.")
  .version("0.1.0");

// --- toolcli code ---------------------------------------------------------

program
  .command("code")
  .description("Run a Python wrapper. `tools`, `payload`, `cwd` injected.")
  .argument("[source]", "Python source. Use -f for file, --stdin for piped.")
  .option("-f, --file <path>", "Read code from file")
  .option("-p, --payload <json>", "JSON payload injected as `payload`")
  .option(
    "-w, --with <pkg>",
    "Extra dependency for uv (repeatable)",
    (val: string, prev: string[] = []) => prev.concat(val),
    [] as string[],
  )
  .option(
    "-c, --cwd <dir>",
    "Working directory. Default: a fresh tempdir (no artifact-pollution).",
  )
  .option("-t, --timeout <s>", "Hard kill after N seconds")
  .option("--json", "Emit machine-readable JSON instead of ASCII")
  .action((source: string | undefined, opts) => {
    runCode(source, {
      payload: opts.payload,
      with: opts.with,
      cwd: opts.cwd,
      timeout: opts.timeout,
      file: opts.file,
      json: opts.json,
    });
  });

// --- toolcli mcp ----------------------------------------------------------

const mcp = program.command("mcp").description("Manage MCP servers.");

mcp
  .command("add")
  .description(
    "Register an MCP. URL → http; otherwise `-- cmd args...` → stdio.",
  )
  .argument("<name>", "Server name")
  .argument("<target...>", "URL, or `--` then a command + args")
  .option(
    "-H, --header <kv>",
    "HTTP header 'K: V' (repeatable)",
    (val: string, prev: string[] = []) => prev.concat(val),
    [] as string[],
  )
  .option(
    "-e, --env <kv>",
    "stdio env 'K=V' (repeatable)",
    (val: string, prev: string[] = []) => prev.concat(val),
    [] as string[],
  )
  .action((name: string, target: string[], opts) => {
    mcpAdd(name, target, { header: opts.header, env: opts.env });
  });

mcp
  .command("remove")
  .alias("rm")
  .description("Unregister an MCP server.")
  .argument("<name>")
  .action((name: string) => mcpRemove(name));

mcp
  .command("inspect")
  .description("Show ASCII schema for one MCP tool.")
  .argument("<server.tool>", "e.g. github.search_repositories")
  .action((target: string) => mcpInspect(target));

mcp
  .command("list")
  .description("List registered MCP servers (config only, fast).")
  .action(() => mcpList());

mcp
  .command("import")
  .description("Bulk-import MCP servers from a .mcp.json file.")
  .argument("<path>", "Path to JSON file (mcpServers shape or flat).")
  .action((path: string) => mcpImport(path));

// --- toolcli list ---------------------------------------------------------

const list = program
  .command("list")
  .description("List capabilities. Default = combined view.")
  .option("--live", "Spawn each MCP and enumerate tools")
  .action((opts) => listAll({ live: opts.live }));

list
  .command("mcp")
  .description("List registered MCP servers.")
  .action(() => listMcp());

list
  .command("scripts")
  .description("List cached scripts.")
  .action(() => listScripts());

list
  .command("tools")
  .description("List every tool of every MCP (spawns each server).")
  .action(() => listTools());

// --- toolcli script -------------------------------------------------------

const script = program.command("script").description("Manage cached wrappers.");

script
  .command("add")
  .description("Register a reusable wrapper.")
  .argument("<name>", "Script name")
  .argument("<description>", "Short description (one line)")
  .argument(
    "[code]",
    "Inline Python source (omit and use -f or --stdin to load externally)",
  )
  .option("-f, --file <path>", "Read code from file")
  .option("--stdin", "Read code from stdin")
  .option("--deps <list>", "Comma-separated deps (e.g. numpy,scikit-learn)")
  .action(
    (name: string, desc: string, code: string | undefined, opts) => {
      scriptAdd(name, code, desc, {
        file: opts.file,
        stdin: opts.stdin,
        deps: opts.deps,
      });
    },
  );

script
  .command("remove")
  .alias("rm")
  .description("Unregister a cached script.")
  .argument("<name>")
  .action((name: string) => scriptRemove(name));

script
  .command("list")
  .description("List cached scripts.")
  .action(() => scriptList());

script
  .command("show")
  .description("Show a script's source + description.")
  .argument("<name>")
  .action((name: string) => scriptShow(name));

script
  .command("execute")
  .alias("exec")
  .description("Run a cached script.")
  .argument("<name>")
  .option("-p, --payload <json>", "JSON payload injected as `payload`")
  .option(
    "-c, --cwd <dir>",
    "Working directory. Default: a fresh tempdir.",
  )
  .option("-t, --timeout <s>", "Hard kill after N seconds")
  .option("--json", "Emit machine-readable JSON instead of ASCII")
  .action((name: string, opts) => {
    scriptExecute(name, {
      payload: opts.payload,
      cwd: opts.cwd,
      timeout: opts.timeout,
      json: opts.json,
    });
  });

// Intercept bare `toolcli help` and `toolcli agent` BEFORE commander
// parses, so we print the agent guide instead of commander's command
// list. `toolcli help <cmd>` still falls through to commander's built-
// in help (showing the schema for that subcommand).
const argv = process.argv;
if (
  argv.length === 3 &&
  (argv[2] === "help" || argv[2] === "agent")
) {
  printAgentGuide();
  process.exit(0);
}

program.parseAsync(process.argv).catch((e: Error) => {
  process.stderr.write(`ERROR\n${"─".repeat(60)}\n${e.message}\n`);
  process.exit(1);
});
