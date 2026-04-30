/**
 * ASCII rendering — token-efficient output for agents.
 *
 * Hard rule: NEVER print JSON. Every value is rendered as ASCII with a
 * `type:` annotation so the agent knows the underlying shape:
 *
 *   type: object
 *   name:  pepe
 *   age:   30
 *
 *   type: array (3 items)
 *   [0]:   foo
 *   [1]:   bar
 *   [2]:   baz
 *
 *   type: string
 *   value: hello world
 *
 *   type: number
 *   value: 42
 */

const RULE = "─".repeat(60);

export function section(title: string, body: string): string {
  return `${title}\n${RULE}\n${body}`;
}

export function rule(): string {
  return RULE;
}

export function table(
  headers: string[],
  rows: string[][],
): string {
  if (rows.length === 0) {
    return headers.join("  ");
  }
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? "").length)),
  );
  const fmt = (cells: string[]): string =>
    cells.map((c, i) => String(c ?? "").padEnd(widths[i])).join("  ");
  return [fmt(headers), ...rows.map(fmt)].join("\n");
}

function valueType(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return `array (${v.length} items)`;
  return typeof v;
}

function formatScalar(v: unknown): string {
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  if (typeof v === "string") return v;
  return String(v);
}

function isComplex(v: unknown): boolean {
  return (v && typeof v === "object") as boolean;
}

/**
 * Render any JS value as ASCII. Recursive with indentation.
 *
 * The top-level shape is annotated with a parenthesised marker
 * `(object)` / `(array, N items)` / `(string)` etc. so the agent knows
 * the original data type WITHOUT colliding with possible `type` keys
 * inside the data (e.g. JSON Schemas have their own `type` field).
 *
 *   indent: leading whitespace
 *   annotated: if true, prepends a single `(<shape>)` header line
 */
export function renderValue(
  v: unknown,
  indent = "",
  annotated = true,
): string {
  if (v === null || v === undefined) {
    return `${indent}(${valueType(v)})`;
  }

  if (typeof v !== "object") {
    const lines: string[] = [];
    if (annotated) lines.push(`${indent}(${typeof v})`);
    lines.push(`${indent}${formatScalar(v)}`);
    return lines.join("\n");
  }

  if (Array.isArray(v)) {
    const lines: string[] = [];
    if (annotated) lines.push(`${indent}(array, ${v.length} items)`);
    if (v.length === 0) {
      lines.push(`${indent}(empty)`);
      return lines.join("\n");
    }
    const idxWidth = `[${v.length - 1}]`.length + 1;
    for (let i = 0; i < v.length; i++) {
      const key = `[${i}]`.padEnd(idxWidth);
      const child = v[i];
      if (isComplex(child)) {
        lines.push(`${indent}${key}`);
        lines.push(renderValue(child, indent + "  ", false));
      } else {
        lines.push(`${indent}${key} ${formatScalar(child)}`);
      }
    }
    return lines.join("\n");
  }

  // plain object
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(obj);
  const lines: string[] = [];
  if (annotated) lines.push(`${indent}(object)`);
  if (keys.length === 0) {
    lines.push(`${indent}(empty)`);
    return lines.join("\n");
  }
  const keyWidth = Math.max(...keys.map((k) => k.length)) + 1;
  for (const k of keys) {
    const child = obj[k];
    const labeled = `${k}:`.padEnd(keyWidth);
    if (isComplex(child)) {
      lines.push(`${indent}${labeled}`);
      lines.push(renderValue(child, indent + "  ", false));
    } else {
      lines.push(`${indent}${labeled} ${formatScalar(child)}`);
    }
  }
  return lines.join("\n");
}

export function renderResult(result: unknown): string {
  if (result === null || result === undefined) {
    return section("RESULT", "none");
  }
  return section("RESULT", renderValue(result, "", true));
}

export function renderArtifacts(artifacts: string[]): string {
  if (artifacts.length === 0) return section("ARTIFACTS", "none");
  return section(
    "ARTIFACTS",
    artifacts.map((a) => `created  ${a}`).join("\n"),
  );
}

export function renderError(msg: string): string {
  return section("ERROR", msg);
}

export function renderStdout(stdout: string): string {
  const trimmed = stdout.replace(/\s+$/, "");
  if (!trimmed) return "";
  return section("STDOUT", trimmed);
}

export function renderStderr(stderr: string): string {
  const trimmed = stderr.replace(/\s+$/, "");
  if (!trimmed) return "";
  return section("STDERR", trimmed);
}
