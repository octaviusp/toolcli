/**
 * `toolcli help` — agent-oriented quick reference.
 *
 * Designed to be the FIRST thing an agent reads. ~80 lines of ASCII,
 * dense, no fluff. Covers: what APTC is, the namespace, all commands,
 * how to discover MCP tools quickly.
 */
import { rule, section } from "../format.js";

const HELP_TEXT = `\
toolcli — Advanced Programmatic Tool Calling, agent-first.

${rule()}
WHAT
${rule()}
Run Python wrappers that call MCP tools, filter/process the output, and
return ONLY a compact ASCII summary. Bulk data (embeddings, file bytes,
big JSON) stays inside the Python sandbox — only stdout, the wrapper's
final result, and a list of artifacts ever come back.

PIPELINE
  [PRE-CALL]   prepare inputs (read files, normalise, chunk)
  [IN-CALL]    call tools (single, batch, loop, retry, paginate)
  [POST-CALL]  filter, rank, dedupe, summarise, return compact result

${rule()}
RUNTIME (inside any wrapper)
${rule()}
Three globals injected:
  tools          — namespace: tools["server-name"].tool_name(**kwargs)
  payload        — dict from --payload '<json>'
  cwd            — pathlib.Path of the working directory

Return the result via assignment to \`result\` or the last top-level expr:
  result = {"summary": "...", "metrics": {...}, "artifacts": [...]}

Stdlib pre-imported: Path, json, asyncio, os. numpy if installed.

${rule()}
COMMANDS
${rule()}
DISCOVERY
  toolcli list                       capabilities (mcp servers + scripts)
  toolcli list --live                + live MCP tool enumeration
  toolcli list mcp                   registered servers (fast)
  toolcli list scripts               cached named wrappers
  toolcli list tools                 every tool of every MCP (live)
  toolcli mcp inspect <srv>.<tool>   ASCII schema for one tool

EXECUTE
  toolcli code "<py>" [--payload '<json>'] [--with pkg]... [--cwd dir]
  toolcli script execute <name> [--payload '<json>'] [--cwd dir]

REGISTER
  toolcli mcp add <name> <url> [--header "K: V"]      # http MCP
  toolcli mcp add <name> -- <cmd> [args...]           # stdio MCP
  toolcli mcp remove <name>
  toolcli script add <name> "<py>" "<description>" [--deps a,b]
  toolcli script add <name> -f <file> "<description>" [--deps a,b]
  toolcli script remove <name>
  toolcli script show <name>

${rule()}
WORKFLOW
${rule()}
1. \`toolcli list\` — see what's already wired.
2. \`toolcli mcp inspect <srv>.<tool>\` — read a tool's input schema.
3. \`toolcli code "<py>"\` — write a wrapper. Read the schema, build
   the [IN-CALL] kwargs, process [POST-CALL] into a compact result.
4. If reusable: \`toolcli script add <name> "<py>" "<desc>"\`. Re-run
   later with \`toolcli script execute <name>\`.

${rule()}
OUTPUT FORMAT
${rule()}
Always ASCII, never JSON. Top-level shape annotated as (object),
(array, N items), (string), etc. Nested objects render as indented
key:value blocks. Arrays render as [0], [1], ... with optional indent.

Example wrapper result rendered:
  RESULT
  ${rule()}
  (object)
  count: 3
  dim:   1536
  usage:
    prompt_tokens: 8
    total_tokens:  8

${rule()}
TOKEN EFFICIENCY RULES
${rule()}
1. Never return raw vectors, base64, full file content.
2. Save heavy outputs to disk; return only paths in \`artifacts\`.
3. Return a small dict: summary, metrics, usage, warnings, errors.
4. Use --with for extra deps (numpy, scikit-learn, mathjs etc.).
`;

export function helpAgent(): void {
  process.stdout.write(HELP_TEXT);
}
