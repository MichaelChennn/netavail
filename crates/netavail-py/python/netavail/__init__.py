"""Path sets, cut sets and availability of network topologies.

Nodes are given by id or label; results name nodes by id.
"""

from __future__ import annotations

import os
from typing import Any, Literal, overload

from . import _netavail
from ._netavail import Topology, algorithms, topologies

# A Topology, a path to a topology JSON file, or a built-in topology name
Graph = Topology | str | os.PathLike[str]
# A node id or label; ints are read as ids
Node = str | int

__all__ = [
    "Topology",
    "algorithms",
    "evaluate_availability",
    "minimalcuts",
    "minimalpaths",
    "topologies",
]


def _topology(G: Graph) -> Topology:
    """A Topology from a Topology, a topology JSON path, or a built-in name."""
    if isinstance(G, Topology):
        return G
    if isinstance(G, (str, os.PathLike)):
        if os.path.exists(G):
            return Topology.from_file(G)
        if isinstance(G, str) and G.lower() in (t.lower() for t in topologies()):
            return Topology.builtin(G)
        raise FileNotFoundError(f"no file or built-in topology named {str(G)!r}")
    raise TypeError(
        f"expected a Topology, a path or a built-in name, got {type(G).__name__}"
    )


def _pairs(src: Node | None, dst: Node | None) -> list[tuple[str, str]] | None:
    """One pair, or None for every pair."""
    if src is None and dst is None:
        return None
    if src is None or dst is None:
        raise ValueError("give both src and dst, or neither for every pair")
    return [(str(src), str(dst))]


def _one_set_list(
    G: Graph, src: Node, dst: Node, kind: Literal["paths", "cuts"], algorithm: str
) -> list[list[str]]:
    rows = _netavail.sets(_topology(G), _pairs(src, dst), kind, algorithm)
    return rows[0][2]


def minimalpaths(
    G: Graph, src: Node, dst: Node, method: str = "dfs"
) -> list[list[str]]:
    """Minimal path sets of src -> dst, each a list of node ids."""
    return _one_set_list(G, src, dst, "paths", method)


def minimalcuts(
    G: Graph, src: Node, dst: Node, method: str = "decision_tree"
) -> list[list[str]]:
    """Minimal cut sets of src -> dst, each a list of node ids.

    method: a cut algorithm id or old name; netavail.algorithms() lists them.
    """
    return _one_set_list(G, src, dst, "cuts", method)


@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: float | str | dict[Any, float],
    algorithm: str = ...,
    src: None = None,
    dst: None = None,
    *,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> list[tuple[str, str, float]]: ...
@overload
def evaluate_availability(
    G: Graph,
    nodes_probabilities: float | str | dict[Any, float],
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
    nodes_probabilities: float | str | dict[Any, float],
    *,
    src: Node,
    dst: Node,
    cut_algorithm: str = ...,
    link_prob: float | str | None = ...,
    threads: int | None = ...,
) -> tuple[Any, Any, float]: ...
def evaluate_availability(
    G: Graph,
    nodes_probabilities: float | str | dict[Any, float],
    algorithm: str = "path_sdp",
    src: Node | None = None,
    dst: Node | None = None,
    *,
    cut_algorithm: str = "decision_tree",
    link_prob: float | str | None = None,
    threads: int | None = None,
) -> tuple[Any, Any, float] | list[tuple[str, str, float]]:
    """Availability of one pair, or of every pair.

    G: a Topology, a path to a topology JSON file, or a built-in topology name.
    nodes_probabilities: the availability of every node: a float in [0, 1],
        "file" for each node's prob in the topology, or a dict of node -> float
        that covers every node.
    algorithm: an availability algorithm id or old name; netavail.algorithms() lists them.
    src, dst: node ids or labels; leave both out for every pair.
    cut_algorithm: the cut algorithm, for availability algorithms that use cut sets.
    link_prob: if given, links fail too, each up with this probability or "file".
    threads: threads for every-pair runs; by default, one per CPU.

    Returns (src, dst, availability) for one pair, or a list of them for every
    pair, with src before dst in node order.
    """
    pairs = _pairs(src, dst)
    if isinstance(nodes_probabilities, dict):
        nodes_probabilities = {str(k): float(v) for k, v in nodes_probabilities.items()}
    elif isinstance(nodes_probabilities, (int, float)):
        nodes_probabilities = float(nodes_probabilities)
    rows = _netavail.availability(
        _topology(G),
        pairs,
        nodes_probabilities,
        algorithm,
        cut_algorithm=cut_algorithm,
        link_prob=float(link_prob)
        if isinstance(link_prob, (int, float))
        else link_prob,
        threads=threads,
    )
    if pairs is None:
        return rows
    return (src, dst, rows[0][2])
