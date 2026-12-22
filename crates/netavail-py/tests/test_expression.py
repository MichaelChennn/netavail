import netavail
import pytest


@pytest.mark.parametrize("algorithm", ["path_sdp", "path_disjoint", "mcs"])
def test_ends_with_the_availability(algorithm: str) -> None:
    text = netavail.to_boolean_expression("Germany_17", 0, 16, algorithm, 0.99)

    _, _, a = netavail.evaluate_availability("Germany_17", 0.99, src=0, dst=16)
    final = [line for line in text.splitlines() if line.startswith("   A = ")][-1]
    assert float(final.split()[-1]) == pytest.approx(a, abs=1e-10)


def test_max_terms_none_shows_everything() -> None:
    short = netavail.to_boolean_expression("Abilene", 0, 5, "cut_disjoint")
    full = netavail.to_boolean_expression(
        "Abilene", 0, 5, "cut_disjoint", max_terms=None
    )

    assert "... 3 more terms; pass max_terms=None to see all 23" in short
    assert "more term" not in full


def test_networkx_graph_with_a_probability_per_node() -> None:
    nx = pytest.importorskip("networkx")
    G = nx.path_graph(["a", "b", "c"])

    text = netavail.to_boolean_expression(
        G, "a", "c", nodes_probabilities={"a": 0.9, "b": 0.8, "c": 0.7}
    )

    assert "0.9·0.8·0.7 = 0.5040000000" in text


def test_unknown_node_and_algorithm_are_value_errors() -> None:
    with pytest.raises(ValueError, match="no node"):
        netavail.to_boolean_expression("Abilene", 0, 99)
    with pytest.raises(ValueError, match="algorithm"):
        netavail.to_boolean_expression("Abilene", 0, 5, "nope")
