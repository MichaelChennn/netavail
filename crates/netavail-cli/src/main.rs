//! `netavail` command line.

mod bench;
mod examples;

use std::collections::HashMap;
use std::io::IsTerminal;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use anyhow::{Context, Result, bail};
use clap::{Args, Parser, Subcommand, ValueEnum};
use netavail_core::control::Cancelled;
use netavail_core::registry::{self, AlgoInfo};
use netavail_core::types::{NodeId, SetFamily, SetKind};
use netavail_core::{Cache, Control, PathAlgorithm, Plan, all_pairs, map_pairs, run_pair_cached};
use netavail_io::explain::{Limit, explain, underlined};
use netavail_io::reference::{
    check_availability, check_cuts, check_paths, read_availability, read_sets_with, validate_sets,
};
use netavail_io::results::{
    AlgoMeta, AvailabilityRow, AvailabilitySetup, Meta, PairOutcome, availability_csv,
    availability_json, format_set, hex, meta_graph, sets_csv, sets_json, significant,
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
    /// Topology JSON file, or the name of a built-in example (see `netavail topologies`)
    topology: PathBuf,
    /// Source node, by its id in the topology (or its label). Leave out SRC and DST for every pair
    #[arg(requires = "dst")]
    src: Option<String>,
    /// Destination node, like SRC
    dst: Option<String>,
}

/// Where the result goes and how it is written.
#[derive(Args)]
struct Batch {
    /// Write the result to FILE instead of the terminal, as CSV unless --format says otherwise
    #[arg(long, value_name = "FILE")]
    out: Option<PathBuf>,
    /// How to write the result: text to read, CSV in the format of the original C++ tool, or JSON.
    /// Default: text, or csv with --out
    #[arg(long, value_name = "FORMAT")]
    format: Option<Format>,
    /// Only when computing every pair: how many pairs run at the same time; 0 means one per CPU core
    #[arg(long, value_name = "N", default_value_t = 0)]
    threads: usize,
}

#[derive(Clone, Copy, PartialEq, ValueEnum)]
enum Format {
    Text,
    Csv,
    Json,
}

impl Batch {
    fn format(&self) -> Format {
        match (self.format, &self.out) {
            (Some(f), _) => f,
            (None, Some(_)) => Format::Csv,
            (None, None) => Format::Text,
        }
    }
}

#[derive(Args)]
struct AvailArgs {
    #[command(flatten)]
    target: Target,
    /// Availability algorithm; `netavail algorithms` lists them
    #[arg(long, value_name = "ID", default_value = "path_sdp")]
    algo: String,
    /// Cut set algorithm, used only when --algo works from cut sets (cut_disjoint)
    #[arg(long, value_name = "ID", default_value = "decision_tree")]
    cut_algo: String,
    /// The probability that a node is up, from 0 to 1, for every node; or `file` to use each
    /// node's own `prob`. Give several, separated by commas, to get one result each
    #[arg(
        long,
        value_name = "P,...",
        value_delimiter = ',',
        default_value = "0.9,0.99,0.999,0.9999"
    )]
    p: Vec<Prob>,
    /// Link availability: a number in [0, 1] for every link, or `file` for each link's own
    /// `prob`. Links never fail if left out
    #[arg(long, value_name = "P")]
    link_prob: Option<Prob>,
    /// Read path or cut sets saved by --save-sets from DIR instead of computing them
    #[arg(long, value_name = "DIR", conflicts_with_all = ["link_prob", "save_sets"])]
    sets: Option<PathBuf>,
    /// Also save the path and cut sets to DIR, for --sets or `verify`
    #[arg(long, value_name = "DIR", conflicts_with = "link_prob")]
    save_sets: Option<PathBuf>,
    #[command(flatten)]
    batch: Batch,
}

#[derive(Args)]
struct ExprArgs {
    /// Topology JSON file, or the name of a built-in example (see `netavail topologies`)
    topology: PathBuf,
    /// Source node, by its id in the topology (or its label)
    src: String,
    /// Destination node, like SRC
    dst: String,
    /// Availability algorithm whose formula to show; `netavail algorithms` lists them
    #[arg(long, value_name = "ID", default_value = "path_sdp")]
    algo: String,
    /// Cut set algorithm, used only when --algo works from cut sets (cut_disjoint)
    #[arg(long, value_name = "ID", default_value = "decision_tree")]
    cut_algo: String,
    /// The probability that a node is up, from 0 to 1, for every node; or `file` to use each
    /// node's own `prob`
    #[arg(long, value_name = "P", default_value = "0.9")]
    p: Prob,
    /// Write to FILE instead of the terminal, with every set and term; the terminal shows
    /// the first 20 of each
    #[arg(long, value_name = "FILE")]
    out: Option<PathBuf>,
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
    /// Availability: the probability that SRC can reach DST
    Avail(AvailArgs),
    /// Explain an availability: the sets, the formula and the numbers behind it
    Expr(ExprArgs),
    /// Compare how fast algorithms run, and check that they give the same results
    Bench(bench::BenchArgs),
    /// List the algorithms you can pass to --algo and --cut-algo
    Algorithms,
    /// List the built-in example topologies and where they come from
    Topologies,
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
        Command::Topologies => {
            print!("{}", examples::table());
            Ok(true)
        }
        Command::Paths {
            target,
            algo,
            batch,
        } => in_pool(batch.threads, || {
            sets(&target, SetKind::Paths, &algo, &batch)
        })
        .map(|()| true),
        Command::Cuts {
            target,
            algo,
            batch,
        } => in_pool(batch.threads, || {
            sets(&target, SetKind::Cuts, &algo, &batch)
        })
        .map(|()| true),
        Command::Avail(args) => in_pool(args.batch.threads, || avail(&args)).map(|()| true),
        Command::Expr(args) => expr(&args).map(|()| true),
        Command::Bench(args) => in_pool(args.threads, || bench::bench(&args)),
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

/// Runs `f` on a pool of `threads` workers (0: one per CPU core).
fn in_pool<T: Send>(threads: usize, f: impl FnOnce() -> Result<T> + Send) -> Result<T> {
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .context("starting the thread pool")?;
    pool.install(f)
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
    let header = ["kind", "id", "name", "ver", "old names", "summary"];
    let mut table = vec![header.map(str::to_string).to_vec()];
    for (kind, info) in rows {
        table.push(vec![
            kind.to_string(),
            info.id.to_string(),
            info.name.to_string(),
            info.version.to_string(),
            info.aliases.join(","),
            info.summary.to_string(),
        ]);
    }
    text_table(&table, &[3])
}

/// Rows as columns two spaces apart, each as wide as its widest cell.
/// Columns in `right` are right-aligned; a row may have fewer cells than the header.
fn text_table(rows: &[Vec<String>], right: &[usize]) -> String {
    let columns = rows.iter().map(Vec::len).max().unwrap_or(0);
    let widths: Vec<usize> = (0..columns)
        .map(|i| {
            let cells = rows.iter().filter_map(|r| r.get(i));
            cells.map(|c| c.chars().count()).max().unwrap_or(0)
        })
        .collect();
    let mut out = String::new();
    for row in rows {
        let cells: Vec<String> = row
            .iter()
            .zip(&widths)
            .enumerate()
            .map(|(i, (c, w))| match right.contains(&i) {
                true => format!("{c:>w$}"),
                false => format!("{c:<w$}"),
            })
            .collect();
        out += cells.join("  ").trim_end();
        out.push('\n');
    }
    out
}

/// A topology file or, if no such file exists, a built-in example.
fn read_topology(path: &Path) -> Result<Topology> {
    if !path.exists() {
        let name = path.to_string_lossy();
        return netavail_io::examples::find(&name)
            .map(|e| e.topology())
            .with_context(|| {
                format!(
                    "no file or built-in topology named {name:?}; \
                 `netavail topologies` lists the built-in ones"
                )
            });
    }
    let text =
        std::fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?;
    Topology::from_json(&text).with_context(|| format!("parsing {}", path.display()))
}

/// The pairs a command runs: the one given, or every pair i < j.
fn pairs(topo: &Topology, target: &Target) -> Result<Vec<(NodeId, NodeId)>> {
    let (Some(src), Some(dst)) = (&target.src, &target.dst) else {
        return Ok(all_pairs(topo.graph().node_count()));
    };
    Ok(vec![pair(topo, src, dst)?])
}

/// The two nodes with these ids or labels.
fn pair(topo: &Topology, src: &str, dst: &str) -> Result<(NodeId, NodeId)> {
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
    Ok((src, dst))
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
        "{}: {pairs} {noun} in {}{failed}",
        display_name(topo),
        duration(ms)
    );
}

/// A time in ms as 3 significant digits, in µs, ms or s.
fn duration(ms: f64) -> String {
    // Compare with 999.5 so that rounding never prints "1000 µs".
    if ms * 1000.0 < 999.5 {
        format!("{} µs", significant(ms * 1000.0, 3))
    } else if ms < 999.5 {
        format!("{} ms", significant(ms, 3))
    } else {
        format!("{} s", significant(ms / 1000.0, 3))
    }
}

/// Runs `f` for every pair and prints the time to stderr.
/// A failed pair keeps its error, also printed to stderr; for a single pair the error is returned.
fn compute<T: Send>(
    topo: &Topology,
    pairs: &[(NodeId, NodeId)],
    one_pair: bool,
    f: impl Fn(NodeId, NodeId) -> Result<T> + Sync,
) -> Result<Vec<PairOutcome<T>>> {
    if !one_pair {
        watch_ctrl_c()?;
    }
    let started = clock();
    let outputs = map_pairs(pairs, &CtrlC, |src, dst| ((src, dst), f(src, dst)));
    let elapsed = clock() - started;
    if outputs.len() < pairs.len() {
        eprintln!("cancelled after {} of {} pairs", outputs.len(), pairs.len());
    }
    let ids = topo.ids();
    let mut failed = 0;
    let mut results = Vec::new();
    for ((src, dst), output) in outputs {
        match output {
            Ok(value) => results.push(((src, dst), Ok(value))),
            Err(e) if one_pair => return Err(e),
            Err(e) => {
                failed += 1;
                eprintln!("{},{}: {e:#}", ids[src as usize], ids[dst as usize]);
                results.push(((src, dst), Err(format!("{e:#}"))));
            }
        }
    }
    report_time(topo, results.len(), elapsed, failed);
    Ok(results)
}

fn dfs() -> &'static dyn PathAlgorithm {
    registry::find_path("dfs").expect("dfs is registered")
}

/// `paths` and `cuts`: the sets in the format `batch` asks for.
fn sets(target: &Target, kind: SetKind, algo: &str, batch: &Batch) -> Result<()> {
    let topo = read_topology(&target.topology)?;
    // `id` is the algorithm's own id, also when `algo` is an old name
    let (plan, id) = match kind {
        SetKind::Paths => {
            let paths = registry::find_path(algo).with_context(|| unknown("path", algo))?;
            (Plan::new(paths, None, None)?, paths.info().id)
        }
        SetKind::Cuts => {
            let cuts = registry::find_cut(algo).with_context(|| unknown("cut", algo))?;
            (Plan::new(dfs(), Some(cuts), None)?, cuts.info().id)
        }
    };
    let g = topo.graph();
    let fingerprint = g.fingerprint();
    let pairs = pairs(&topo, target)?;
    let results = compute(&topo, &pairs, target.src.is_some(), |src, dst| {
        let mut cache = Cache::for_fingerprint(fingerprint);
        let result = run_pair_cached(&plan, g, src, dst, &[], &CtrlC, &mut cache);
        if let Some(e) = result.error {
            return Err(e.into());
        }
        let keys = plan.keys(cache.graph(), src, dst);
        let family = match keys.cuts {
            Some(k) => cache.cuts(&k),
            None => cache.paths(&keys.paths),
        };
        Ok(family
            .expect("a pair without an error has its sets")
            .clone())
    })?;
    let ids = topo.ids();
    let families: Vec<SetFamily> = results
        .iter()
        .filter_map(|(_, f)| f.as_ref().ok().cloned())
        .collect();
    let text = match batch.format() {
        Format::Text => sets_text(&families, kind, target.src.is_some(), &ids),
        Format::Csv => sets_csv(&families, &ids),
        Format::Json => sets_json(display_name(&topo), kind, id, &ids, &results),
    };
    write_out(batch.out.clone(), &text)
}

/// One pair's sets one per line, or every pair's sets as `src -> dst (n): ...` lines;
/// then the count.
fn sets_text(families: &[SetFamily], kind: SetKind, one_pair: bool, ids: &[&str]) -> String {
    let what = match kind {
        SetKind::Paths => "path",
        SetKind::Cuts => "cut",
    };
    let plural = |n: usize, noun: &str| format!("{n} {noun}{}", if n == 1 { "" } else { "s" });
    let mut out = String::new();
    if one_pair {
        let sets = &families[0].sets;
        for set in sets {
            out += &format_set(set, ids);
            out.push('\n');
        }
        out += &plural(sets.len(), &format!("{what} set"));
        out.push('\n');
        return out;
    }
    for f in families {
        let sets: Vec<String> = f.sets.iter().map(|set| format_set(set, ids)).collect();
        let (src, dst) = (ids[f.src as usize], ids[f.dst as usize]);
        out += &format!("{src} -> {dst} ({}): {}\n", sets.len(), sets.join(", "));
    }
    let total = families.iter().map(|f| f.sets.len()).sum();
    out += &format!(
        "{}, {}\n",
        plural(families.len(), "pair"),
        plural(total, &format!("{what} set"))
    );
    out
}

/// Path sets and, if the plan has cuts, cut sets of one pair, kept for --save-sets.
type PairSets = (SetFamily, Option<SetFamily>);

/// `avail`: one line per p for one pair, or reference CSV for every pair.
fn avail(args: &AvailArgs) -> Result<()> {
    let topo = read_topology(&args.target.topology)?;
    let algo = &args.algo;
    let avail = registry::find_availability(algo).with_context(|| unknown("availability", algo))?;
    let cuts = match avail.input() {
        SetKind::Cuts => {
            let id = &args.cut_algo;
            Some(registry::find_cut(id).with_context(|| unknown("cut", id))?)
        }
        SetKind::Paths => None,
    };
    // Read sets were made by whatever saved them, not by --cut-algo
    let cut_id = cuts.filter(|_| args.sets.is_none()).map(|c| c.info().id);
    let plan = Plan::new(dfs(), cuts, Some(avail))?;
    // With link failures, edge i is node n + i of the link graph
    let link_graph;
    let g = match args.link_prob {
        Some(_) => {
            link_graph = topo.link_graph();
            &link_graph
        }
        None => topo.graph(),
    };
    let scenarios = args
        .p
        .iter()
        .map(|&p| topo.scenario(p, args.link_prob))
        .collect::<Result<Vec<_>, _>>()
        .context("--p or --link-prob")?;
    let one_pair = args.target.src.is_some();

    let results: Vec<PairOutcome<(Vec<f64>, Option<PairSets>)>> = match &args.sets {
        Some(dir) => {
            let families = load_sets(dir, &topo, avail.input())?;
            let by_pair: HashMap<_, _> = families.iter().map(|f| ((f.src, f.dst), f)).collect();
            // Without SRC and DST, the pairs in the file
            let pairs = match one_pair {
                true => pairs(&topo, &args.target)?,
                false => families.iter().map(|f| (f.src, f.dst)).collect(),
            };
            compute(&topo, &pairs, one_pair, |src, dst| {
                let family = by_pair
                    .get(&(src, dst))
                    .with_context(|| format!("no sets for this pair in {}", dir.display()))?;
                let prepared = avail.prepare(family, &CtrlC)?;
                Ok((
                    scenarios.iter().map(|s| prepared.evaluate(s)).collect(),
                    None,
                ))
            })?
        }
        None => {
            let fingerprint = g.fingerprint();
            let keep = args.save_sets.is_some();
            compute(&topo, &pairs(&topo, &args.target)?, one_pair, |src, dst| {
                let mut cache = Cache::for_fingerprint(fingerprint);
                let result = run_pair_cached(&plan, g, src, dst, &scenarios, &CtrlC, &mut cache);
                if let Some(e) = result.error {
                    return Err(e.into());
                }
                let sets = keep.then(|| {
                    let keys = plan.keys(cache.graph(), src, dst);
                    let paths = cache.paths(&keys.paths).expect("paths ran").clone();
                    (paths, keys.cuts.and_then(|k| cache.cuts(&k).cloned()))
                });
                Ok((result.availability, sets))
            })?
        }
    };

    let mut rows: Vec<AvailabilityRow> = Vec::new();
    let (mut paths, mut cuts) = (Vec::new(), Vec::new());
    for (pair, output) in results {
        let (values, sets) = match output {
            Ok((values, sets)) => (Ok(values), sets),
            Err(e) => (Err(e), None),
        };
        rows.push((pair, values));
        if let Some((p, c)) = sets {
            paths.push(p);
            cuts.extend(c);
        }
    }
    if let Some(dir) = &args.save_sets {
        save_sets(dir, &topo, &plan, &paths, &cuts)?;
    }
    let ids = topo.ids();
    let text = match args.batch.format() {
        Format::Text if one_pair => {
            let values = rows[0]
                .1
                .as_ref()
                .expect("a single pair's error is returned");
            let mut text = format!("{:<8} availability\n", "p");
            for (p, a) in args.p.iter().zip(values) {
                text += &format!("{:<8} {}\n", p.to_string(), significant(*a, 10));
            }
            text
        }
        Format::Text => availability_table(&ids, &args.p, &rows),
        Format::Csv => availability_csv(&ids, &args.p, &rows),
        Format::Json => {
            let setup = AvailabilitySetup {
                topology: display_name(&topo),
                algo: avail.info().id,
                cut_algo: cut_id,
                p: &args.p,
                link_prob: args.link_prob,
            };
            availability_json(&setup, &ids, &rows)
        }
    };
    write_out(args.batch.out.clone(), &text)
}

/// `expr`: how one pair's availability is computed, as text.
fn expr(args: &ExprArgs) -> Result<()> {
    let topo = read_topology(&args.topology)?;
    let algo = &args.algo;
    let avail = registry::find_availability(algo).with_context(|| unknown("availability", algo))?;
    let id = &args.cut_algo;
    let cuts = registry::find_cut(id).with_context(|| unknown("cut", id))?;
    let pair = pair(&topo, &args.src, &args.dst)?;
    let p = topo.scenario(args.p, None).context("--p")?;
    let limit = args.out.is_none().then_some(Limit {
        count: 20,
        see_all: "use --out FILE",
    });
    let mut text = explain(&topo, pair, avail, cuts, &p, limit, &CtrlC)?;
    if args.out.is_none() && std::io::stdout().is_terminal() {
        text = underlined(&text);
    }
    write_out(args.out.clone(), &text)
}

/// Every pair's availability: one row per pair, one column per p; a failed pair says so.
fn availability_table(ids: &[&str], probs: &[Prob], rows: &[AvailabilityRow]) -> String {
    let header = std::iter::once("pair".to_string()).chain(probs.iter().map(|p| p.to_string()));
    let mut table: Vec<Vec<String>> = vec![header.collect()];
    for ((src, dst), values) in rows {
        let mut row = vec![format!("{} -> {}", ids[*src as usize], ids[*dst as usize])];
        match values {
            Ok(v) => row.extend(v.iter().map(|a| significant(*a, 10))),
            Err(_) => row.push("failed".to_string()),
        }
        table.push(row);
    }
    text_table(&table, &[])
}

/// Writes Pathset_<T>.csv, Mincutset_<T>.csv (if the plan has cuts) and meta.json.
fn save_sets(
    dir: &Path,
    topo: &Topology,
    plan: &Plan,
    paths: &[SetFamily],
    cuts: &[SetFamily],
) -> Result<()> {
    std::fs::create_dir_all(dir).with_context(|| format!("creating {}", dir.display()))?;
    let name = display_name(topo);
    let ids = topo.ids();
    let write = |file: String, text: String| {
        let path = dir.join(file);
        std::fs::write(&path, text).with_context(|| format!("writing {}", path.display()))
    };
    write(format!("Pathset_{name}.csv"), sets_csv(paths, &ids))?;
    let graph = topo.graph().fingerprint();
    // Only the algorithm parts of these keys matter here
    let algos = plan.keys(&graph, 0, 0);
    if algos.cuts.is_some() {
        write(format!("Mincutset_{name}.csv"), sets_csv(cuts, &ids))?;
    }
    let meta = Meta {
        graph: hex(&graph),
        paths: AlgoMeta::from(algos.paths.algo),
        cuts: algos.cuts.map(|c| AlgoMeta::from(c.algo)),
    };
    write("meta.json".into(), meta.to_json() + "\n")
}

/// Reads the sets of `kind` that --save-sets wrote to `dir`, checking meta.json if present.
fn load_sets(dir: &Path, topo: &Topology, kind: SetKind) -> Result<Vec<SetFamily>> {
    let meta = dir.join("meta.json");
    if meta.exists() {
        let text = std::fs::read_to_string(&meta)
            .with_context(|| format!("reading {}", meta.display()))?;
        let graph = meta_graph(&text).with_context(|| format!("parsing {}", meta.display()))?;
        if graph != hex(&topo.graph().fingerprint()) {
            bail!(
                "the sets in {} were saved for another graph than {}",
                dir.display(),
                display_name(topo)
            );
        }
    }
    let prefix = match kind {
        SetKind::Paths => "Pathset_",
        SetKind::Cuts => "Mincutset_",
    };
    read_set_file(dir, prefix, kind, topo)?
        .with_context(|| format!("no {prefix}*.csv in {}", dir.display()))
}

/// The only `<prefix>*.csv` in `dir`, if there is one.
fn find_csv(dir: &Path, prefix: &str) -> Result<Option<String>> {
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
}

/// Reads and checks the sets in `<prefix>*.csv`, with nodes written as ids.
fn read_set_file(
    dir: &Path,
    prefix: &str,
    kind: SetKind,
    topo: &Topology,
) -> Result<Option<Vec<SetFamily>>> {
    let Some(text) = find_csv(dir, prefix)? else {
        return Ok(None);
    };
    let ids = topo.ids();
    let node = |s: &str| match ids.iter().position(|&id| id == s) {
        Some(i) => Ok(i as NodeId),
        None => Err(format!("no node {s:?} in {}", display_name(topo))),
    };
    let families = read_sets_with(&text, kind, &node).with_context(|| format!("{prefix}*.csv"))?;
    validate_sets(topo.graph(), &families).with_context(|| format!("{prefix}*.csv"))?;
    Ok(Some(families))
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

/// From now on Ctrl-C stops starting new pairs instead of killing the process.
fn watch_ctrl_c() -> Result<()> {
    ctrlc::set_handler(|| CANCELLED.store(true, Ordering::Relaxed))
        .context("installing the Ctrl-C handler")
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

fn unknown(kind: &str, id: &str) -> String {
    format!("unknown {kind} algorithm {id:?}; see `netavail algorithms`")
}

/// Returns whether everything that could be checked matched.
fn verify(topology: &Path, dir: &Path) -> Result<bool> {
    let topo = read_topology(topology)?;
    let g = topo.graph();
    let paths = read_set_file(dir, "Pathset_", SetKind::Paths, &topo)?;
    let cuts = read_set_file(dir, "Mincutset_", SetKind::Cuts, &topo)?;
    let table = find_csv(dir, "Availability_")?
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

#[cfg(test)]
mod tests {
    use super::duration;

    #[test]
    fn duration_picks_the_unit_and_keeps_three_digits() {
        assert_eq!(duration(0.0213), "21.3 µs");
        assert_eq!(duration(0.0009), "0.900 µs");
        assert_eq!(duration(0.99996), "1.00 ms");
        assert_eq!(duration(8.4512), "8.45 ms");
        assert_eq!(duration(120.4), "120 ms");
        assert_eq!(duration(999.7), "1.00 s");
        assert_eq!(duration(3214.0), "3.21 s");
        assert_eq!(duration(0.0), "0 µs");
    }
}
