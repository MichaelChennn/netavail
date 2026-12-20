//! Timing algorithms against each other and checking that they agree.
//! Shared by `netavail bench` and the Python package.

use netavail_core::types::{NodeId, SetFamily, SetKind};
use netavail_core::{Cache, Control, Graph, Plan, ProbabilityMap, map_pairs, registry};

use crate::results::{PairReport, StageTimer, StageTimes};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Paths,
    Cuts,
    Avail,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Paths => "paths",
            Kind::Cuts => "cuts",
            Kind::Avail => "avail",
        }
    }
}

/// One algorithm to time and the plan that runs it.
pub struct Entry {
    pub id: &'static str,
    pub kind: Kind,
    pub plan: Plan,
    /// The cut algorithm feeding an availability algorithm, if it needs one.
    pub cut_algo: Option<&'static str>,
}

impl Entry {
    /// An algorithm of any kind by id or old name; `cut_algo` feeds those that need cut sets.
    pub fn new(id: &str, cut_algo: &str) -> Result<Entry, String> {
        let dfs = registry::find_path("dfs").expect("dfs is registered");
        let entry = |id, kind, plan: Result<Plan, _>, cut_algo| {
            let plan = plan.map_err(|e: netavail_core::Error| e.to_string())?;
            Ok(Entry {
                id,
                kind,
                plan,
                cut_algo,
            })
        };
        if let Some(a) = registry::find_path(id) {
            return entry(a.info().id, Kind::Paths, Plan::new(a, None, None), None);
        }
        if let Some(c) = registry::find_cut(id) {
            return entry(c.info().id, Kind::Cuts, Plan::new(dfs, Some(c), None), None);
        }
        if let Some(a) = registry::find_availability(id) {
            let cuts = match a.input() {
                SetKind::Cuts => Some(
                    registry::find_cut(cut_algo)
                        .ok_or_else(|| format!("unknown cut algorithm {cut_algo:?}"))?,
                ),
                SetKind::Paths => None,
            };
            let plan = Plan::new(dfs, cuts, Some(a));
            return entry(a.info().id, Kind::Avail, plan, cuts.map(|c| c.info().id));
        }
        Err(format!("unknown algorithm {id:?}"))
    }
}

/// What one pair's result is compared on.
#[derive(Debug)]
pub enum Outcome {
    Sets(SetFamily),
    Values(Vec<f64>),
}

/// Sets must be equal once normalized; availabilities within 1e-9, as in `verify`.
fn agrees(a: &Outcome, b: &Outcome) -> bool {
    match (a, b) {
        (Outcome::Sets(x), Outcome::Sets(y)) => x == y,
        (Outcome::Values(x), Outcome::Values(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(x, y)| (x - y).abs() <= 1e-9)
        }
        _ => false,
    }
}

/// One run of one algorithm over all pairs; `None` outcomes are failed pairs.
pub struct Run {
    pub reports: Vec<PairReport>,
    pub outcomes: Vec<Option<Outcome>>,
}

impl Run {
    /// Sum of each stage over all pairs; `None` if the stage never ran.
    pub fn stages(&self) -> StageTimes {
        let sum = |f: fn(&StageTimes) -> Option<f64>| {
            self.reports
                .iter()
                .filter_map(|r| f(&r.times))
                .fold(None, |acc: Option<f64>, t| Some(acc.unwrap_or(0.0) + t))
        };
        StageTimes {
            paths_ms: sum(|t| t.paths_ms),
            cuts_ms: sum(|t| t.cuts_ms),
            prepare_ms: sum(|t| t.prepare_ms),
            evaluate_ms: sum(|t| t.evaluate_ms),
        }
    }

    pub fn total_ms(&self) -> f64 {
        let s = self.stages();
        [s.paths_ms, s.cuts_ms, s.prepare_ms, s.evaluate_ms]
            .into_iter()
            .flatten()
            .sum()
    }
}

/// Runs `e` on every pair, timed by `clock` (milliseconds); `None` if `ctl` cancelled it.
pub fn run_once(
    e: &Entry,
    g: &Graph,
    pairs: &[(NodeId, NodeId)],
    scenarios: &[ProbabilityMap],
    clock: &(dyn Fn() -> f64 + Sync),
    ctl: &dyn Control,
) -> Option<Run> {
    let fingerprint = g.fingerprint();
    let outputs = map_pairs(pairs, ctl, |src, dst| {
        let timer = StageTimer::new(clock, ctl);
        let mut cache = Cache::for_fingerprint(fingerprint);
        let result =
            netavail_core::run_pair_cached(&e.plan, g, src, dst, scenarios, &timer, &mut cache);
        let keys = e.plan.keys(cache.graph(), src, dst);
        let outcome = match (&result.error, e.kind) {
            (Some(_), _) => None,
            (None, Kind::Paths) => cache
                .paths(&keys.paths)
                .map(|f| Outcome::Sets(f.normalize())),
            (None, Kind::Cuts) => keys
                .cuts
                .and_then(|k| cache.cuts(&k))
                .map(|f| Outcome::Sets(f.normalize())),
            (None, Kind::Avail) => Some(Outcome::Values(result.availability.clone())),
        };
        let times = timer.times();
        (PairReport { result, times }, outcome)
    });
    if outputs.len() < pairs.len() {
        return None;
    }
    let (reports, outcomes) = outputs.into_iter().unzip();
    Some(Run { reports, outcomes })
}

/// The fastest of `repeat` runs (at least one); `None` if cancelled.
pub fn fastest(
    e: &Entry,
    g: &Graph,
    pairs: &[(NodeId, NodeId)],
    scenarios: &[ProbabilityMap],
    repeat: u32,
    clock: &(dyn Fn() -> f64 + Sync),
    ctl: &dyn Control,
) -> Option<Run> {
    let mut best: Option<Run> = None;
    for _ in 0..repeat.max(1) {
        let run = run_once(e, g, pairs, scenarios, clock, ctl)?;
        if best.as_ref().is_none_or(|b| run.total_ms() < b.total_ms()) {
            best = Some(run);
        }
    }
    best
}

/// How a run compares with the first run of its kind.
#[derive(Debug, PartialEq)]
pub struct Verdict {
    /// This run is the first of its kind, so the others compare with it.
    pub reference: bool,
    /// Indices into the pairs where both finished and the results differ.
    pub differing: Vec<usize>,
    pub failed: usize,
}

pub fn verdict(run: &Run, reference: Option<&Run>) -> Verdict {
    let failed = run.outcomes.iter().filter(|o| o.is_none()).count();
    let differing = match reference {
        None => Vec::new(),
        Some(reference) => (0..run.outcomes.len())
            .filter(|&i| match (&run.outcomes[i], &reference.outcomes[i]) {
                (Some(a), Some(b)) => !agrees(a, b),
                _ => false,
            })
            .collect(),
    };
    Verdict {
        reference: reference.is_none(),
        differing,
        failed,
    }
}

/// For each entry, the index of the first earlier entry of the same kind, if any.
pub fn references(entries: &[Entry]) -> Vec<Option<usize>> {
    (0..entries.len())
        .map(|i| entries[..i].iter().position(|r| r.kind == entries[i].kind))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(outcomes: Vec<Option<Outcome>>) -> Run {
        Run {
            reports: Vec::new(),
            outcomes,
        }
    }

    #[test]
    fn verdict_finds_differing_pairs_and_counts_failures() {
        let reference = run(vec![
            Some(Outcome::Values(vec![0.5])),
            Some(Outcome::Values(vec![0.25])),
            Some(Outcome::Values(vec![0.125])),
        ]);
        let other = run(vec![
            Some(Outcome::Values(vec![0.5 + 1e-12])),
            Some(Outcome::Values(vec![0.3])),
            None,
        ]);

        let first = verdict(&reference, None);
        assert!(first.reference && first.differing.is_empty() && first.failed == 0);
        assert_eq!(
            verdict(&other, Some(&reference)),
            Verdict {
                reference: false,
                differing: vec![1],
                failed: 1
            }
        );
    }
}
