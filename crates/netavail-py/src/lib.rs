//! The `netavail._netavail` extension module; the package in `python/netavail` wraps it.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Instant;

use netavail_core::registry::{self, AlgoInfo};
use netavail_core::types::{NodeId, SetFamily, SetKind};
use netavail_core::{
    Cache, Error, NoControl, Plan, ProbabilityMap, all_pairs, map_pairs, run_pair_cached,
};
use netavail_io::bench::{Entry, Run, fastest, references, verdict};
use netavail_io::examples;
use netavail_io::explain::{Limit, explain};
use netavail_io::reference::read_sets_with;
use netavail_io::results::sets_csv;
use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::types::PyDict;

fn value_error(e: impl ToString) -> PyErr {
    PyValueError::new_err(e.to_string())
}

/// A network topology in netavail's topology JSON.
#[pyclass(frozen, module = "netavail")]
struct Topology {
    inner: netavail_io::Topology,
}

#[pymethods]
impl Topology {
    #[staticmethod]
    fn from_json(text: &str) -> PyResult<Topology> {
        let inner = netavail_io::Topology::from_json(text).map_err(value_error)?;
        Ok(Topology { inner })
    }

    #[staticmethod]
    fn from_file(path: PathBuf) -> PyResult<Topology> {
        Topology::from_json(&std::fs::read_to_string(path)?)
    }

    /// A built-in example topology, by name, ignoring case.
    #[staticmethod]
    fn builtin(name: &str) -> PyResult<Topology> {
        let example = examples::find(name).ok_or_else(|| {
            value_error(format!(
                "no built-in topology named {name:?}; netavail.topologies() lists them"
            ))
        })?;
        Ok(Topology {
            inner: example.topology(),
        })
    }

    fn to_json(&self) -> String {
        self.inner.to_json()
    }

    #[getter]
    fn name(&self) -> &str {
        self.inner.name()
    }

    /// Node ids, in file order.
    #[getter]
    fn nodes(&self) -> Vec<&str> {
        self.inner.ids()
    }

    /// Node labels, in the order of `nodes`.
    #[getter]
    fn labels(&self) -> Vec<&str> {
        self.inner
            .nodes()
            .iter()
            .map(|n| n.label.as_str())
            .collect()
    }

    /// Edges as pairs of node ids.
    #[getter]
    fn edges(&self) -> Vec<(&str, &str)> {
        let ids = self.inner.ids();
        self.inner
            .edges()
            .iter()
            .map(|e| (ids[e.source as usize], ids[e.target as usize]))
            .collect()
    }

    fn __repr__(&self) -> String {
        let (n, m) = (self.inner.nodes().len(), self.inner.edges().len());
        format!("<Topology {} with {n} nodes, {m} edges>", self.inner.name())
    }
}

impl Topology {
    fn node(&self, name: &str) -> PyResult<NodeId> {
        self.inner
            .find_node(name)
            .ok_or_else(|| value_error(format!("no node {name:?} in {}", self.inner.name())))
    }

    /// The given pairs, or every pair i < j if `None`.
    fn pairs(&self, pairs: Option<Vec<(String, String)>>) -> PyResult<Vec<(NodeId, NodeId)>> {
        let Some(pairs) = pairs else {
            return Ok(all_pairs(self.inner.nodes().len() as u32));
        };
        pairs
            .iter()
            .map(|(src, dst)| {
                let (src, dst) = (self.node(src)?, self.node(dst)?);
                match src == dst {
                    true => Err(value_error("src and dst must be different nodes")),
                    false => Ok((src, dst)),
                }
            })
            .collect()
    }
}

/// Node availabilities: one p, `"file"` for each node's `prob`, or a dict by node id or label.
#[derive(FromPyObject)]
enum NodeProbs {
    Uniform(f64),
    Named(String),
    PerNode(HashMap<String, f64>),
}

/// Link availabilities: one p or `"file"`.
#[derive(FromPyObject)]
enum LinkProbs {
    Uniform(f64),
    Named(String),
}

fn check(p: f64) -> PyResult<f64> {
    match (0.0..=1.0).contains(&p) {
        true => Ok(p),
        false => Err(value_error(format!("probability {p} is outside [0, 1]"))),
    }
}

fn file(name: &str) -> PyResult<()> {
    match name {
        "file" => Ok(()),
        _ => Err(value_error(format!(
            "expected a probability or \"file\", got {name:?}"
        ))),
    }
}

/// One probability per node, then, with `links`, one per edge as in the link graph.
fn scenario(
    topo: &Topology,
    nodes: &NodeProbs,
    links: Option<&LinkProbs>,
) -> PyResult<ProbabilityMap> {
    let t = &topo.inner;
    let mut probs: Vec<f64> = match nodes {
        NodeProbs::Uniform(p) => vec![check(*p)?; t.nodes().len()],
        NodeProbs::Named(name) => {
            file(name)?;
            t.nodes().iter().map(|n| n.prob).collect()
        }
        NodeProbs::PerNode(map) => {
            let mut probs = vec![None; t.nodes().len()];
            for (name, p) in map {
                probs[topo.node(name)? as usize] = Some(check(*p)?);
            }
            let ids = t.ids();
            let missing: Vec<&str> = (0..probs.len())
                .filter(|&i| probs[i].is_none())
                .map(|i| ids[i])
                .collect();
            if !missing.is_empty() {
                return Err(value_error(format!(
                    "nodes_probabilities is missing nodes {missing:?}"
                )));
            }
            probs.into_iter().flatten().collect()
        }
    };
    match links {
        Some(LinkProbs::Uniform(p)) => probs.extend(vec![check(*p)?; t.edges().len()]),
        Some(LinkProbs::Named(name)) => {
            file(name)?;
            probs.extend(t.edges().iter().map(|e| e.prob));
        }
        None => {}
    }
    Ok(ProbabilityMap::from_nodes(&probs))
}

/// Runs `f` on a pool of `threads` threads, or on rayon's global pool if `None`.
fn with_threads<T: Send>(threads: Option<usize>, f: impl FnOnce() -> T + Send) -> PyResult<T> {
    match threads {
        None => Ok(f()),
        Some(0) => Err(value_error("threads must be at least 1")),
        Some(n) => {
            let pool = rayon::ThreadPoolBuilder::new()
                .num_threads(n)
                .build()
                .map_err(value_error)?;
            Ok(pool.install(f))
        }
    }
}

/// The first error of a batch, naming its pair.
fn first_error<T>(
    topo: &Topology,
    results: Vec<((NodeId, NodeId), Result<T, Error>)>,
) -> PyResult<Vec<(String, String, T)>> {
    let ids = topo.inner.ids();
    results
        .into_iter()
        .map(|((src, dst), r)| {
            let (src, dst) = (ids[src as usize], ids[dst as usize]);
            match r {
                Ok(v) => Ok((src.to_string(), dst.to_string(), v)),
                Err(e) => Err(value_error(format!("{src} -> {dst}: {e}"))),
            }
        })
        .collect()
}

/// Sets of one pair, each a list of node ids.
type NamedSets = Vec<Vec<String>>;

/// Path or cut sets of each pair, as lists of node ids.
#[pyfunction]
#[pyo3(signature = (topology, pairs, kind, algorithm, threads = None))]
fn sets(
    py: Python<'_>,
    topology: &Topology,
    pairs: Option<Vec<(String, String)>>,
    kind: &str,
    algorithm: &str,
    threads: Option<usize>,
) -> PyResult<Vec<(String, String, NamedSets)>> {
    let unknown = |what| value_error(format!("unknown {what} algorithm {algorithm:?}"));
    let dfs = registry::find_path("dfs").expect("dfs is registered");
    let plan = match kind {
        "paths" => Plan::new(
            registry::find_path(algorithm).ok_or_else(|| unknown("path"))?,
            None,
            None,
        ),
        "cuts" => Plan::new(
            dfs,
            Some(registry::find_cut(algorithm).ok_or_else(|| unknown("cut"))?),
            None,
        ),
        _ => return Err(value_error(format!("unknown set kind {kind:?}"))),
    }
    .map_err(value_error)?;
    let pairs = topology.pairs(pairs)?;
    let g = topology.inner.graph();
    let fingerprint = g.fingerprint();
    let run = || {
        map_pairs(&pairs, &NoControl, |src, dst| {
            let mut cache = Cache::for_fingerprint(fingerprint);
            let result = run_pair_cached(&plan, g, src, dst, &[], &NoControl, &mut cache);
            if let Some(e) = result.error {
                return ((src, dst), Err(e));
            }
            let keys = plan.keys(cache.graph(), src, dst);
            let family: &SetFamily = match keys.cuts {
                Some(k) => cache.cuts(&k),
                None => cache.paths(&keys.paths),
            }
            .expect("a pair without an error has its sets");
            ((src, dst), Ok(family.sets.clone()))
        })
    };
    let results = py.detach(|| with_threads(threads, run))?;
    let ids = topology.inner.ids();
    let named = |sets: Vec<Vec<NodeId>>| -> NamedSets {
        sets.iter()
            .map(|s| s.iter().map(|&n| ids[n as usize].to_string()).collect())
            .collect()
    };
    Ok(first_error(topology, results)?
        .into_iter()
        .map(|(src, dst, sets)| (src, dst, named(sets)))
        .collect())
}

/// One scenario per entry of `nodes`.
fn scenarios(
    topo: &Topology,
    nodes: &[NodeProbs],
    links: Option<&LinkProbs>,
) -> PyResult<Vec<ProbabilityMap>> {
    nodes.iter().map(|n| scenario(topo, n, links)).collect()
}

/// Availability of each pair, one value per entry of `nodes`;
/// with `link_prob`, links can fail too.
#[pyfunction]
#[pyo3(signature = (topology, pairs, nodes, algorithm, cut_algorithm = "decision_tree", link_prob = None, threads = None))]
#[allow(clippy::too_many_arguments)] // mirrors the Python keyword arguments
fn availability(
    py: Python<'_>,
    topology: &Topology,
    pairs: Option<Vec<(String, String)>>,
    nodes: Vec<NodeProbs>,
    algorithm: &str,
    cut_algorithm: &str,
    link_prob: Option<LinkProbs>,
    threads: Option<usize>,
) -> PyResult<Vec<(String, String, Vec<f64>)>> {
    let avail = registry::find_availability(algorithm)
        .ok_or_else(|| value_error(format!("unknown availability algorithm {algorithm:?}")))?;
    let cuts = match avail.input() {
        SetKind::Cuts => Some(
            registry::find_cut(cut_algorithm)
                .ok_or_else(|| value_error(format!("unknown cut algorithm {cut_algorithm:?}")))?,
        ),
        SetKind::Paths => None,
    };
    let dfs = registry::find_path("dfs").expect("dfs is registered");
    let plan = Plan::new(dfs, cuts, Some(avail)).map_err(value_error)?;
    let pairs = topology.pairs(pairs)?;
    // With link failures, edge i is node n + i of the link graph
    let link_graph;
    let g = match link_prob {
        Some(_) => {
            link_graph = topology.inner.link_graph();
            &link_graph
        }
        None => topology.inner.graph(),
    };
    let scenarios = scenarios(topology, &nodes, link_prob.as_ref())?;
    let fingerprint = g.fingerprint();
    let run = || {
        map_pairs(&pairs, &NoControl, |src, dst| {
            let mut cache = Cache::for_fingerprint(fingerprint);
            let result = run_pair_cached(&plan, g, src, dst, &scenarios, &NoControl, &mut cache);
            let a = match result.error {
                Some(e) => Err(e),
                None => Ok(result.availability),
            };
            ((src, dst), a)
        })
    };
    let results = py.detach(|| with_threads(threads, run))?;
    first_error(topology, results)
}

/// How one pair's availability is computed, as text; see `netavail_io::explain`.
#[pyfunction]
#[pyo3(signature = (topology, src, dst, algorithm, nodes, cut_algorithm = "decision_tree", max_terms = None))]
#[allow(clippy::too_many_arguments)] // mirrors the Python keyword arguments
fn expression(
    py: Python<'_>,
    topology: &Topology,
    src: String,
    dst: String,
    algorithm: &str,
    nodes: NodeProbs,
    cut_algorithm: &str,
    max_terms: Option<usize>,
) -> PyResult<String> {
    let avail = registry::find_availability(algorithm)
        .ok_or_else(|| value_error(format!("unknown availability algorithm {algorithm:?}")))?;
    let cuts = registry::find_cut(cut_algorithm)
        .ok_or_else(|| value_error(format!("unknown cut algorithm {cut_algorithm:?}")))?;
    let pair = topology.pairs(Some(vec![(src, dst)]))?[0];
    let p = scenario(topology, &nodes, None)?;
    let limit = max_terms.map(|count| Limit {
        count,
        see_all: "pass max_terms=None",
    });
    py.detach(|| explain(&topology.inner, pair, avail, cuts, &p, limit, &NoControl))
        .map_err(value_error)
}

fn clock() -> f64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_secs_f64() * 1e3
}

/// Times `algorithms` on each pair and compares each with the first of its kind.
/// One dict per algorithm; with `per_pair`, each also has the times of every pair.
#[pyfunction]
#[pyo3(name = "bench", signature = (topology, pairs, nodes, algorithms, cut_algorithm = "decision_tree", repeat = 1, threads = Some(1), per_pair = false))]
#[allow(clippy::too_many_arguments)] // mirrors the Python keyword arguments
fn bench_algorithms<'py>(
    py: Python<'py>,
    topology: &Topology,
    pairs: Option<Vec<(String, String)>>,
    nodes: Vec<NodeProbs>,
    algorithms: Vec<String>,
    cut_algorithm: &str,
    repeat: u32,
    threads: Option<usize>,
    per_pair: bool,
) -> PyResult<Vec<Bound<'py, PyDict>>> {
    let entries = algorithms
        .iter()
        .map(|id| Entry::new(id, cut_algorithm).map_err(value_error))
        .collect::<PyResult<Vec<_>>>()?;
    let scenarios = scenarios(topology, &nodes, None)?;
    let pairs = topology.pairs(pairs)?;
    let g = topology.inner.graph();
    let run_all = || {
        entries
            .iter()
            .map(|e| fastest(e, g, &pairs, &scenarios, repeat, &clock, &NoControl))
            .collect::<Option<Vec<Run>>>()
            .expect("NoControl never cancels")
    };
    let runs = py.detach(|| with_threads(threads, run_all))?;

    let ids = topology.inner.ids();
    let pair_ids = |i: usize| {
        let (s, d) = pairs[i];
        (ids[s as usize], ids[d as usize])
    };
    let mut out = Vec::new();
    for ((e, run), reference) in entries.iter().zip(&runs).zip(references(&entries)) {
        let v = verdict(run, reference.map(|r| &runs[r]));
        let d = PyDict::new(py);
        d.set_item("algorithm", e.id)?;
        d.set_item("kind", e.kind.name())?;
        d.set_item("cut_algorithm", e.cut_algo)?;
        d.set_item("pairs", pairs.len())?;
        d.set_item("total_ms", run.total_ms())?;
        let s = run.stages();
        d.set_item("paths_ms", s.paths_ms)?;
        d.set_item("cuts_ms", s.cuts_ms)?;
        d.set_item("prepare_ms", s.prepare_ms)?;
        d.set_item("evaluate_ms", s.evaluate_ms)?;
        let result = match (v.reference, v.differing.is_empty()) {
            (true, _) => "reference",
            (false, true) => "same",
            (false, false) => "differs",
        };
        d.set_item("result", result)?;
        d.set_item("differing_pairs", v.differing.len())?;
        d.set_item(
            "first_difference",
            v.differing.first().map(|&i| pair_ids(i)),
        )?;
        d.set_item("failed_pairs", v.failed)?;
        if per_pair {
            let times = run
                .reports
                .iter()
                .enumerate()
                .map(|(i, r)| {
                    let (src, dst) = pair_ids(i);
                    let t = PyDict::new(py);
                    t.set_item("src", src)?;
                    t.set_item("dst", dst)?;
                    t.set_item("paths_ms", r.times.paths_ms)?;
                    t.set_item("cuts_ms", r.times.cuts_ms)?;
                    t.set_item("prepare_ms", r.times.prepare_ms)?;
                    t.set_item("evaluate_ms", r.times.evaluate_ms)?;
                    t.set_item("error", r.result.error.as_ref().map(|e| e.to_string()))?;
                    Ok(t)
                })
                .collect::<PyResult<Vec<_>>>()?;
            d.set_item("times", times)?;
        }
        out.push(d);
    }
    Ok(out)
}

fn set_kind(kind: &str) -> PyResult<SetKind> {
    match kind {
        "paths" => Ok(SetKind::Paths),
        "cuts" => Ok(SetKind::Cuts),
        _ => Err(value_error(format!("unknown set kind {kind:?}"))),
    }
}

/// Rows of a set CSV, nodes as written in the file.
#[pyfunction]
fn read_sets(text: &str, kind: &str) -> PyResult<Vec<(String, String, NamedSets)>> {
    // Number the ids in order of appearance, then map back
    let ids = std::cell::RefCell::new(Vec::<String>::new());
    let node = |id: &str| -> Result<NodeId, String> {
        let mut ids = ids.borrow_mut();
        let i = ids.iter().position(|x| x == id).unwrap_or_else(|| {
            ids.push(id.to_string());
            ids.len() - 1
        });
        Ok(i as NodeId)
    };
    let families = read_sets_with(text, set_kind(kind)?, &node).map_err(value_error)?;
    let ids = ids.into_inner();
    let id = |n: NodeId| ids[n as usize].clone();
    Ok(families
        .into_iter()
        .map(|f| {
            let sets = f
                .sets
                .iter()
                .map(|s| s.iter().map(|&n| id(n)).collect())
                .collect();
            (id(f.src), id(f.dst), sets)
        })
        .collect())
}

/// A set CSV from rows of (src, dst, sets), nodes written as given.
#[pyfunction]
fn write_sets(rows: Vec<(String, String, NamedSets)>, kind: &str) -> PyResult<String> {
    let kind = set_kind(kind)?;
    let mut ids: Vec<String> = Vec::new();
    let mut index: HashMap<String, NodeId> = HashMap::new();
    let mut node = |id: &str| -> PyResult<NodeId> {
        if id.contains([',', '[', ']']) {
            return Err(value_error(format!("node id {id:?} has , [ or ]")));
        }
        Ok(*index.entry(id.to_string()).or_insert_with(|| {
            ids.push(id.to_string());
            (ids.len() - 1) as NodeId
        }))
    };
    let mut families = Vec::new();
    for (src, dst, sets) in &rows {
        let (src, dst) = (node(src)?, node(dst)?);
        let sets = sets
            .iter()
            .map(|s| s.iter().map(|n| node(n)).collect::<PyResult<Vec<_>>>())
            .collect::<PyResult<Vec<_>>>()?;
        families.push(SetFamily {
            kind,
            src,
            dst,
            sets,
        });
    }
    // The header names the kind; with no rows, say it all the same
    let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
    let mut text = sets_csv(&families, &ids);
    if families.is_empty() && kind == SetKind::Cuts {
        text = text.replace("pathsets", "mincutsets");
    }
    Ok(text)
}

/// Names of the built-in example topologies.
#[pyfunction]
fn topologies() -> Vec<&'static str> {
    examples::EXAMPLES.iter().map(|e| e.name).collect()
}

/// Every algorithm as a dict: kind, id, name, old_names, summary.
#[pyfunction]
fn algorithms(py: Python<'_>) -> PyResult<Vec<Bound<'_, PyDict>>> {
    let infos = registry::path_algorithms()
        .iter()
        .map(|a| ("paths", a.info()))
        .chain(
            registry::cut_algorithms()
                .iter()
                .map(|a| ("cuts", a.info())),
        )
        .chain(
            registry::availability_algorithms()
                .iter()
                .map(|a| ("avail", a.info())),
        );
    infos
        .map(|(kind, info): (&str, &AlgoInfo)| {
            let d = PyDict::new(py);
            d.set_item("kind", kind)?;
            d.set_item("id", info.id)?;
            d.set_item("name", info.name)?;
            d.set_item("old_names", info.aliases.to_vec())?;
            d.set_item("summary", info.summary)?;
            Ok(d)
        })
        .collect()
}

#[pymodule]
fn _netavail(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_class::<Topology>()?;
    m.add_function(wrap_pyfunction!(sets, m)?)?;
    m.add_function(wrap_pyfunction!(availability, m)?)?;
    m.add_function(wrap_pyfunction!(expression, m)?)?;
    m.add_function(wrap_pyfunction!(bench_algorithms, m)?)?;
    m.add_function(wrap_pyfunction!(read_sets, m)?)?;
    m.add_function(wrap_pyfunction!(write_sets, m)?)?;
    m.add_function(wrap_pyfunction!(topologies, m)?)?;
    m.add_function(wrap_pyfunction!(algorithms, m)?)?;
    Ok(())
}
