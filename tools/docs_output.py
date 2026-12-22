"""Regenerate the example output on the docs pages from real runs of the CLI.

Marked blocks on web/public/docs/**/index.html:
  data-run           run the block's `$ netavail ...` line and put its stdout under it
  data-file="NAME"   the block's text is an input file, written before any run
  data-out-of="NAME" show the file NAME that an earlier run wrote
  data-keep="SPEC"   trim the shown lines: "4" (first 4), "4,..." or "4,...,1" (and the last 1)

Only stdout is shown, so the timing line on stderr stays out.

  python3 tools/docs_output.py           rewrite the pages
  python3 tools/docs_output.py --check   fail if a page is out of date
"""

import argparse
import difflib
import html
import re
import shlex
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "web" / "public" / "docs"
BLOCK = re.compile(
    r'<div class="code"(?P<attrs>[^>]*)><pre>(?P<body>.*?)</pre></div>', re.DOTALL
)
ATTR = re.compile(r'(data-[a-z-]+)(?:="([^"]*)")?')
COMMAND = re.compile(r'<span class="c"><span class="p">\$ </span>(.*?)</span>')


def trim(lines, spec):
    if not spec:
        return lines
    parts = spec.split(",")
    head = int(parts[0])
    tail = int(parts[2]) if len(parts) > 2 else 0
    if len(lines) <= head + tail:
        return lines
    dots = ["..."] if len(parts) > 1 else []
    return lines[:head] + dots + (lines[-tail:] if tail else [])


def regenerate(pages, run):
    """Return the pages with every marked block refreshed; run(args, cwd) returns stdout."""
    with tempfile.TemporaryDirectory() as tmp:
        for text in pages.values():
            for m in BLOCK.finditer(text):
                name = dict(ATTR.findall(m["attrs"])).get("data-file")
                if name:
                    (Path(tmp) / name).write_text(html.unescape(m["body"]) + "\n")

        def refresh(m):
            attrs = dict(ATTR.findall(m["attrs"]))
            keep = attrs.get("data-keep", "")
            if "data-run" in attrs:
                first = m["body"].split("\n", 1)[0]
                command = COMMAND.fullmatch(first)
                if not command:
                    raise ValueError(f"data-run block without a $ line: {first}")
                args = shlex.split(html.unescape(command[1]))
                if args[0] != "netavail":
                    raise ValueError(f"not a netavail command: {command[1]}")
                lines = [first] + escaped(trim(run(args[1:], tmp).splitlines(), keep))
            elif "data-out-of" in attrs:
                written = (Path(tmp) / attrs["data-out-of"]).read_text()
                lines = escaped(trim(written.splitlines(), keep))
            else:
                return m[0]
            body = "\n".join(lines)
            return f'<div class="code"{m["attrs"]}><pre>{body}</pre></div>'

        # Pages run in the order given, so an --out file exists before its data-out-of block
        return {page: BLOCK.sub(refresh, text) for page, text in pages.items()}


def escaped(lines):
    return [bars(html.escape(line, quote=False)) for line in lines]


def bars(line):
    """Mark the bars of `netavail expr`, lines of only `_` and spaces, for docs.css to draw."""
    if not re.fullmatch(r"[ _]*_[ _]*", line):
        return line
    return re.sub("_+", r'<span class="bar">\g<0></span>', line)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument(
        "--check", action="store_true", help="fail if a page is out of date"
    )
    parser.add_argument(
        "--bin",
        default=ROOT / "target" / "debug" / "netavail",
        type=Path,
        help="the CLI to run",
    )
    opts = parser.parse_args()
    binary = opts.bin.resolve()

    def run(args, cwd):
        done = subprocess.run(
            [binary, *args],
            check=False,
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        if done.returncode:
            sys.exit(f"netavail {shlex.join(args)} failed:\n{done.stderr}")
        return done.stdout

    paths = sorted(DOCS.glob("**/index.html"))
    pages = {p: p.read_text(encoding="utf-8") for p in paths}
    stale = []
    for path, text in regenerate(pages, run).items():
        if text == pages[path]:
            continue
        name = str(path.relative_to(ROOT))
        stale.append(name)
        if opts.check:
            old, new = pages[path].splitlines(True), text.splitlines(True)
            sys.stdout.writelines(difflib.unified_diff(old, new, name, name))
        else:
            path.write_text(text, encoding="utf-8")
    if opts.check and stale:
        sys.exit("Out of date; run python3 tools/docs_output.py: " + ", ".join(stale))
    for name in stale:
        print("updated", name)


if __name__ == "__main__":
    main()
