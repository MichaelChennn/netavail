from pathlib import Path

import netavail
import pytest

TOPOLOGIES = Path(__file__).resolve().parents[3] / "web" / "public" / "topologies"
GERMANY_17 = TOPOLOGIES / "Germany_17.json"

# Germany_17, node 0 to node 16, every node up with p = 0.99
EXPECTED = 0.9799952847497309


def test_one_pair_from_a_file_path() -> None:
    result = netavail.evaluate_availability(
        str(GERMANY_17), 0.99, "path_sdp", src=0, dst=16
    )
    assert result[:2] == (0, 16)
    assert result[2] == pytest.approx(EXPECTED, abs=1e-15)


def test_topology_object_and_old_algorithm_name() -> None:
    topo = netavail.Topology.from_file(GERMANY_17)
    assert topo.name == "Germany_17"
    _, _, a = netavail.evaluate_availability(topo, 0.99, "mcs", src="0", dst="16")
    assert a == pytest.approx(EXPECTED, abs=1e-15)


def test_unknown_node_is_a_value_error() -> None:
    with pytest.raises(ValueError, match="no node"):
        netavail.evaluate_availability(str(GERMANY_17), 0.99, "sdp", src=0, dst=99)


def test_unknown_algorithm_is_a_value_error() -> None:
    with pytest.raises(ValueError, match="algorithm"):
        netavail.evaluate_availability(str(GERMANY_17), 0.99, "nope", src=0, dst=16)
