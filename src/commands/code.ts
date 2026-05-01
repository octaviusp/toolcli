/**
 * `call "<py>"` — one-shot APTC execution (default action).
 */
import { readFileSync } from "node:fs";

import {
  renderArtifacts,
  renderResult,
  renderStderr,
  renderStdout,
} from "../format.js";
import { loadMcps } from "../registry.js";
import { DEFAULT_TIMEOUT_S, runWrap } from "../sandbox.js";

export interface CodeOpts {
  payload?: string;
  with?: string[];
  cwd?: string;
  timeout?: string;
  file?: string;
  json?: boolean;
}

function parsePayload(s?: string): Record<string, unknown> {
  if (!s) return {};
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    process.stderr.write("ERROR\n" + "─".repeat(60) + "\n--payload must be a JSON object\n");
    process.exit(2);
  } catch (e) {
    process.stderr.write(
      "ERROR\n" + "─".repeat(60) + `\n--payload is not valid JSON: ${(e as Error).message}\n`,
    );
    process.exit(2);
  }
}

function parseTimeout(s: string | undefined, fallback: number): number {
  if (s === undefined) return fallback;
  const t = Number(s);
  if (!Number.isFinite(t) || t <= 0) {
    process.stderr.write(
      "ERROR\n" + "─".repeat(60) +
      `\n--timeout must be a positive number of seconds (got ${JSON.stringify(s)})\n`,
    );
    process.exit(2);
  }
  return t;
}

export function runCode(codeArg: string | undefined, opts: CodeOpts): void {
  // Refuse the only truly ambiguous case: arg AND --file. Both stdin
  // and arg/file together is fine — we just prefer the explicit form.
  const hasArg = codeArg !== undefined && codeArg !== "";
  if (hasArg && opts.file) {
    process.stderr.write(
      "ERROR\n" + "─".repeat(60) +
      "\npick one source for python code: arg + --file both provided.\n",
    );
    process.exit(2);
  }

  let code = codeArg ?? "";
  if (opts.file) {
    code = readFileSync(opts.file, "utf8");
  } else if (!hasArg && !process.stdin.isTTY) {
    // No arg, no --file, and stdin appears piped → read heredoc.
    code = readFileSync(0, "utf8");
  }
  if (!code.trim()) {
    process.stderr.write(
      "ERROR\n" + "─".repeat(60) +
      "\npass python source as arg, use --file <path>, or pipe via stdin (heredoc).\n",
    );
    process.exit(2);
  }

  const mcps = loadMcps({ expand: true });
  const out = runWrap(code, mcps, {
    payload: parsePayload(opts.payload),
    cwd: opts.cwd,
    deps: opts.with ?? [],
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
  if (out.artifacts.length) process.stdout.write(renderArtifacts(out.artifacts) + "\n\n");
  if (!out.ok || out.stderr) {
    const stderrBlock = renderStderr(out.stderr);
    if (stderrBlock) process.stdout.write(stderrBlock + "\n");
  }
  process.exit(out.ok ? 0 : 1);
}
