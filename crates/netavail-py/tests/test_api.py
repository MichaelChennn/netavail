import netavail
import pytest

# Germany_17, 0 -> 16, every node up with p = 0.99
G17 = 0.9799952847497309


def test_builtin_topology_by_name() -> None:
    topo = netavail.Topology.builtin("germany_17")
    assert topo.name == "Germany_17"
    assert len(topo.nodes) == 17
    assert ("0", "13") in topo.edges or ("13", "0") in topo.edges
    assert "Germany_17" in netavail.topologies()
    with pytest.raises(ValueError, match="built-in"):
        netavail.Topology.builtin("nope")


def test_a_name_is_a_builtin_topology() -> None:
    _, _, a = netavail.evaluate_availability("Germany_17", 0.99, "path_sdp", 0, 16)
    assert a == pytest.approx(G17, abs=1e-15)


def test_topology_round_trips_through_json() -> None:
    topo = netavail.Topology.builtin("Abilene")
    again = netavail.Topology.from_json(topo.to_json())
    assert again.nodes == topo.nodes and again.edges == topo.edges


def test_minimalpaths_one_pair() -> None:
    paths = netavail.minimalpaths("Germany_17", 0, 16)
    assert paths == [
        ["0", "13", "1", "5", "9", "16"],
        ["0", "14", "9", "16"],
        ["0", "14", "12", "16"],
        ["0", "2", "12", "16"],
    ]


def test_minimalcuts_one_pair_and_old_method_name() -> None:
    cuts = netavail.minimalcuts("Abilene", 0, 5, method="cnf_tree")
    assert len(cuts) == 11
    assert cuts[:3] == [["0"], ["5"], ["1", "2"]]
    other = netavail.minimalcuts("Abilene", 0, 5, method="combination")
    assert sorted(map(sorted, other)) == sorted(map(sorted, cuts))


def test_all_pairs_availability() -> None:
    rows = netavail.evaluate_availability("Germany_17", 0.99, "sdp")
    assert len(rows) == 136
    assert rows[0][:2] == ("0", "1")
    assert rows[-1][0:2] == ("15", "16")
    assert rows[-1][2] == pytest.approx(0.9795170021855708, abs=1e-15)


def test_threads_do_not_change_results() -> None:
    one = netavail.evaluate_availability("Abilene", 0.99, "mcs", threads=1)
    two = netavail.evaluate_availability("Abilene", 0.99, "mcs", threads=2)
    assert one == two


def test_algorithm_defaults_to_path_sdp() -> None:
    _, _, a = netavail.evaluate_availability("Germany_17", 0.99, src=0, dst=16)
    assert a == pytest.approx(G17, abs=1e-15)


def test_link_failures() -> None:
    _, _, a = netavail.evaluate_availability(
        "Germany_17", 0.99, "sdp", 0, 16, link_prob=0.999
    )
    assert a == pytest.approx(0.9799834050519782, abs=1e-15)


def test_probabilities_from_the_file() -> None:
    # Every node of the built-in Germany_17 has prob 1
    _, _, a = netavail.evaluate_availability("Germany_17", "file", "sdp", 0, 16)
    assert a == 1.0


def test_probability_per_node() -> None:
    probs = {str(i): 0.99 for i in range(17)}
    _, _, a = netavail.evaluate_availability("Germany_17", probs, "sdp", 0, 16)
    assert a == pytest.approx(G17, abs=1e-15)
    # Node 0 is in every path, so a perfect node 0 divides out its 0.99
    by_int = {i: 0.99 for i in range(17)} | {0: 1.0}
    _, _, a = netavail.evaluate_availability("Germany_17", by_int, "sdp", 0, 16)
    assert a == pytest.approx(G17 / 0.99, rel=1e-12)


def test_probability_dict_must_cover_every_node() -> None:
    with pytest.raises(ValueError, match="missing"):
        netavail.evaluate_availability("Germany_17", {"0": 0.9}, "sdp", 0, 16)


def test_probability_out_of_range() -> None:
    with pytest.raises(ValueError):
        netavail.evaluate_availability("Germany_17", 1.5, "sdp", 0, 16)


def test_only_one_of_src_and_dst() -> None:
    with pytest.raises(ValueError, match="both"):
        netavail.evaluate_availability("Germany_17", 0.99, "sdp", src=0)  # type: ignore[call-overload]


def test_algorithms_lists_ids_and_old_names() -> None:
    algos = {a["id"]: a for a in netavail.algorithms()}
    assert algos["path_sdp"]["kind"] == "avail"
    assert "sdp" in algos["path_sdp"]["old_names"]
    assert algos["decision_tree"]["kind"] == "cuts"
