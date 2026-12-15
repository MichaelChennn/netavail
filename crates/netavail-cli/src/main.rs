//! `netavail` command line (architecture.md §6; D41).

use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use anyhow::{Context, Result, bail};
use clap::{Args, Parser, Subcommand};
use netavail_core::control::Cancelled;
use netavail_core::graph::Fingerprint;
use netavail_core::registry::{self, AlgoInfo};
use netavail_core::types::{NodeId, SetFamily, SetKind};
use netavail_core::{Cache, Control, Plan, all_pairs, map_pairs, run_pair_cached};
use netavail_io::reference::{
    check_availability, check_cuts, check_paths, read_availability, read_sets, validate_sets,
};
use netavail_io::results::{
    AlgoMeta, Meta, PairReport, StageTimer, format_set, hex, results_csv, sets_csv,
};
use netavail_io::{Prob, Topology};

#[derive(Parser)]
#[command(
    name = "netavail",
    version,
    about = "Network availability from minimal path and cut sets",
    after_help = "Run `netavail <COMMAND> -h` for the options of one command."
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

/// The topology and, optionally, one pair of it.
#[derive(Args)]
struct Target {
    /// Topology JSON file
    topology: PathBuf,
    /// Source node, by its id in the topology (or its label). Leave out SRC and DST for every pair
    #[arg(requires = "dst")]
    src: Option<String>,
    /// Destination node, like SRC
    dst: Option<String>,
}

/// Options that matter only for every pair.
#[derive(Args)]
struct Batch {
    /// Every pair only: write the CSV to FILE instead of the terminal
    #[arg(long, value_name = "FILE")]
    out: Option<PathBuf>,
    /// Every pair only: how many pairs to compute at once; 0 means one per CPU core
    #[arg(long, value_name = "N", default_value_t = 0)]
    threads: usize,
}

#[derive(Subcommand)]
enum Command {
    /// Minimal path sets: each a set of nodes that connects SRC to DST
    Paths {
        #[command(flatten)]
        target: Target,
        /// Path set algorithm; `netavail algorithms` lists them
        #[arg(long, value_name = "ID", default_value = "dfs")]
        algo: String,
        #[command(flatten)]
        batch: Batch,
    },
    /// Minimal cut sets: each a set of nodes whose failure disconnects SRC from DST
    Cuts {
        #[command(flatten)]
        target: Target,
        /// Cut set algorithm; `netavail algorithms` lists them
        #[arg(long, value_name = "ID", default_value = "decision_tree")]
        algo: String,
        #[command(flatten)]
        batch: Batch,
    },
    /// List the algorithms you can pass to --algo and --cut-algo
    Algorithms,
    /// Compute every node pair of a topology and write a CSV with stage times.
    Run {
        /// Topology JSON (PyRBD-Suite frontend format).
        topology: PathBuf,
        /// Path algorithm id.
        #[arg(long, default_value = "dfs")]
        paths: String,
        /// Cut algorithm id.
        #[arg(long)]
        cuts: Option<String>,
        /// Availability algorithm id.
        #[arg(long)]
        avail: Option<String>,
        /// Node availabilities, one scenario each: a p for every node,
        /// or `file` for each node's own prob in the topology.
        #[arg(long, value_delimiter = ',', default_value = "0.9,0.99,0.999,0.9999")]
        p: Vec<Prob>,
        /// Link availability for every scenario: a p for every link, or `file` for each
        /// edge's own prob; links never fail if omitted.
        /// Sets of the link graph cannot be exported yet, so this excludes --sets-dir.
        #[arg(long, conflicts_with = "sets_dir")]
        link_prob: Option<Prob>,
        /// Result CSV; standard output if omitted.
        #[arg(long)]
        out: Option<PathBuf>,
        /// Also export the sets in the reference format, with meta.json.
        #[arg(long)]
        sets_dir: Option<PathBuf>,
        /// Worker threads for the node pairs; 0 means one per CPU core.
        #[arg(long, default_value_t = 0)]
        threads: usize,
    },
    /// Compare every registered algorithm with reference answers.
    #[command(hide = true)]
    Verify {
        /// Topology JSON.
        topology: PathBuf,
        /// Directory with Pathset_*.csv, Mincutset_*.csv and Availability_*.csv.
        reference_dir: PathBuf,
    },
}

fn main() -> ExitCode {
    let result = match Cli::parse().command {
        Command::Algorithms => {
            print!("{}", algorithms_table());
            Ok(true)
        }
        Command::Paths {
            target,
            algo,
            batch,
        } => in_pool(batch.threads, || {
            sets(&target, SetKind::Paths, &algo, batch.out)
        }),
        Command::Cuts {
            target,
            algo,
            batch,
        } => in_pool(batch.threads, || {
            sets(&target, SetKind::Cuts, &algo, batch.out)
        }),
        Command::Run {
            topology,
            paths,
            cuts,
            avail,
            p,
            link_prob,
            out,
            sets_dir,
            threads,
        } => rayon::ThreadPoolBuilder::new()
            .num_threads(threads)
            .build()
            .context("starting the thread pool")
            .and_then(|pool| {
                pool.install(|| run(&topology, &paths, cuts, avail, &p, link_prob, out, sets_dir))
            })
            .map(|()| true),
        Command::Verify {
            topology,
            reference_dir,
        } => verify(&topology, &reference_dir),
    };
    match result {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(e) => {
            eprintln!("error: {e:#}");
            ExitCode::FAILURE
        }
    }
}

/// Runs `f` on a pool of `threads` workers (0: one per CPU core); `Ok(true)` if it succeeds.
fn in_pool(threads: usize, f: impl FnOnce() -> Result<()> + Send) -> Result<bool> {
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .context("starting the thread pool")?;
    pool.install(f).map(|()| true)
}

fn algorithms_table() -> String {
    let mut rows: Vec<(&str, &AlgoInfo)> = Vec::new();
    rows.extend(
        registry::path_algorithms()
            .iter()
            .map(|a| ("paths", a.info())),
    );
    rows.extend(
        registry::cut_algorithms()
            .iter()
            .map(|a| ("cuts", a.info())),
    );
    rows.extend(
        registry::availability_algorithms()
            .iter()
            .map(|a| ("avail", a.info())),
    );
    let mut out = format!(
        "{:<6} {:<18} {:<18} {:>3}  {:<16} {}\n",
        "kind", "id", "name", "ver", "old names", "summary"
    );
    for (kind, info) in rows {
        out += &format!(
            "{:<6} {:<18} {:<18} {:>3}  {:<16} {}\n",
            kind,
            info.id,
            info.name,
            info.version,
            info.aliases.join(","),
            info.summary
        );
    }
    out
}

fn read_topology(path: &Path) -> Result<Topology> {
    let text =
        std::fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?;
    Topology::from_json(&text).with_context(|| format!("parsing {}", path.display()))
}

/// The pairs a command runs: the one given, or every pair i < j.
fn pairs(topo: &Topology, target: &Target) -> Result<Vec<(NodeId, NodeId)>> {
    let (Some(src), Some(dst)) = (&target.src, &target.dst) else {
        return Ok(all_pairs(topo.graph().node_count()));
    };
    let find = |name: &str| {
        topo.find_node(name).with_context(|| {
            format!(
                "no node {name:?} in {}; nodes are {}",
                display_name(topo),
                topo.ids().join(", ")
            )
        })
    };
    let (src, dst) = (find(src)?, find(dst)?);
    if src == dst {
        bail!("SRC and DST are the same node");
    }
    Ok(vec![(src, dst)])
}

fn display_name(topo: &Topology) -> &str {
    if topo.name().is_empty() {
        "topology"
    } else {
        topo.name()
    }
}

/// Prints `<topology>: N pairs in T ms (F failed)` to stderr.
fn report_time(topo: &Topology, pairs: usize, ms: f64, failed: usize) {
    let noun = if pairs == 1 { "pair" } else { "pairs" };
    let failed = match failed {
        0 => String::new(),
        f => format!(" ({f} failed)"),
    };
    eprintln!(
        "{}: {pairs} {noun} in {ms:.1} ms{failed}",
        display_name(topo)
    );
}

/// `paths` and `cuts`: the sets of one pair as text, or of every pair as reference CSV.
fn sets(target: &Target, kind: SetKind, algo: &str, out: Option<PathBuf>) -> Result<()> {
    let topo = read_topology(&target.topology)?;
    let plan = match kind {
        SetKind::Paths => {
            let paths = registry::find_path(algo).with_context(|| unknown("path", algo))?;
            Plan::new(paths, None, None)?
        }
        SetKind::Cuts => {
            let cuts = registry::find_cut(algo).with_context(|| unknown("cut", algo))?;
            let dfs = registry::find_path("dfs").expect("dfs is registered");
            Plan::new(dfs, Some(cuts), None)?
        }
    };
    let pairs = pairs(&topo, target)?;
    let g = topo.graph();
    let fingerprint = g.fingerprint();
    let one_pair = target.src.is_some();
    if !one_pair {
        ctrlc::set_handler(|| CANCELLED.store(true, Ordering::Relaxed))
            .context("installing the Ctrl-C handler")?;
    }

    let started = clock();
    let outputs = map_pairs(&pairs, &CtrlC, |src, dst| {
        let mut cache = Cache::for_fingerprint(fingerprint);
        let result = run_pair_cached(&plan, g, src, dst, &[], &CtrlC, &mut cache);
        let keys = plan.keys(cache.graph(), src, dst);
        let family = match keys.cuts {
            Some(k) => cache.cuts(&k).cloned(),
            None => cache.paths(&keys.paths).cloned(),
        };
        family.ok_or_else(|| {
            (
                src,
                dst,
                result.error.expect("a pair without sets has an error"),
            )
        })
    });
    let elapsed = clock() - started;
    if outputs.len() < pairs.len() {
        eprintln!("cancelled after {} of {} pairs", outputs.len(), pairs.len());
    }
    let ids = topo.ids();
    let mut families = Vec::new();
    let mut failed = 0;
    for output in outputs {
        match output {
            Ok(family) => families.push(family),
            Err((_, _, e)) if one_pair => return Err(e.into()),
            Err((src, dst, e)) => {
                failed += 1;
                eprintln!("{},{}: {e}", ids[src as usize], ids[dst as usize]);
            }
        }
    }
    report_time(&topo, families.len() + failed, elapsed, failed);

    if one_pair {
        let sets = &families[0].sets;
        for set in sets {
            println!("{}", format_set(set, &ids));
        }
        let what = match kind {
            SetKind::Paths => "path",
            SetKind::Cuts => "cut",
        };
        let s = if sets.len() == 1 { "" } else { "s" };
        println!("{} {what} set{s}", sets.len());
        return Ok(());
    }
    write_out(out, &sets_csv(&families, &ids))
}

/// Writes `text` to `out`, or to stdout if `out` is `None`.
fn write_out(out: Option<PathBuf>, text: &str) -> Result<()> {
    match out {
        Some(path) => {
            std::fs::write(&path, text).with_context(|| format!("writing {}", path.display()))
        }
        None => {
            print!("{text}");
            Ok(())
        }
    }
}

/// Set by Ctrl-C; pairs already finished are still written out.
static CANCELLED: AtomicBool = AtomicBool::new(false);

struct CtrlC;

impl Control for CtrlC {
    fn check(&self) -> Result<(), Cancelled> {
        if CANCELLED.load(Ordering::Relaxed) {
            Err(Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Milliseconds since the first call.
fn clock() -> f64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_secs_f64() * 1e3
}

#[allow(clippy::too_many_arguments)]
fn run(
    topology: &Path,
    paths: &str,
    cuts: Option<String>,
    avail: Option<String>,
    probs: &[Prob],
    link_prob: Option<Prob>,
    out: Option<PathBuf>,
    sets_dir: Option<PathBuf>,
) -> Result<()> {
    let topo = read_topology(topology)?;
    let path_algo = registry::find_path(paths).with_context(|| unknown("path", paths))?;
    let cut_algo = match &cuts {
        Some(id) => Some(registry::find_cut(id).with_context(|| unknown("cut", id))?),
        None => None,
    };
    let avail_algo = match &avail {
        Some(id) => {
            Some(registry::find_availability(id).with_context(|| unknown("availability", id))?)
        }
        None => None,
    };
    let plan = Plan::new(path_algo, cut_algo, avail_algo)?;
    let n = topo.graph().node_count();
    // With link failures, edge i is node n + i of the link graph
    let link_graph;
    let g = match link_prob {
        Some(_) => {
            link_graph = topo.link_graph();
            &link_graph
        }
        None => topo.graph(),
    };
    let scenarios = probs
        .iter()
        .map(|&p| topo.scenario(p, link_prob))
        .collect::<Result<Vec<_>, _>>()
        .context("--p or --link-prob")?;
    ctrlc::set_handler(|| CANCELLED.store(true, Ordering::Relaxed))
        .context("installing the Ctrl-C handler")?;

    // Pairs are original nodes only; link nodes are never a source or destination
    let pairs = all_pairs(n);
    let fingerprint = g.fingerprint();
    let started = clock();
    let outputs = map_pairs(&pairs, &CtrlC, |src, dst| {
        let timer = StageTimer::new(&clock, &CtrlC);
        let mut cache = Cache::for_fingerprint(fingerprint);
        let result = run_pair_cached(&plan, g, src, dst, &scenarios, &timer, &mut cache);
        // Sets are kept only when they will be exported
        let sets = sets_dir.is_some().then(|| {
            let keys = plan.keys(cache.graph(), src, dst);
            let cuts = keys.cuts.and_then(|k| cache.cuts(&k).cloned());
            (cache.paths(&keys.paths).cloned(), cuts)
        });
        let times = timer.times();
        (PairReport { result, times }, sets)
    });
    let (reports, sets): (Vec<_>, Vec<_>) = outputs.into_iter().unzip();
    if reports.len() < pairs.len() {
        eprintln!("cancelled after {} of {} pairs", reports.len(), pairs.len());
    }
    let failed = reports.iter().filter(|r| r.result.error.is_some()).count();
    eprintln!(
        "{}: {} pairs in {:.1} ms ({failed} failed)",
        topo.name(),
        reports.len(),
        clock() - started
    );

    let csv = results_csv(if avail_algo.is_some() { probs } else { &[] }, &reports);
    match out {
        Some(path) => {
            std::fs::write(&path, csv).with_context(|| format!("writing {}", path.display()))?
        }
        None => print!("{csv}"),
    }
    if let Some(dir) = sets_dir {
        let (paths, cuts): (Vec<_>, Vec<_>) = sets.into_iter().flatten().unzip();
        // A pair that failed has no sets; it is left out of the export
        let paths: Vec<_> = paths.into_iter().flatten().collect();
        let cuts: Vec<_> = cuts.into_iter().flatten().collect();
        export_sets(&dir, &topo, &plan, g.fingerprint(), &paths, &cuts)?;
    }
    Ok(())
}

fn unknown(kind: &str, id: &str) -> String {
    format!("unknown {kind} algorithm {id:?}; see `netavail algorithms`")
}

/// Writes Pathset_<T>.csv, Mincutset_<T>.csv (if cuts ran) and meta.json.
fn export_sets(
    dir: &Path,
    topo: &Topology,
    plan: &Plan,
    graph: Fingerprint,
    paths: &[SetFamily],
    cuts: &[SetFamily],
) -> Result<()> {
    std::fs::create_dir_all(dir).with_context(|| format!("creating {}", dir.display()))?;
    let name = if topo.name().is_empty() {
        "topology"
    } else {
        topo.name()
    };
    let write = |file: String, text: String| {
        let path = dir.join(file);
        std::fs::write(&path, text).with_context(|| format!("writing {}", path.display()))
    };
    write(format!("Pathset_{name}.csv"), sets_csv(paths, &topo.ids()))?;
    // Only the algorithm parts of these keys matter here
    let algos = plan.keys(&graph, 0, 0);
    if algos.cuts.is_some() {
        write(format!("Mincutset_{name}.csv"), sets_csv(cuts, &topo.ids()))?;
    }
    let meta = Meta {
        graph: hex(&graph),
        paths: AlgoMeta::from(algos.paths.algo),
        cuts: algos.cuts.map(|c| AlgoMeta::from(c.algo)),
    };
    write("meta.json".into(), meta.to_json() + "\n")?;
    Ok(())
}

/// Returns whether everything that could be checked matched.
fn verify(topology: &Path, dir: &Path) -> Result<bool> {
    let topo = read_topology(topology)?;
    let g = topo.graph();
    let find = |prefix: &str| -> Result<Option<String>> {
        let mut hits = Vec::new();
        for entry in std::fs::read_dir(dir).with_context(|| format!("reading {}", dir.display()))? {
            let path = entry?.path();
            let file = path.file_name().unwrap_or_default().to_string_lossy();
            if file.starts_with(prefix) && file.ends_with(".csv") {
                hits.push(path);
            }
        }
        match hits.as_slice() {
            [] => Ok(None),
            [path] => Ok(Some(std::fs::read_to_string(path)?)),
            _ => bail!("more than one {prefix}*.csv in {}", dir.display()),
        }
    };
    let sets = |prefix: &str, kind| -> Result<Option<Vec<SetFamily>>> {
        let Some(text) = find(prefix)? else {
            return Ok(None);
        };
        let families = read_sets(&text, kind).with_context(|| format!("{prefix}*.csv"))?;
        validate_sets(g, &families).with_context(|| format!("{prefix}*.csv"))?;
        Ok(Some(families))
    };
    let paths = sets("Pathset_", SetKind::Paths)?;
    let cuts = sets("Mincutset_", SetKind::Cuts)?;
    let table = find("Availability_")?
        .map(|text| read_availability(&text))
        .transpose()
        .context("Availability_*.csv")?;

    let mut all_ok = true;
    let mut report = |what: String, failures: Option<Vec<String>>| match failures {
        None => println!("skip  {what}: reference file missing"),
        Some(f) if f.is_empty() => println!("ok    {what}"),
        Some(f) => {
            all_ok = false;
            println!("FAIL  {what}: {} mismatches", f.len());
            for line in f.iter().take(10) {
                println!("      {line}");
            }
        }
    };
    for algo in registry::path_algorithms() {
        let failures = paths.as_ref().map(|p| check_paths(*algo, g, p));
        report(format!("paths {}", algo.info().id), failures);
    }
    for algo in registry::cut_algorithms() {
        let failures = paths
            .as_ref()
            .zip(cuts.as_ref())
            .map(|(p, c)| check_cuts(*algo, p, c));
        report(format!("cuts  {}", algo.info().id), failures);
    }
    for algo in registry::availability_algorithms() {
        let input = match algo.input() {
            SetKind::Paths => paths.as_ref(),
            SetKind::Cuts => cuts.as_ref(),
        };
        let failures = input
            .zip(table.as_ref())
            .map(|(sets, t)| check_availability(*algo, sets, t, g.node_count()));
        report(format!("avail {}", algo.info().id), failures);
    }
    Ok(all_ok)
}
