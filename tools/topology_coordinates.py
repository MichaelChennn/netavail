"""Set x/y of the built-in topologies from the files their authors publish.

  python3 tools/topology_coordinates.py           rewrite web/public/topologies/*.json
  python3 tools/topology_coordinates.py --check   fail if a file is out of date

Only x and y change. The links are compared with the published ones, and any difference
that is not listed in SOURCES is an error. Downloads go to a folder that git ignores.

x and y are for drawing: y points down. Longitudes are scaled by the cosine of the middle
latitude, so that shapes look right; pixels stay as they are.
"""

import argparse
import json
import math
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / "web" / "public" / "topologies"
CACHE = ROOT / "target" / "topology-sources"

SNDLIB = "https://sndlib.put.poznan.pl/download/sndlib-networks-xml/{}.xml"
# The long-term store of the Topology Zoo, by one of its authors
ZOO = (
    "https://raw.githubusercontent.com/mroughan/InternetTopologyZoo/"
    "51118849b99534f01010d885d66321433a7eef9e/graphml/{}.graphml"
)


@dataclass
class Source:
    url: str
    file: str
    # How to read the coordinates:
    #   degrees  longitude and latitude
    #   minutes  the same, written as degrees.minutes: 50.57 is 50°57'
    #   pixels   y points down already
    #   plane    y points up, no real places
    kind: str
    # The published name of node i, where the label does not tell
    name: str = ""
    # Published nodes and links that our file leaves out
    without: tuple = ()
    without_links: tuple = ()
    # Coordinates that are wrong in the published file: label -> (longitude, latitude)
    fixed: dict = field(default_factory=dict)


# Our labels are English and plain ASCII, easy to type. The published names that differ by more
# than case, spaces and punctuation:
PUBLISHED = {
    "Munich": "Muenchen",
    "Nuremberg": "Nuernberg",
    "Cologne": "Koeln",
    "Dusseldorf": "Duesseldorf",
    "Munster": "Muenster",
    "Osnabruck": "Osnabrueck",
    "Saarbrucken": "Saarbruecken",
    "Wurzburg": "Wuerzburg",
    "Gothenburg": "Goteborg",
    "Vasteras": "Vasten",
    "Navarre": "Navarra",
    "La Rioja": "Rioja",
    "Andalusia": "Andalucia",
    "Castile-La Mancha": "Castilla La Mancha",
    "Castile and Leon": "Castilla Y Leon",
    "Basque Country": "Pais Vasco",
    "Balearic Islands": "Baleares",
    "Catalonia": "Cataluna",
    "Galicia": "Galacia",
    "Sacramento": "Sacrameto",
}

SOURCES = {
    "Abilene": Source(ZOO, "Abilene", "degrees"),
    "Austria_24": Source(
        SNDLIB, "ta1", "pixels", name="N{1}", without_links=(("N3", "N20"),)
    ),
    "brain": Source(SNDLIB, "brain", "plane"),
    "dfn-bwin": Source(SNDLIB, "dfn-bwin", "minutes"),
    "Germany_17": Source(SNDLIB, "nobel-germany", "degrees"),
    "Germany_50": Source(SNDLIB, "germany50", "degrees"),
    # Two nodes without a name or a place, on the way from Reading to London
    "HiberniaUk": Source(ZOO, "HiberniaUk", "degrees", without=("None",)),
    "india35": Source(SNDLIB, "india35", "plane", name="{0}"),
    "janos-us-ca": Source(SNDLIB, "janos-us-ca", "degrees"),
    "Nobel_EU": Source(SNDLIB, "nobel-eu", "minutes"),
    "Norway": Source(SNDLIB, "norway", "pixels", name="N{1}"),
    "pioro40": Source(SNDLIB, "pioro40", "pixels", name="N{0}"),
    "polska": Source(SNDLIB, "polska", "degrees"),
    "Spain": Source(
        ZOO,
        "Rediris",
        "degrees",
        without=("Canarias (las palmas)", "Canarias (tenerife)"),
    ),
    # The published file says Vasten and puts it at the Finnish border, but its links go to
    # Orebro and Stockholm, with Vasteras between them
    "Sweden": Source(
        ZOO,
        "Sunet",
        "degrees",
        without=("None",),
        fixed={"Vasteras": (16.55276, 59.61617)},
    ),
    "ta2": Source(SNDLIB, "ta2", "pixels"),
    "USA_26": Source(SNDLIB, "janos-us", "degrees"),
    "zib54": Source(SNDLIB, "zib54", "pixels", name="N{1}"),
}


def plain(name):
    """A name without case, spaces and punctuation."""
    return re.sub(r"[^a-z0-9]", "", name.lower())


def read_sndlib(text):
    """Return {name: (x, y)} and the links as pairs of names."""
    q = "{http://sndlib.zib.de/network}"
    root = ET.fromstring(text)
    nodes = {
        n.get("id"): (float(n.find(f".//{q}x").text), float(n.find(f".//{q}y").text))
        for n in root.iter(f"{q}node")
    }
    links = [
        (e.find(f"{q}source").text, e.find(f"{q}target").text)
        for e in root.iter(f"{q}link")
    ]
    return nodes, links


def read_zoo(text):
    """The same for a GraphML file; nodes without a place have None."""
    q = "{http://graphml.graphdrawing.org/xmlns}"
    root = ET.fromstring(text)
    keys = {k.get("id"): k.get("attr.name") for k in root.iter(f"{q}key")}
    names, nodes = {}, {}
    for n in root.iter(f"{q}node"):
        data = {keys[d.get("key")]: d.text for d in n.iter(f"{q}data")}
        name = names[n.get("id")] = data.get("label") or "None"
        lon, lat = data.get("Longitude"), data.get("Latitude")
        nodes[name] = (float(lon), float(lat)) if lon and lat else None
    links = [
        (names[e.get("source")], names[e.get("target")]) for e in root.iter(f"{q}edge")
    ]
    return nodes, links


def decimal(value):
    """Degrees.minutes as degrees: 50.57 -> 50.95"""
    whole = math.trunc(value)
    return whole + (value - whole) * 100 / 60


def project(points, kind):
    if kind == "pixels":
        return points
    if kind == "plane":
        return [(x, -y) for x, y in points]
    if kind == "minutes":
        points = [(decimal(x), decimal(y)) for x, y in points]
    lats = [lat for _, lat in points]
    k = math.cos(math.radians((min(lats) + max(lats)) / 2))
    return [(lon * k, -lat) for lon, lat in points]


def published_names(source, labels, nodes):
    """The published name of each of our nodes."""
    if source.name:
        names = [source.name.format(i, i + 1) for i in range(len(labels))]
    else:
        by = {plain(n): n for n in nodes}
        names = []
        for label in labels:
            options = plain(label), plain(PUBLISHED.get(label, label))
            names.append(next((by[o] for o in options if o in by), label))
    unknown = [n for n in names if n not in nodes]
    if unknown or len(set(names)) != len(names):
        raise ValueError(f"no published node for {unknown}, or one used twice")
    return names


def compare(source, names, nodes, links, edges):
    """Raise unless nodes and links differ from the published ones just as SOURCES says."""
    left_out = set(nodes) - set(names)
    if left_out != set(source.without):
        raise ValueError(f"left out: {sorted(left_out)}, not {sorted(source.without)}")
    theirs = {frozenset(e) for e in links if not left_out & set(e)}
    ours = {frozenset((names[a], names[b])) for a, b in edges}
    expected = theirs - {frozenset(e) for e in source.without_links}
    if ours != expected:
        raise ValueError(f"links differ: {[sorted(e) for e in ours ^ expected]}")


def place(topology, source, nodes, links):
    """Return the topology with x and y from the published nodes."""
    labels = [n["label"] for n in topology["nodes"]]
    index = {n["id"]: i for i, n in enumerate(topology["nodes"])}
    names = published_names(source, labels, nodes)
    edges = [(index[e["source"]], index[e["target"]]) for e in topology["edges"]]
    compare(source, names, nodes, links, edges)
    points = [
        source.fixed.get(label, nodes[name]) for label, name in zip(labels, names)
    ]
    xy = project(points, source.kind)
    placed = [
        {**n, "x": round(x, 4), "y": round(y, 4)}
        for n, (x, y) in zip(topology["nodes"], xy)
    ]
    return {**topology, "nodes": placed}


def download(source):
    url = source.url.format(source.file)
    path = CACHE / url.rsplit("/", 1)[1]
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=60) as res:
            path.write_bytes(res.read())
    return path.read_bytes()


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument(
        "--check", action="store_true", help="fail if a file is out of date"
    )
    check = parser.parse_args().check
    stale = []
    for name, source in SOURCES.items():
        path = FOLDER / f"{name}.json"
        old = path.read_text(encoding="utf-8")
        read = read_zoo if source.url == ZOO else read_sndlib
        try:
            new = place(json.loads(old), source, *read(download(source)))
        except ValueError as e:
            sys.exit(f"{name}: {e}")
        text = json.dumps(new, indent=2, ensure_ascii=False)
        if text != old:
            stale.append(name)
            if not check:
                path.write_text(text, encoding="utf-8")
    if check and stale:
        sys.exit(
            "Out of date; run python3 tools/topology_coordinates.py: "
            + ", ".join(stale)
        )
    for name in stale:
        print("updated", name)


if __name__ == "__main__":
    main()
