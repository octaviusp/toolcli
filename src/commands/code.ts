/**
 * `toolcli code "<py>"` — one-shot APTC execution.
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

export function runCode(codeArg: string | undefined, opts: CodeOpts): void {
  let code = codeArg ?? "";
  if (opts.file) {
    code = readFileSync(opts.file, "utf8");
  }
  // If no source given and stdin is piped, read it. Enables heredoc:
  //   toolcli code <<'PY' ... PY
  if (!code.trim() && !process.stdin.isTTY) {
    code = readFileSync(0, "utf8");
  }
  if (!code.trim()) {
    process.stderr.write(
      "ERROR\n" + "─".repeat(60) +
      "\npass python source as arg, use --file <path>, or pipe via stdin (heredoc).\n",
    );
    process.exit(2);
  }

  const mcps = loadMcps();
  const out = runWrap(code, mcps, {
    payload: parsePayload(opts.payload),
    cwd: opts.cwd,
    deps: opts.with ?? [],
    timeoutS: opts.timeout ? Number(opts.timeout) : DEFAULT_TIMEOUT_S,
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
