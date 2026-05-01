import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let HOME: string;

beforeEach(() => {
  HOME = mkdtempSync(join(tmpdir(), "call-test-"));
  process.env.CALL_HOME = HOME;
  // re-import after setting env
  delete (globalThis as Record<string, unknown>).__call_imported__;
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

test("legacy ~/.toolcli/.mcp.json is migrated to ~/.call/.mcp.json", async () => {
  // build a fake legacy home with one MCP, then point CALL_HOME at a
  // non-existent target. paths.ts should migrate on first home() call.
  const fakeHomeRoot = mkdtempSync(join(tmpdir(), "call-migrate-test-"));
  const legacyHome = join(fakeHomeRoot, ".toolcli");
  const targetHome = join(fakeHomeRoot, ".call");
  mkdirSync(legacyHome, { recursive: true, mode: 0o700 });
  const legacyMcp = join(legacyHome, ".mcp.json");
  writeFileSync(
    legacyMcp,
    JSON.stringify({
      mcpServers: {
        legacy: { type: "http", url: "https://example.com" },
      },
    }),
  );
  chmodSync(legacyMcp, 0o600);

  // override HOME so the migration helper looks at our fake legacy path
  const realHome = process.env.HOME;
  process.env.HOME = fakeHomeRoot;
  process.env.CALL_HOME = targetHome;

  // fresh module instance so its module-scoped `migrationAttempted` resets
  const cacheBust = `../src/registry.js?t=${Date.now()}`;
  const { loadMcps } = await import(cacheBust);
  const mcps = loadMcps();
  assert.ok("legacy" in mcps, "legacy MCP should be migrated");
  assert.equal((mcps.legacy as { url: string }).url, "https://example.com");
  assert.ok(existsSync(join(targetHome, ".mcp.json")));

  // restore env
  if (realHome !== undefined) process.env.HOME = realHome;
  rmSync(fakeHomeRoot, { recursive: true, force: true });
});
