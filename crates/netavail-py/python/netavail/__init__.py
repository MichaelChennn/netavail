"""Path sets, cut sets and availability of network topologies."""

import os

from ._netavail import Topology
from ._netavail import availability as _availability

__all__ = ["Topology", "evaluate_availability"]


def _topology(G):
    if isinstance(G, Topology):
        return G
    if isinstance(G, (str, os.PathLike)):
        return Topology.from_file(G)
    raise TypeError(f"expected a Topology or a path to a topology JSON file, got {type(G).__name__}")


def evaluate_availability(G, nodes_probabilities, algorithm, src=None, dst=None):
    """Availability of the pair src -> dst as ``(src, dst, availability)``.

    G: a Topology or a path to a topology JSON file.
    nodes_probabilities: the availability of every node, a float in [0, 1].
    algorithm: an availability algorithm id or old name, such as "path_sdp" or "sdp".
    src, dst: node ids or labels.
    """
    if src is None or dst is None:
        raise ValueError("give both src and dst")
    if not isinstance(nodes_probabilities, (int, float)):
        raise TypeError("nodes_probabilities must be a float")
    a = _availability(_topology(G), str(src), str(dst), float(nodes_probabilities), algorithm)
    return (src, dst, a)
