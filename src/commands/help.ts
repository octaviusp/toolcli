/**
 * `call help` — agent-oriented quick reference.
 *
 * Brutally compressed. Every line earns its place. If an agent reads
 * only this and ships, that's the goal.
 */

const RULE = "─".repeat(60);

const HELP_TEXT = `\
call — Programmatic Tool Calling. Python in, ASCII out.

USAGE
${RULE}
  call "<py>"                run a wrapper inline
  call -f wrapper.py         run a wrapper from a file
  call <<'PY' ... PY         heredoc (stdin)
  call add <name> <url>      register HTTP MCP
  call add <name> -- <cmd>   register stdio MCP
  call rm <name>             unregister an MCP
  call ls                    list MCPs and their tools

INJECTED INTO YOUR PYTHON
${RULE}
  tools     dict   tools['server'].method(**kw)
  payload   dict   parsed from --payload, or {}
  cwd       Path   working directory
  Path, json, os, asyncio, np (numpy if --with numpy)

Return a value by assigning \`result = ...\` (or rely on the last
top-level expression). Anything not assignable to JSON is rendered as
its repr.

FLAGS (default action)
${RULE}
  --payload <json>     pass a JSON object as \`payload\`
  --with <pkg>         extra sandbox dep (repeatable, e.g. --with numpy)
  --cwd <dir>          working dir (default: a fresh tempdir)
  --timeout <s>        hard kill after N seconds (default: 120)
  --json               machine-readable envelope output

EXAMPLES
${RULE}
  call "result = 2 + 2"

  call --payload '{"name":"world"}' \\
       "result = f'hi {payload[\\"name\\"]}'"

  call add gpt -- uv run /abs/path/server.py
  call add gpt -- /abs/path/server.py -e OPENAI_API_KEY=\${OPENAI_API_KEY}
  call add github https://api.githubcopilot.com/mcp \\
       -H "Authorization: Bearer \${GITHUB_TOKEN}"
  call ls

CALLING TOOLS FROM PYTHON
${RULE}
  # identifier-safe names: dot OR bracket
  result = tools['gpt'].generate_text(prompt='hi')

  # hyphenated tool names: bracket-bracket required
  result = tools['github']['search-repositories'](query='mcp')

ANTI-PATTERNS
${RULE}
  ✗ \`python wrapper.py\`       → \`tools\` is undefined outside \`call\`
  ✗ \`plt.show()\`              → headless. Use matplotlib.use('Agg')
                                  + fig.savefig(cwd / 'plot.png')
  ✗ \`sys.exit(...)\`           → reported as FAIL
  ✗ \`result = full_response\`  → save bulk to cwd, return summary only
  ✗ guessing response keys     → probe first:
                                  call "r=tools['x'].fn(...); result=list(r.keys())"
  ✗ image/video tools at 120s  → use --timeout 300 (or more)

OUTPUT
${RULE}
  ASCII (default):  OK / FAIL · STDOUT · RESULT · ARTIFACTS · STDERR
  JSON (--json):    {ok, stdout, stderr, result, artifacts,
                     elapsedMs, exitCode, timedOut}
`;

export function printAgentGuide(): void {
  process.stdout.write(HELP_TEXT);
}
