from os import PathLike
from typing import Any, Literal, TypedDict

class AlgorithmInfo(TypedDict):
    kind: Literal["paths", "cuts", "avail"]
    id: str
    name: str
    old_names: list[str]
    summary: str

class Topology:
    @staticmethod
    def from_json(text: str) -> Topology: ...
    @staticmethod
    def from_file(path: str | PathLike[str]) -> Topology: ...
    @staticmethod
    def builtin(name: str) -> Topology: ...
    def to_json(self) -> str: ...
    @property
    def name(self) -> str: ...
    @property
    def nodes(self) -> list[str]: ...
    @property
    def labels(self) -> list[str]: ...
    @property
    def edges(self) -> list[tuple[str, str]]: ...

def sets(
    topology: Topology,
    pairs: list[tuple[str, str]] | None,
    kind: Literal["paths", "cuts"],
    algorithm: str,
    threads: int | None = None,
) -> list[tuple[str, str, list[list[str]]]]: ...
def availability(
    topology: Topology,
    pairs: list[tuple[str, str]] | None,
    nodes: list[float | str | dict[str, float]],
    algorithm: str,
    cut_algorithm: str = "decision_tree",
    link_prob: float | str | None = None,
    threads: int | None = None,
) -> list[tuple[str, str, list[float]]]: ...
def expression(
    topology: Topology,
    src: str,
    dst: str,
    algorithm: str,
    nodes: float | str | dict[str, float],
    cut_algorithm: str = "decision_tree",
    max_terms: int | None = None,
) -> str: ...
def topologies() -> list[str]: ...
def algorithms() -> list[AlgorithmInfo]: ...
def read_sets(
    text: str, kind: Literal["paths", "cuts"]
) -> list[tuple[str, str, list[list[str]]]]: ...
def write_sets(
    rows: list[tuple[str, str, list[list[str]]]], kind: Literal["paths", "cuts"]
) -> str: ...
def bench(
    topology: Topology,
    pairs: list[tuple[str, str]] | None,
    nodes: list[float | str | dict[str, float]],
    algorithms: list[str],
    cut_algorithm: str = "decision_tree",
    repeat: int = 1,
    threads: int | None = 1,
    per_pair: bool = False,
) -> list[dict[str, Any]]: ...
