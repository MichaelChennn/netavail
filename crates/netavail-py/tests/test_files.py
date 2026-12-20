from __future__ import annotations

import pickle
from pathlib import Path
from typing import Any

import netavail
import networkx as nx
import pytest

# Germany_17, 0 -> 16, every node up with p = 0.99
G17 = 0.9799952847497309


def germany_17() -> nx.Graph[Any]:
    """Germany_17 as networkx with int nodes, as older scripts have it."""
    G = netavail.to_networkx(netavail.Topology.builtin("Germany_17"))
    return nx.relabel_nodes(G, int)


def test_to_networkx_keeps_nodes_edges_and_attributes() -> None:
    topo = netavail.Topology.builtin("Abilene")
    G = netavail.to_networkx(topo)
    assert list(G.nodes) == topo.nodes
    assert G.number_of_edges() == len(topo.edges)
    assert G.nodes["0"]["prob"] == 1.0
    assert "label" in G.nodes["0"]


def test_networkx_round_trip() -> None:
    topo = netavail.Topology.builtin("Abilene")
    again = netavail.from_networkx(netavail.to_networkx(topo), name="Abilene")
    assert again.name == "Abilene"
    assert again.nodes == topo.nodes
    assert sorted(map(sorted, again.edges)) == sorted(map(sorted, topo.edges))


def test_networkx_graph_in_and_its_nodes_out() -> None:
    G = germany_17()
    src, dst, a = netavail.evaluate_availability(G, 0.99, "sdp", 0, 16)
    assert (src, dst) == (0, 16)
    assert a == pytest.approx(G17, abs=1e-15)
    assert [0, 14, 9, 16] in netavail.minimalpaths(G, 0, 16)
    rows = netavail.evaluate_availability(G, 0.99, "sdp")
    assert rows[-1][:2] == (15, 16)


def test_networkx_probabilities_by_node() -> None:
    G = germany_17()
    probs = {n: 0.99 for n in G.nodes}
    _, _, a = netavail.evaluate_availability(G, probs, "sdp", 0, 16)
    assert a == pytest.approx(G17, abs=1e-15)


def test_node_and_edge_prob_attributes() -> None:
    G = nx.path_graph(3)
    nx.set_node_attributes(G, 0.9, "prob")
    nx.set_edge_attributes(G, 0.5, "prob")
    _, _, a = netavail.evaluate_availability(G, "file", "sdp", 0, 2)
    assert a == pytest.approx(0.9**3)
    _, _, a = netavail.evaluate_availability(G, "file", "sdp", 0, 2, link_prob="file")
    assert a == pytest.approx(0.9**3 * 0.5**2)


def test_positions_and_labels() -> None:
    G = nx.path_graph(2)
    topo = netavail.from_networkx(G, pos={0: (1.0, 2.0), 1: (3, 4)}, labels={0: "a"})
    assert topo.labels == ["a", "1"]
    back = netavail.to_networkx(topo)
    assert back.nodes["0"]["pos"] == (1.0, 2.0)


def test_directed_graphs_are_refused() -> None:
    with pytest.raises(ValueError, match="undirected"):
        netavail.from_networkx(nx.DiGraph([(0, 1)]))


def test_nodes_that_print_the_same_are_refused() -> None:
    with pytest.raises(ValueError, match="same id"):
        netavail.from_networkx(nx.Graph([(1, "1")]))


def test_read_graph_from_pickle(tmp_path: Path) -> None:
    G = germany_17()
    path = tmp_path / "Pickle_Germany_17.pickle"
    with open(path, "wb") as f:
        pickle.dump((G, {0: (0, 0)}, {0: "Berlin"}), f)
    G2, pos, labels = netavail.read_graph(path)
    assert nx.utils.graphs_equal(G, G2)
    assert pos == {0: (0, 0)}
    assert labels == {0: "Berlin"}


def test_topology_json_round_trip(tmp_path: Path) -> None:
    path = tmp_path / "g.json"
    netavail.save_topology_json(path, germany_17())
    topo = netavail.read_topology_json(path)
    assert len(topo.nodes) == 17
    _, _, a = netavail.evaluate_availability(topo, 0.99, "sdp", "0", "16")
    assert a == pytest.approx(G17, abs=1e-15)


def test_every_pair_of_sets() -> None:
    rows = netavail.minimalcuts("Abilene")
    assert len(rows) == 55
    src, dst, cuts = rows[4]
    assert (src, dst) == ("0", "5")
    assert len(cuts) == 11


def test_save_and_read_sets(tmp_path: Path) -> None:
    rows = netavail.minimalpaths("Germany_17")
    netavail.save_pathsets(tmp_path, "Germany_17", rows)
    assert (tmp_path / "Pathset_Germany_17.csv").exists()
    assert netavail.read_pathsets(tmp_path, "Germany_17") == rows
    cuts = netavail.minimalcuts("Abilene", 0, 5)
    netavail.save_mincutsets(tmp_path, "Abilene", [("0", "5", cuts)])
    file = tmp_path / "Mincutset_Abilene.csv"
    assert file.read_text().splitlines()[0] == "source,target,mincutsets,length"
    assert netavail.read_mincutsets("", "", file_path=file) == [("0", "5", cuts)]


def test_sets_of_networkx_nodes_save_by_id(tmp_path: Path) -> None:
    rows = netavail.minimalpaths(germany_17(), 0, 16)
    netavail.save_pathsets(tmp_path, "G", [(0, 16, rows)])
    assert netavail.read_pathsets(tmp_path, "G")[0][:2] == ("0", "16")
