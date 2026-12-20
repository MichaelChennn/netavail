//! The `netavail._netavail` extension module; the package in `python/netavail` wraps it.

use std::path::PathBuf;

use netavail_core::registry;
use netavail_core::types::SetKind;
use netavail_core::{NoControl, Plan, run_pair};
use netavail_io::Prob;
use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;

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

    #[getter]
    fn name(&self) -> &str {
        self.inner.name()
    }

    fn __repr__(&self) -> String {
        let g = self.inner.graph();
        format!(
            "<Topology {} with {} nodes>",
            self.inner.name(),
            g.node_count()
        )
    }
}

/// Availability of one pair, every node up with probability `p`.
/// Nodes are found by id, then by label; algorithms by id or old name.
#[pyfunction]
#[pyo3(signature = (topology, src, dst, p, algorithm, cut_algorithm = "decision_tree"))]
fn availability(
    topology: &Topology,
    src: &str,
    dst: &str,
    p: f64,
    algorithm: &str,
    cut_algorithm: &str,
) -> PyResult<f64> {
    let topo = &topology.inner;
    let node = |name: &str| {
        topo.find_node(name)
            .ok_or_else(|| value_error(format!("no node {name:?} in {}", topo.name())))
    };
    let (src, dst) = (node(src)?, node(dst)?);
    let avail = registry::find_availability(algorithm)
        .ok_or_else(|| value_error(format!("unknown availability algorithm {algorithm:?}")))?;
    let cuts = match avail.input() {
        SetKind::Cuts => Some(
            registry::find_cut(cut_algorithm)
                .ok_or_else(|| value_error(format!("unknown cut algorithm {cut_algorithm:?}")))?,
        ),
        SetKind::Paths => None,
    };
    let paths = registry::find_path("dfs").expect("dfs is registered");
    let plan = Plan::new(paths, cuts, Some(avail)).map_err(value_error)?;
    let scenario = topo.scenario(Prob::Uniform(p), None).map_err(value_error)?;
    let result = run_pair(&plan, topo.graph(), src, dst, &[scenario], &NoControl);
    match result.error {
        Some(e) => Err(value_error(e)),
        None => Ok(result.availability[0]),
    }
}

#[pymodule]
fn _netavail(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_class::<Topology>()?;
    m.add_function(wrap_pyfunction!(availability, m)?)?;
    Ok(())
}
