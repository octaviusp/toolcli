/**
 * `toolcli script add/remove/execute/show`.
 *
 * Scripts are inline Python wrappers stored at ~/.toolcli/scripts/<name>.py
 * and indexed in scripts.json. Re-callable by name.
 */
import { readFileSync } from "node:fs";

import {
  renderArtifacts,
  renderError,
  renderResult,
  renderStderr,
  renderStdout,
  section,
  table,
} from "../format.js";
import {
  addScriptInline,
  getScript,
  loadMcps,
  loadScripts,
  removeScript,
} from "../registry.js";
import { DEFAULT_TIMEOUT_S, runWrap } from "../sandbox.js";

export interface AddScriptOpts {
  file?: string;
  stdin?: boolean;
  deps?: string;
}

export interface ExecOpts {
  payload?: string;
  cwd?: string;
  timeout?: string;
  json?: boolean;
}

function readStdin(): string {
  return readFileSync(0, "utf8");
}

function parsePayload(s?: string): Record<string, unknown> {
  if (!s) return {};
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    process.stderr.write(renderError("--payload must be a JSON object") + "\n");
    process.exit(2);
  } catch (e) {
    process.stderr.write(
      renderError(`--payload is not valid JSON: ${(e as Error).message}`) + "\n",
    );
    process.exit(2);
  }
}

function parseTimeout(s: string | undefined, fallback: number): number {
  if (s === undefined) return fallback;
  const t = Number(s);
  if (!Number.isFinite(t) || t <= 0) {
    process.stderr.write(
      renderError(
        `--timeout must be a positive number of seconds (got ${JSON.stringify(s)})`,
      ) + "\n",
    );
    process.exit(2);
  }
  return t;
}

export function scriptAdd(
  name: string,
  codeArg: string | undefined,
  desc: string | undefined,
  opts: AddScriptOpts,
): void {
  let code: string;
  if (opts.stdin) code = readStdin();
  else if (opts.file) code = readFileSync(opts.file, "utf8");
  else if (codeArg !== undefined) code = codeArg;
  else {
    process.stderr.write(
      renderError(
        "missing code — pass it inline, or use -f <file>, or --stdin",
      ) + "\n",
    );
    process.exit(2);
  }

  const description = (desc ?? "").trim();
  const deps = (opts.deps ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const { action, path } = addScriptInline(name, code, description, deps);
  process.stdout.write(`${action} script: ${name} -> ${path}\n`);
}

export function scriptRemove(name: string): void {
  if (removeScript(name)) {
    process.stdout.write(`removed script: ${name}\n`);
  } else {
    process.stderr.write(renderError(`no such script: ${name}`) + "\n");
    process.exit(1);
  }
}

export function scriptList(): void {
  const scripts = loadScripts();
  const rows = Object.values(scripts).map((s) => [
    s.name,
    s.desc || "—",
    s.deps.length ? s.deps.join(",") : "—",
  ]);
  if (!rows.length) {
    process.stdout.write(section("SCRIPTS", "none") + "\n");
  } else {
    process.stdout.write(
      section(
        "SCRIPTS",
        table(["NAME", "DESCRIPTION", "DEPS"], rows),
      ) + "\n",
    );
  }
}

export function scriptShow(name: string): void {
  const entry = getScript(name);
  if (!entry) {
    process.stderr.write(renderError(`no such script: ${name}`) + "\n");
    process.exit(1);
  }
  process.stdout.write(section("SCRIPT", entry.name) + "\n\n");
  process.stdout.write(section("DESCRIPTION", entry.desc || "—") + "\n\n");
  process.stdout.write(
    section("DEPS", entry.deps.length ? entry.deps.join(", ") : "—") + "\n\n",
  );
  process.stdout.write(section("PATH", entry.path) + "\n\n");
  let source = "";
  try { source = readFileSync(entry.path, "utf8"); } catch { source = "<missing>"; }
  process.stdout.write(section("SOURCE", source) + "\n");
}

export function scriptExecute(name: string, opts: ExecOpts): void {
  const entry = getScript(name);
  if (!entry) {
    process.stderr.write(renderError(`no such script: ${name}`) + "\n");
    process.exit(1);
  }
  let code: string;
  try { code = readFileSync(entry.path, "utf8"); }
  catch (e) {
    process.stderr.write(renderError(`cannot read script: ${(e as Error).message}`) + "\n");
    process.exit(1);
  }
  const mcps = loadMcps({ expand: true });
  const out = runWrap(code, mcps, {
    payload: parsePayload(opts.payload),
    cwd: opts.cwd,
    deps: entry.deps,
    timeoutS: parseTimeout(opts.timeout, DEFAULT_TIMEOUT_S),
  });

  if (opts.json) {
    process.stdout.write(JSON.stringify(out) + "\n");
    process.exit(out.ok ? 0 : 1);
  }

  process.stdout.write(out.ok ? "OK\n\n" : "FAIL\n\n");
  const stdoutBlock = renderStdout(out.stdout);
  if (stdoutBlock) process.stdout.write(stdoutBlock + "\n\n");
  process.stdout.write(renderResult(out.result) + "\n\n");
  if (out.artifacts.length) {
    process.stdout.write(renderArtifacts(out.artifacts) + "\n\n");
  }
  if (!out.ok || out.stderr) {
    const stderrBlock = renderStderr(out.stderr);
    if (stderrBlock) process.stdout.write(stderrBlock + "\n");
  }
  process.exit(out.ok ? 0 : 1);
}
