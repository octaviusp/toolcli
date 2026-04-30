# toolcli

Tiny CLI runtime for **Advanced Programmatic Tool Calling (APTC)** — agent-first.

```
[PRE-CALL] → [IN-CALL] → [POST-CALL]
```

Register MCP servers and reusable Python wrappers. Execute wrappers where
tools are callable as Python functions. Bulk data (embeddings, file bytes,
big JSON) stays inside the runtime — only stdout, the wrapper's final
result, and a list of artifacts ever come back to the agent.

## Why

Most agents call MCP tools one-shot and dump raw output back into context.
APTC flips that: write a small Python program, call several tools, filter
and combine the results, return only what matters. Compression of 10×–100×
on real workloads (embeddings, search, file analysis).

## Install

```bash
npm i -g toolcli
```

Requires `uv` (one-time, installs in seconds):

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

## Quick start

```bash
# 1. Register an MCP server
toolcli mcp add github https://api.github.com/mcp \
  --header "Authorization: Bearer $GITHUB_TOKEN"

toolcli mcp add gpt -- uv run /abs/path/gpt-services-mcp/server.py

# 2. Discover what's available
toolcli list                                 # capabilities (compact)
toolcli list --live                          # + every tool of every MCP
toolcli mcp inspect gpt.generate_embeddings  # ASCII schema for one tool

# 3. One-shot programmatic tool call
toolcli code "
texts = ['cats', 'dogs', 'physics', 'biology']
resp = tools['gpt'].generate_embeddings(
    inputs=texts, model='text-embedding-3-small', full=True,
)
import numpy as np
v = np.array([x['embedding'] for x in resp['items']])
np.save(cwd / 'vectors.npy', v)
result = {'count': len(texts), 'dim': v.shape[1]}
" --with numpy --cwd ./out

# 4. Save reusable wrappers
toolcli script add embed-files \
  "$(cat scripts/embed_files.py)" \
  "Embed every .md under payload['path']" \
  --deps numpy

toolcli script execute embed-files --payload '{"path":"./docs"}'
```

## Runtime model

Inside any `code` snippet or registered script, three globals are injected:

| name      | type            | meaning                                |
|-----------|-----------------|----------------------------------------|
| `tools`   | namespace       | `tools["server"].tool_name(**kwargs)`  |
| `payload` | dict            | parsed from `--payload '<json>'`       |
| `cwd`     | `pathlib.Path`  | working directory (fresh tempdir by default) |

Return the final value via `result = ...` or the last top-level expression.
Bulk data (numpy arrays, file bytes, raw API responses) **must stay** inside
the wrapper — save to `cwd` and return only paths/metrics/summaries.

## Output

ASCII only. Never JSON. Top-level shape annotated as `(object)` /
`(array, N items)` / `(string)`. Nested objects render as indented
key:value blocks. Arrays render as `[N]` rows.

```
RESULT
────────────────────────────────────────────────────────────
(object)
count: 3
dim:   1536
usage:
  prompt_tokens: 12
  total_tokens:  12

ARTIFACTS
────────────────────────────────────────────────────────────
created  /tmp/toolcli-cwd-Xy3/vectors.npy
```

## Commands

```
toolcli code "<py>" [--payload '<json>'] [--with pkg]... [--cwd dir] [--timeout s]
toolcli code -f <file> [--payload ...] ...

toolcli mcp add <name> <url> [--header "K: V"]...        # http
toolcli mcp add <name> [--env K=V]... -- <cmd> [args...] # stdio
toolcli mcp remove <name>
toolcli mcp inspect <server>.<tool>
toolcli mcp list

toolcli list [--live]
toolcli list mcp | scripts | tools

toolcli script add <name> "<code>" "<description>" [--deps a,b,c]
toolcli script add <name> -f <file> "<description>" [--deps a,b,c]
toolcli script add <name> --stdin
toolcli script remove <name>
toolcli script execute <name> [--payload '<json>'] [--cwd dir] [--timeout s]
toolcli script show <name>
toolcli script list

toolcli agent     # agent-oriented quick reference
```

## Configuration

Lives in `~/.toolcli/`:

- `.mcp.json` — MCP servers (Claude Code-compatible shape)
- `scripts.json` — index of cached scripts
- `scripts/<name>.py` — script bodies

Environment variables in string values are expanded as `${VAR}` at load time.

## Status

v0.1 — works end-to-end with stdio + HTTP MCPs. Smoke-tested against
real workloads (text generation, image generation, embeddings + clustering).
Token efficiency: ~99× compression vs raw tool dumps on embedding pipelines.

## License

MIT
