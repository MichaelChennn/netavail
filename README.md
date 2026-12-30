<p align="center">
  <img src="./assets/readme/hero.svg" width="100%"
       alt="netavail: how likely two nodes in a network can still reach each other. Shown on the Germany_17 network, node 0 to 16.">
</p>

[![CI](https://github.com/MichaelChennn/netavail/actions/workflows/ci.yml/badge.svg)](https://github.com/MichaelChennn/netavail/actions/workflows/ci.yml)
[![License: MITNC-1.1](https://img.shields.io/badge/license-MITNC--1.1-red.svg)](LICENSE)

netavail tells you how likely it is that two nodes in a network can still reach each other
when nodes and links can fail. It finds the minimal path sets and minimal cut sets between
the two nodes, then computes the availability from them.

<p align="center">
  <img src="./assets/readme/concepts.svg" width="100%"
       alt="A five-node network from S to D. Path sets: {S,a,D} and {S,b,c,D}. Cut sets: {S}, {D}, {a,b}, {a,c}. With every node up with probability 0.9, S reaches D with probability 0.79461.">
</p>

- 18 real networks are built in, so you can try it without writing any files.
- 10 algorithms to pick from, and a `bench` command to compare their speed and results.
- Nodes and links can each have their own probability of being up.

**Web page:** <https://michaelchennn.github.io/netavail/>

**Docs:** <https://michaelchennn.github.io/netavail/docs/>

## Install

On Linux or macOS:

```sh
curl -LsSf https://michaelchennn.github.io/netavail/install.sh | sh
```

On Windows, in PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://michaelchennn.github.io/netavail/install.ps1 | iex"
```

This puts `netavail` in `~/.local/bin`. Check it with `netavail -h`.
You can also download it yourself from the
[Releases page](https://github.com/MichaelChennn/netavail/releases/latest).

### Build with Cargo

Or build it with Rust. If you don't have Rust, get it from <https://rustup.rs>. Then run:

```sh
cargo install --git https://github.com/MichaelChennn/netavail netavail-cli --locked
```

This puts a `netavail` command on your PATH.

## Quick start

All examples use `Germany_17`, a network that comes with netavail, so you need no files.
Nodes are given by their id or label. Each command also prints how long it took on the
first line (to stderr); it is left out below.

### Availability of one pair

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

Each row: if every node is up with probability `p`, node 0 reaches node 16 with this
probability. Pick your own values with `--p 0.95,0.995`.

To see where such a number comes from, `expr` lists the path or cut sets, the formula made from
them, and the formula with the numbers put in:

```sh
netavail expr Germany_17 0 16 --p 0.9
```

### Cut sets of one pair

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

Each line is one minimal cut set: if all nodes in it fail, node 0 can't reach node 16.
`[0]` and `[16]` are the two end nodes themselves. `paths` works the same way and lists
the minimal path sets.

### Every pair, saved as CSV

Leave out the two nodes to compute every pair:

```sh
netavail avail Germany_17 --out availability.csv
```

`availability.csv` then has one row per pair and one column per `p`:

```text
source,target,0.9 Availability,0.99 Availability,0.999 Availability,0.9999 Availability
0,1,0.806682969,0.9800951965347906,0.998000995019965,0.9998000099950021
0,2,0.81,0.9801,0.998001,0.9998000100000001
```

### Text, CSV or JSON

`paths`, `cuts` and `avail` take `--format text`, `csv` or `json`. The result goes to the
terminal, or to the file given with `--out`. Without `--format`, you get text in the terminal
and CSV with `--out`. JSON looks the same for one pair and for every pair, and keeps the full
precision:

```sh
netavail avail Germany_17 0 16 --p 0.9,0.99 --format json
```

```json
{"topology":"Germany_17","kind":"avail","algo":"path_sdp","cut_algo":null,"p":[0.9,0.99],"link_prob":null,"pairs":[{"src":"0","dst":"16","availability":[0.7974173790000001,0.9799952847497309]}]}
```

`paths` and `cuts` give each pair a `sets` list of node ids in place of `availability`. A pair
that failed has an `error` field. Pipe the output through `jq` to read it more easily.

Every command and option is in the [CLI reference](https://michaelchennn.github.io/netavail/docs/cli/).

## Example topologies

These 18 networks come with netavail. Use the name anywhere a topology file goes.
Where the places are known, you can use their names for the nodes:
`netavail avail Germany_17 Berlin Cologne`.
`netavail topologies` prints this list too.

<details>
<summary>All 18 topologies</summary>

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

</details>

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

## Your own topology

Write your network as a JSON file and pass its path instead of a name:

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

| Field              | Needed | What it is                                                    |
| ------------------ | ------ | ------------------------------------------------------------- |
| `name`             | no     | Name shown in the output.                                     |
| `version`          | no     | Format version. Only `1` exists.                              |
| `nodes[].id`       | yes    | Unique id of the node, as a string.                           |
| `nodes[].label`    | no     | A readable name. You can use it instead of the id.            |
| `nodes[].prob`     | no     | Probability that the node is up. Default 1 (never fails).     |
| `nodes[].x`, `.y`  | no     | Position for drawing. No result depends on it.                |
| `edges[].source`   | yes    | Id of one end.                                                |
| `edges[].target`   | yes    | Id of the other end. Edges have no direction.                 |
| `edges[].prob`     | no     | Probability that the link is up. Default 1 (never fails).     |

The `prob` fields are only used when you ask for them. By default every node gets the same
p from `--p`, and links never fail. To use the file's values:

```sh
netavail avail tiny.json Berlin c --p file --link-prob file
```

```text
p        availability
file     0.9395595000
```

## Compare algorithms

netavail has several algorithms for each step. `netavail algorithms` lists them, and
`--algo` picks one. `bench` runs some of them on every pair and times them:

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

How to read it:

- `kind`: what the algorithm computes: `paths`, `cuts` or `avail` (availability).
- `total ms`: time for all pairs, the sum of the stage columns after it.
- `paths ms`, `cuts ms`: time to find the path sets and the cut sets.
- `prepare ms`, `evaluate ms`: for availability, time to turn the sets into a formula and
  to fill in each `p`. A `-` means the algorithm doesn't use that stage.
- `result`: the first algorithm of each kind is the `reference`; the others say `same` if
  they gave the same answer for every pair, or which pairs differ.

## Python

The Python package runs the same Rust code. It needs Python 3.10 or later:

```sh
pip install netavail
```

```python
import netavail

netavail.evaluate_availability("Germany_17", 0.99, src=0, dst=16)
# (0, 16, 0.9799952847497309)
netavail.minimalcuts("Germany_17", 0, 16)
```

It also takes networkx graphs (`pip install "netavail[networkx]"`). See the
[Python docs](https://michaelchennn.github.io/netavail/docs/python/).

## For developers

The code is a Rust workspace: the algorithms are in `crates/netavail-core`, file formats in
`crates/netavail-io`, the command line in `crates/netavail-cli`, the browser build in
`crates/netavail-wasm`, and the Python package in `crates/netavail-py`.

```sh
cargo build --release                 # build everything
cargo test --workspace                # run the tests
cargo run --release -p netavail-cli -- cuts Germany_17 0 16   # run the CLI without installing
```

`verify` is a hidden command that runs every algorithm on a topology and checks the results
against reference answers (the `Pathset_*.csv`, `Mincutset_*.csv` and `Availability_*.csv`
files in a folder):

```sh
netavail verify tests/reference/Germany_17/topology.json tests/reference/Germany_17
```

## Origin and citing

netavail is a Rust rewrite of the algorithms from these open-source tools:

- [PyRBD](https://github.com/shakthij98/PyRBD)
- [PyRBD++](https://github.com/shakthij98/PyRBD_plusplus)
- [PyRBD3](https://github.com/shakthij98/PyRBD3)
- [Fast-MCS](https://github.com/shakthij98/Fast-MCS)

`shannon` and `path_product` are older methods from the literature, kept for comparison.

If you use netavail in research, please cite the paper behind each algorithm you use:

| Algorithm | Paper | BibTeX key |
|---|---|---|
| `dfs` | Leveraging Minimal Path Sets (FNWF 2025) | `janardhanan2025minimalpaths` |
| `decision_tree` | Fast-MCS (arXiv 2026) | `janardhanan2026fastmcs` |
| `shannon` | Rushdi and Amashah (2021) | `rushdi2021cutsets` |
| `path_product` | Locks (1978) | `locks1978inverting` |
| `combination` | PyRBD (CQR 2024) | `janardhanan2024pyrbd` |
| `combination_bits` | PyRBD++ (RNDM 2025) | `janardhanan2025pyrbdpp` |
| `cut_disjoint` | PyRBD++ (RNDM 2025) | `janardhanan2025pyrbdpp` |
| `path_disjoint`, `path_sdp`, `path_sdp_parallel` | Leveraging Minimal Path Sets (FNWF 2025) | `janardhanan2025minimalpaths` |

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

## License

[MIT + No Capture License (MITNC-1.1)](https://github.com/the-shop/mitnc/tree/v1.1): MIT-style rights, commercial use included,
for everyone except an Excluded Party, which Section 2(a) defines by how an AI developer restricts its models.
This is source-available, not OSI open source.
Releases up to v0.3.0 stay under MITNC-1.0.
Parts ported from PyRBD++, PyRBD3 and Fast-MCS stay under the MIT License.
See [LICENSE](LICENSE).
