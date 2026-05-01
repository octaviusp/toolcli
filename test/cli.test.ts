/**
 * End-to-end CLI tests — invoke the dev binary via tsx + spawnSync.
 *
 * These tests exercise the bare-form dispatcher and the 4 commands
 * (default exec, add, rm, ls). They run the runner under uv, so they
 * require `uv` to be on PATH. Skip if uv is missing.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const UV_OK = spawnSync("uv", ["--version"], { stdio: "ignore" }).status === 0;

const CLI = join(process.cwd(), "src", "cli.ts");

function callBin(args: string[], opts: { input?: string; env?: Record<string, string> } = {}) {
  return spawnSync("npx", ["tsx", CLI, ...args], {
    encoding: "utf8",
    input: opts.input,
    env: { ...process.env, ...(opts.env ?? {}) },
    timeout: 60_000,
  });
}

let HOME: string;

beforeEach(() => {
  HOME = mkdtempSync(join(tmpdir(), "call-cli-test-"));
});

test("call --version prints 0.2.x", () => {
  const r = callBin(["--version"], { env: { CALL_HOME: HOME } });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^\d+\.\d+\.\d+/);
});

test("call --help lists the 4-command surface", () => {
  const r = callBin(["--help"], { env: { CALL_HOME: HOME } });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /add/);
  assert.match(r.stdout, /\brm\b/);
  assert.match(r.stdout, /\bls\b/);
  // No script / inspect / import / code as documented commands
  assert.doesNotMatch(r.stdout, /^\s+(script|inspect|import|code)\s/m);
});

test("call ls on empty home prints `none`", () => {
  const r = callBin(["ls"], { env: { CALL_HOME: HOME } });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /none/);
});

test("call add http + ls + rm round-trip", () => {
  const env = { CALL_HOME: HOME };
  const add = callBin(
    ["add", "demo", "https://example.com/mcp", "-H", "Authorization: Bearer x"],
    { env },
  );
  assert.equal(add.status, 0);
  assert.match(add.stdout, /added mcp: demo/);

  // ls would try to spawn the (fake) MCP — skip if uv missing or cap at error
  if (UV_OK) {
    const ls = callBin(["ls"], { env });
    assert.equal(ls.status, 0);
    assert.match(ls.stdout, /demo/);
  }

  const rm = callBin(["rm", "demo"], { env });
  assert.equal(rm.status, 0);
  assert.match(rm.stdout, /removed mcp: demo/);

  const rm2 = callBin(["rm", "demo"], { env });
  assert.notEqual(rm2.status, 0);
});

test("bare-form dispatcher: `call \"result = 2+2\"` runs the wrapper", { skip: !UV_OK }, () => {
  const r = callBin(["result = 2 + 2"], { env: { CALL_HOME: HOME } });
  assert.equal(r.status, 0, `non-zero exit. stderr: ${r.stderr}`);
  assert.match(r.stdout, /OK/);
  assert.match(r.stdout, /\b4\b/);
});

test("bare-form via stdin (heredoc-ish)", { skip: !UV_OK }, () => {
  const r = callBin([], {
    input: "result = sum(range(11))\n",
    env: { CALL_HOME: HOME },
  });
  assert.equal(r.status, 0, `non-zero exit. stderr: ${r.stderr}`);
  assert.match(r.stdout, /OK/);
  assert.match(r.stdout, /\b55\b/);
});

test("--payload injects payload dict", { skip: !UV_OK }, () => {
  const r = callBin(
    ["--payload", '{"name":"world"}', "result = payload['name'].upper()"],
    { env: { CALL_HOME: HOME } },
  );
  assert.equal(r.status, 0, `non-zero exit. stderr: ${r.stderr}`);
  assert.match(r.stdout, /WORLD/);
});

test("crossed flags: --env on http MCP is rejected", () => {
  const r = callBin(
    ["add", "demo", "https://example.com", "-e", "K=V"],
    { env: { CALL_HOME: HOME } },
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /--env is for stdio MCPs/);
});
