# CLAUDE.md — call (formerly toolcli)

Project guidance for future Claude Code sessions. Read this before touching the repo.

## What this is

**Programmatic Tool Calling runtime for agents.** A CLI (TypeScript / Node) named `call` that spawns a Python sandbox via `uv run` and exposes every configured MCP server as a `tools["server"].method(...)` namespace. Agents write small Python wrappers that filter / batch / shape MCP tool output inside the sandbox; only a compact ASCII summary reaches the agent's context.

**Pipeline:** `[PRE] → [IN] → [POST]`. Bulk data (embeddings, file bytes, large API responses) stays on disk; agents see counts/paths/summaries.

**Surface:** four commands — `<bare> "<py>"`, `add`, `rm`, `ls`. That's it.

**Distribution:**
- npm package: `@octaviusp/call` (publishes the `call` binary)
- Universal agent skill: `npx skills add octaviusp/call`
- GitHub: `octaviusp/toolcli` (repo dir hasn't been renamed yet)
- Landing: https://toolcli.vercel.app
- Sister project: `../toolcli-landing/` (the marketing site)

> Renamed from `toolcli` → `call` in v0.2.0. Legacy `~/.toolcli/.mcp.json` is migrated automatically on first run.

## Architecture

```
agent (LLM)
  ↓ bash invocation
src/cli.ts (commander; bare-form default action + 3 subcommands)
  ↓ command dispatch
src/commands/{code, mcp, list, help}.ts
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
| `src/cli.ts` | commander wiring; pre-parse intercept for `help`; 4-command surface |
| `src/sandbox.ts` | spawns `uv run runner/main.py`; cap output, snapshot cwd, fail-closed envelope |
| `src/registry.ts` | load/save `~/.call/.mcp.json`; atomic writes (0600); env expansion; prototype-pollution guards |
| `src/paths.ts` | `~/.call/` directory resolution (mode 0700); legacy `~/.toolcli/` migration; `expandTilde`; `runnerPath()` |
| `src/format.ts` | ASCII rendering (`section`, `table`, `renderValue`); type-annotated output |
| `src/commands/code.ts` | the bare default action — inline / file / stdin python execution |
| `src/commands/mcp.ts` | `add` and `rm` — crossed-flag rejection (HTTP+--env or stdio+--header) |
| `src/commands/list.ts` | `ls` — combined MCP + tools table (always live) |
| `src/commands/help.ts` | the agent guide printed by `call help` |
| `runner/main.py` | self-contained PEP 723 Python sandbox runner |
| `skills/call/SKILL.md` | universal agent skill |
| `test/*.test.ts` | unit + e2e tests via tsx --test |

## Surface (final, v0.2)

```
call "<py>"                run a wrapper inline (default action)
call -f wrapper.py         run from a file
call <<'PY' ... PY         heredoc
call add <name> <target>   register an MCP (http URL or stdio cmd)
call rm <name>             unregister an MCP
call ls                    list MCPs + their live tools
call help                  agent guide
```

Default-action flags: `--payload <json>`, `--with <pkg>`, `--cwd <dir>`, `--timeout <s>`, `--json`, `-f <file>`.

**What was removed in v0.2** (don't re-add without good reason):
- `script add/remove/list/show/execute` — pin reusable wrappers via `-f file.py` instead of an indexed cache.
- `mcp inspect <srv>.<tool>` — `call ls` shows tools; probing output shape inline replaces input-schema lookups for most cases.
- `mcp import <path>` — write `~/.call/.mcp.json` directly or copy from existing.
- Sub-tables on `list` (`list mcp`, `list scripts`, `list tools`) — collapsed into one `ls` view.

## Production hardening (already shipped — don't re-do)

After a 5-agent Opus 4.7 code review, the following are in place. **Don't introduce regressions.**

**Security:**
- `~/.call/` created with mode 0700; `.mcp.json` written 0600 (secrets in headers/env)
- Atomic writes via tmp + rename — Ctrl-C mid-write doesn't corrupt the registry
- Prototype-pollution guards: `Object.create(null)` maps + skip `__proto__/constructor/prototype` keys on every JSON ingestion path

**Correctness:**
- `loadMcps()` defaults to `expand: false` so saving back doesn't persist resolved secrets
- Runtime callers (default action, `ls`) explicitly pass `expand: true`
- Sandbox.ts **fails closed** when runner envelope is missing (uv crash, OOM, dep install fail) — never reports `ok: true` with `null` result
- runner/main.py wraps `_run_mode` in try/finally so an envelope is always written, even on setup-phase failures
- `_to_jsonable` handles cycles (seen set), bytes/bytearray/memoryview (utf-8 decode), Inf/NaN (repr fallback)
- `chdir` happens BEFORE MCP connect so relative `command` paths resolve correctly
- `--timeout` rejects non-finite values
- Legacy migration is idempotent (no one-shot flag) — works correctly across multiple test runs that swap `$HOME`

**UX:**
- `call add` rejects crossed flags (HTTP + `--env`, stdio + `--header`)
- Default action: arg + `--file` conflict detected; stdin used only when no other source provided
- `uv run` no longer `--quiet` — `--with` install errors are visible
- `call --help` is now ~20 lines (vs ~140 in v0.1); deep agent guide moved to `call help` and `skills/call/SKILL.md`

## Build & test

```bash
npm run build       # tsc → dist/
npm test            # tsx --test test/*.test.ts (20 tests)
npm run dev         # tsx src/cli.ts
chmod +x dist/cli.js && ./dist/cli.js help              # smoke
CALL_HOME=/tmp/x ./dist/cli.js "result=2+2"             # ephemeral home
npm link                                                # install `call` on PATH for dev
```

## Pending

- **`npm publish`** — requires interactive `npm login`; user must run themselves:
  ```bash
  cd /Users/octavio/Documents/codes/artyx-apps/toolcli-ts
  npm login && npm publish --access public
  ```
- The README's `npm i -g @octaviusp/call` claim is true only after publish.
- Landing site (`../toolcli-landing/`) still says `toolcli` — separate PR to update copy + republish under the same domain (or migrate to `call.vercel.app` if free).
- GitHub repo dir is still `toolcli-ts` and the repo is `octaviusp/toolcli`. Renaming both is optional and orthogonal — GitHub redirects work for the repo.

## Conventions

- **Output:** ASCII by default. Never print bulk data — it gets summarised in the wrapper, saved to `cwd`, listed as artifacts.
- **Exit codes:** `0` ok, `1` failure, `2` user error (bad flag/arg).
- **Errors:** structured via `renderError()` from `format.ts`; never raw stack traces to stderr unless from inside the sandbox.
- **No new abstractions for hypothetical futures.** This is a small CLI; keep `commands/*.ts` flat.
- **Don't bypass the fail-closed envelope.** If you add a runner mode, write an envelope or the parent will report FAIL.
- **Don't re-add `--quiet` to uv** — install errors must be visible.
- **Don't expand env vars at save time.** `loadMcps({expand:true})` only at runtime-feed sites.
- **Don't re-introduce the script cache.** v0.2 deliberately removed it. If a wrapper is reusable, save it as a `.py` file and call it with `-f`.

## Sister project

`/Users/octavio/Documents/codes/artyx-apps/toolcli-landing/` — see its `CLAUDE.md` for the design system, deploy commands, and asset generation prompts. Rename of the landing copy from `toolcli` → `call` is pending.
