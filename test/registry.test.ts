import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let HOME: string;

beforeEach(() => {
  HOME = mkdtempSync(join(tmpdir(), "toolcli-test-"));
  process.env.TOOLCLI_HOME = HOME;
  // re-import after setting env
  delete (globalThis as Record<string, unknown>).__toolcli_imported__;
});

test("addMcp + loadMcps round-trip stdio", async () => {
  const { addMcp, loadMcps, removeMcp } = await import("../src/registry.js");
  assert.equal(
    addMcp("gpt", {
      type: "stdio",
      command: "uv",
      args: ["run", "/abs/server.py"],
      env: {},
    }),
    "added",
  );
  const mcps = loadMcps();
  assert.equal(mcps.gpt.type, "stdio");
  assert.deepEqual((mcps.gpt as { args: string[] }).args, ["run", "/abs/server.py"]);
  assert.equal(removeMcp("gpt"), true);
  assert.equal(removeMcp("gpt"), false);
});

test("addMcp HTTP with headers preserves headers", async () => {
  const { addMcp, loadMcps } = await import("../src/registry.js");
  addMcp("gh", {
    type: "http",
    url: "https://api.github.com/mcp",
    headers: { Authorization: "Bearer xxx" },
  });
  const mcps = loadMcps();
  const e = mcps.gh as { type: string; url: string; headers: Record<string, string> };
  assert.equal(e.type, "http");
  assert.equal(e.headers.Authorization, "Bearer xxx");
});

test("env expansion expands ${VAR} in headers", async () => {
  process.env.MY_TOKEN = "secret";
  const { addMcp, loadMcps } = await import("../src/registry.js");
  addMcp("api", {
    type: "http",
    url: "https://api.example.com",
    headers: { Authorization: "Bearer ${MY_TOKEN}" },
  });
  const expanded = loadMcps({ expand: true });
  assert.equal(
    (expanded.api as { headers: Record<string, string> }).headers.Authorization,
    "Bearer secret",
  );
  const raw = loadMcps({ expand: false });
  assert.equal(
    (raw.api as { headers: Record<string, string> }).headers.Authorization,
    "Bearer ${MY_TOKEN}",
  );
});

test("addScriptInline writes file and indexes it", async () => {
  const { addScriptInline, loadScripts, removeScript } = await import(
    "../src/registry.js"
  );
  const { action, path } = addScriptInline(
    "ans",
    "result = 42\n",
    "The answer to life",
    ["numpy"],
  );
  assert.equal(action, "added");
  assert.equal(readFileSync(path, "utf8"), "result = 42\n");
  const scripts = loadScripts();
  assert.equal(scripts.ans.desc, "The answer to life");
  assert.deepEqual(scripts.ans.deps, ["numpy"]);
  assert.equal(removeScript("ans"), true);
});
