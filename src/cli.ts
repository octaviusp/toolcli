#!/usr/bin/env node
/**
 * call — Programmatic Tool Calling, command-line edition.
 *
 *   call "<py>" | -f <file> | <<'PY' ... PY    (default: run a wrapper)
 *   call add <name> <url|cmd...>
 *   call rm <name>
 *   call ls
 *   call help                                  (deep agent guide)
 *
 * Output: ASCII by default. JSON via --json. Designed for agent consumption.
 */
import { Command } from "commander";

import { runCode } from "./commands/code.js";
import { printAgentGuide } from "./commands/help.js";
import { listAll } from "./commands/list.js";
import { mcpAdd, mcpRemove } from "./commands/mcp.js";

const collect = (val: string, prev: string[] = []): string[] => prev.concat(val);

// Intercept the bare deep-help BEFORE commander parses, so users typing
// `call help` get the agent guide instead of commander's terse list.
// `call --help` / `call -h` still go through commander (short form).
const argv = process.argv;
if (argv.length === 3 && (argv[2] === "help" || argv[2] === "agent")) {
  printAgentGuide();
  process.exit(0);
}

const program = new Command();
program
  .name("call")
  .description("Programmatic Tool Calling. Python in, ASCII out.")
  .version("0.2.0");

// --- bare default: run a Python wrapper ----------------------------------

program
  .argument("[source]", "Inline Python source (or use -f / heredoc)")
  .option("-f, --file <path>", "Read code from file")
  .option("-p, --payload <json>", "JSON object injected as `payload`")
  .option(
    "-w, --with <pkg>",
    "Extra dep for the sandbox (repeatable)",
    collect,
    [] as string[],
  )
  .option("-c, --cwd <dir>", "Working directory (default: fresh tempdir)")
  .option("-t, --timeout <s>", "Hard kill after N seconds (default: 120)")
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

// --- add ------------------------------------------------------------------

program
  .command("add")
  .description("Register an MCP. URL → http; otherwise `-- cmd args...` → stdio.")
  .argument("<name>", "Server name")
  .argument("<target...>", "URL, or `--` then a command + args")
  .option(
    "-H, --header <kv>",
    "HTTP header 'K: V' (repeatable)",
    collect,
    [] as string[],
  )
  .option(
    "-e, --env <kv>",
    "stdio env 'K=V' (repeatable)",
    collect,
    [] as string[],
  )
  .action((name: string, target: string[], opts) => {
    mcpAdd(name, target, { header: opts.header, env: opts.env });
  });

// --- rm -------------------------------------------------------------------

program
  .command("rm")
  .description("Unregister an MCP server.")
  .argument("<name>")
  .action((name: string) => mcpRemove(name));

// --- ls -------------------------------------------------------------------

program
  .command("ls")
  .description("List registered MCPs and their tools.")
  .option("--json", "Machine-readable output")
  .action((opts) => listAll({ json: opts.json }));

program.parseAsync(process.argv).catch((e: Error) => {
  process.stderr.write(`ERROR\n${"─".repeat(60)}\n${e.message}\n`);
  process.exit(1);
});
