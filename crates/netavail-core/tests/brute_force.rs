//! Brute force on random small graphs: enumerates all 2^n node
//! states, so it does not depend on the old code.

use netavail_core::transform::to_link_graph;
use netavail_core::types::{NodeId, NodeSet, SetFamily, SetKind};
use netavail_core::{Graph, NoControl, ProbabilityMap, registry};
use proptest::prelude::*;

/// Node subsets are bit masks: bit v set means node v is in the set (or up).
type Mask = u32;

fn has(mask: Mask, v: NodeId) -> bool {
    mask >> v & 1 == 1
}

fn to_set(n: u32, mask: Mask) -> NodeSet {
    (0..n).filter(|&v| has(mask, v)).collect()
}

/// Whether `dst` is reachable from `src` through nodes in `up` only.
fn connected(g: &Graph, up: Mask, src: NodeId, dst: NodeId) -> bool {
    if !has(up, src) || !has(up, dst) {
        return false;
    }
    let mut seen: Mask = 1 << src;
    let mut stack = vec![src];
    while let Some(u) = stack.pop() {
        for &v in g.neighbors(u) {
            if has(up, v) && !has(seen, v) {
                seen |= 1 << v;
                stack.push(v);
            }
        }
    }
    has(seen, dst)
}

/// Sets that satisfy `ok` but lose it when any single node is removed.
/// `ok` must be monotone (supersets of a satisfying set also satisfy it).
fn minimal(n: u32, ok: impl Fn(Mask) -> bool) -> Vec<NodeSet> {
    (0..1 << n)
        .filter(|&s| ok(s) && (0..n).all(|v| !has(s, v) || !ok(s & !(1 << v))))
        .map(|s| to_set(n, s))
        .collect()
}

fn minimal_paths(g: &Graph, src: NodeId, dst: NodeId) -> Vec<NodeSet> {
    minimal(g.node_count(), |s| connected(g, s, src, dst))
}

/// Includes the single-node cuts {src} and {dst}, like the reference CSVs.
fn minimal_cuts(g: &Graph, src: NodeId, dst: NodeId) -> Vec<NodeSet> {
    let n = g.node_count();
    let all: Mask = (1 << n) - 1;
    let ends: Mask = 1 << src | 1 << dst;
    let mut cuts = minimal(n, |s| s & ends == 0 && !connected(g, all & !s, src, dst));
    cuts.extend([vec![src], vec![dst]]);
    cuts
}

/// Sum of the probabilities of all node states in which src reaches dst.
fn exact_availability(g: &Graph, src: NodeId, dst: NodeId, probs: &[f64]) -> f64 {
    let n = g.node_count();
    (0..1 << n)
        .filter(|&up| connected(g, up, src, dst))
        .map(|up| {
            (0..n)
                .map(|v| {
                    let p = probs[v as usize];
                    if has(up, v) { p } else { 1.0 - p }
                })
                .product::<f64>()
        })
        .sum()
}

/// Like `exact_availability`, but every edge can fail too (`edge_probs[i]` for edge i).
fn exact_availability_with_links(c: &Case, edge_probs: &[f64]) -> f64 {
    let (n, m) = (c.n, c.edges.len() as u32);
    let state_prob = |up: Mask, probs: &[f64]| {
        let p = |(i, &p): (usize, &f64)| if has(up, i as u32) { p } else { 1.0 - p };
        probs.iter().enumerate().map(p).product::<f64>()
    };
    let mut total = 0.0;
    for links_up in 0..1u32 << m {
        let up_edges: Vec<_> = (0..m)
            .filter(|&i| has(links_up, i))
            .map(|i| c.edges[i as usize])
            .collect();
        let g = Graph::from_edges(n, &up_edges).unwrap();
        let nodes = exact_availability(&g, c.src, c.dst, &c.probs);
        total += state_prob(links_up, edge_probs) * nodes;
    }
    total
}

fn family(kind: SetKind, src: NodeId, dst: NodeId, sets: Vec<NodeSet>) -> SetFamily {
    SetFamily {
        kind,
        src,
        dst,
        sets,
    }
}

/// Checks the oracle itself on a graph small enough to count by hand.
#[test]
fn brute_force_matches_hand_count_on_chorded_square() {
    let g = Graph::from_edges(4, &[(0, 3), (3, 2), (2, 1), (1, 0), (1, 3)]).unwrap();

    let paths = family(SetKind::Paths, 0, 2, minimal_paths(&g, 0, 2));
    let cuts = family(SetKind::Cuts, 0, 2, minimal_cuts(&g, 0, 2));
    let avail = exact_availability(&g, 0, 2, &[0.9, 0.8, 0.9, 0.7]);

    assert_eq!(paths.normalize().sets, vec![vec![0, 1, 2], vec![0, 2, 3]]);
    assert_eq!(cuts.normalize().sets, vec![vec![0], vec![2], vec![1, 3]]);
    // p0 * p2 * (1 - q1 * q3)
    assert!(
        (avail - 0.9 * 0.9 * (1.0 - 0.2 * 0.3)).abs() < 1e-15,
        "{avail}"
    );
}

#[derive(Clone, Debug)]
struct Case {
    n: u32,
    edges: Vec<(NodeId, NodeId)>,
    src: NodeId,
    dst: NodeId,
    probs: Vec<f64>,
}

/// A connected graph (random spanning tree plus random extra edges, shuffled),
/// one random node pair and a random availability per node.
fn case() -> impl Strategy<Value = Case> {
    case_up_to(12)
}

fn case_up_to(max_n: u32) -> impl Strategy<Value = Case> {
    (2u32..=max_n, 0.0..0.6f64).prop_flat_map(|(n, density)| {
        let parents: Vec<_> = (1..n).map(|v| 0..v).collect();
        let pairs = (n * (n - 1) / 2) as usize;
        (
            parents,
            prop::collection::vec(prop::bool::weighted(density), pairs),
            0..n,
            0..n - 1,
            prop::collection::vec(0.5..1.0f64, n as usize),
        )
            .prop_flat_map(move |(parents, extra, src, dst, probs)| {
                let mut edges: Vec<_> = (1..n).map(|v| (parents[v as usize - 1], v)).collect();
                let all_pairs = (0..n).flat_map(|u| (u + 1..n).map(move |v| (u, v)));
                for ((u, v), add) in all_pairs.zip(extra) {
                    if add && parents[v as usize - 1] != u {
                        edges.push((u, v));
                    }
                }
                let dst = if dst >= src { dst + 1 } else { dst };
                Just(edges).prop_shuffle().prop_map(move |edges| Case {
                    n,
                    edges,
                    src,
                    dst,
                    probs: probs.clone(),
                })
            })
    })
}

proptest! {
    #[test]
    fn path_algorithms_find_exactly_the_minimal_path_sets(c in case()) {
        let g = Graph::from_edges(c.n, &c.edges).unwrap();
        let expected = family(SetKind::Paths, c.src, c.dst, minimal_paths(&g, c.src, c.dst));

        for algo in registry::path_algorithms() {
            let actual = algo.find(&g, c.src, c.dst, &NoControl).unwrap();
            prop_assert_eq!(&actual.normalize(), &expected.normalize(), "{}", algo.info().id);
        }
    }

    #[test]
    fn cut_algorithms_find_exactly_the_minimal_cut_sets(c in case()) {
        let g = Graph::from_edges(c.n, &c.edges).unwrap();
        let paths = family(SetKind::Paths, c.src, c.dst, minimal_paths(&g, c.src, c.dst));
        let expected = family(SetKind::Cuts, c.src, c.dst, minimal_cuts(&g, c.src, c.dst));

        for algo in registry::cut_algorithms() {
            let actual = algo.from_paths(&paths, &NoControl).unwrap();
            prop_assert_eq!(&actual.normalize(), &expected.normalize(), "{}", algo.info().id);
        }
    }

    #[test]
    fn availability_algorithms_match_exact_availability(c in case()) {
        let g = Graph::from_edges(c.n, &c.edges).unwrap();
        let exact = exact_availability(&g, c.src, c.dst, &c.probs);
        let probs = ProbabilityMap::from_nodes(&c.probs);

        for algo in registry::availability_algorithms() {
            let sets = match algo.input() {
                SetKind::Paths => minimal_paths(&g, c.src, c.dst),
                SetKind::Cuts => minimal_cuts(&g, c.src, c.dst),
            };
            let input = family(algo.input(), c.src, c.dst, sets);
            let avail = algo.prepare(&input, &NoControl).unwrap().evaluate(&probs);
            prop_assert!((avail - exact).abs() < 1e-12, "{}: {} vs {}", algo.info().id, avail, exact);
        }
    }
}

/// Without any path every cut algorithm returns the empty cut, so availability is 0.
#[test]
fn disconnected_pair_has_zero_availability() {
    let g = Graph::from_edges(4, &[(0, 1), (2, 3)]).unwrap();
    let probs = ProbabilityMap::from_nodes(&[0.9; 4]);

    for path_algo in registry::path_algorithms() {
        let paths = path_algo.find(&g, 0, 3, &NoControl).unwrap();
        for cut_algo in registry::cut_algorithms() {
            let cuts = cut_algo.from_paths(&paths, &NoControl).unwrap();
            assert_eq!(
                cuts.sets,
                vec![Vec::<NodeId>::new()],
                "{}",
                cut_algo.info().id
            );
            for avail_algo in registry::availability_algorithms() {
                let input = match avail_algo.input() {
                    SetKind::Paths => &paths,
                    SetKind::Cuts => &cuts,
                };
                let avail = avail_algo
                    .prepare(input, &NoControl)
                    .unwrap()
                    .evaluate(&probs);
                assert_eq!(avail, 0.0, "{}", avail_algo.info().id);
            }
        }
    }
}

/// Up to 5 nodes and 10 edges, so at most 2^15 node and link states.
fn link_case() -> impl Strategy<Value = (Case, Vec<f64>)> {
    case_up_to(5).prop_flat_map(|c| {
        let m = c.edges.len();
        (Just(c), prop::collection::vec(0.5..1.0f64, m))
    })
}

proptest! {
    #[test]
    fn link_graph_matches_exact_availability_with_link_failures((c, edge_probs) in link_case()) {
        let exact = exact_availability_with_links(&c, &edge_probs);
        let g = to_link_graph(c.n, &c.edges).unwrap();
        let probs = ProbabilityMap::from_nodes(&[c.probs.clone(), edge_probs].concat());

        for path_algo in registry::path_algorithms() {
            let paths = path_algo.find(&g, c.src, c.dst, &NoControl).unwrap();
            for cut_algo in registry::cut_algorithms() {
                let cuts = cut_algo.from_paths(&paths, &NoControl).unwrap();
                for avail_algo in registry::availability_algorithms() {
                    let input = match avail_algo.input() {
                        SetKind::Paths => &paths,
                        SetKind::Cuts => &cuts,
                    };
                    let avail = avail_algo.prepare(input, &NoControl).unwrap().evaluate(&probs);
                    let ids = format!("{}+{}", cut_algo.info().id, avail_algo.info().id);
                    prop_assert!((avail - exact).abs() < 1e-12, "{}: {} vs {}", ids, avail, exact);
                }
            }
        }
    }
}

proptest! {
    /// With every probability 0 or 1 a formula is a truth value, so it can be checked per state.
    #[test]
    fn formulas_hold_exactly_in_the_connected_states_with_one_term_at_a_time(c in case_up_to(7)) {
        let g = Graph::from_edges(c.n, &c.edges).unwrap();
        let paths = family(SetKind::Paths, c.src, c.dst, minimal_paths(&g, c.src, c.dst));
        let cuts = family(SetKind::Cuts, c.src, c.dst, minimal_cuts(&g, c.src, c.dst));
        let probs = ProbabilityMap::from_nodes(&c.probs);

        for algo in registry::availability_algorithms() {
            let id = algo.info().id;
            let sets = if algo.input() == SetKind::Paths { &paths } else { &cuts };
            let prepared = algo.prepare(sets, &NoControl).unwrap();
            let formula = prepared.formula();

            let (got, expected) = (formula.evaluate(&probs), prepared.evaluate(&probs));
            prop_assert!((got - expected).abs() <= 1e-12, "{id}: {got} vs {expected}");
            for up in 0..1 << c.n {
                let state: Vec<f64> = (0..c.n).map(|v| f64::from(u8::from(has(up, v)))).collect();
                let state = ProbabilityMap::from_nodes(&state);
                let truth = f64::from(u8::from(connected(&g, up, c.src, c.dst)));
                prop_assert_eq!(formula.evaluate(&state), truth, "{} in state {:b}", id, up);
                prop_assert!(formula.total(&state) <= 1.0, "{id}: terms overlap in state {up:b}");
            }
        }
    }
}
