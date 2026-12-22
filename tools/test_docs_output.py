import unittest
from pathlib import Path

from docs_output import regenerate, trim

CMD = '<span class="c"><span class="p">$ </span>{}</span>'


def block(attrs, body):
    return f'<div class="code"{attrs}><pre>{body}</pre></div>'


class TrimTest(unittest.TestCase):
    lines = ("a", "b", "c", "d", "e")

    def test_empty_spec_keeps_all(self):
        self.assertEqual(trim(list(self.lines), ""), list(self.lines))

    def test_head(self):
        self.assertEqual(trim(list(self.lines), "2"), ["a", "b"])

    def test_head_and_ellipsis(self):
        self.assertEqual(trim(list(self.lines), "2,..."), ["a", "b", "..."])

    def test_head_ellipsis_tail(self):
        self.assertEqual(trim(list(self.lines), "2,...,1"), ["a", "b", "...", "e"])

    def test_short_output_is_not_trimmed(self):
        self.assertEqual(trim(list(self.lines), "4,...,1"), list(self.lines))


class RegenerateTest(unittest.TestCase):
    def test_replaces_output_and_escapes(self):
        page = block(" data-run", CMD.format("netavail paths x") + "\nstale")
        out = regenerate({"p": page}, lambda args, cwd: "0 -> 1\n")
        self.assertEqual(
            out["p"], block(" data-run", CMD.format("netavail paths x") + "\n0 -&gt; 1")
        )

    def test_passes_args_without_netavail(self):
        seen = []
        page = block(" data-run", CMD.format("netavail avail x --p 0.9,0.99"))
        regenerate({"p": page}, lambda args, cwd: seen.append(args) or "")
        self.assertEqual(seen, [["avail", "x", "--p", "0.9,0.99"]])

    def test_unmarked_blocks_are_left_alone(self):
        page = block("", CMD.format("netavail bench x") + "\n1.23 ms")
        self.assertEqual(regenerate({"p": page}, lambda a, c: "other"), {"p": page})

    def test_bars_are_marked_only_on_lines_of_bars(self):
        page = block(" data-run", CMD.format("netavail expr x 0 1"))
        out = regenerate({"p": page}, lambda a, c: "  __ _\na_b\n")
        bar = '<span class="bar">{}</span>'
        self.assertIn(f"\n  {bar.format('__')} {bar.format('_')}\na_b</pre>", out["p"])

    def test_keep_trims_output(self):
        page = block(' data-run data-keep="1,..."', CMD.format("netavail cuts x"))
        out = regenerate({"p": page}, lambda a, c: "a\nb\nc\n")
        self.assertIn("\na\n...</pre>", out["p"])

    def test_file_block_is_written_before_any_run_on_any_page(self):
        def run(args, cwd):
            return (Path(cwd) / "tiny.json").read_text()

        pages = {
            "cli": block(" data-run", CMD.format("netavail avail tiny.json")),
            "start": block(' data-file="tiny.json"', "{&quot;a&quot;: 1}"),
        }
        out = regenerate(pages, run)
        self.assertIn('\n{"a": 1}</pre>', out["cli"])

    def test_out_of_block_shows_the_written_file(self):
        def run(args, cwd):
            (Path(cwd) / args[-1]).write_text("h\nr1\nr2\n")
            return ""

        page = block(" data-run", CMD.format("netavail avail x --out a.csv")) + block(
            ' data-out-of="a.csv" data-keep="2"', "stale"
        )
        out = regenerate({"p": page}, run)
        self.assertIn(block(' data-out-of="a.csv" data-keep="2"', "h\nr1"), out["p"])


if __name__ == "__main__":
    unittest.main()
