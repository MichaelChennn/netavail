//! Result files: per-pair CSV with stage times, set export and `meta.json`.

use std::fmt::Write;
use std::sync::Mutex;

use netavail_core::cache::AlgoKey;
use netavail_core::control::{Cancelled, Stage, StageEvent};
use netavail_core::graph::Fingerprint;
use netavail_core::types::{NodeId, NodeSet, SetFamily, SetKind};
use netavail_core::{Control, PairResult};
use serde::{Deserialize, Serialize};

use crate::topology::Prob;

/// Milliseconds spent in each stage; `None` if the stage did not run (not chosen or cached).
#[derive(Clone, Copy, Default, PartialEq, Debug, Serialize)]
pub struct StageTimes {
    pub paths_ms: Option<f64>,
    pub cuts_ms: Option<f64>,
    pub prepare_ms: Option<f64>,
    pub evaluate_ms: Option<f64>,
}

impl StageTimes {
    fn slot(&mut self, stage: Stage) -> &mut Option<f64> {
        match stage {
            Stage::Paths => &mut self.paths_ms,
            Stage::Cuts => &mut self.cuts_ms,
            Stage::Prepare => &mut self.prepare_ms,
            Stage::Evaluate => &mut self.evaluate_ms,
        }
    }
}

/// A [`PairResult`] with the time of each stage.
#[derive(Clone, PartialEq, Debug)]
pub struct PairReport {
    pub result: PairResult,
    pub times: StageTimes,
}

/// Times the stages of one pair with `clock` (milliseconds); other calls go to `inner`.
///
/// Core cannot time itself, so the CLI passes an `Instant`-based clock
/// and the browser passes `performance.now()`.
pub struct StageTimer<'a> {
    clock: &'a (dyn Fn() -> f64 + Sync),
    inner: &'a dyn Control,
    state: Mutex<(StageTimes, f64)>,
}

impl<'a> StageTimer<'a> {
    pub fn new(clock: &'a (dyn Fn() -> f64 + Sync), inner: &'a dyn Control) -> StageTimer<'a> {
        StageTimer {
            clock,
            inner,
            state: Mutex::new((StageTimes::default(), 0.0)),
        }
    }

    pub fn times(&self) -> StageTimes {
        self.state.lock().unwrap().0
    }
}

impl Control for StageTimer<'_> {
    fn check(&self) -> Result<(), Cancelled> {
        self.inner.check()
    }

    fn on_stage(&self, src: NodeId, dst: NodeId, stage: Stage, event: StageEvent) {
        let now = (self.clock)();
        let mut state = self.state.lock().unwrap();
        match event {
            StageEvent::Started => state.1 = now,
            StageEvent::Finished => *state.0.slot(stage) = Some(now - state.1),
        }
        drop(state);
        self.inner.on_stage(src, dst, stage, event);
    }

    fn max_sets(&self) -> Option<usize> {
        self.inner.max_sets()
    }

    fn max_terms(&self) -> Option<usize> {
        self.inner.max_terms()
    }
}

/// `bench --out`: one row per algorithm and pair with set counts, stage times in ms and error.
/// Nodes are written as `ids[node]`.
pub fn times_csv(ids: &[&str], rows: &[(&str, PairReport)]) -> String {
    let mut out = String::from(
        "algo,source,target,paths,cuts,paths_ms,cuts_ms,prepare_ms,evaluate_ms,error\n",
    );
    let opt = |v: Option<usize>| v.map(|v| v.to_string()).unwrap_or_default();
    let ms = |v: Option<f64>| v.map(|v| format!("{v:.3}")).unwrap_or_default();
    for (
        algo,
        PairReport {
            result: r,
            times: t,
        },
    ) in rows
    {
        let error = r.error.as_ref().map(|e| e.to_string()).unwrap_or_default();
        writeln!(
            out,
            "{algo},{},{},{},{},{},{},{},{},{}",
            ids[r.src as usize],
            ids[r.dst as usize],
            opt(r.path_count),
            opt(r.cut_count),
            ms(t.paths_ms),
            ms(t.cuts_ms),
            ms(t.prepare_ms),
            ms(t.evaluate_ms),
            csv_field(&error)
        )
        .unwrap();
    }
    out
}

/// A pair and its availability per scenario, or its error.
pub type AvailabilityRow = PairOutcome<Vec<f64>>;

/// Availability in the reference format (`Availability_<T>.csv`): one row per pair,
/// one column per scenario. A pair without values (it failed) gets empty cells.
pub fn availability_csv(ids: &[&str], probs: &[Prob], rows: &[AvailabilityRow]) -> String {
    let mut out = String::from("source,target");
    for p in probs {
        write!(out, ",{p} Availability").unwrap();
    }
    out.push('\n');
    for ((src, dst), values) in rows {
        write!(out, "{},{}", ids[*src as usize], ids[*dst as usize]).unwrap();
        for i in 0..probs.len() {
            match values {
                Ok(v) => write!(out, ",{}", v[i]).unwrap(),
                Err(_) => out.push(','),
            }
        }
        out.push('\n');
    }
    out
}

/// One set as `[a, b, c]`, each node written as its id.
pub fn format_set(set: &[NodeId], ids: &[&str]) -> String {
    let nodes: Vec<&str> = set.iter().map(|&v| ids[v as usize]).collect();
    format!("[{}]", nodes.join(", "))
}

/// Sets in the reference format (`Pathset_<T>.csv` / `Mincutset_<T>.csv`), one family per row.
/// Nodes are written as `ids[node]`.
pub fn sets_csv(families: &[SetFamily], ids: &[&str]) -> String {
    let column = match families.first().map(|f| f.kind) {
        Some(SetKind::Cuts) => "mincutsets",
        _ => "pathsets",
    };
    let mut out = format!("source,target,{column},length\n");
    for f in families {
        let sets: Vec<String> = f.sets.iter().map(|set| format_set(set, ids)).collect();
        writeln!(
            out,
            "{},{},\"[{}]\",{}",
            ids[f.src as usize],
            ids[f.dst as usize],
            sets.join(", "),
            f.sets.len()
        )
        .unwrap();
    }
    out
}

/// A pair and what was computed for it, or the error that stopped it.
pub type PairOutcome<T> = ((NodeId, NodeId), Result<T, String>);

/// One pair in JSON: its nodes, then its result or its error.
#[derive(Serialize)]
struct PairJson<'a> {
    src: &'a str,
    dst: &'a str,
    #[serde(flatten)]
    outcome: Outcome<'a>,
}

/// Written as one field named after the variant, such as `"sets": [...]`.
#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
enum Outcome<'a> {
    Sets(Vec<Vec<&'a str>>),
    Availability(&'a [f64]),
    Error(&'a str),
}

impl<'a> PairJson<'a> {
    fn new<T>(
        ids: &[&'a str],
        ((src, dst), outcome): &'a PairOutcome<T>,
        ok: impl FnOnce(&'a T) -> Outcome<'a>,
    ) -> PairJson<'a> {
        PairJson {
            src: ids[*src as usize],
            dst: ids[*dst as usize],
            outcome: match outcome {
                Ok(v) => ok(v),
                Err(e) => Outcome::Error(e),
            },
        }
    }
}

#[derive(Serialize)]
struct SetsJson<'a> {
    topology: &'a str,
    kind: &'a str,
    algo: &'a str,
    pairs: Vec<PairJson<'a>>,
}

/// Sets as one line of JSON: the topology, the algorithm, and each pair's sets as node ids.
pub fn sets_json(
    topology: &str,
    kind: SetKind,
    algo: &str,
    ids: &[&str],
    rows: &[PairOutcome<SetFamily>],
) -> String {
    let name = |set: &NodeSet| set.iter().map(|&v| ids[v as usize]).collect();
    let pairs = rows
        .iter()
        .map(|row| {
            PairJson::new(ids, row, |f| {
                Outcome::Sets(f.sets.iter().map(name).collect())
            })
        })
        .collect();
    let kind = match kind {
        SetKind::Paths => "paths",
        SetKind::Cuts => "cuts",
    };
    let doc = SetsJson {
        topology,
        kind,
        algo,
        pairs,
    };
    serde_json::to_string(&doc).expect("sets always serialize") + "\n"
}

/// What an availability result was computed with.
#[derive(Serialize)]
pub struct AvailabilitySetup<'a> {
    pub topology: &'a str,
    pub algo: &'a str,
    /// The cut algorithm feeding `algo`, if it works from cut sets.
    pub cut_algo: Option<&'a str>,
    pub p: &'a [Prob],
    pub link_prob: Option<Prob>,
}

#[derive(Serialize)]
struct AvailabilityJson<'a> {
    topology: &'a str,
    kind: &'a str,
    algo: &'a str,
    cut_algo: Option<&'a str>,
    p: &'a [Prob],
    link_prob: Option<Prob>,
    pairs: Vec<PairJson<'a>>,
}

/// Availability as one line of JSON: the setup, then each pair's values, one per p.
pub fn availability_json(
    setup: &AvailabilitySetup,
    ids: &[&str],
    rows: &[AvailabilityRow],
) -> String {
    let pairs = rows
        .iter()
        .map(|row| PairJson::new(ids, row, |v| Outcome::Availability(v)))
        .collect();
    let doc = AvailabilityJson {
        topology: setup.topology,
        kind: "avail",
        algo: setup.algo,
        cut_algo: setup.cut_algo,
        p: setup.p,
        link_prob: setup.link_prob,
        pairs,
    };
    serde_json::to_string(&doc).expect("availability always serializes") + "\n"
}

/// Contents of `meta.json` next to exported sets: which graph and algorithms produced them.
#[derive(Serialize, Debug)]
pub struct Meta {
    /// Graph fingerprint as 64 hex digits.
    pub graph: String,
    pub paths: AlgoMeta,
    pub cuts: Option<AlgoMeta>,
}

/// The graph fingerprint recorded in a `meta.json`.
pub fn meta_graph(text: &str) -> Result<String, serde_json::Error> {
    #[derive(Deserialize)]
    struct Graph {
        graph: String,
    }
    serde_json::from_str::<Graph>(text).map(|m| m.graph)
}

#[derive(Serialize, Debug)]
pub struct AlgoMeta {
    pub id: &'static str,
    pub version: u32,
}

impl From<AlgoKey> for AlgoMeta {
    fn from(key: AlgoKey) -> AlgoMeta {
        AlgoMeta {
            id: key.id,
            version: key.version,
        }
    }
}

impl Meta {
    pub fn to_json(&self) -> String {
        serde_json::to_string_pretty(self).expect("Meta always serializes")
    }
}

/// Lower-case hex of a fingerprint.
pub fn hex(fp: &Fingerprint) -> String {
    fp.as_bytes().iter().map(|b| format!("{b:02x}")).collect()
}

/// Quotes a field that contains a comma, quote or newline.
fn csv_field(s: &str) -> String {
    if s.contains([',', '"', '\n']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// `x` rounded to `digits` significant digits, trailing zeros kept.
pub fn significant(x: f64, digits: i32) -> String {
    if x == 0.0 || !x.is_finite() {
        return x.to_string();
    }
    let mut magnitude = x.abs().log10().floor() as i32;
    // Rounding can carry into a new digit: 0.99996 becomes 1.00, not 1.000.
    let decimals = (digits - 1 - magnitude).max(0) as usize;
    if format!("{x:.decimals$}").parse::<f64>().unwrap().abs() >= 10f64.powi(magnitude + 1) {
        magnitude += 1;
    }
    let decimals = (digits - 1 - magnitude).max(0) as usize;
    format!("{x:.decimals$}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reference::read_sets;
    use netavail_core::sets::minimalpaths::Dfs;
    use netavail_core::{Error, Graph, NoControl, Plan, run_pair};
    use std::sync::atomic::{AtomicU32, Ordering};

    #[test]
    fn sets_json_names_nodes_by_id_and_keeps_failed_pairs() {
        let family = SetFamily {
            src: 0,
            dst: 2,
            kind: SetKind::Paths,
            sets: vec![vec![0, 1, 2]],
        };
        let rows = vec![((0, 2), Ok(family)), ((1, 2), Err("cancelled".to_string()))];

        let text = sets_json("path", SetKind::Paths, "dfs", &["a", "b", "c"], &rows);

        assert_eq!(
            text,
            r#"{"topology":"path","kind":"paths","algo":"dfs","pairs":[{"src":"a","dst":"c","sets":[["a","b","c"]]},{"src":"b","dst":"c","error":"cancelled"}]}"#
                .to_string()
                + "\n"
        );
    }

    #[test]
    fn availability_json_writes_the_setup_and_each_pair() {
        let rows = vec![
            ((0, 1), Ok(vec![0.5, 0.25])),
            ((0, 2), Err("failed".into())),
        ];
        let setup = AvailabilitySetup {
            topology: "t",
            algo: "cut_disjoint",
            cut_algo: Some("decision_tree"),
            p: &[Prob::Uniform(0.9), Prob::File],
            link_prob: None,
        };

        let text = availability_json(&setup, &["a", "b", "c"], &rows);

        assert_eq!(
            text,
            r#"{"topology":"t","kind":"avail","algo":"cut_disjoint","cut_algo":"decision_tree","p":[0.9,"file"],"link_prob":null,"pairs":[{"src":"a","dst":"b","availability":[0.5,0.25]},{"src":"a","dst":"c","error":"failed"}]}"#
                .to_string()
                + "\n"
        );
    }

    #[test]
    fn timer_records_each_stage_between_its_events() {
        let ticks = AtomicU32::new(0);
        // 0, 10, 30, 60, …: each call advances 10 ms more than the last
        let clock = || {
            let n = ticks.fetch_add(1, Ordering::Relaxed) as f64;
            5.0 * n * (n + 1.0)
        };
        let timer = StageTimer::new(&clock, &NoControl);
        let plan = Plan::new(&Dfs, None, None).unwrap();
        let g = Graph::from_edges(3, &[(0, 1), (1, 2)]).unwrap();

        run_pair(&plan, &g, 0, 2, &[], &timer);

        assert_eq!(
            timer.times(),
            StageTimes {
                paths_ms: Some(10.0),
                ..StageTimes::default()
            }
        );
    }

    #[test]
    fn times_csv_has_one_row_per_algorithm_and_pair_and_blank_cells_for_missing_values() {
        let ok = PairReport {
            result: PairResult {
                src: 0,
                dst: 2,
                path_count: Some(1),
                cut_count: Some(3),
                availability: vec![0.125, 0.5],
                error: None,
            },
            times: StageTimes {
                paths_ms: Some(1.5),
                cuts_ms: Some(0.25),
                prepare_ms: None,
                evaluate_ms: Some(0.0005),
            },
        };
        let failed = PairReport {
            result: PairResult {
                src: 1,
                dst: 2,
                path_count: Some(4),
                cut_count: None,
                availability: vec![],
                error: Some(Error::ScenarioSize {
                    scenario: 1,
                    nodes: 2,
                    node_count: 3,
                }),
            },
            times: StageTimes::default(),
        };

        let csv = times_csv(&["a", "b", "c"], &[("path_sdp", ok), ("path_sdp", failed)]);

        assert_eq!(
            csv,
            "algo,source,target,paths,cuts,paths_ms,cuts_ms,prepare_ms,evaluate_ms,error\n\
             path_sdp,a,c,1,3,1.500,0.250,,0.001,\n\
             path_sdp,b,c,4,,,,,,\"scenario 1 has probabilities for 2 nodes, the graph has 3\"\n"
        );
    }

    #[test]
    fn exported_sets_read_back_unchanged() {
        let families = vec![
            SetFamily {
                kind: SetKind::Cuts,
                src: 0,
                dst: 1,
                sets: vec![vec![0], vec![1], vec![2, 13, 14]],
            },
            SetFamily {
                kind: SetKind::Cuts,
                src: 0,
                dst: 2,
                sets: vec![vec![0], vec![2]],
            },
        ];

        let ids: Vec<String> = (0..15).map(|i| i.to_string()).collect();
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();

        let csv = sets_csv(&families, &ids);

        assert!(
            csv.starts_with("source,target,mincutsets,length\n0,1,\"[[0], [1], [2, 13, 14]]\",3\n")
        );
        assert_eq!(read_sets(&csv, SetKind::Cuts).unwrap(), families);
    }

    #[test]
    fn availability_csv_leaves_failed_pairs_empty() {
        let rows = vec![
            ((0, 1), Ok(vec![0.5, 0.25])),
            ((0, 2), Err("failed".into())),
        ];

        let csv = availability_csv(&["a", "b", "c"], &[Prob::Uniform(0.9), Prob::File], &rows);

        assert_eq!(
            csv,
            "source,target,0.9 Availability,file Availability\na,b,0.5,0.25\na,c,,\n"
        );
    }

    #[test]
    fn sets_are_written_with_node_ids() {
        let family = SetFamily {
            kind: SetKind::Paths,
            src: 0,
            dst: 2,
            sets: vec![vec![0, 1, 2]],
        };
        let ids = ["a", "b", "c"];

        assert_eq!(format_set(&family.sets[0], &ids), "[a, b, c]");
        assert_eq!(
            sets_csv(&[family], &ids),
            "source,target,pathsets,length\na,c,\"[[a, b, c]]\",1\n"
        );
    }

    #[test]
    fn meta_names_graph_and_algorithms() {
        let g = Graph::from_edges(2, &[(0, 1)]).unwrap();
        let meta = Meta {
            graph: hex(&g.fingerprint()),
            paths: AlgoMeta {
                id: "dfs",
                version: 1,
            },
            cuts: None,
        };

        let json: serde_json::Value = serde_json::from_str(&meta.to_json()).unwrap();

        assert_eq!(json["graph"].as_str().unwrap().len(), 64);
        assert_eq!(json["paths"]["id"], "dfs");
        assert!(json["cuts"].is_null());
        assert_eq!(meta_graph(&meta.to_json()).unwrap(), meta.graph);
    }

    #[test]
    fn significant_keeps_ten_digits_and_trailing_zeros() {
        assert_eq!(significant(0.7974173790000001, 10), "0.7974173790");
        assert_eq!(significant(0.9997999999950029, 10), "0.9998000000");
        assert_eq!(significant(0.000123456789012, 10), "0.0001234567890");
        assert_eq!(significant(1.0, 10), "1.000000000");
        assert_eq!(significant(0.0, 10), "0");
        assert_eq!(significant(0.99999999999, 10), "1.000000000");
    }
}
