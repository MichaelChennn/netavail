from __future__ import annotations

import netavail
import networkx as nx
import pytest

G17 = 0.9799952847497309


def test_bench_summarizes_each_algorithm() -> None:
    algos = ["path_sdp", "mcs", "dfs", "decision_tree", "combination"]
    rows = netavail.bench("Germany_17", algos, 0.99)
    assert [r["algorithm"] for r in rows] == [
        "path_sdp",
        "cut_disjoint",
        "dfs",
        "decision_tree",
        "combination",
    ]
    assert [r["kind"] for r in rows] == ["avail", "avail", "paths", "cuts", "cuts"]
    assert [r["result"] for r in rows] == [
        "reference",
        "same",
        "reference",
        "reference",
        "same",
    ]
    assert rows[1]["cut_algorithm"] == "decision_tree"
    assert rows[0]["cut_algorithm"] is None
    for r in rows:
        assert r["pairs"] == 136
        assert r["total_ms"] > 0
        assert r["paths_ms"] is not None
        assert r["differing_pairs"] == 0 and r["first_difference"] is None
        assert r["failed_pairs"] == 0
    assert rows[2]["cuts_ms"] is None and rows[2]["evaluate_ms"] is None
    assert rows[3]["cuts_ms"] is not None and rows[3]["prepare_ms"] is None
    assert "times" not in rows[0]


def test_bench_one_pair_with_times_per_pair() -> None:
    G = nx.relabel_nodes(
        netavail.to_networkx(netavail.Topology.builtin("Germany_17")), int
    )
    rows = netavail.bench(G, ["sdp"], src=0, dst=16, repeat=2, per_pair=True)
    assert rows[0]["pairs"] == 1
    (t,) = rows[0]["times"]
    assert (t["src"], t["dst"]) == (0, 16)
    assert t["paths_ms"] >= 0 and t["evaluate_ms"] >= 0 and t["cuts_ms"] is None
    assert t["error"] is None


def test_bench_unknown_algorithm() -> None:
    with pytest.raises(ValueError, match="unknown algorithm"):
        netavail.bench("Germany_17", ["nope"])


def test_several_probabilities_at_once() -> None:
    src, dst, values = netavail.evaluate_availability(
        "Germany_17", [0.99, "file"], "sdp", 0, 16
    )
    assert (src, dst) == (0, 16)
    assert values == pytest.approx([G17, 1.0], abs=1e-15)
    rows = netavail.evaluate_availability("Abilene", (0.9, 0.99))
    assert all(len(a) == 2 for _, _, a in rows)


def test_read_graph_is_gone() -> None:
    assert not hasattr(netavail, "read_graph")
