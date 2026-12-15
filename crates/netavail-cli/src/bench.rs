//! `netavail bench`: time algorithms against each other and check that they agree (D41).

use std::fmt::Write;
use std::path::PathBuf;

use anyhow::{Context, Result, bail};
use clap::Args;
use netavail_core::types::{NodeId, SetFamily, SetKind};
use netavail_core::{Cache, Graph, Plan, ProbabilityMap, map_pairs, registry, run_pair_cached};
use netavail_io::Prob;
use netavail_io::results::{PairReport, StageTimer, StageTimes, times_csv};

use super::{
    CtrlC, Target, clock, dfs, display_name, pairs, read_topology, unknown, watch_ctrl_c, write_out,
};

#[derive(Args)]
pub struct BenchArgs {
    #[command(flatten)]
    target: Target,
    /// Algorithms to time, separated by commas, of any kind; `netavail algorithms` lists them
    #[arg(long, value_name = "ID,...", value_delimiter = ',', required = true)]
    algo: Vec<String>,
    /// Cut set algorithm that feeds the availability algorithms working from cut sets
    /// (cut_disjoint)
    #[arg(long, value_name = "ID", default_value = "decision_tree")]
    cut_algo: String,
    /// Node availability for the availability algorithms, one evaluation per value: a number
    /// in [0, 1] for every node, or `file` for each node's own `prob` in the topology
    #[arg(
        long,
        value_name = "P,...",
        value_delimiter = ',',
        default_value = "0.9,0.99,0.999,0.9999"
    )]
    p: Vec<Prob>,
    /// Run every algorithm N times and keep its fastest run
    #[arg(long, value_name = "N", default_value_t = 1, value_parser = clap::value_parser!(u32).range(1..))]
    repeat: u32,
    /// Also write the time of every pair and stage to FILE as CSV
    #[arg(long, value_name = "FILE")]
    out: Option<PathBuf>,
    /// How many pairs to compute at once; 0 means one per CPU core
    #[arg(long, value_name = "N", default_value_t = 1)]
    pub threads: usize,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Paths,
    Cuts,
    Avail,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Paths => "paths",
            Kind::Cuts => "cuts",
            Kind::Avail => "avail",
        }
    }
}

/// One algorithm to time and the plan that runs it.
struct Entry {
    id: &'static str,
    kind: Kind,
    plan: Plan,
    /// The cut algorithm feeding an availability algorithm, if it needs one.
    cut_algo: Option<&'static str>,
}

fn entry(id: &str, cut_algo: &str) -> Result<Entry> {
    if let Some(a) = registry::find_path(id) {
        let plan = Plan::new(a, None, None)?;
        return Ok(Entry {
            id: a.info().id,
            kind: Kind::Paths,
            plan,
            cut_algo: None,
        });
    }
    if let Some(c) = registry::find_cut(id) {
        let plan = Plan::new(dfs(), Some(c), None)?;
        return Ok(Entry {
            id: c.info().id,
            kind: Kind::Cuts,
            plan,
            cut_algo: None,
        });
    }
    if let Some(a) = registry::find_availability(id) {
        let cuts = match a.input() {
            SetKind::Cuts => {
                Some(registry::find_cut(cut_algo).with_context(|| unknown("cut", cut_algo))?)
            }
            SetKind::Paths => None,
        };
        let plan = Plan::new(dfs(), cuts, Some(a))?;
        let cut_algo = cuts.map(|c| c.info().id);
        return Ok(Entry {
            id: a.info().id,
            kind: Kind::Avail,
            plan,
            cut_algo,
        });
    }
    bail!("unknown algorithm {id:?}; see `netavail algorithms`")
}

/// What one pair's result is compared on.
#[derive(Debug)]
enum Outcome {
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
struct Run {
    reports: Vec<PairReport>,
    outcomes: Vec<Option<Outcome>>,
}

impl Run {
    /// Sum of each stage over all pairs; `None` if the stage never ran.
    fn stages(&self) -> StageTimes {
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

    fn total_ms(&self) -> f64 {
        let s = self.stages();
        [s.paths_ms, s.cuts_ms, s.prepare_ms, s.evaluate_ms]
            .into_iter()
            .flatten()
            .sum()
    }
}

fn run_once(
    e: &Entry,
    g: &Graph,
    pairs: &[(NodeId, NodeId)],
    scenarios: &[ProbabilityMap],
) -> Result<Run> {
    let fingerprint = g.fingerprint();
    let outputs = map_pairs(pairs, &CtrlC, |src, dst| {
        let timer = StageTimer::new(&clock, &CtrlC);
        let mut cache = Cache::for_fingerprint(fingerprint);
        let result = run_pair_cached(&e.plan, g, src, dst, scenarios, &timer, &mut cache);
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
        (
            PairReport {
                result,
                times: timer.times(),
            },
            outcome,
        )
    });
    if outputs.len() < pairs.len() {
        bail!("cancelled");
    }
    let (reports, outcomes) = outputs.into_iter().unzip();
    Ok(Run { reports, outcomes })
}

/// The result column for `run`, compared with the first algorithm of its kind.
fn verdict(
    run: &Run,
    reference: Option<&Run>,
    pairs: &[(NodeId, NodeId)],
    ids: &[&str],
) -> (String, bool) {
    let failed = run.outcomes.iter().filter(|o| o.is_none()).count();
    let mut parts = Vec::new();
    let mut ok = true;
    match reference {
        None => parts.push("reference".to_string()),
        Some(reference) => {
            let differ: Vec<usize> = (0..pairs.len())
                .filter(|&i| match (&run.outcomes[i], &reference.outcomes[i]) {
                    (Some(a), Some(b)) => !agrees(a, b),
                    _ => false,
                })
                .collect();
            match differ.first() {
                None => parts.push("same".to_string()),
                Some(&i) => {
                    ok = false;
                    let (s, d) = pairs[i];
                    let noun = if differ.len() == 1 { "pair" } else { "pairs" };
                    parts.push(format!(
                        "DIFFERS on {} {noun} (first: {},{})",
                        differ.len(),
                        ids[s as usize],
                        ids[d as usize]
                    ));
                }
            }
        }
    }
    if failed > 0 {
        parts.push(format!("{failed} failed"));
    }
    (parts.join(", "), ok)
}

/// Milliseconds for the table: `-` if the stage never ran.
fn ms(v: Option<f64>) -> String {
    match v {
        None => "-".to_string(),
        Some(v) if v < 1.0 => format!("{v:.3}"),
        Some(v) => format!("{v:.1}"),
    }
}

/// Returns false if some algorithm disagrees with the first of its kind.
pub fn bench(args: &BenchArgs) -> Result<bool> {
    let topo = read_topology(&args.target.topology)?;
    let entries = args
        .algo
        .iter()
        .map(|id| entry(id, &args.cut_algo))
        .collect::<Result<Vec<_>>>()?;
    let scenarios = args
        .p
        .iter()
        .map(|&p| topo.scenario(p, None))
        .collect::<Result<Vec<_>, _>>()
        .context("--p")?;
    let pairs = pairs(&topo, &args.target)?;
    let g = topo.graph();
    watch_ctrl_c()?;

    // Fastest run of each algorithm
    let mut runs: Vec<Run> = Vec::new();
    for e in &entries {
        let mut best: Option<Run> = None;
        for _ in 0..args.repeat {
            let run = run_once(e, g, &pairs, &scenarios)?;
            if best.as_ref().is_none_or(|b| run.total_ms() < b.total_ms()) {
                best = Some(run);
            }
        }
        runs.push(best.expect("repeat is at least 1"));
    }

    let ids = topo.ids();
    let noun = if pairs.len() == 1 { "pair" } else { "pairs" };
    let repeats = match args.repeat {
        1 => "1 run".to_string(),
        n => format!("fastest of {n} runs"),
    };
    let threads = rayon::current_num_threads();
    let thread_noun = if threads == 1 { "thread" } else { "threads" };
    let mut out = format!(
        "{}: {} {noun}, {repeats}, {threads} {thread_noun}\n\n",
        display_name(&topo),
        pairs.len()
    );
    let w = entries.iter().map(|e| e.id.len()).max().unwrap_or(0).max(4);
    writeln!(
        out,
        "{:<w$}  {:<5}  {:>8}  {:>8}  {:>7}  {:>10}  {:>11}  result",
        "algo", "kind", "total ms", "paths ms", "cuts ms", "prepare ms", "evaluate ms"
    )
    .unwrap();
    let mut all_agree = true;
    for (i, (e, run)) in entries.iter().zip(&runs).enumerate() {
        let reference = entries[..i]
            .iter()
            .position(|r| r.kind == e.kind)
            .map(|r| &runs[r]);
        let (result, ok) = verdict(run, reference, &pairs, &ids);
        all_agree &= ok;
        let s = run.stages();
        writeln!(
            out,
            "{:<w$}  {:<5}  {:>8}  {:>8}  {:>7}  {:>10}  {:>11}  {result}",
            e.id,
            e.kind.name(),
            ms(Some(run.total_ms())),
            ms(s.paths_ms),
            ms(s.cuts_ms),
            ms(s.prepare_ms),
            ms(s.evaluate_ms)
        )
        .unwrap();
    }
    for e in &entries {
        if let Some(cut) = e.cut_algo {
            writeln!(out, "{} takes its cut sets from {cut} (--cut-algo).", e.id).unwrap();
        }
    }
    print!("{out}");

    if let Some(file) = &args.out {
        let rows: Vec<(&str, PairReport)> = entries
            .iter()
            .zip(runs)
            .flat_map(|(e, run)| run.reports.into_iter().map(move |r| (e.id, r)))
            .collect();
        write_out(Some(file.clone()), &times_csv(&ids, &rows))?;
    }
    Ok(all_agree)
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
    fn verdict_names_the_first_differing_pair_and_counts_failures() {
        let pairs = [(0, 1), (0, 2), (1, 2)];
        let ids = ["a", "b", "c"];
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

        assert_eq!(
            verdict(&reference, None, &pairs, &ids),
            ("reference".to_string(), true)
        );
        assert_eq!(
            verdict(&other, Some(&reference), &pairs, &ids),
            (
                "DIFFERS on 1 pair (first: a,c), 1 failed".to_string(),
                false
            )
        );
    }
}
