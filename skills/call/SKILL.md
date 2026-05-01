---
name: call
description: Use when a task calls MCP tools or LLM endpoints and benefits from filtering, ranking, batching, or post-processing. Routes calls through a Python sandbox so bulk data (embeddings, file bytes, large responses) stays out of agent context; only summaries return.
---

# call — Programmatic Tool Calling

You have a CLI called `call` for invoking MCP tools through small Python wrappers. Prefer it over direct one-shot MCP calls whenever the task needs filtering, ranking, batching, or any data shaping.

The whole surface is **4 commands**:

```
call "<py>"               run a wrapper inline (default action — no subcommand)
call -f wrapper.py        run a wrapper from a file
call <<'PY' ... PY        heredoc (stdin)
call add <name> <target>  register an MCP server
call rm <name>            unregister an MCP server
call ls                   list registered MCPs and their tools
```

## 3 Rules (ignore these = silent failure)

1. **`tools` is a MAGIC injected namespace** — only exists inside `call "<py>"` (and its file/heredoc variants). **NEVER** write a `.py` file and run it with `python` — `tools` will be undefined.
2. **Each call is a FRESH sandbox.** Variables don't survive between calls. A multi-step pipeline = ONE wrapper. Share data across calls by writing to `cwd` (use `--cwd <dir>` to make the dir persist).
3. **When you don't know a tool's signature:**
   ```
   call ls                                              # all MCPs + their tools
   call "r=tools['x'].fn(...); result=list(r.keys())"   # PROBE OUTPUT shape
   ```
   MCP responses are **dicts with server-specific keys**. Don't guess (`resp['content']`, `resp['data']`). Probe first.

## Wrapper Anatomy — [PRE] → [IN] → [POST]

```python
# [PRE]  prepare inputs
from pathlib import Path
files = sorted(Path(payload['path']).glob('*.md'))
inputs = [f.read_text(encoding='utf-8', errors='ignore') for f in files]

# [IN]   call MCP tools
# Identifier-safe tool names → tools['srv'].method(...)
# Hyphenated tool names      → tools['srv']['hyphen-name'](...)
resp = tools['gpt'].generate_embeddings(
    inputs=inputs, model='text-embedding-3-small', full=True,
)

# [POST] heavy data → cwd, return only summary
import numpy as np
v = np.array([x['embedding'] for x in resp['items']])
np.save(cwd / 'vectors.npy', v)
result = {'count': len(files), 'dim': v.shape[1],
          'usage': resp.get('usage'),
          'artifacts': [str(cwd / 'vectors.npy')]}
```

**Injected globals:** `tools`, `payload` (dict from `--payload`), `cwd` (Path), plus `Path`, `json`, `os`, `asyncio`, and `np` (if `--with numpy`).
**Return:** assign to `result` (or last top-level expression).
**Errors:** MCP failures raise `RuntimeError` — wrap with `try/except` if needed.

## Invoke from Bash

```bash
# HEREDOC (preferred — kills quote-hell):
call --with numpy --cwd ./out <<'PY'
... wrapper body ...
PY

# Inline (short scripts only):
call "result = 1+1"

# From a file:
call -f wrapper.py --payload '{"path":"./Forms"}'
```

`--json` emits a machine-readable envelope for chaining (jq, sub-agents).

## Registering MCPs

```bash
# stdio MCP (subprocess that speaks the protocol over stdin/stdout):
call add gpt -- uv run /abs/path/server.py
call add gpt --env 'OPENAI_API_KEY=${OPENAI_API_KEY}' \
  -- uv run /abs/path/server.py

# HTTP MCP (use --header for auth, NEVER --env):
call add github https://api.githubcopilot.com/mcp \
  -H "Authorization: Bearer ${GITHUB_TOKEN}"

# Verify:
call ls

# Remove when done:
call rm github
```

`${VAR}` placeholders in env / headers are stored literally and expanded at runtime — safe to commit your config to git as long as the secrets stay in environment variables.

## Anti-Patterns (these fail silently or hang)

- `python wrapper.py` → `tools` won't exist
- `tools['srv'].hyphen-name(...)` → SyntaxError. Use `tools['srv']['hyphen-name'](...)`
- guessing keys (`resp['content']`, `resp['data']`) → MCP returns server-specific shape; **probe first** with `list(r.keys())`
- `--cwd` redirecting MCP file outputs → tools that save files have their own param (often `output_dir=str(cwd)`); pass it explicitly
- 120s default timeout on image/video calls → use `--timeout 300+`
- `gpt.generate_embeddings` without `full=True` → returns previews silently; numpy gets garbage
- `plt.show()` / interactive GUI → sandbox is headless; use `matplotlib.use("Agg")` + `fig.savefig(cwd / 'p.png')`
- `result = full_api_response` → save bulk to `cwd`, return only counts/paths/summary
- Splitting a pipeline across multiple invocations → state DIES between calls. ONE wrapper.
- `call add <name> <url> --env K=V` → `--env` is for stdio MCPs; HTTP MCPs use `--header`

## Output

ASCII (default): `OK/FAIL · STDOUT · RESULT · ARTIFACTS · STDERR`. Result is annotated with `(object)` / `(array, N items)` / `(string)` so the shape is always explicit.

JSON (`--json`): `{ok, stdout, stderr, result, artifacts, elapsedMs, exitCode, timedOut}` — single line, perfect for chaining.

## Quick Reference

```
call help        # the deep agent guide
call ls          # what's wired
call --version
```
