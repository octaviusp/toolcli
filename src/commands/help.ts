/**
 * `toolcli help` (no args) — agent-oriented quick reference.
 *
 * Designed to be the FIRST thing an agent reads. Dense but copy-paste-
 * ready: every section has working snippets the agent can adapt.
 *
 * `toolcli help <command>` is delegated to commander (handled in cli.ts).
 */

const RULE = "─".repeat(60);

const HELP_TEXT = `\
toolcli — Advanced Programmatic Tool Calling, agent-first.

${RULE}
WHAT IS APTC
${RULE}
You write a small Python program that:

  [PRE-CALL]   prepare inputs    — read files, normalise, chunk, validate
  [IN-CALL]    call MCP tools    — single, batch, loop, retry, paginate
  [POST-CALL]  shape the answer  — filter, dedupe, rank, summarise

Bulk data (embeddings, file bytes, big JSON) STAYS in the sandbox.
Only stdout, the wrapper's \`result\`, and files written to \`cwd\` ever
reach the agent. Compression on real workloads: 10×–100×.

${RULE}
THE WRAPPER TEMPLATE
${RULE}

  # [PRE-CALL]
  from pathlib import Path
  files = sorted(Path(payload['path']).glob('*.md'))
  inputs = [f.read_text() for f in files]

  # [IN-CALL]
  resp = tools['gpt'].generate_embeddings(
      inputs=inputs, model='text-embedding-3-small', full=True,
  )

  # [POST-CALL]
  import numpy as np
  v = np.array([x['embedding'] for x in resp['items']])
  np.save(cwd / 'vectors.npy', v)        # heavy data → disk
  result = {                              # only the summary returns
      'summary': f'embedded {len(files)} files',
      'metrics': {'count': len(files), 'dim': v.shape[1]},
      'usage':   resp.get('usage'),
      'artifacts': [str(cwd / 'vectors.npy')],
  }

${RULE}
RUNTIME — INJECTED IN EVERY WRAPPER
${RULE}

  tools          — namespace, see [IN-CALL] section
  payload        — dict parsed from --payload '<json>'
  cwd            — pathlib.Path of working directory (fresh tempdir
                   by default; pass --cwd to use a specific one)
  Path, json, asyncio, os, numpy (if --with numpy)

Return the final value via \`result = ...\` (preferred) or the last
top-level expression. Both work; pick \`result\` for clarity.

${RULE}
[IN-CALL] — CALLING AN MCP TOOL
${RULE}

  # 1. bracket access (works for ANY server name, including hyphens)
  resp = tools['gpt'].generate_text(
      prompt='Explain APTC', model='gpt-4o-mini',
  )

  # 2. attribute access (works only if no hyphens in name)
  resp = tools.gpt.generate_text(prompt='Hello')

  # 3. batch via list comprehension
  responses = [
      tools['gpt'].generate_text(prompt=p, model='gpt-4o-mini')
      for p in prompts
  ]

  # 4. parallel via threads (MCP calls are I/O-bound)
  from concurrent.futures import ThreadPoolExecutor
  with ThreadPoolExecutor(max_workers=8) as ex:
      responses = list(ex.map(
          lambda p: tools['gpt'].generate_text(prompt=p),
          prompts,
      ))

  # 5. introspect schemas at runtime (no extra CLI call needed)
  schema = tools['gpt'].generate_text._schema        # input JSON schema
  desc   = tools['gpt'].generate_text._description   # human description

  # 6. handle MCP errors
  try:
      r = tools['flaky'].do_something(x=1)
  except RuntimeError as e:
      r = {'fallback': True, 'error': str(e)}

${RULE}
[IN-CALL] — CALLING (CHAINING) A CACHED SCRIPT
${RULE}

Scripts ARE wrappers. Inside a wrapper you call MCP tools directly
(don't shell-out to \`toolcli script execute\` recursively). To reuse
logic, copy the script body or factor common steps into helpers.

From the CLI side, you have two ways to invoke any wrapper:

  ONE-SHOT (improvise, no name):
    toolcli code "<py>" --payload '<json>' --with numpy --cwd ./out

  CACHED (named, reusable):
    toolcli script add embed-md "<py>" "Embed .md files" --deps numpy
    toolcli script execute embed-md --payload '{"path":"./docs"}'
    toolcli script show    embed-md     # see source + description
    toolcli script list                  # see all cached wrappers

${RULE}
[POST-CALL] — RECOMMENDED RESULT SHAPE
${RULE}

  result = {
      'summary':   '<one-line human description>',
      'metrics':   {<flat dict of small numbers>},
      'usage':     <whatever the MCP returned: tokens, cost, etc.>,
      'artifacts': ['<path>', ...],   # files you wrote to cwd
      'warnings':  ['<short>', ...],  # optional
      'errors':    ['<short>', ...],  # optional
  }

The renderer recognises \`summary/metrics/usage/artifacts/warnings/errors\`
as named sections. Other top-level keys render as a key:value block.

${RULE}
TOKEN-EFFICIENCY RULES (read carefully)
${RULE}

  1. NEVER return raw vectors, base64, full file content, or complete
     API responses. Save them to \`cwd\` and return only paths.
  2. Cap arrays in your result. If you have 1000 items, return the
     top-5 + \`{count: 1000}\`, not the whole list.
  3. Truncate long strings (e.g. text[:200] + '...') before assigning
     to \`result\`.
  4. Save heavy outputs as numpy/npz/parquet to \`cwd\`, not pickles.
  5. For multi-step pipelines: log per-step counts, not per-step data.

${RULE}
ONBOARDING — FROM ZERO TO FIRST CALL
${RULE}

  1.  toolcli list                       # what's wired
  2.  toolcli list --live                 # which tools each MCP exposes
  3.  toolcli mcp inspect gpt.generate_text   # input schema for one tool
  4.  toolcli code "<py>"                 # write & run a wrapper
  5.  toolcli script add <name> <py> <desc>   # if reusable

${RULE}
OUTPUT FORMAT (what the agent receives)
${RULE}

  OK / FAIL                ← binary signal, ALWAYS first line
  STDOUT (if any)          ← print() output, capped 50KB
  RESULT                   ← (type) + key:value lines, ASCII only
  ARTIFACTS                ← created/modified files under cwd
  STDERR (if FAIL)         ← TIMEOUT marker, traceback, error message

  Result shape annotated as (object) / (array, N items) / (string).
  Nested objects → indented key:value. Arrays → [N] rows.

${RULE}
FULL COMMAND SURFACE
${RULE}

  toolcli code "<py>" [--payload '<json>'] [--with pkg]... [--cwd dir]
                      [--timeout s]
  toolcli code -f <file> [--payload ...] ...

  toolcli mcp add <name> <url> [--header "K: V"]...        # http
  toolcli mcp add <name> [--env K=V]... -- <cmd> [args...] # stdio
  toolcli mcp remove <name>
  toolcli mcp inspect <server>.<tool>
  toolcli mcp list

  toolcli list                          # combined capabilities
  toolcli list --live                   # + live tool enumeration
  toolcli list mcp | scripts | tools    # filtered views

  toolcli script add <name> "<code>" "<desc>" [--deps a,b]
  toolcli script add <name> -f <file> "<desc>" [--deps a,b]
  toolcli script add <name> --stdin
  toolcli script remove <name>
  toolcli script execute <name> [--payload '<json>'] [--cwd dir]
  toolcli script show <name>
  toolcli script list

  toolcli help               # this guide
  toolcli help <command>     # detail for one command (mcp/script/code/list)
`;

export function printAgentGuide(): void {
  process.stdout.write(HELP_TEXT);
}
