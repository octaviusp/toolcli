import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderArtifacts,
  renderResult,
  renderValue,
  table,
} from "../src/format.js";

test("renderValue annotates top-level shape only", () => {
  const out = renderValue({ name: "pepe", age: 30 });
  assert.equal(
    out,
    "(object)\nname: pepe\nage:  30",
  );
});

test("renderValue handles arrays with index labels", () => {
  const out = renderValue([1, 2, 3]);
  assert.match(out, /\(array, 3 items\)/);
  assert.match(out, /\[0\]\s+1/);
  assert.match(out, /\[2\]\s+3/);
});

test("renderValue does not collide with `type` keys in data", () => {
  const out = renderValue({ type: "string", title: "Inputs" });
  // top-level marker is parenthesised, not `type:`
  const lines = out.split("\n");
  assert.equal(lines[0], "(object)");
  assert.match(out, /type:\s+string/);
  assert.match(out, /title:\s+Inputs/);
});

test("renderResult wraps in RESULT section", () => {
  const out = renderResult({ count: 3 });
  assert.match(out, /^RESULT\n/);
  assert.match(out, /count: 3/);
});

test("renderResult on null/undefined says none", () => {
  assert.match(renderResult(null), /none/);
  assert.match(renderResult(undefined), /none/);
});

test("renderArtifacts empty", () => {
  assert.match(renderArtifacts([]), /none/);
});

test("renderArtifacts lists with created prefix", () => {
  const out = renderArtifacts(["/abs/foo.png"]);
  assert.match(out, /created\s+\/abs\/foo\.png/);
});

test("table aligns columns", () => {
  const out = table(
    ["NAME", "TYPE"],
    [["short", "x"], ["longer-name", "yyy"]],
  );
  const lines = out.split("\n");
  assert.equal(lines.length, 3);
  // every row starts at column 0
  for (const l of lines) assert.match(l, /^\S/);
});
