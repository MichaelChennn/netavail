"""Path sets, cut sets and availability of network topologies.

A graph G can be a Topology, a path to a topology JSON file, a built-in
topology name, or an undirected networkx graph. Nodes are given by id or
label; results name nodes by id, or by the node itself for networkx graphs.
"""

from __future__ import annotations

import json
import os
from typing import TYPE_CHECKING, Any, Literal, overload

from . import _netavail
from ._netavail import Topology, algorithms, topologies

if TYPE_CHECKING:
    from collections.abc import Callable, Mapping, Sequence

    import networkx as nx

    Graph = Topology | str | os.PathLike[str] | nx.Graph[Any]
    # A node id or label, or a networkx node
    Node = Any
    Path = str | os.PathLike[str]
    SetRow = tuple[Any, Any, list[list[Any]]]
    # One p for every node, "file", or a dict of node -> p
    Probs = float | str | dict[Any, float]
    # Several of them, one result each
    ManyProbs = list[Probs] | tuple[Probs, ...]

__all__ = [
    "Topology",
    "algorithms",
    "bench",
    "evaluate_availability",
    "from_networkx",
    "minimalcuts",
    "minimalpaths",
    "read_mincutsets",
    "read_pathsets",
    "read_topology_json",
    "save_mincutsets",
    "save_pathsets",
    "save_topology_json",
    "to_boolean_expression",
    "to_networkx",
    "topologies",
]


# ---- networkx ----


def _is_networkx(G: object) -> bool:
    return hasattr(G, "adj") and hasattr(G, "is_directed")


def from_networkx(
    G: nx.Graph[Any],
    name: str = "",
    pos: Mapping[Any, Sequence[float]] | None = None,
    labels: Mapping[Any, Any] | None = None,
) -> Topology:
    """A Topology from an undirected networkx graph.

    Node ids are str(node), in G.nodes order. A node's label comes from labels,
    then its "label" attribute, then its id; its position from pos, then its
    "pos" attribute. Node and edge "prob" attributes give availabilities
    (default 1), used with "file".
    """
    if G.is_directed():
        raise ValueError("netavail needs an undirected graph")
    seen: dict[str, Any] = {}
    nodes = []
    for n, data in G.nodes(data=True):
        node_id = str(n)
        if node_id in seen:
            raise ValueError(
                f"nodes {seen[node_id]!r} and {n!r} have the same id {node_id!r}"
            )
        seen[node_id] = n
        label = (labels or {}).get(n, data.get("label", node_id))
        node: dict[str, Any] = {"id": node_id, "label": str(label)}
        node["prob"] = float(data.get("prob", 1.0))
        xy = (pos or {}).get(n, data.get("pos"))
        if xy is not None:
            node["x"], node["y"] = float(xy[0]), float(xy[1])
        nodes.append(node)
    edges = [
        {"source": str(u), "target": str(v), "prob": float(d.get("prob", 1.0))}
        for u, v, d in G.edges(data=True)
    ]
    text = json.dumps({"version": 1, "name": name, "nodes": nodes, "edges": edges})
    return Topology.from_json(text)


def to_networkx(topology: Topology) -> nx.Graph[str]:
    """A networkx graph with node ids as nodes.

    Nodes get "label", "prob" and, if known, "pos" attributes; edges get "prob".
    """
    import networkx as nx

    data = json.loads(topology.to_json())
    G: nx.Graph[str] = nx.Graph(name=data["name"])
    for n in data["nodes"]:
        attrs = {"label": n["label"], "prob": n["prob"]}
        if "x" in n and "y" in n:
            attrs["pos"] = (n["x"], n["y"])
        G.add_node(n["id"], **attrs)
    for e in data["edges"]:
        G.add_edge(e["source"], e["target"], prob=e["prob"])
    return G


# ---- inputs and outputs ----


def _topology(G: Graph) -> Topology:
    """A Topology from any form of G."""
    if isinstance(G, Topology):
        return G
    if _is_networkx(G):
        return from_networkx(G)  # type: ignore[arg-type]
    if isinstance(G, (str, os.PathLike)):
        if os.path.exists(G):
            return Topology.from_file(G)
        if isinstance(G, str) and G.lower() in (t.lower() for t in topologies()):
            return Topology.builtin(G)
        raise FileNotFoundError(f"no file or built-in topology named {str(G)!r}")
    raise TypeError(
        f"expected a Topology, a path, a built-in name or a networkx graph, "
        f"got {type(G).__name__}"
    )


def _node_of(G: Graph) -> Callable[[str], Any]:
    """Maps result ids back to networkx nodes; ids stay ids otherwise."""
    if _is_networkx(G):
        nodes = {str(n): n for n in G.nodes}  # type: ignore[union-attr]
        return nodes.__getitem__
    return str


def _pairs(src: Node | None, dst: Node | None) -> list[tuple[str, str]] | None:
    """One pair, or None for every pair."""
    if src is None and dst is None:
        return None
    if src is None or dst is None:
        raise ValueError("give both src and dst, or neither for every pair")
    return [(str(src), str(dst))]


# ---- computing ----


def _sets(
    G: Graph,
    src: Node | None,
    dst: Node | None,
    kind: Literal["paths", "cuts"],
    algorithm: str,
    threads: int | None,
) -> list[list[Any]] | list[SetRow]:
    pairs = _pairs(src, dst)
    rows = _netavail.sets(_topology(G), pairs, kind, algorithm, threads)
    node = _node_of(G)
    named = [
        (node(s), node(d), [[node(n) for n in set_] for set_ in sets])
        for s, d, sets in rows
    ]
    if pairs is None:
        return named
    return named[0][2]


@overload
def minimalpaths(
    G: Graph, src: Node, dst: Node, method: str = ...
) -> list[list[Any]]: ...
@overload
def minimalpaths(
    G: Graph,
    src: None = None,
    dst: None = None,
    method: str = ...,
    *,
    threads: int | None = ...,
) -> list[SetRow]: ...
def minimalpaths(
    G: Graph,
    src: Node | None = None,
    dst: Node | None = None,
    method: str = "dfs",
    *,
    threads: int | None = None,
) -> list[list[Any]] | list[SetRow]:
    """Minimal path sets of src -> dst, each a list of nodes.

    Leave out src and dst for every pair: a list of (src, dst, sets).
    """
    return _sets(G, src, dst, "paths", method, threads)


@overload
def minimalcuts(
    G: Graph, src: Node, dst: Node, method: str = ...
) -> list[list[Any]]: ...
@overload
def minimalcuts(
    G: Graph,
    src: None = None,
    dst: None = None,
    method: str = ...,
    *,
    threads: int | None = ...,
) -> list[SetRow]: ...
def minimalcuts(
    G: Graph,
    src: Node | None = None,
    dst: Node | None = None,
    method: str = "decision_tree",
    *,
    threads: int | None = None,
) -> list[list[Any]] | list[SetRow]:
    """Minimal cut sets of src -> dst, each a list of nodes.

    method: a cut algorithm id or old name; netavail.algorithms() lists them.
    Leave out src and dst for every pair: a list of (src, dst, sets).
    """
    return _sets(G, src, dst, "cuts", method, threads)


@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: Probs,
    algorithm: str = ...,
    src: None = None,
    dst: None = None,
    *,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> list[tuple[Any, Any, float]]: ...
@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: Probs,
    algorithm: str,
    src: Node,
    dst: Node,
    *,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> tuple[Any, Any, float]: ...
@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: Probs,
    *,
    src: Node,
    dst: Node,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> tuple[Any, Any, float]: ...
@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: ManyProbs,
    algorithm: str = ...,
    src: None = None,
    dst: None = None,
    *,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> list[tuple[Any, Any, list[float]]]: ...
@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: ManyProbs,
    algorithm: str,
    src: Node,
    dst: Node,
    *,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> tuple[Any, Any, list[float]]: ...
@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: ManyProbs,
    *,
    src: Node,
    dst: Node,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> tuple[Any, Any, list[float]]: ...
def evaluate_availability(
    G: Graph,
    nodes_probabilities: Probs | ManyProbs,
    algorithm: str = "path_sdp",
    src: Node | None = None,
    dst: Node | None = None,
    *,
    cut_algorithm: str = "decision_tree",
    link_prob: float | str | None = None,
    threads: int | None = None,
) -> tuple[Any, Any, Any] | list[tuple[Any, Any, Any]]:
    """Availability of one pair, or of every pair.

    G: a Topology, a topology JSON path, a built-in name or a networkx graph.
    nodes_probabilities: the availability of every node: a float in [0, 1],
        "file" for each node's prob in the topology, or a dict of node -> float
        that covers every node. A list or tuple of these gives one availability
        per entry.
    algorithm: an availability algorithm id or old name; netavail.algorithms() lists them.
    src, dst: nodes; leave both out for every pair.
    cut_algorithm: the cut algorithm, for availability algorithms that use cut sets.
    link_prob: if given, links fail too, each up with this probability or "file".
    threads: threads for every-pair runs; by default, one per CPU.

    Returns (src, dst, availability) for one pair, or a list of them for every
    pair, with src before dst in node order. With several probabilities,
    availability is a list in the same order.
    """
    pairs = _pairs(src, dst)
    several = isinstance(nodes_probabilities, (list, tuple))
    rows = _netavail.availability(
        _topology(G),
        pairs,
        _probs(nodes_probabilities),
        algorithm,
        cut_algorithm=cut_algorithm,
        link_prob=float(link_prob)
        if isinstance(link_prob, (int, float))
        else link_prob,
        threads=threads,
    )

    def value(a: list[float]) -> Any:
        return a if several else a[0]

    if pairs is not None:
        return (src, dst, value(rows[0][2]))
    node = _node_of(G)
    return [(node(s), node(d), value(a)) for s, d, a in rows]


def to_boolean_expression(
    G: Graph,
    src: Node,
    dst: Node,
    algorithm: str = "path_sdp",
    nodes_probabilities: Probs = 0.9,
    *,
    cut_algorithm: str = "decision_tree",
    max_terms: int | None = 20,
) -> str:
    """How the availability of src -> dst is computed, as text to print.

    It lists the path or cut sets, the formula the algorithm makes from them,
    the node probabilities, and the formula with the numbers put in.

    nodes_probabilities: one entry as in evaluate_availability.
    max_terms: show at most this many sets and terms; None for all.
    """
    return _netavail.expression(
        _topology(G),
        str(src),
        str(dst),
        algorithm,
        _probs(nodes_probabilities)[0],
        cut_algorithm=cut_algorithm,
        max_terms=max_terms,
    )


def _probs(
    nodes_probabilities: Probs | ManyProbs,
) -> list[float | str | dict[str, float]]:
    """A list of node probabilities in the form the extension takes."""
    if isinstance(nodes_probabilities, (list, tuple)):
        many: ManyProbs = nodes_probabilities
    else:
        many = [nodes_probabilities]
    if not many:
        raise ValueError("give at least one probability")
    out: list[float | str | dict[str, float]] = []
    for p in many:
        if isinstance(p, dict):
            out.append({str(k): float(v) for k, v in p.items()})
        elif isinstance(p, (int, float)):
            out.append(float(p))
        else:
            out.append(p)
    return out


def bench(
    G: Graph,
    algorithms: Sequence[str],
    nodes_probabilities: Probs | ManyProbs = (0.9, 0.99, 0.999, 0.9999),
    src: Node | None = None,
    dst: Node | None = None,
    *,
    cut_algorithm: str = "decision_tree",
    repeat: int = 1,
    threads: int | None = 1,
    per_pair: bool = False,
) -> list[dict[str, Any]]:
    """Times algorithms of any kind on one pair or every pair, and checks they agree.

    Each algorithm is compared with the first of its kind in `algorithms`.
    Availability algorithms evaluate every entry of nodes_probabilities.
    repeat: run each algorithm this many times and keep its fastest run.
    threads: pairs computed at once; None for one per CPU.

    Returns one dict per algorithm: algorithm, kind ("paths", "cuts" or
    "avail"), cut_algorithm, pairs, total_ms, paths_ms, cuts_ms, prepare_ms,
    evaluate_ms (None for stages that did not run), result ("reference",
    "same" or "differs"), differing_pairs, first_difference and failed_pairs.
    With per_pair, "times" lists each pair's src, dst, stage times and error.
    """
    rows = _netavail.bench(
        _topology(G),
        _pairs(src, dst),
        _probs(nodes_probabilities),
        list(algorithms),
        cut_algorithm=cut_algorithm,
        repeat=repeat,
        threads=threads,
        per_pair=per_pair,
    )
    node = _node_of(G)
    for row in rows:
        if row["first_difference"] is not None:
            s, d = row["first_difference"]
            row["first_difference"] = (node(s), node(d))
        for t in row.get("times", []):
            t["src"], t["dst"] = node(t["src"]), node(t["dst"])
    return rows


# ---- files ----


def read_topology_json(path: Path) -> Topology:
    """A topology from netavail's topology JSON."""
    return Topology.from_file(path)


def save_topology_json(path: Path, G: Graph) -> None:
    """Writes G as netavail's topology JSON."""
    with open(path, "w", encoding="utf-8") as f:
        f.write(_topology(G).to_json())


def _set_file(directory: Path, prefix: str, top: str, file_path: Path | None) -> Path:
    return (
        file_path
        if file_path is not None
        else os.path.join(directory, f"{prefix}_{top}.csv")
    )


def _read_sets(path: Path, kind: Literal["paths", "cuts"]) -> list[SetRow]:
    with open(path, encoding="utf-8") as f:
        return _netavail.read_sets(f.read(), kind)


def _save_sets(
    path: Path, rows: Sequence[SetRow], kind: Literal["paths", "cuts"]
) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    named = [
        (str(s), str(d), [[str(n) for n in set_] for set_ in sets])
        for s, d, sets in rows
    ]
    with open(path, "w", encoding="utf-8") as f:
        f.write(_netavail.write_sets(named, kind))


def read_pathsets(
    directory: Path, top: str, file_path: Path | None = None
) -> list[SetRow]:
    """Rows of (src, dst, path sets) from directory/Pathset_<top>.csv, or from file_path.

    Nodes are read as the ids written in the file.
    """
    return _read_sets(_set_file(directory, "Pathset", top, file_path), "paths")


def read_mincutsets(
    directory: Path, top: str, file_path: Path | None = None
) -> list[SetRow]:
    """Rows of (src, dst, cut sets) from directory/Mincutset_<top>.csv, or from file_path."""
    return _read_sets(_set_file(directory, "Mincutset", top, file_path), "cuts")


def save_pathsets(directory: Path, top: str, pathsets: Sequence[SetRow]) -> None:
    """Writes rows of (src, dst, path sets) to directory/Pathset_<top>.csv.

    Nodes are written as str(node). `netavail avail --sets` reads the file too.
    """
    _save_sets(_set_file(directory, "Pathset", top, None), pathsets, "paths")


def save_mincutsets(directory: Path, top: str, mincutsets: Sequence[SetRow]) -> None:
    """Writes rows of (src, dst, cut sets) to directory/Mincutset_<top>.csv."""
    _save_sets(_set_file(directory, "Mincutset", top, None), mincutsets, "cuts")
