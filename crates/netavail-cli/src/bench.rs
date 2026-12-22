//! `netavail bench`: time algorithms against each other and check that they agree.

use std::fmt::Write;
use std::path::PathBuf;

use anyhow::{Context, Result, anyhow, bail};
use clap::Args;
use netavail_core::types::NodeId;
use netavail_io::Prob;
use netavail_io::bench::{Entry, Run, Verdict, fastest, references, verdict};
use netavail_io::results::{PairReport, times_csv};

use super::{CtrlC, Target, clock, display_name, pairs, read_topology, watch_ctrl_c, write_out};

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

/// The result column: "reference", "same" or which pairs differ, then failures.
fn describe(v: &Verdict, pairs: &[(NodeId, NodeId)], ids: &[&str]) -> String {
    let mut parts = Vec::new();
    match (v.reference, v.differing.first()) {
        (true, _) => parts.push("reference".to_string()),
        (false, None) => parts.push("same".to_string()),
        (false, Some(&i)) => {
            let (s, d) = pairs[i];
            let noun = if v.differing.len() == 1 {
                "pair"
            } else {
                "pairs"
            };
            parts.push(format!(
                "DIFFERS on {} {noun} (first: {},{})",
                v.differing.len(),
                ids[s as usize],
                ids[d as usize]
            ));
        }
    }
    if v.failed > 0 {
        parts.push(format!("{} failed", v.failed));
    }
    parts.join(", ")
}

/// Milliseconds for the table: `-` if the stage never ran.
fn ms(v: Option<f64>) -> String {
    match v {
        None => "-".to_string(),
        Some(v) => netavail_io::results::significant(v, 3),
    }
}

/// Returns false if some algorithm disagrees with the first of its kind.
pub fn bench(args: &BenchArgs) -> Result<bool> {
    let topo = read_topology(&args.target.topology)?;
    let entries = args
        .algo
        .iter()
        .map(|id| {
            Entry::new(id, &args.cut_algo).map_err(|e| anyhow!("{e}; see `netavail algorithms`"))
        })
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
        let Some(run) = fastest(e, g, &pairs, &scenarios, args.repeat, &clock, &CtrlC) else {
            bail!("cancelled");
        };
        runs.push(run);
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
    for ((e, run), reference) in entries.iter().zip(&runs).zip(references(&entries)) {
        let v = verdict(run, reference.map(|r| &runs[r]));
        all_agree &= v.differing.is_empty();
        let result = describe(&v, &pairs, &ids);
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

    #[test]
    fn describe_names_the_first_differing_pair_and_counts_failures() {
        let pairs = [(0, 1), (0, 2), (1, 2)];
        let ids = ["a", "b", "c"];
        let reference = Verdict {
            reference: true,
            differing: vec![],
            failed: 0,
        };
        let other = Verdict {
            reference: false,
            differing: vec![2],
            failed: 1,
        };

        assert_eq!(describe(&reference, &pairs, &ids), "reference");
        assert_eq!(
            describe(&other, &pairs, &ids),
            "DIFFERS on 1 pair (first: b,c), 1 failed"
        );
    }
}
