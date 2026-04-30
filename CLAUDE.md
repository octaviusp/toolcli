# CLAUDE.md — toolcli

Project guidance for future Claude Code sessions. Read this before touching the repo.

## What toolcli is

**Advanced Programmatic Tool Calling (APTC) runtime for agents.** A CLI (TypeScript / Node) that spawns a Python sandbox via `uv run` and exposes every configured MCP server as a `tools["server"].method(...)` namespace. Agents write small Python wrappers that filter / batch / shape MCP tool output inside the sandbox; only a compact ASCII summary reaches the agent's context.

**Pipeline:** `[PRE-CALL] → [IN-CALL] → [POST-CALL]`. Bulk data (embeddings, file bytes, large API responses) stays on disk; agents see counts/paths/summaries.

**Distribution:**
- npm package: `toolcli` (24 KB tarball)
- Universal agent skill: `npx skills add octaviusp/toolcli`
- GitHub: `octaviusp/toolcli`
- Landing: https://toolcli.vercel.app
- Sister project: `../toolcli-landing/` (the marketing site)

## Architecture

```
agent (LLM)
  ↓ bash invocation
src/cli.ts (commander entry, intercepts `help`/`agent`)
  ↓ command dispatch
src/commands/{code, mcp, list, script, help}.ts
  ↓ runWrap / listMcpTools
src/sandbox.ts  →  spawnSync uv run runner/main.py
                       ↓
                  PEP 723 Python script
                  ↓ MCP SDK (stdio + http)
                  servers (gpt, github, ...)
                       ↓
                  exec wrapper, write out.json
  ← envelope {stdout, stderr, result, wrapper_ok, wrapper_error}
src/format.ts → ASCII rendering (or --json passthrough)
```

## Files

| Path | Purpose |
|---|---|
| `src/cli.ts` | commander wiring; pre-parse intercept for `help` |
| `src/sandbox.ts` | spawns `uv run runner/main.py`; cap output, snapshot cwd, fail-closed envelope |
| `src/registry.ts` | load/save `~/.toolcli/.mcp.json`; atomic writes (0600); env expansion; prototype-pollution guards |
| `src/paths.ts` | `~/.toolcli/` directory resolution (mode 0700); `expandTilde` helper; `runnerPath()` |
| `src/format.ts` | ASCII rendering (`section`, `table`, `renderValue`); type-annotated output |
| `src/commands/code.ts` | `toolcli code` — inline/file/stdin python execution |
| `src/commands/mcp.ts` | `mcp add/remove/inspect/list/import` — crossed-flag rejection (HTTP+--env or stdio+--header) |
| `src/commands/list.ts` | `list [--live] / list mcp / list scripts / list tools` |
| `src/commands/script.ts` | cached script CRUD + execute |
| `src/commands/help.ts` | the agent guide printed by `toolcli help` (single source of truth for wrapper anatomy + anti-patterns) |
| `runner/main.py` | self-contained PEP 723 Python sandbox runner (mcp client, namespace builder, exec, envelope writer) |
| `skills/toolcli/SKILL.md` | universal agent skill (installable via `npx skills add octaviusp/toolcli`) |
| `test/*.test.ts` | unit tests via tsx --test |

## Production hardening (already shipped — don't re-do)

After a 5-agent Opus 4.7 code review, the following are in place. **Don't introduce regressions.**

**Security:**
- `~/.toolcli/` created with mode 0700; `.mcp.json` written 0600 (secrets in headers/env)
- Atomic writes via tmp + rename — Ctrl-C mid-write doesn't corrupt the registry
- Prototype-pollution guards: `Object.create(null)` maps + skip `__proto__/constructor/prototype` keys on every JSON ingestion path

**Correctness:**
- `loadMcps()` defaults to `expand: false` so saving back doesn't persist resolved secrets
- Runtime callers (code, script execute, mcp inspect, list --live) explicitly pass `expand: true`
- Sandbox.ts **fails closed** when runner envelope is missing (uv crash, OOM, dep install fail) — never reports `ok: true` with `null` result
- runner/main.py wraps `_run_mode` in try/finally so an envelope is always written, even on setup-phase failures
- `_to_jsonable` handles cycles (seen set), bytes/bytearray/memoryview (utf-8 decode), Inf/NaN (repr fallback)
- `chdir` happens BEFORE MCP connect so relative `command` paths resolve correctly
- `--timeout` rejects non-finite values (was silently swallowing NaN)

**UX:**
- `script add <name> <description> [code]` — description is now positional-2, so `-f wrapper.py` works without losing it
- `mcp add http <url> --env K=V` rejected explicitly (use `--header`); same for stdio + `--header`
- `code`: arg + `--file` conflict detected; stdin used only when no other source provided
- `uv run` no longer `--quiet` — `--with` install errors are visible

## Build & test

```bash
npm run build       # tsc → dist/
npm test            # tsx --test test/*.test.ts (12 tests)
npm run dev         # tsx src/cli.ts
chmod +x dist/cli.js && ./dist/cli.js help    # smoke
TOOLCLI_HOME=/tmp/x ./dist/cli.js code "result=2+2"  # ephemeral home
```

## Pending

- **`npm publish`** — requires interactive `npm login`; user must run themselves:
  ```bash
  cd /Users/octavio/Documents/codes/artyx-apps/toolcli-ts
  npm login && npm publish --access public
  ```
- The README's `npm i -g toolcli` claim is true only after publish.

## Conventions

- **Output:** ASCII by default. Never print bulk data — it gets summarised in the wrapper, saved to `cwd`, listed as artifacts.
- **Exit codes:** `0` ok, `1` failure, `2` user error (bad flag/arg).
- **Errors:** structured via `renderError()` from `format.ts`; never raw stack traces to stderr unless from inside the sandbox.
- **No new abstractions for hypothetical futures.** This is a small CLI; keep `commands/*.ts` flat.
- **Don't bypass the fail-closed envelope.** If you add a runner mode, write an envelope or the parent will report FAIL.
- **Don't re-add `--quiet` to uv** — install errors must be visible.
- **Don't expand env vars at save time.** `loadMcps({expand:true})` only at runtime-feed sites.

## Sister project

`/Users/octavio/Documents/codes/artyx-apps/toolcli-landing/` — see its `CLAUDE.md` for the design system, deploy commands, and asset generation prompts.
