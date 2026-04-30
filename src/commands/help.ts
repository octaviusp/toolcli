/**
 * `toolcli help` — agent-oriented quick reference.
 *
 * Brutally compressed. Every line earns its place.
 * The agent that reads only the first 25 lines should already ship.
 */

const RULE = "─".repeat(60);

const HELP_TEXT = `\
toolcli — Programmatic Tool Calling. Python sandbox in, ASCII out.

${RULE}
3 RULES TO READ FIRST (everything else follows)
${RULE}
1) \`tools\` is a MAGIC injected namespace. It exists ONLY inside
   \`toolcli code\` / \`script execute\`. NEVER write a .py file and
   run it with \`python\` — \`tools\` won't be defined.
2) Each call is a FRESH sandbox. Variables don't survive between
   calls. A multi-step pipeline = ONE wrapper. Share data across
   calls by writing to \`cwd\` (use \`--cwd <dir>\` to make it stick).
3) When you don't know a tool's signature:
     toolcli list --live                  # all tools, all servers
     toolcli mcp inspect <srv>.<tool>      # INPUT schema (only)
     toolcli code "r=tools['x'].fn(...); result=list(r.keys())"
                                          # ↑ probe OUTPUT shape first;
                                          # MCP tools return DICTS, not
                                          # strings. Don't guess keys.

${RULE}
WRAPPER ANATOMY  ([PRE] → [IN] → [POST])
${RULE}
  # [PRE]  prepare inputs
  from pathlib import Path
  files = sorted(Path(payload['path']).glob('*.md'))
  inputs = [f.read_text(encoding='utf-8', errors='ignore') for f in files]

  # [IN]   call MCP tools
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

INJECTED:  tools, payload (dict), cwd (Path), + Path/json/os/numpy.
RETURN:    assign to \`result\` (or last top-level expr).
CALL:      tools['srv'].method(**kw)         # identifier-safe names
           tools['srv']['hyphen-name'](**kw) # hyphenated tool names
           # → bracket-bracket form is REQUIRED for any name that's
           #   not a valid Python identifier (most servers expose
           #   tools with dashes).
ERRORS:    \`except RuntimeError\`        # MCP failures raise RuntimeError

${RULE}
INVOKE FROM BASH — heredoc beats quote-hell every time
${RULE}
  toolcli code --with numpy --cwd ./out <<'PY'
  import numpy as np
  v = np.zeros((100, 100))
  np.save(cwd / 'm.npy', v)
  result = {'shape': list(v.shape)}
  PY

  # short scripts can go inline:
  toolcli code "result = 1+1"

  # save reusable wrapper, run by name (description goes BEFORE code):
  toolcli script add cluster "Cluster texts via embeddings" \\
    -f wrapper.py --deps numpy
  toolcli script execute cluster --payload '{"texts":[...]}' [--json]

${RULE}
ANTI-PATTERNS (these fail silently or hang)
${RULE}
  ✗ \`python wrapper.py\`               → \`tools\` won't exist
  ✗ \`plt.show()\` / interactive GUI    → headless. Use:
      import matplotlib; matplotlib.use("Agg")
      import matplotlib.pyplot as plt
      fig.savefig(cwd / 'plot.png')
  ✗ \`sys.exit(...)\`                    → caught as FAIL. Just don't.
  ✗ \`open(f)\` no encoding             → use encoding='utf-8'
  ✗ \`result = full_api_response\`      → save bulk to cwd, return
                                          only counts/paths/summary
  ✗ split a 3-step pipeline across 3 \`code\` calls
                                        → state DIES between calls
  ✗ guessing response keys (resp['content'], resp['data'])
                                        → MCP responses are dicts with
                                          server-specific keys. Probe
                                          first: \`list(r.keys())\`.
  ✗ \`tools['srv'].hyphen-name(...)\`    → SyntaxError. Use bracket-
                                          bracket: tools['srv']['x-y']()
  ✗ assuming \`--cwd\` redirects MCP tool file outputs
                                        → tools that save files have
                                          their own param (often
                                          \`output_dir=str(cwd)\`).
                                          Pass it explicitly.
  ✗ image/video tool calls with default 120s timeout
                                        → use \`--timeout 300\` (or more)
                                          for image/video generation.
  ✗ embeddings without \`full=True\` (gpt MCP)
                                        → returns previews silently;
                                          numpy gets garbage. ALWAYS
                                          \`full=True\` for downstream
                                          numerics.
  ✗ \`mcp add http <url> --env K=V\`     → --env is for stdio MCPs;
                                          HTTP MCPs use --header.
                                          (toolcli refuses this now.)

${RULE}
OUTPUT
${RULE}
ASCII (default):  OK/FAIL · STDOUT · RESULT · ARTIFACTS · STDERR
JSON  (--json):   {ok, stdout, stderr, result, artifacts,
                   elapsedMs, exitCode, timedOut}    # for chaining

${RULE}
COMMANDS  (full surface; \`toolcli <cmd> --help\` for any)
${RULE}
  code "<py>" | -f <file> | <<'PY' ... PY
       [--payload <json>] [--with pkg]... [--cwd dir]
       [--timeout s] [--json]
  mcp add <name> <url> [--header "K: V"]...        # http
  mcp add <name> [--env K=V]... -- <cmd> [args...] # stdio
  mcp import <path>                                # bulk-import .mcp.json
  mcp inspect <srv>.<tool> | mcp list | mcp remove <name>
  list [--live] | list mcp | list scripts | list tools
  script add <name> "<desc>" ("<py>"|-f <file>|--stdin) [--deps a,b]
  script execute <name> [--payload <json>] [--cwd dir] [--json]
  script show <name> | script list | script remove <name>
`;

export function printAgentGuide(): void {
  process.stdout.write(HELP_TEXT);
}
