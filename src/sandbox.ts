/**
 * Spawn the bundled Python runner under `uv run`.
 *
 * The runner is a self-contained PEP 723 script. We pass it the wrapper
 * code, the payload, the merged MCP config, and a path to write the
 * JSON result to. Bulk data (embeddings, file bytes, etc.) stays in the
 * child process; only stdout/stderr/result come back.
 */
import { spawnSync, SpawnSyncOptions } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  readdirSync,
  Dirent,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expandTilde, runnerPath } from "./paths.js";
import type { McpEntry } from "./registry.js";

export interface RunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  result: unknown;
  artifacts: string[];
  elapsedMs: number;
  exitCode: number;
  timedOut: boolean;
}

export interface ListToolsResult {
  servers: Record<string, ToolDescriptor[] | { error: string }>;
}

export interface ToolDescriptor {
  name: string;
  description: string;
  input_schema: unknown;
}

export const DEFAULT_TIMEOUT_S = 120;
const MAX_STR = 50_000;
const MAX_RESULT = 100_000;

function checkUv(): void {
  const probe = spawnSync("uv", ["--version"], { stdio: "ignore" });
  if (probe.error || probe.status !== 0) {
    process.stderr.write(
      "ERROR\n" +
        "─".repeat(60) +
        "\ntoolcli requires `uv` to run Python sandboxes.\n" +
        "install: curl -LsSf https://astral.sh/uv/install.sh | sh\n" +
        "homepage: https://docs.astral.sh/uv/\n",
    );
    process.exit(127);
  }
}

function snapshot(root: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!existsSync(root)) return out;
  const stack: string[] = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true }) as Dirent[];
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = join(dir, String(e.name));
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) {
        try {
          out.set(p, statSync(p).mtimeMs);
        } catch { /* skip */ }
      }
    }
  }
  return out;
}

function diff(before: Map<string, number>, after: Map<string, number>): string[] {
  const keys = new Set<string>([...before.keys(), ...after.keys()]);
  const out: string[] = [];
  for (const k of keys) {
    if (before.get(k) !== after.get(k)) out.push(k);
  }
  out.sort();
  return out;
}

function buildRunnerCmd(deps: string[]): string[] {
  // No --quiet: when --with <pkg> fails (typo, network, build error) the
  // user MUST see the install error, otherwise debugging is impossible.
  // Stderr from successful `uv run` is empty so this costs nothing.
  const args = ["run"];
  for (const d of deps) args.push("--with", d);
  args.push(runnerPath());
  return args;
}

function entriesToRunner(
  mcps: Record<string, McpEntry>,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [name, e] of Object.entries(mcps)) {
    if (e.type === "http") {
      out[name] = { type: "http", url: e.url, headers: e.headers };
    } else {
      out[name] = {
        type: "stdio",
        command: e.command,
        args: e.args,
        env: e.env,
      };
    }
  }
  return out;
}

function cap(s: string, limit: number, label: string): string {
  if (s.length <= limit) return s;
  return s.slice(0, limit) + `\n[...${label} truncated, was ${s.length} chars]`;
}

function capResult(v: unknown): unknown {
  if (v === undefined) return null;
  let encoded: string | undefined;
  try {
    encoded = JSON.stringify(v);
  } catch {
    return String(v).slice(0, MAX_RESULT);
  }
  if (encoded === undefined) return null;
  if (encoded.length <= MAX_RESULT) return v;
  return {
    _truncated: true,
    _size_chars: encoded.length,
    _preview: encoded.slice(0, MAX_RESULT),
  };
}

interface RunWrapOpts {
  payload?: Record<string, unknown>;
  cwd?: string;
  deps?: string[];
  timeoutS?: number;
}

/**
 * If the caller did NOT pass --cwd, run in a fresh tempdir to avoid
 * scanning the user's actual working directory for "artifacts" (which
 * picks up unrelated files like Claude session logs, project node_modules,
 * etc.). Caller can opt into snapshotting their dir by passing --cwd.
 */
export function runWrap(
  code: string,
  mcps: Record<string, McpEntry>,
  opts: RunWrapOpts = {},
): RunResult {
  checkUv();
  const explicitCwd = opts.cwd !== undefined && opts.cwd !== "";
  const cwdPath = explicitCwd
    ? resolve(expandTilde(opts.cwd!))
    : mkdtempSync(join(tmpdir(), "toolcli-cwd-"));
  if (explicitCwd && !existsSync(cwdPath)) {
    process.stderr.write(
      "ERROR\n" + "─".repeat(60) +
      `\n--cwd not found: ${cwdPath}\n`,
    );
    process.exit(2);
  }
  const work = mkdtempSync(join(tmpdir(), "toolcli-"));
  const codeFile = join(work, "script.py");
  const payloadFile = join(work, "payload.json");
  const mcpsFile = join(work, "mcps.json");
  const outFile = join(work, "out.json");

  writeFileSync(codeFile, code);
  writeFileSync(payloadFile, JSON.stringify(opts.payload ?? {}));
  writeFileSync(mcpsFile, JSON.stringify(entriesToRunner(mcps)));

  const before = snapshot(cwdPath);
  const t0 = Date.now();

  const args = [
    ...buildRunnerCmd(opts.deps ?? []),
    "--mode", "run",
    "--code", codeFile,
    "--payload", payloadFile,
    "--mcps", mcpsFile,
    "--out", outFile,
    "--cwd", cwdPath,
  ];

  const spawnOpts: SpawnSyncOptions = {
    encoding: "utf8",
    timeout: (opts.timeoutS ?? DEFAULT_TIMEOUT_S) * 1000,
    maxBuffer: 10 * 1024 * 1024,
  };
  const proc = spawnSync("uv", args, spawnOpts);

  const elapsedMs = Date.now() - t0;
  const after = snapshot(cwdPath);
  const artifacts = diff(before, after);

  let payload: Partial<RunResult> = {};
  let envelopeWritten = false;
  if (existsSync(outFile)) {
    try {
      payload = JSON.parse(readFileSync(outFile, "utf8"));
      envelopeWritten = true;
    } catch { /* ignore — treated as missing envelope */ }
  }

  try { rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }

  // uv forwards SIGTERM to its child and exits with 143; spawnSync also
  // sets proc.error.code === "ETIMEDOUT" on timeout. Check both shapes.
  const timedOut =
    (proc as { error?: { code?: string } }).error?.code === "ETIMEDOUT" ||
    proc.signal === "SIGTERM" ||
    proc.signal === "SIGKILL";
  const exitCode = proc.status ?? -1;

  const procStdout = typeof proc.stdout === "string" ? proc.stdout : "";
  const procStderr = typeof proc.stderr === "string" ? proc.stderr : "";

  // wrapper_ok is written by the runner only when it exits cleanly. If
  // the envelope is missing (uv crashed, OOM, killed, dep install failed,
  // wrapper segfaulted before catching), assume FAILURE — never fail
  // open. The runner explicitly writes wrapper_ok:true on success.
  const wrapperOk = envelopeWritten
    ? (payload as { wrapper_ok?: boolean }).wrapper_ok === true
    : false;
  const wrapperError = (payload as { wrapper_error?: string })
    .wrapper_error;

  let stderr = cap(
    typeof payload.stderr === "string" ? payload.stderr : procStderr,
    MAX_STR,
    "stderr",
  );
  if (timedOut && !stderr.includes("TIMEOUT")) {
    stderr =
      `TIMEOUT after ${opts.timeoutS ?? DEFAULT_TIMEOUT_S}s\n` + stderr;
  }
  if (!wrapperOk && wrapperError && !stderr.includes(wrapperError)) {
    stderr = `${wrapperError}\n${stderr}`;
  }

  return {
    ok: exitCode === 0 && !timedOut && wrapperOk,
    stdout: cap(
      typeof payload.stdout === "string" ? payload.stdout : procStdout,
      MAX_STR,
      "stdout",
    ),
    stderr,
    result: capResult(payload.result),
    artifacts,
    elapsedMs,
    exitCode,
    timedOut,
  };
}

export function listMcpTools(
  mcps: Record<string, McpEntry>,
  timeoutS = 60,
): ListToolsResult {
  checkUv();
  const work = mkdtempSync(join(tmpdir(), "toolcli-list-"));
  const mcpsFile = join(work, "mcps.json");
  const outFile = join(work, "out.json");
  writeFileSync(mcpsFile, JSON.stringify(entriesToRunner(mcps)));

  const args = [
    ...buildRunnerCmd([]),
    "--mode", "list",
    "--mcps", mcpsFile,
    "--out", outFile,
    "--cwd", process.cwd(),
  ];

  spawnSync("uv", args, {
    encoding: "utf8",
    timeout: timeoutS * 1000,
    maxBuffer: 10 * 1024 * 1024,
  });

  let result: ListToolsResult = { servers: {} };
  if (existsSync(outFile)) {
    try {
      result = JSON.parse(readFileSync(outFile, "utf8")) as ListToolsResult;
    } catch { /* ignore */ }
  }

  try { rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
  return result;
}
