<p align="center">
  <img src="./assets/readme/hero.svg" width="100%"
       alt="netavail: how likely is it that two nodes in a network can still reach each other? On the Germany_17 network, Berlin reaches Cologne with probability 0.7974 when every node is up with probability 0.9.">
</p>

<p align="center">
  <a href="https://michaelchennn.github.io/netavail/"><img src="./assets/readme/button-open.svg" height="46" alt="Open web page"></a>
  <a href="https://michaelchennn.github.io/netavail/docs/"><img src="./assets/readme/button-docs.svg" height="46" alt="Read the docs"></a>
  <a href="https://michaelchennn.github.io/netavail/docs/cli/"><img src="./assets/readme/button-cli.svg" height="46" alt="CLI reference"></a>
  <a href="https://michaelchennn.github.io/netavail/docs/python/"><img src="./assets/readme/button-python.svg" height="46" alt="Python package"></a>
</p>

netavail tells you how likely it is that two nodes in a network can still reach each other when
nodes and links can fail. The web page needs no install.

[![CI](https://github.com/MichaelChennn/netavail/actions/workflows/ci.yml/badge.svg)](https://github.com/MichaelChennn/netavail/actions/workflows/ci.yml)
[![License: MITNC-1.1](https://img.shields.io/badge/license-MITNC--1.1-121212.svg)](LICENSE)

## How it works

netavail finds the minimal path sets or minimal cut sets between the two nodes, then computes the
availability from them.

<p align="center">
  <img src="./assets/readme/concepts.svg" width="100%"
       alt="A five-node network from S to T. Path sets: {S, a, T} and {S, b, c, T}. Cut sets: {S}, {T}, {a, b} and {a, c}. With every node up with probability 0.9, S reaches T with probability 0.7946.">
</p>

## Install

On Linux or macOS:

```sh
curl -LsSf https://michaelchennn.github.io/netavail/install.sh | sh
```

On Windows, in PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://michaelchennn.github.io/netavail/install.ps1 | iex"
```

For Python 3.10 or later, without the `netavail` command:

```sh
pip install netavail
```

Or download a build from [GitHub Releases](https://github.com/MichaelChennn/netavail/releases/latest),
or [build it with Cargo](https://michaelchennn.github.io/netavail/docs/installation/#cargo).

## Quick start

The examples use Germany_17, a built-in network. Name a node by its id or its label: 0 is Berlin,
16 is Cologne. Commands also print how long they took, which the examples leave out.

### Availability

How likely is node 0 to reach node 16?

```sh
netavail avail Germany_17 0 16
```

```text
p        availability
0.9      0.7974173790
0.99     0.9799952847
0.999    0.9979999950
0.9999   0.9998000000
```

`p` is how likely each node is to be up. Set your own values with `--p 0.95,0.995`.

`netavail expr Germany_17 0 16` shows the formula behind a result.

### Minimal cut sets

Which groups of nodes cut node 0 off from node 16?

```sh
netavail cuts Germany_17 0 16
```

```text
[0]
[16]
[9, 12]
[1, 2, 14]
...
10 cut sets
```

If all nodes on a line fail, node 0 can't reach node 16. The four lines on the map:

<p align="center">
  <img src="./assets/readme/cuts.svg" width="100%"
       alt="The Germany_17 network four times, each with one cut set in red: 0; 16; 9 and 12; 1, 2 and 14. The links of the red nodes are gone, and 0 and 16 are cut apart.">
</p>

`paths` lists the minimal path sets in the same way.

### Export

Leave out the two nodes for every pair, and save to a file with `--out`:

```sh
netavail avail Germany_17 --out availability.csv
```

The file has one row per pair and one column per `p`. For a script, `--format json` keeps every digit.

Every command and option is in the
[CLI reference](https://michaelchennn.github.io/netavail/docs/cli/).

### Python

```python
import netavail

netavail.evaluate_availability("Germany_17", 0.99, src=0, dst=16)
# (0, 16, 0.9799952847497309)
netavail.minimalcuts("Germany_17", 0, 16)
# [['0'], ['16'], ['9', '12'], ['1', '2', '14'], ...]
```

It runs the same Rust code as the command line. To use networkx graphs, install `netavail[networkx]`.
See [Python package](https://michaelchennn.github.io/netavail/docs/python/).

## Networks

These 18 networks come with netavail. Use a name anywhere a topology file goes.

<p align="center">
  <img src="./assets/readme/networks.svg" width="100%"
       alt="A small map of each of the 18 built-in networks. The table below lists them.">
</p>

<details>
<summary>Nodes, edges and sources of all 18</summary>

| Name        | Nodes | Edges | Source       |
| ----------- | ----: | ----: | ------------ |
| Abilene     |    11 |    14 | Topology Zoo |
| Austria_24  |    24 |    50 | SNDlib       |
| brain       |   161 |   166 | SNDlib       |
| dfn-bwin    |    10 |    45 | SNDlib       |
| Germany_17  |    17 |    26 | SNDlib       |
| Germany_50  |    50 |    88 | SNDlib       |
| HiberniaUk  |    13 |    13 | Topology Zoo |
| india35     |    35 |    80 | SNDlib       |
| janos-us-ca |    39 |    61 | SNDlib       |
| Nobel_EU    |    28 |    41 | SNDlib       |
| Norway      |    27 |    51 | SNDlib       |
| pioro40     |    40 |    89 | SNDlib       |
| polska      |    12 |    18 | SNDlib       |
| Spain       |    17 |    28 | Topology Zoo |
| Sweden      |    25 |    29 | Topology Zoo |
| ta2         |    65 |   108 | SNDlib       |
| USA_26      |    26 |    42 | SNDlib       |
| zib54       |    54 |    80 | SNDlib       |

Sources:

- **SNDlib**: S. Orlowski et al., "SNDlib 1.0—Survivable Network Design Library",
  Networks 55(3), 2010.
- **Topology Zoo**: S. Knight et al., "The Internet Topology Zoo", IEEE JSAC 29(9), 2011.

Some of them differ from what was published:

- Austria_24 is `ta1` of SNDlib without one link (nodes 2 and 19). It matches the version in
  [PhyNWInfo](https://github.com/SaiPatri/PhyNWInfo).
- Spain is `Rediris` of the Topology Zoo without its two nodes on the Canary Islands.
- Sweden is `Sunet` of the Topology Zoo without a node that has no name. Its "Vasten" is
  Vasteras here, and placed there.
- HiberniaUk leaves out two nodes that have no name.
- USA_26 is `janos-us` of SNDlib.

The coordinates in the files are for drawing. Those of Austria_24, brain, india35, Norway,
pioro40, ta2 and zib54 are not real places.

</details>

### Your own topology

Write your network as a JSON file, and give its path instead of a name:

```json
{
  "name": "tiny",
  "nodes": [
    { "id": "a", "label": "Berlin", "prob": 0.99 },
    { "id": "b", "label": "Hamburg" },
    { "id": "c", "label": "Munich", "prob": 0.95 }
  ],
  "edges": [
    { "source": "a", "target": "b" },
    { "source": "b", "target": "c", "prob": 0.999 }
  ]
}
```

By default, all nodes get their `p` from `--p` and links never fail. Write `file` to use the `prob`
values of the file:

```sh
netavail avail tiny.json Berlin c --p file --link-prob file
```

```text
p        availability
file     0.9395595000
```

Every field is in [Getting started](https://michaelchennn.github.io/netavail/docs/#your-own-topology).

## Algorithms

There are 10 algorithms. The yellow ones are the defaults. Pick another with `--algo`.

<p align="center">
  <img src="./assets/readme/algorithms.svg" width="100%"
       alt="A line map of the algorithms. dfs finds the path sets. path_sdp, path_sdp_parallel and path_disjoint compute the availability from them. Or decision_tree, shannon, path_product, combination and combination_bits find the cut sets, and cut_disjoint computes the availability from those.">
</p>

See how long each algorithm takes, and whether the results agree:

```sh
netavail bench Germany_17 --algo decision_tree,shannon,path_product --repeat 5
```

```text
Germany_17: 136 pairs, fastest of 5 runs, 1 thread

algo           kind   total ms  paths ms  cuts ms  prepare ms  evaluate ms  result
decision_tree  cuts       1.84     0.316     1.52           -            -  reference
shannon        cuts       1.11     0.310    0.799           -            -  same
path_product   cuts       1.04     0.315    0.722           -            -  same
```

<details>
<summary>What the columns mean</summary>

| Column | What it is |
| --- | --- |
| `kind` | What the algorithm computes: `paths`, `cuts` or `avail` (availability). |
| `total ms` | Time for all pairs, the sum of the stage columns after it. |
| `paths ms`, `cuts ms` | Time to find the path sets and the cut sets. |
| `prepare ms`, `evaluate ms` | For availability, time to turn the sets into a formula and to fill in each `p`. A `-` means the algorithm doesn't use that stage. |
| `result` | The first algorithm of each kind is the `reference`. The others say `same` if they gave the same answer for every pair, or which pairs differ. |

</details>

## Citing

If you use netavail in research, please cite the paper behind each algorithm you use:

| Algorithm | Paper | BibTeX key |
| --- | --- | --- |
| `dfs`, `path_disjoint`, `path_sdp`, `path_sdp_parallel` | Leveraging Minimal Path Sets (FNWF 2025) | `janardhanan2025minimalpaths` |
| `decision_tree` | Fast-MCS (arXiv 2026) | `janardhanan2026fastmcs` |
| `combination_bits`, `cut_disjoint` | PyRBD++ (RNDM 2025) | `janardhanan2025pyrbdpp` |
| `combination` | PyRBD (CQR 2024) | `janardhanan2024pyrbd` |
| `shannon` | Rushdi and Amashah (2021) | `rushdi2021cutsets` |
| `path_product` | Locks (1978) | `locks1978inverting` |

<details>
<summary>BibTeX</summary>

```bibtex
@inproceedings{janardhanan2024pyrbd,
  title     = {{PyRBD}: An Open-Source Reliability Block Diagram Evaluation Tool},
  author    = {Janardhanan, Shakthivelu and Badnava, Sareh and Agarwal, Ritanshi and Mas-Machuca, Carmen},
  booktitle = {IEEE International Workshop Technical Committee on Communications Quality and Reliability (CQR)},
  pages     = {19--24},
  year      = {2024}
}

@inproceedings{janardhanan2025pyrbdpp,
  title     = {{PyRBD++}: An Open-Source Fast Reliability Block Diagram Evaluation Tool},
  author    = {Janardhanan, Shakthivelu and Chen, Yaxuan and Mas-Machuca, Carmen},
  booktitle = {International Workshop on Resilient Networks Design and Modeling (RNDM)},
  year      = {2025}
}

@inproceedings{janardhanan2025minimalpaths,
  title     = {Leveraging Minimal Path Sets for Reliability Block Diagram Evaluation},
  author    = {Janardhanan, Shakthivelu and Chen, Yaxuan and Kellerer, Wolfgang and Mas-Machuca, Carmen},
  booktitle = {IEEE Future Networks World Forum (FNWF)},
  year      = {2025},
  url       = {https://ieeexplore.ieee.org/document/11317672}
}

@misc{janardhanan2026fastmcs,
  title         = {{Fast-MCS}: A Scalable Open-Source Tool to Find Minimal Cut Sets},
  author        = {Janardhanan, Shakthivelu and Chen, Yaxuan and Kellerer, Wolfgang and Mas-Machuca, Carmen},
  year          = {2026},
  eprint        = {2602.16686},
  archivePrefix = {arXiv}
}

@article{rushdi2021cutsets,
  title   = {Derivation of Minimal Cutsets from Minimal Pathsets for a Multi-State System and Utilization of Both Sets in Checking Reliability Expressions},
  author  = {Rushdi, Ali Muhammad Ali and Amashah, Motaz Hussain},
  journal = {Journal of Engineering Research and Reports},
  volume  = {20},
  number  = {8},
  pages   = {22--33},
  year    = {2021}
}

@article{locks1978inverting,
  title   = {Inverting and Minimalizing Path Sets and Cut Sets},
  author  = {Locks, Mitchell O.},
  journal = {IEEE Transactions on Reliability},
  volume  = {R-27},
  number  = {2},
  pages   = {107--109},
  year    = {1978}
}
```

</details>

netavail is a Rust rewrite of the algorithms in [PyRBD](https://github.com/shakthij98/PyRBD),
[PyRBD++](https://github.com/shakthij98/PyRBD_plusplus), [PyRBD3](https://github.com/shakthij98/PyRBD3)
and [Fast-MCS](https://github.com/shakthij98/Fast-MCS). `shannon` and `path_product` are older methods
from the literature, kept for comparison.

## Development

| Folder | What is in it |
| --- | --- |
| `crates/netavail-core` | the algorithms |
| `crates/netavail-io` | file formats |
| `crates/netavail-cli` | the command line |
| `crates/netavail-wasm` | the browser build |
| `crates/netavail-py` | the Python package |

```sh
cargo build --release                 # build everything
cargo test --workspace                # run the tests
cargo run --release -p netavail-cli -- cuts Germany_17 0 16   # run the CLI without installing
```

`verify`, a command that `-h` does not list, runs every algorithm on a topology and checks the results
against the reference answers in a folder (`Pathset_*.csv`, `Mincutset_*.csv` and `Availability_*.csv`):

```sh
netavail verify tests/reference/Germany_17/topology.json tests/reference/Germany_17
```

## License

[MIT + No Capture License (MITNC-1.1)](https://github.com/the-shop/mitnc/tree/v1.1): MIT-style rights, commercial use included,
for everyone except an Excluded Party, which Section 2(a) defines by how an AI developer restricts its models.
This is source-available, not OSI open source.
Releases up to v0.3.0 stay under MITNC-1.0.
Parts ported from PyRBD++, PyRBD3 and Fast-MCS stay under the MIT License.
See [LICENSE](LICENSE).
