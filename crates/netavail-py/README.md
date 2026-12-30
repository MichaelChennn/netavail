# netavail

netavail tells you how likely it is that two nodes in a network can still reach each other
when nodes and links can fail. It finds the minimal path sets and minimal cut sets between
the two nodes, then computes the availability from them. The algorithms run in Rust.

```sh
pip install netavail
```

Wheels are ready for Linux (glibc), macOS and Windows, on Python 3.10 and later.
To pass networkx graphs, install `netavail[networkx]`.

## Use

`Germany_17` is one of the 18 built-in networks; `netavail.topologies()` lists them.

```python
import netavail

netavail.evaluate_availability("Germany_17", 0.99, src=0, dst=16)
# (0, 16, 0.9799952847497309)

netavail.minimalpaths("Germany_17", 0, 16)
# [['0', '13', '1', '5', '9', '16'], ['0', '14', '9', '16'], ...]

netavail.minimalcuts("Germany_17", 0, 16)  # the same for cut sets
```

Leave out `src` and `dst` for every pair. With a networkx graph, results use its own nodes:

```python
import networkx as nx

G = nx.cycle_graph(4)
netavail.evaluate_availability(G, {0: 1.0, 1: 0.9, 2: 1.0, 3: 0.9}, src=0, dst=2)
# (0, 2, 0.99)
```

The first argument can also be the path of a
[topology JSON file](https://michaelchennn.github.io/netavail/docs/#your-own-topology).

- `link_prob=0.999` lets links fail too.
- A list of probabilities gives one availability for each.
- `netavail.bench("Germany_17", ["path_sdp", "cut_disjoint"])` times algorithms and checks that they agree.
- `netavail.algorithms()` lists the algorithms.

## License

[MIT + No Capture License (MITNC-1.1)](https://github.com/MichaelChennn/netavail/blob/main/LICENSE):
source-available, not OSI open source.
