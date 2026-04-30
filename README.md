# toolcli

Tiny CLI for **Advanced Programmatic Tool Calling (APTC)** — agent-first.

```
[PRE-CALL] → [IN-CALL] → [POST-CALL]
```

Run Python wrappers that call MCP tools, filter/process the output, and
return only what matters. Bulk data (embeddings, file bytes, big JSON)
stays inside the sandbox; only stdout, the wrapper's `result`, and a
list of artifacts ever reach the agent. Compression on real workloads:
**10×–100×** vs raw tool dumps.

## Install (3 commands)

```bash
# 1. The CLI
npm i -g toolcli

# 2. The Python sandbox runtime (one-time, single binary)
curl -LsSf https://astral.sh/uv/install.sh | sh

# 3. The agent skill (so any agent — Claude Code, Codex, Cursor, Gemini —
#    knows how to use toolcli without you teaching them)
npx skills add octaviusp/toolcli
```

Then bring your MCPs (one-time):

```bash
toolcli mcp import ~/.claude/.mcp.json
# or
toolcli mcp add gpt --env "OPENAI_API_KEY=\${OPENAI_API_KEY}" \
  -- uv run /abs/path/gpt-services-mcp/server.py
toolcli mcp add github https://api.github.com/mcp \
  --header "Authorization: Bearer $GITHUB_TOKEN"
```

That's it. Any agent in that machine now knows `toolcli` exists, what
APTC is, and how to use it correctly. Test it:

```bash
toolcli list                                 # see capabilities
toolcli help                                  # agent guide
```

## Five-second example

```bash
toolcli code --with numpy --cwd ./out <<'PY'
texts = ['cats', 'dogs', 'physics', 'chemistry']
resp = tools['gpt'].generate_embeddings(
    inputs=texts, model='text-embedding-3-small', full=True,
)
import numpy as np
v = np.array([x['embedding'] for x in resp['items']])
np.save(cwd / 'vectors.npy', v)
result = {'count': len(texts), 'dim': v.shape[1],
          'usage': resp.get('usage')}
PY
```

Output (compact ASCII, ~250 bytes; the 4×1536 vectors stay on disk):

```
OK

RESULT
────────────────────────────────────────────────────────────
(object)
count: 4
dim:   1536
usage:
  prompt_tokens: 8
  total_tokens:  8

ARTIFACTS
────────────────────────────────────────────────────────────
created  /abs/out/vectors.npy
```

## Runtime model

Inside any wrapper, three globals are injected:

| name      | type            | meaning                               |
|-----------|-----------------|---------------------------------------|
| `tools`   | namespace       | `tools["server"].tool_name(**kwargs)` |
| `payload` | dict            | parsed from `--payload '<json>'`      |
| `cwd`     | `pathlib.Path`  | working dir (fresh tempdir by default) |

Return the final value via `result = ...` or the last top-level expression.
Bulk data **must stay** inside the wrapper — save to `cwd` and return
only paths/metrics/summaries.

## The 3 rules an agent must read first

1. **`tools` is a magic injected namespace** — exists ONLY inside
   `toolcli code` / `toolcli script execute`. Never write a `.py` file
   and run it with `python` — `tools` won't be defined.
2. **Each call is a fresh sandbox.** Variables don't survive between
   calls. A multi-step pipeline = ONE wrapper.
3. **Discovery loop** when you don't know a tool's shape:
   ```
   toolcli list --live                                          # all tools
   toolcli mcp inspect <srv>.<tool>                             # INPUT schema
   toolcli code "r=tools['x'].fn(...); result=list(r.keys())"   # PROBE OUTPUT
   ```

## Commands

```
toolcli code "<py>" | -f <file> | <<'PY' ... PY
     [--payload <json>] [--with pkg]... [--cwd dir] [--timeout s] [--json]

toolcli mcp add <name> <url>           [--header "K: V"]...        # http
toolcli mcp add <name> [--env K=V]...  -- <cmd> [args...]          # stdio
toolcli mcp import <path>                                         # bulk
toolcli mcp inspect <srv>.<tool> | mcp list | mcp remove <name>

toolcli list [--live] | list mcp | list scripts | list tools

toolcli script add <name> ("<py>"|-f <file>|--stdin) "<desc>" [--deps a,b]
toolcli script execute <name> [--payload <json>] [--cwd dir] [--json]
toolcli script show <name> | script list | script remove <name>

toolcli help        # full agent reference
toolcli help <cmd>  # detail for one command
```

## Configuration

Lives in `~/.toolcli/`:

- `.mcp.json` — MCP servers (Claude Code-compatible shape; commit-safe
  if you use `${VAR}` placeholders for secrets, expanded at load time)
- `scripts.json` — index of cached scripts
- `scripts/<name>.py` — script bodies

## Philosophy

The single most expensive thing an agent can do is dump a raw tool
response back into context. `toolcli` makes the **right thing easy**:
write a tiny wrapper that filters and shapes data inside a sandbox,
return a one-line summary. The agent stays sharp, the cost stays low.

## License

MIT
