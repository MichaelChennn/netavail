# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools", "brotli", "uharfbuzz"]
# ///
"""Draws the images of README.md into assets/readme/, in the look DESIGN.md describes.

GitHub shows an SVG without web fonts, so every word is drawn as a path. Positions come from
web/public/topologies/, sets and numbers from the netavail binary.

    cargo build -p netavail-cli && uv run tools/readme_images.py
"""

import json
import math
import subprocess
import sys
import tempfile
import urllib.request
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

import uharfbuzz as hb
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets/readme"
BINARY = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "target/debug/netavail")
FONT = "https://cdn.jsdelivr.net/npm/@fontsource-variable/overpass@5/files/overpass-latin-wght-normal.woff2"

GROUND, INK, SIGN, GO, NO = "#ffffff", "#121212", "#ffd400", "#00a34a", "#e2231a"
GREY, SOFT = "#b3b3b3", "#5c5c5c"

# Same drawings as web/src/app/dom.ts and the rail of the docs
ICONS = {
    "run": '<path d="M4 2.5v11L13.5 8z" fill="currentColor" stroke="none"/>',
    "docs": '<path d="M8 4.2C6.4 3 4.4 2.7 1.8 2.8v9.6c2.6-.1 4.600.2 6.200 1.400 1.600-1.200 3.600-1.500 6.200-1.400V2.800C11.600 2.700 9.600 3 8 4.200zM8 4.200v9.600"/>',
    "terminal": '<path d="M2 3h12v10H2zM4.5 6l2 2-2 2M8.5 10h3"/>',
    "code": '<path d="M5 4 1.5 8 5 12M11 4l3.5 4L11 12M9.2 2.8 6.8 13.2"/>',
}


# Text


def load_font():
    font = TTFont(BytesIO(urllib.request.urlopen(FONT).read()))
    font.flavor = None
    plain = BytesIO()
    font.save(plain)
    return hb.Face(plain.getvalue()), font["OS/2"].sCapHeight


FACE, CAP = load_font()
UPEM = FACE.upem


def num(v):
    return f"{v:.1f}".rstrip("0").rstrip(".").replace("-0.", "-.") or "0"


class Pen:
    """Collects outlines, moved and scaled into the drawing"""

    def __init__(self, x, y, k):
        self.x, self.y, self.k, self.d = x, y, k, []

    def at(self, *points):
        return " ".join(f"{num(self.x + px * self.k)} {num(self.y - py * self.k)}" for px, py in points)


FUNCS = hb.DrawFuncs()
FUNCS.set_move_to_func(lambda x, y, pen: pen.d.append("M" + pen.at((x, y))))
FUNCS.set_line_to_func(lambda x, y, pen: pen.d.append("L" + pen.at((x, y))))
FUNCS.set_quadratic_to_func(lambda a, b, x, y, pen: pen.d.append("Q" + pen.at((a, b), (x, y))))
FUNCS.set_cubic_to_func(lambda a, b, c, d, x, y, pen: pen.d.append("C" + pen.at((a, b), (c, d), (x, y))))
FUNCS.set_close_path_func(lambda pen: pen.d.append("Z"))


def shape(words, size, weight):
    font = hb.Font(FACE)
    font.set_variations({"wght": weight})
    buf = hb.Buffer()
    buf.add_str(words)
    buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True})
    if any(info.codepoint == 0 for info in buf.glyph_infos):
        raise ValueError(f"no glyph for some of {words!r}")
    return font, buf, size / UPEM


def width(words, size, weight=700):
    _, buf, k = shape(words, size, weight)
    return sum(p.x_advance for p in buf.glyph_positions) * k


def text(x, y, words, size, weight=700, fill=INK, anchor="start"):
    """Words whose capitals are centred on y"""
    font, buf, k = shape(words, size, weight)
    x -= {"start": 0, "middle": 0.5, "end": 1}[anchor] * width(words, size, weight)
    y += CAP * k / 2
    d = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        pen = Pen(x + pos.x_offset * k, y, k)
        font.draw_glyph(info.codepoint, FUNCS, pen)
        d += pen.d
        x += pos.x_advance * k
    return f'<path fill="{fill}" d="{"".join(d)}"/>'


# Parts


def rect(x, y, w, h, fill):
    return f'<rect x="{num(x)}" y="{num(y)}" width="{num(w)}" height="{num(h)}" fill="{fill}"/>'


def line(d, color=INK, w=3.5, more=""):
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{num(w)}" {more}/>'


def track(d, w=16):
    """A yellow bar with a black outline"""
    join = 'stroke-linejoin="round"'
    return line(d, INK, w, join) + line(d, SIGN, w - 7, join)


def station(x, y, r, fill=GROUND, w=3.5, label="", size=None, ink=INK):
    dot = f'<circle cx="{num(x)}" cy="{num(y)}" r="{num(r)}" fill="{fill}" stroke="{ink}" stroke-width="{num(w)}"/>'
    white = fill in (GO, NO)
    return dot + (text(x, y, label, size or r, 800, GROUND if white else ink, "middle") if label else "")


def sign(x, top, words, result="", size=30, post=34):
    """A black plate on two posts from the line above, with what came out in yellow"""
    pad, h = size * 0.7, size * 2.1
    w1 = width(words, size) + 2 * pad
    w2 = width(result, size) + 2 * pad if result else 0
    x -= (w1 + w2) / 2
    y, w = top + post, w1 + w2
    out = [line(f"M{num(x + w * 0.2)} {num(top)}V{num(y)}M{num(x + w * 0.8)} {num(top)}V{num(y)}"), rect(x, y, w, h, INK)]
    out.append(text(x + pad, y + h / 2, words, size, 700, SIGN))
    if result:
        out.append(rect(x + w1, y + 3.5, w2 - 3.5, h - 7, SIGN))
        out.append(text(x + w1 + pad - 1.75, y + h / 2, result, size, 750))
    return "".join(out)


def svg(name, w, h, title, desc, *parts):
    body = "\n".join(parts)
    # GROUND first: the image must also work on GitHub's dark theme
    (OUT / f"{name}.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-labelledby="t d">\n'
        f'<title id="t">{escape(title)}</title>\n<desc id="d">{escape(desc)}</desc>\n{rect(0, 0, w, h, GROUND)}\n{body}\n</svg>\n'
    )


# Networks


def spread(at, gap):
    """Pushes apart stations closer than gap, like the map of the web page"""
    for _ in range(300):
        moved = False
        for i, a in enumerate(at):
            for b in at[i + 1 :]:
                dx, dy = a[0] - b[0], a[1] - b[1]
                d = math.hypot(dx, dy)
                if d >= gap - 0.1:
                    continue
                push = (gap - d) / 2 / (d or 1)
                a[0] += dx * push
                a[1] += dy * push
                b[0] -= dx * push
                b[1] -= dy * push
                moved = True
        if not moved:
            break
    return at


def network(name):
    return json.loads((ROOT / f"web/public/topologies/{name}.json").read_text())


def place(net, box, gap):
    """Positions that fill box (x, y, w, h) and keep their proportions"""
    x, y, w, h = box
    at = [[n["x"], n["y"]] for n in net["nodes"]]
    for _ in range(2):
        xs, ys = zip(*at)
        k = min(w / (max(xs) - min(xs)), h / (max(ys) - min(ys)))
        mx, my = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
        at = [[x + w / 2 + (px - mx) * k, y + h / 2 + (py - my) * k] for px, py in at]
        spread(at, gap)
    return {n["id"]: p for n, p in zip(net["nodes"], at)}


def links(net, at, w, path=(), cut=(), casing=0, rest=INK):
    """All links of a network: dead ones first, the path last"""
    steps = {frozenset(p) for p in zip(path, path[1:])}
    dead, live, picked = [], [], []
    for e in net["edges"]:
        ends = e["source"], e["target"]
        d = "M{} {}L{} {}".format(*(num(v) for end in ends for v in at[end]))
        (picked if frozenset(ends) in steps else dead if set(ends) & set(cut) else live).append(d)
    out = []
    if dead:
        out.append(line("".join(dead), GREY, w, f'stroke-linecap="round" stroke-dasharray="0 {num(w * 2)}"'))
    if not casing and live:
        live = ["".join(live)]
    for d in live:
        out.append((line(d, GROUND, w + casing) if casing else "") + line(d, rest, w))
    if picked:
        out.append(line("".join(picked), INK, w * 2.6, 'stroke-linecap="round"'))
        out.append(line("".join(picked), GO, w * 2.6 - 7, 'stroke-linecap="round"'))
    return "".join(out)


# Results


def run(*args):
    return json.loads(subprocess.run([BINARY, *args, "--format", "json"], check=True, capture_output=True, text=True).stdout)["pairs"][0]


def four(p):
    return f"{p:.4f}"


# Images


def hero():
    net = network("Germany_17")
    names = {n["id"]: n["label"] for n in net["nodes"]}
    s, t = "0", "16"
    p = run("avail", "Germany_17", s, t, "--p", "0.9")["availability"][0]
    path = min(run("paths", "Germany_17", s, t)["sets"], key=len)
    count = len(json.loads((ROOT / "web/public/topologies/index.json").read_text()))
    listed = subprocess.run([BINARY, "algorithms"], check=True, capture_output=True, text=True).stdout
    algorithms = len(listed.strip().splitlines()) - 1

    at = place(net, (730, 172, 400, 478), 52)
    dots = []
    for n in net["nodes"]:
        x, y = at[n["id"]]
        end = {s: "S", t: "T"}.get(n["id"])
        dots.append(station(x, y, 27, SIGN, 5, end, 28) if end else station(x, y, 15, GO if n["id"] in path else GROUND, 4))
    facts = [(str(count), "real networks"), (str(algorithms), "algorithms"), ("3", "ways to run it")]
    x, row = 40, []
    for number, what in facts:
        row += [text(x, 560, number, 64, 800), text(x, 616, what, 27, 600)]
        x += max(width(number, 64, 800), width(what, 27, 600)) + 44
    svg(
        "hero", 1200, 690, "netavail",
        f"How likely is it that two nodes in a network can still reach each other? On the Germany_17 network, {names[s]} reaches "
        f"{names[t]} with probability {four(p)} when every node is up with probability 0.9. One path between them is green. "
        f"{count} real networks, {algorithms} algorithms, and three ways to run it: web page, command line and Python.",
        line("M0 1.75H1200"),
        text(33, 190, "netavail", 150, 800),
        text(40, 310, "How likely is it that two", 42, 600),
        text(40, 362, "nodes in a network can", 42, 600),
        text(40, 414, "still reach each other?", 42, 600),
        line("M40 494H590"),
        *row,
        sign(930, 0, f"{names[s]} to {names[t]}", four(p), 34, 40),
        links(net, at, 6, path, casing=6),
        *dots,
        text(at[s][0] + 14, at[s][1] - 48, names[s], 28, 750, anchor="middle"),
        text(at[t][0] - 40, at[t][1] + 8, names[t], 28, 750, anchor="end"),
    )


TINY = {"S": (30, 110), "a": (165, 30), "b": (110, 190), "c": (220, 190), "T": (300, 110)}
TINY_LINKS = [("S", "a"), ("a", "T"), ("S", "b"), ("b", "c"), ("c", "T")]


def concepts():
    net = {"nodes": [{"id": i} for i in TINY], "edges": [{"source": a, "target": b} for a, b in TINY_LINKS]}
    with tempfile.NamedTemporaryFile("w", suffix=".json") as f:
        json.dump(net, f)
        f.flush()
        paths = sorted(run("paths", f.name, "S", "T")["sets"], key=len)
        cuts = sorted(run("cuts", f.name, "S", "T")["sets"], key=len)
        p = run("avail", f.name, "S", "T", "--p", "0.9")["availability"][0]
    order = list("SabcT")
    cuts = [sorted(c, key=order.index) for c in cuts]
    path, cut = paths[-1], cuts[-1]

    def diagram(x0, **sets):
        at = {k: (x + x0 - 165, y + 262) for k, (x, y) in TINY.items()}
        fill = lambda i: GO if i in sets.get("path", ()) else NO if i in sets.get("cut", ()) else SIGN if i in "ST" else GROUND
        # What a path set leaves out turns grey
        off = lambda i: "path" in sets and i not in sets["path"]
        rest = GREY if "path" in sets else INK
        return links(net, at, 6, rest=rest, **sets) + "".join(station(*at[i], 27, fill(i), 4.5, i, 28, GREY if off(i) else INK) for i in order)

    def chips(x, y, groups, picked, fill, joined):
        """Each set as a row of small stations, centred on x; the one in the drawing in colour"""
        out = []
        x -= (46 * sum(map(len, groups)) + 26 * (len(groups) - 1) - 8) / 2
        for g in groups:
            if joined:
                out.append(line(f"M{x + 19} {y}H{x + 19 + 46 * (len(g) - 1)}", INK, 5))
            for i, node in enumerate(g):
                out.append(station(x + 19 + 46 * i, y, 18, fill if g == picked else GROUND, 3, node, 22))
            x += 46 * len(g) + 26
        return "".join(out)

    cols = [200, 600, 1000]
    parts = [line("M0 1.75H1200")]
    signs = [("path set", ""), ("cut set", ""), ("availability", four(p))]
    said = [("All of them up:", "S reaches T."), ("All of them down:", "S is cut off from T."), ("How likely S reaches T,", "with p = 0.9 per node.")]
    for x, words, lines in zip(cols, signs, said):
        parts.append(sign(x, 0, *words))
        parts += [text(x, 156 + 38 * i, l, 28, 500, anchor="middle") for i, l in enumerate(lines)]
    parts += [diagram(cols[0], path=path), diagram(cols[1], cut=cut), diagram(cols[2])]
    parts += [chips(cols[0], 546, paths, path, GO, True), chips(cols[1], 546, cuts, cut, NO, False)]
    parts.append(text(cols[2], 546, "computed from the sets", 28, 500, anchor="middle"))
    braces = lambda sets: ", ".join("{" + ", ".join(g) + "}" for g in sets)
    svg(
        "concepts", 1200, 590, "Path sets, cut sets and availability",
        f"A network of five nodes from S to T. Path sets: {braces(paths)}. Cut sets: {braces(cuts)}. "
        f"With every node up with probability 0.9, S reaches T with probability {four(p)}.",
        *parts,
    )


def cuts():
    net = network("Germany_17")
    s, t = "0", "16"
    shown = run("cuts", "Germany_17", s, t)["sets"][:4]
    parts = [line("M0 1.75H1200")]
    for i, cut in enumerate(shown):
        x = 300 * i
        at = place(net, (x + 38, 142, 224, 290), 34)
        parts.append(sign(x + 150, 0, ", ".join(cut), size=30))
        parts.append(links(net, at, 4.5, cut=cut))
        for n in net["nodes"]:
            i_, (px, py) = n["id"], at[n["id"]]
            if i_ in cut or i_ in (s, t):
                parts.append(station(px, py, 18, NO if i_ in cut else SIGN, 3.5, i_, 20))
            else:
                parts.append(station(px, py, 8, GROUND, 3))
    svg(
        "cuts", 1200, 470, "Four cut sets on the map",
        "Germany_17 four times, each with one cut set in red and its links gone: "
        + "; ".join(", ".join(c) for c in shown) + ". Each of them cuts node 0 off from node 16.",
        *parts,
    )


def networks():
    index = json.loads((ROOT / "web/public/topologies/index.json").read_text())
    cols, w, h, top = 6, 200, 236, 24
    parts = [line("M0 1.75H1200")]
    for i, entry in enumerate(index):
        net = network(entry["name"])
        x, y = i % cols * w, top + i // cols * h
        n = len(net["nodes"])
        r = max(1.9, min(6.5, 25 / math.sqrt(n)))
        at = place(net, (x + 24, y + 18, w - 48, 138), r * 1.7)
        parts.append(links(net, at, max(1.5, r * 0.5)))
        dots = "".join(f'<circle cx="{num(px)}" cy="{num(py)}" r="{num(r)}"/>' for px, py in at.values())
        parts.append(f'<g fill="{GROUND}" stroke="{INK}" stroke-width="{num(max(1.3, r * 0.4))}">{dots}</g>')
        parts.append(text(x + w / 2, y + 188, entry["name"], 25, 750, anchor="middle"))
        parts.append(text(x + w / 2, y + 216, f"{n} nodes", 19, 500, SOFT, "middle"))
    rows = math.ceil(len(index) / cols)
    svg(
        "networks", 1200, top + rows * h + 6, f"The {len(index)} built-in networks",
        "A small map of each network: " + ", ".join(e["name"] for e in index) + ".",
        *parts,
    )


def algorithms():
    lines = subprocess.run([BINARY, "algorithms"], check=True, capture_output=True, text=True).stdout.strip().splitlines()[1:]
    kinds = {}
    for row in lines:
        kind, name = row.split()[:2]
        kinds.setdefault(kind, []).append(name)
    from_paths = [a for a in kinds["avail"] if a != "cut_disjoint"]
    from_paths.sort(key=lambda a: (a != "path_sdp", a != "path_sdp_parallel"))
    x1, x2, x3 = 125, 455, 885
    ys = [170 + 62 * i for i in range(len(from_paths))]
    yc = [ys[-1] + 92 + 62 * i for i in range(len(kinds["cuts"]))]
    mid = yc[len(yc) // 2]
    d = []
    # From the path sets straight to the availability, or by way of the cut sets
    fork = x3 - 100
    for y in ys[1:]:
        d.append(f"M{fork} {ys[0]}V{y - 24}L{fork + 24} {y}H{x3}")
    for y in yc:
        d.append(f"M{x1} {ys[0]}V{y - 24}L{x1 + 24} {y}H{x2 + 290}" + (f"L{x2 + 314} {y + (24 if y < mid else -24)}V{mid}" if y != mid else ""))
    d.append(f"M{x2 + 290} {mid}H{x3}")
    parts = [line("M0 1.75H1200"), line("".join(d), INK, 6, 'stroke-linejoin="round"'), track(f"M{x1} {ys[0]}H{x3}", 18)]
    for x, words in ((x1, "path sets"), (x2, "cut sets"), (x3, "availability")):
        parts.append(sign(x, 0, words))
    def stop(x, y, name, picked):
        return station(x, y, 15, SIGN if picked else GROUND, 4.5) + text(x + 28, y - 22 if x != x3 else y, name, 26, 750)
    parts.append(stop(x1, ys[0], kinds["paths"][0], True))
    parts += [stop(x2, y, a, a == "decision_tree") for y, a in zip(yc, kinds["cuts"])]
    parts += [stop(x3, y, a, a == "path_sdp") for y, a in zip(ys, from_paths)]
    parts.append(stop(x3, mid, "cut_disjoint", False))
    svg(
        "algorithms", 1200, yc[-1] + 40, "The algorithms, as a line map",
        f"First {kinds['paths'][0]} finds the path sets. From them, {', '.join(from_paths)} compute the availability. Or "
        f"{', '.join(kinds['cuts'])} find the cut sets, and cut_disjoint computes the availability from those. Yellow is the default.",
        *parts,
    )


def buttons():
    """Signs to press: links around the images in the README"""
    for name, icon, words, act in (
        ("open", "run", "Open web page", True),
        ("docs", "docs", "Read the docs", False),
        ("cli", "terminal", "CLI reference", False),
        ("python", "code", "Python package", False),
    ):
        # One width, so that they stack on a phone; the white edge shows on a dark page
        w = 216
        left = (w - width(words, 19) - 31) / 2
        ink, plate = (INK, SIGN) if act else (SIGN, INK)
        (OUT / f"button-{name}.svg").write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="46" viewBox="0 0 {w} 46" role="img" aria-labelledby="t">\n'
            f'<title id="t">{words}</title>\n{rect(0, 0, w, 46, GROUND)}{rect(2, 2, w - 4, 42, INK)}{rect(5, 5, w - 10, 36, plate)}\n'
            f'<g transform="translate({num(left)} 13) scale(1.25)" color="{ink}" fill="none" stroke="{ink}" stroke-width="1.6">{ICONS[icon]}</g>\n'
            f"{text(left + 31, 23, words, 19, 700, ink)}\n</svg>\n"
        )


if __name__ == "__main__":
    for draw in (hero, concepts, cuts, networks, algorithms, buttons):
        draw()
    print(f"drew {len(list(OUT.glob('*.svg')))} images in {OUT.relative_to(ROOT)}")
