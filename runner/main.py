# /// script
# requires-python = ">=3.11"
# dependencies = [
#     "mcp>=1.2.0",
# ]
# ///
"""Self-contained sandbox runner.

Spawned by sandbox.py via `uv run --with <deps> <this file> ...`.
Single-file (no relative imports) so uv can execute it directly with
PEP 723 inline metadata.

Connects every configured MCP (stdio + HTTP), builds the
`tools["server"].tool_name(...)` namespace, and execs the user wrapper
in a worker thread. Writes JSON to --out with stdout/stderr/result.
"""
from __future__ import annotations

import argparse
import ast
import asyncio
import io
import json
import os
import sys
import traceback
from contextlib import AsyncExitStack, redirect_stderr, redirect_stdout
from pathlib import Path
from typing import Any

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


# ----------------------------------------------------- namespace + exec


class _NS:
    """Attribute + bracket container for `tools` namespace."""

    def __init__(self, **kw: Any) -> None:
        self.__dict__.update(kw)

    def __getitem__(self, key: str) -> Any:
        try:
            return self.__dict__[key]
        except KeyError as e:
            available = list(self.__dict__.keys())
            raise KeyError(
                f"{key!r} not found. Available: {available}"
            ) from e

    def __iter__(self):
        return iter(self.__dict__)

    def __repr__(self) -> str:
        keys = ", ".join(self.__dict__.keys())
        return f"<NS {keys}>"


def _exec_script(code: str, ns: dict[str, Any]) -> Any:
    tree = ast.parse(code, mode="exec")
    last_holder = "__toolcli_last__"
    if tree.body and isinstance(tree.body[-1], ast.Expr):
        last = tree.body[-1]
        assign = ast.Assign(
            targets=[ast.Name(id=last_holder, ctx=ast.Store())],
            value=last.value,
        )
        tree.body[-1] = ast.copy_location(assign, last)
    tree = ast.fix_missing_locations(tree)
    exec(compile(tree, "<toolcli-script>", "exec"), ns)  # noqa: S102
    if "result" in ns:
        return ns["result"]
    return ns.get(last_holder)


def _to_jsonable(v: Any, _seen: set[int] | None = None) -> Any:
    if v is None or isinstance(v, (str, int, bool)):
        return v
    if isinstance(v, float):
        # JSON.parse on the TS side rejects Infinity/NaN — coerce to str.
        import math
        if math.isnan(v) or math.isinf(v):
            return repr(v)
        return v
    if isinstance(v, (bytes, bytearray, memoryview)):
        try:
            return bytes(v).decode("utf-8", "replace")
        except Exception:
            return repr(v)
    seen = _seen if _seen is not None else set()
    vid = id(v)
    if vid in seen:
        return "<cycle>"
    if isinstance(v, dict):
        seen.add(vid)
        try:
            return {
                str(k): _to_jsonable(x, seen) for k, x in v.items()
            }
        finally:
            seen.discard(vid)
    if isinstance(v, (list, tuple, set, frozenset)):
        seen.add(vid)
        try:
            return [_to_jsonable(x, seen) for x in v]
        finally:
            seen.discard(vid)
    if hasattr(v, "tolist"):
        try:
            return _to_jsonable(v.tolist(), seen)
        except Exception:
            pass
    try:
        json.dumps(v, allow_nan=False)
        return v
    except (TypeError, ValueError):
        try:
            return json.loads(
                json.dumps(v, default=str, allow_nan=False)
            )
        except Exception:
            return repr(v)


# ----------------------------------------------------- mcp adapters


def _parse_tool_result(result: Any) -> Any:
    if getattr(result, "isError", False):
        msgs = []
        for c in result.content:
            if hasattr(c, "text"):
                msgs.append(c.text)
        raise RuntimeError("; ".join(msgs) or "tool error")
    for c in result.content:
        if hasattr(c, "text"):
            try:
                return json.loads(c.text)
            except (json.JSONDecodeError, ValueError):
                return c.text
    return None


async def _connect_stdio(
    cfg: dict, stack: AsyncExitStack,
) -> tuple[ClientSession, list]:
    params = StdioServerParameters(
        command=cfg["command"],
        args=cfg.get("args", []),
        env={**os.environ, **(cfg.get("env") or {})},
    )
    read, write = await stack.enter_async_context(stdio_client(params))
    session = await stack.enter_async_context(
        ClientSession(read, write)
    )
    await session.initialize()
    listed = await session.list_tools()
    return session, listed.tools


async def _connect_http(
    cfg: dict, stack: AsyncExitStack,
) -> tuple[ClientSession, list]:
    url = cfg["url"]
    headers = cfg.get("headers") or {}
    transport = None
    last_err: Exception | None = None
    try:
        from mcp.client.streamable_http import streamablehttp_client
        transport = await stack.enter_async_context(
            streamablehttp_client(url, headers=headers)
        )
    except Exception as e:
        last_err = e
        try:
            from mcp.client.sse import sse_client
            transport = await stack.enter_async_context(
                sse_client(url, headers=headers)
            )
        except Exception as e2:
            raise RuntimeError(
                f"Could not connect to HTTP MCP {url}: "
                f"streamable_http={last_err}; sse={e2}"
            ) from e2
    if transport is None:
        raise RuntimeError(f"HTTP MCP {url} returned no transport")
    read, write, *_extra = transport
    session = await stack.enter_async_context(
        ClientSession(read, write)
    )
    await session.initialize()
    listed = await session.list_tools()
    return session, listed.tools


def _make_sync_caller(
    session: ClientSession,
    tool_name: str,
    loop: asyncio.AbstractEventLoop,
):
    def call(**kwargs: Any) -> Any:
        async def go() -> Any:
            return await session.call_tool(tool_name, kwargs)

        fut = asyncio.run_coroutine_threadsafe(go(), loop)
        return _parse_tool_result(fut.result())

    return call


# ----------------------------------------------------- modes


def _write_envelope(
    out_path: str,
    *,
    stdout: str = "",
    stderr: str = "",
    result: Any = None,
    wrapper_ok: bool = False,
    wrapper_error: str = "",
) -> None:
    """Best-effort envelope writer. Never raises — the parent CLI checks
    for the presence of this file to distinguish a clean exit from a
    runner crash. Always called via try/finally."""
    try:
        Path(out_path).write_text(json.dumps({
            "stdout": stdout,
            "stderr": stderr,
            "result": _to_jsonable(result),
            "wrapper_ok": wrapper_ok,
            "wrapper_error": wrapper_error,
        }, default=str, allow_nan=False))
    except Exception:
        # Last resort: a minimal envelope so the parent at least sees FAIL.
        try:
            Path(out_path).write_text(
                '{"stdout":"","stderr":"runner: failed to serialise '
                'result","result":null,"wrapper_ok":false,'
                '"wrapper_error":"serialise"}'
            )
        except Exception:
            pass


async def _run_mode(args: argparse.Namespace, mcps: dict) -> None:
    loop = asyncio.get_running_loop()
    stdout_buf, stderr_buf = io.StringIO(), io.StringIO()
    result: Any = None
    err_text = ""
    wrapper_ok = False
    wrapper_error = ""

    try:
        code = Path(args.code).read_text()
        payload = {}
        if args.payload:
            payload = json.loads(Path(args.payload).read_text())
        # chdir BEFORE connecting MCPs so relative `command` paths and
        # any setup-time file reads resolve against the user's --cwd.
        os.chdir(args.cwd)

        async with AsyncExitStack() as stack:
            tools_ns: dict[str, _NS] = {}
            for name, cfg in mcps.items():
                try:
                    if cfg.get("type") == "http":
                        session, listed = await _connect_http(cfg, stack)
                    else:
                        session, listed = await _connect_stdio(cfg, stack)
                except Exception as e:
                    tools_ns[name] = _NS(_error=str(e))
                    continue
                per: dict[str, Any] = {}
                for t in listed:
                    fn = _make_sync_caller(session, t.name, loop)
                    # type: ignore[attr-defined]
                    fn._schema = t.inputSchema
                    fn._description = t.description  # type: ignore
                    # Tool names with non-identifier chars (hyphens) are
                    # only reachable via bracket access — that's fine,
                    # _NS supports it. Document in help text.
                    per[t.name] = fn
                tools_ns[name] = _NS(**per)

            ns: dict[str, Any] = {
                "tools": _NS(**tools_ns),
                "payload": payload,
                "cwd": Path(args.cwd).resolve(),
                "Path": Path,
                "json": json,
                "asyncio": asyncio,
                "os": os,
                "__name__": "__sandbox__",
            }
            try:
                import numpy as np  # type: ignore
                ns["np"] = np
            except ImportError:
                pass

            def thread_body() -> None:
                nonlocal result, err_text, wrapper_ok, wrapper_error
                try:
                    with redirect_stdout(stdout_buf):
                        with redirect_stderr(stderr_buf):
                            result = _exec_script(code, ns)
                    wrapper_ok = True
                except SystemExit as e:
                    wrapper_ok = False
                    wrapper_error = f"SystemExit: {e}"
                    err_text = f"SystemExit: {e}\n"
                except BaseException as e:
                    wrapper_ok = False
                    msg = f"{type(e).__name__}: {e}".splitlines() or [""]
                    wrapper_error = msg[0][:200]
                    err_text = traceback.format_exc()

            await loop.run_in_executor(None, thread_body)
    except BaseException as e:
        # Setup-phase failure (bad payload JSON, unreadable code file,
        # MCP setup ExceptionGroup, chdir fail, etc.). Report cleanly.
        wrapper_ok = False
        msg = f"{type(e).__name__}: {e}".splitlines() or [""]
        wrapper_error = msg[0][:200] or "runner setup error"
        err_text = traceback.format_exc()
    finally:
        _write_envelope(
            args.out,
            stdout=stdout_buf.getvalue(),
            stderr=stderr_buf.getvalue() + err_text,
            result=result,
            wrapper_ok=wrapper_ok,
            wrapper_error=wrapper_error,
        )


async def _list_mode(args: argparse.Namespace, mcps: dict) -> None:
    """Enumerate each MCP's tools. Each MCP gets its own AsyncExitStack
    so a cleanup-fail of one (e.g. anyio TaskGroup ExceptionGroup on a
    401 HTTP MCP) doesn't kill the whole loop. Output is written
    incrementally so a hard crash mid-loop still produces partial data.
    """
    out: dict[str, Any] = {"servers": {}}

    def _flush() -> None:
        Path(args.out).write_text(json.dumps(out, default=str))

    _flush()
    for name, cfg in mcps.items():
        try:
            async with AsyncExitStack() as stack:
                if cfg.get("type") == "http":
                    _, listed = await _connect_http(cfg, stack)
                else:
                    _, listed = await _connect_stdio(cfg, stack)
                out["servers"][name] = [
                    {
                        "name": t.name,
                        "description": t.description,
                        "input_schema": t.inputSchema,
                    }
                    for t in listed
                ]
        except BaseException as e:
            msg = (str(e) or type(e).__name__).splitlines()[0][:300]
            out["servers"][name] = {"error": msg}
        _flush()


async def _amain() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--mode", default="run", choices=["run", "list"])
    p.add_argument("--code")
    p.add_argument("--payload")
    p.add_argument("--mcps", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--cwd", default=".")
    args = p.parse_args()

    mcps = json.loads(Path(args.mcps).read_text())
    if args.mode == "list":
        await _list_mode(args, mcps)
    else:
        if not args.code:
            print("--code is required in run mode", file=sys.stderr)
            sys.exit(2)
        await _run_mode(args, mcps)


def main() -> None:
    asyncio.run(_amain())


if __name__ == "__main__":
    main()
