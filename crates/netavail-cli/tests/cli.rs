//! End-to-end runs of the `netavail` binary on a small reference topology.

use std::path::PathBuf;
use std::process::{Command, Output};

fn reference_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/reference/Germany_17")
}

fn netavail(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_netavail"))
        .args(args)
        .output()
        .unwrap()
}

fn stdout(out: &Output) -> String {
    String::from_utf8_lossy(&out.stdout).into_owned()
}

/// Runs `netavail` with `--out` to a file named after `name` and returns the CSV.
fn csv_out(name: &str, args: &[&str]) -> String {
    let file = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("{name}.csv"));
    let mut all = args.to_vec();
    all.extend_from_slice(&["--out", file.to_str().unwrap()]);
    let out = netavail(&all);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    std::fs::read_to_string(file).unwrap()
}

#[test]
fn algorithms_lists_the_registry() {
    let out = netavail(&["algorithms"]);

    assert!(out.status.success());
    assert!(stdout(&out).contains("dfs"));
    assert!(stdout(&out).contains("cut_disjoint"));
}

#[test]
fn verify_passes_on_reference_and_fails_on_a_wrong_path() {
    let dir = reference_dir();
    let topo = dir.join("topology.json");

    let ok = netavail(&["verify", topo.to_str().unwrap(), dir.to_str().unwrap()]);

    assert!(ok.status.success(), "{}", stdout(&ok));
    assert!(stdout(&ok).contains("ok    paths dfs"));

    // Drop one path of pair 0->1: still valid, but no longer complete
    let broken = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("verify_broken");
    std::fs::create_dir_all(&broken).unwrap();
    let csv = std::fs::read_to_string(dir.join("Pathset_Germany_17.csv")).unwrap();
    let csv = csv.replacen(
        "0,1,\"[[0, 13, 1], [0, 14, 1], [0, 2, 12, 16, 9, 5, 1]]\",3",
        "0,1,\"[[0, 13, 1], [0, 14, 1]]\",2",
        1,
    );
    std::fs::write(broken.join("Pathset_Germany_17.csv"), csv).unwrap();

    let fail = netavail(&["verify", topo.to_str().unwrap(), broken.to_str().unwrap()]);

    assert!(!fail.status.success());
    assert!(stdout(&fail).contains("FAIL  paths dfs: 1 mismatches"));
    assert!(stdout(&fail).contains("skip  avail cut_disjoint"));
}

/// Path a-b-c with links: a and c are joined only if a, b, c and both links are up.
#[test]
fn avail_with_link_prob_lets_links_fail() {
    let tmp = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("run_links");
    std::fs::create_dir_all(&tmp).unwrap();
    let topo = tmp.join("path.json");
    std::fs::write(
        &topo,
        r#"{"nodes": [{"id": "a"}, {"id": "b"}, {"id": "c"}],
            "edges": [{"source": "a", "target": "b"}, {"source": "b", "target": "c"}]}"#,
    )
    .unwrap();
    let topo = topo.to_str().unwrap();

    let csv = csv_out(
        "link_prob",
        &["avail", topo, "--p", "0.9", "--link-prob", "0.8"],
    );

    let rows: Vec<Vec<&str>> = csv
        .lines()
        .skip(1)
        .map(|l| l.split(',').collect())
        .collect();
    // Link nodes never appear as a source or destination
    let pairs: Vec<(&str, &str)> = rows.iter().map(|r| (r[0], r[1])).collect();
    assert_eq!(pairs, [("a", "b"), ("a", "c"), ("b", "c")]);
    let a_to_c: f64 = rows[1][2].parse().unwrap();
    assert!(
        (a_to_c - 0.9f64.powi(3) * 0.8f64.powi(2)).abs() < 1e-12,
        "{a_to_c}"
    );

    let bad = netavail(&["avail", topo, "--link-prob", "1.5"]);
    assert!(!bad.status.success());
    let stderr = String::from_utf8_lossy(&bad.stderr);
    assert!(
        stderr.contains("invalid value '1.5' for '--link-prob"),
        "{stderr}"
    );
}

/// Path a-b-c whose nodes and links carry their own probabilities in the file.
#[test]
fn avail_with_file_uses_each_node_and_link_probability() {
    let tmp = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("run_file");
    std::fs::create_dir_all(&tmp).unwrap();
    let topo = tmp.join("path.json");
    std::fs::write(
        &topo,
        r#"{"nodes": [{"id": "a", "prob": 0.5}, {"id": "b"}, {"id": "c", "prob": 0.25}],
            "edges": [{"source": "a", "target": "b", "prob": 0.8},
                      {"source": "b", "target": "c", "prob": 0.6}]}"#,
    )
    .unwrap();
    let topo = topo.to_str().unwrap();

    let csv = csv_out(
        "file_prob",
        &["avail", topo, "--p", "0.9,file", "--link-prob", "file"],
    );

    let mut lines = csv.lines();
    let header = lines.next().unwrap();
    assert_eq!(header, "source,target,0.9 Availability,file Availability");
    let a_to_c: Vec<f64> = lines.nth(1).unwrap().split(',').collect::<Vec<_>>()[2..4]
        .iter()
        .map(|v| v.parse().unwrap())
        .collect();
    let expected = [0.9f64.powi(3) * 0.8 * 0.6, 0.5 * 0.25 * 0.8 * 0.6];
    for (got, want) in a_to_c.iter().zip(expected) {
        assert!((got - want).abs() < 1e-12, "{got} vs {want}");
    }

    let bad = netavail(&["avail", topo, "--p", "high"]);
    assert!(!bad.status.success());
}

/// Links that never fail give the same availabilities as no link failures.
#[test]
fn avail_with_perfect_links_matches_avail_without_links() {
    let topo = reference_dir().join("topology.json");
    let topo = topo.to_str().unwrap();
    let availabilities = |extra: &[&str]| -> Vec<f64> {
        let mut args = vec!["avail", topo, "--p", "0.9"];
        args.extend_from_slice(extra);
        csv_out(&format!("perfect_links{}", extra.len()), &args)
            .lines()
            .skip(1)
            .map(|l| l.split(',').nth(2).unwrap().parse().unwrap())
            .collect()
    };

    let plain = availabilities(&[]);
    let links = availabilities(&["--link-prob", "1"]);

    assert_eq!(plain.len(), links.len());
    for (a, b) in plain.iter().zip(&links) {
        assert!((a - b).abs() < 1e-12, "{a} vs {b}");
    }
}

/// One thread and several threads give the same rows in the same order.
#[test]
fn avail_threads_do_not_change_results() {
    let topo = reference_dir().join("topology.json");
    let topo = topo.to_str().unwrap();
    let rows = |threads: &str| -> String {
        let args = [
            "avail",
            topo,
            "--algo",
            "cut_disjoint",
            "--p",
            "0.9",
            "--threads",
            threads,
        ];
        let out = netavail(&args);
        assert!(out.status.success());
        stdout(&out)
    };

    assert_eq!(rows("1"), rows("4"));
}

fn stderr(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

fn germany_17() -> String {
    reference_dir()
        .join("topology.json")
        .to_str()
        .unwrap()
        .to_string()
}

/// Path a-b-c whose ids differ from its labels A, B, C.
fn labelled_path(test: &str) -> String {
    let tmp = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(test);
    std::fs::create_dir_all(&tmp).unwrap();
    let topo = tmp.join("path.json");
    std::fs::write(
        &topo,
        r#"{"name": "path",
            "nodes": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}, {"id": "c", "label": "C"}],
            "edges": [{"source": "a", "target": "b"}, {"source": "b", "target": "c"}]}"#,
    )
    .unwrap();
    topo.to_str().unwrap().to_string()
}

#[test]
fn cuts_for_one_pair_prints_each_set_and_the_count() {
    let out = netavail(&["cuts", &germany_17(), "0", "16"]);

    assert!(out.status.success(), "{}", stderr(&out));
    assert_eq!(
        stdout(&out),
        "[0]\n[16]\n[9, 12]\n[1, 2, 14]\n[1, 12, 14]\n[2, 5, 14]\n\
         [2, 9, 14]\n[2, 13, 14]\n[5, 12, 14]\n[12, 13, 14]\n10 cut sets\n"
    );
    assert!(
        stderr(&out).starts_with("Germany_17: 1 pair in "),
        "{}",
        stderr(&out)
    );
}

#[test]
fn paths_for_one_pair_prints_each_set_and_the_count() {
    let out = netavail(&["paths", &germany_17(), "0", "16"]);

    assert!(out.status.success(), "{}", stderr(&out));
    let text = stdout(&out);
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines.len(), 5);
    assert!(lines.contains(&"[0, 2, 12, 16]"), "{text}");
    assert_eq!(lines[4], "4 path sets");
}

#[test]
fn nodes_are_found_by_id_or_label_and_printed_by_id() {
    let topo = labelled_path("nodes_by_label");

    for (src, dst) in [("a", "c"), ("A", "C")] {
        let out = netavail(&["paths", &topo, src, dst]);
        assert!(out.status.success(), "{}", stderr(&out));
        assert_eq!(stdout(&out), "[a, b, c]\n1 path set\n");
    }
}

#[test]
fn a_bad_pair_is_an_error() {
    let topo = germany_17();

    let unknown = netavail(&["cuts", &topo, "0", "Berlin"]);
    assert!(!unknown.status.success());
    assert!(
        stderr(&unknown).contains("no node \"Berlin\" in Germany_17; nodes are 0, 1, 2,"),
        "{}",
        stderr(&unknown)
    );

    let same = netavail(&["cuts", &topo, "3", "3"]);
    assert!(!same.status.success());
    assert!(
        stderr(&same).contains("SRC and DST are the same node"),
        "{}",
        stderr(&same)
    );

    let half = netavail(&["cuts", &topo, "0"]);
    assert!(!half.status.success());
    assert!(stderr(&half).contains("<DST>"), "{}", stderr(&half));
}

#[test]
fn paths_and_cuts_for_every_pair_write_reference_csv() {
    let topo = germany_17();
    let tmp = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("every_pair");
    std::fs::create_dir_all(&tmp).unwrap();
    let cuts_file = tmp.join("Mincutset_Germany_17.csv");

    let paths = netavail(&["paths", &topo]);
    let paths_file = tmp.join("Pathset_Germany_17.csv");
    let paths_csv = netavail(&["paths", &topo, "--out", paths_file.to_str().unwrap()]);
    let cuts = netavail(&["cuts", &topo, "--out", cuts_file.to_str().unwrap()]);

    assert!(paths.status.success() && cuts.status.success());
    assert!(
        stderr(&cuts).starts_with("Germany_17: 136 pairs in "),
        "{}",
        stderr(&cuts)
    );
    let text = stdout(&paths);
    assert!(
        text.starts_with("0 -> 1 (3): [0, 13, 1], [0, 14, 1], [0, 2, 12, 16, 9, 5, 1]\n"),
        "{text}"
    );
    assert_eq!(text.lines().count(), 136 + 1);
    assert!(text.lines().last().unwrap().starts_with("136 pairs, "));
    assert!(paths_csv.status.success() && stdout(&paths_csv).is_empty());
    let csv = std::fs::read_to_string(&paths_file).unwrap();
    assert!(
        csv.starts_with("source,target,pathsets,length\n0,1,"),
        "{csv}"
    );
    assert_eq!(csv.lines().count(), 1 + 136);
    assert!(stdout(&cuts).is_empty());
    // Every algorithm agrees with what paths and cuts wrote
    let check = netavail(&["verify", &topo, tmp.to_str().unwrap()]);
    assert!(
        stdout(&check).contains("ok    paths dfs"),
        "{}",
        stdout(&check)
    );
    assert!(
        stdout(&check).contains("ok    cuts  shannon"),
        "{}",
        stdout(&check)
    );
}

#[test]
fn avail_for_one_pair_prints_a_line_per_p() {
    let out = netavail(&["avail", &germany_17(), "0", "16"]);

    assert!(out.status.success(), "{}", stderr(&out));
    let text = stdout(&out);
    let lines: Vec<Vec<&str>> = text
        .lines()
        .map(|l| l.split_whitespace().collect())
        .collect();
    assert_eq!(lines[0], ["p", "availability"]);
    let ps: Vec<&str> = lines[1..].iter().map(|l| l[0]).collect();
    assert_eq!(ps, ["0.9", "0.99", "0.999", "0.9999"]);
    // Ten significant digits
    assert_eq!(
        text,
        "p        availability\n0.9      0.7974173790\n0.99     0.9799952847\n\
         0.999    0.9979999950\n0.9999   0.9998000000\n"
    );
    assert!(
        stderr(&out).starts_with("Germany_17: 1 pair in "),
        "{}",
        stderr(&out)
    );
}

#[test]
fn avail_for_every_pair_matches_the_reference() {
    let reference =
        std::fs::read_to_string(reference_dir().join("Availability_Germany_17.csv")).unwrap();
    let table = |csv: &str| -> Vec<Vec<String>> {
        csv.lines()
            .map(|l| l.split(',').map(str::to_string).collect())
            .collect()
    };
    let want = table(&reference);

    for algo in ["path_sdp", "path_disjoint", "cut_disjoint"] {
        let got = table(&csv_out(
            &format!("every_pair_{algo}"),
            &["avail", &germany_17(), "--algo", algo],
        ));
        assert_eq!(got[0], want[0], "{algo}");
        assert_eq!(got.len(), want.len(), "{algo}");
        for (g, w) in got[1..].iter().zip(&want[1..]) {
            assert_eq!(g[..2], w[..2], "{algo}");
            for (gv, wv) in g[2..].iter().zip(&w[2..]) {
                let (gv, wv): (f64, f64) = (gv.parse().unwrap(), wv.parse().unwrap());
                assert!((gv - wv).abs() < 1e-9, "{algo} {g:?} vs {w:?}");
            }
        }
    }
}

#[test]
fn avail_rejects_an_unknown_algorithm() {
    let out = netavail(&["avail", &germany_17(), "0", "16", "--algo", "nope"]);

    assert!(!out.status.success());
    assert!(
        stderr(&out).contains("see `netavail algorithms`"),
        "{}",
        stderr(&out)
    );
}

#[test]
fn run_is_gone() {
    assert!(!netavail(&["run", &germany_17()]).status.success());
}

fn tmp_dir(test: &str) -> PathBuf {
    let dir = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(test);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn saved_sets_verify_and_give_the_same_availability() {
    let topo = germany_17();
    let dir = tmp_dir("save_sets");
    let dir = dir.to_str().unwrap();

    let saved = netavail(&["avail", &topo, "--algo", "cut_disjoint", "--save-sets", dir]);

    assert!(saved.status.success(), "{}", stderr(&saved));
    for file in [
        "Pathset_Germany_17.csv",
        "Mincutset_Germany_17.csv",
        "meta.json",
    ] {
        assert!(PathBuf::from(dir).join(file).exists(), "{file}");
    }
    let check = netavail(&["verify", &topo, dir]);
    assert!(check.status.success(), "{}", stdout(&check));
    for (algo, pair) in [
        ("cut_disjoint", &[][..]),
        ("path_sdp", &[][..]),
        ("cut_disjoint", &["0", "16"][..]),
    ] {
        let mut args = vec!["avail", &topo, "--algo", algo];
        args.extend_from_slice(pair);
        let fresh = netavail(&args);
        args.extend_from_slice(&["--sets", dir]);
        let read = netavail(&args);
        assert!(read.status.success(), "{algo}: {}", stderr(&read));
        assert_eq!(stdout(&read), stdout(&fresh), "{algo} {pair:?}");
    }
}

#[test]
fn saved_sets_use_node_ids() {
    let topo = labelled_path("sets_ids");
    let dir = tmp_dir("sets_ids_out");
    let dir = dir.to_str().unwrap();

    let saved = netavail(&["avail", &topo, "A", "C", "--save-sets", dir]);
    let read = netavail(&["avail", &topo, "a", "c", "--sets", dir]);

    assert!(saved.status.success(), "{}", stderr(&saved));
    let csv = std::fs::read_to_string(PathBuf::from(dir).join("Pathset_path.csv")).unwrap();
    assert_eq!(
        csv,
        "source,target,pathsets,length\na,c,\"[[a, b, c]]\",1\n"
    );
    assert!(read.status.success(), "{}", stderr(&read));
    assert_eq!(stdout(&read), stdout(&saved));
}

#[test]
fn sets_of_another_graph_or_with_link_failures_are_rejected() {
    let dir = tmp_dir("sets_other_graph");
    let dir = dir.to_str().unwrap();
    let path = labelled_path("sets_other_graph_topo");
    assert!(
        netavail(&["avail", &path, "--save-sets", dir])
            .status
            .success()
    );

    let other = netavail(&["avail", &germany_17(), "--sets", dir]);
    assert!(!other.status.success());
    assert!(
        stderr(&other).contains("another graph"),
        "{}",
        stderr(&other)
    );

    for args in [
        ["--link-prob", "0.9", "--save-sets", dir],
        ["--link-prob", "0.9", "--sets", dir],
        ["--sets", dir, "--save-sets", dir],
    ] {
        let mut all = vec!["avail", path.as_str()];
        all.extend_from_slice(&args);
        assert!(!netavail(&all).status.success(), "{args:?}");
    }
}

#[test]
fn topologies_lists_every_example_with_its_source() {
    let out = netavail(&["topologies"]);

    assert!(out.status.success());
    let text = stdout(&out);
    for name in [
        "Abilene",
        "Austria_24",
        "brain",
        "dfn-bwin",
        "Germany_17",
        "Germany_50",
        "HiberniaUk",
        "india35",
        "janos-us-ca",
        "Nobel_EU",
        "Norway",
        "pioro40",
        "polska",
        "Spain",
        "Sweden",
        "ta2",
        "USA_26",
        "zib54",
    ] {
        assert!(text.lines().any(|l| l.starts_with(name)), "{name}\n{text}");
    }
    assert!(text.contains("Germany_17      17     26  SNDlib"), "{text}");
    assert!(text.contains("SNDlib 1.0"), "{text}");
    assert!(text.contains("The Internet Topology Zoo"), "{text}");
}

#[test]
fn built_in_nodes_are_found_by_place_name() {
    let by_name = netavail(&["cuts", "Germany_17", "Berlin", "Cologne"]);
    assert!(by_name.status.success(), "{}", stderr(&by_name));
    let by_id = netavail(&["cuts", "Germany_17", "0", "16"]);
    assert_eq!(stdout(&by_name), stdout(&by_id));
}

/// The node numbers are those of the PyRBD++ benchmarks, which found these many cut sets.
#[test]
fn ta2_and_brain_agree_with_the_benchmarks() {
    for (name, src, dst, count) in [
        ("ta2", "0", "5", 2),
        ("ta2", "28", "36", 50),
        ("ta2", "5", "16", 495),
        ("brain", "0", "1", 2),
    ] {
        let out = netavail(&["cuts", name, src, dst]);
        let last = format!("{count} cut sets");
        assert_eq!(stdout(&out).lines().last(), Some(last.as_str()), "{name}");
    }
}

#[test]
fn a_built_in_name_works_like_its_file() {
    let from_file = netavail(&["cuts", &germany_17(), "0", "16"]);

    for name in ["Germany_17", "germany_17"] {
        let built_in = netavail(&["cuts", name, "0", "16"]);
        assert!(built_in.status.success(), "{}", stderr(&built_in));
        assert_eq!(stdout(&built_in), stdout(&from_file));
    }
    let unknown = netavail(&["cuts", "Atlantis", "0", "1"]);
    assert!(!unknown.status.success());
    assert!(
        stderr(&unknown).contains("netavail topologies"),
        "{}",
        stderr(&unknown)
    );
}

/// The row of `algo` in a bench table, split into cells.
fn bench_row(table: &str, algo: &str) -> Vec<String> {
    let line = table
        .lines()
        .find(|l| l.split_whitespace().next() == Some(algo))
        .unwrap_or_else(|| panic!("no row for {algo}\n{table}"));
    line.split_whitespace().map(str::to_string).collect()
}

#[test]
fn bench_times_cut_algorithms_and_checks_they_agree() {
    let out = netavail(&[
        "bench",
        "Germany_17",
        "--algo",
        "decision_tree,shannon",
        "--repeat",
        "2",
    ]);

    assert!(out.status.success(), "{}", stderr(&out));
    let table = stdout(&out);
    assert!(
        table.starts_with("Germany_17: 136 pairs, fastest of 2 runs, 1 thread\n\n"),
        "{table}"
    );
    let header = table.lines().nth(2).unwrap();
    assert!(header.starts_with("algo "), "{header}");
    assert!(
        header.contains("total ms") && header.ends_with("result"),
        "{header}"
    );
    let first = bench_row(&table, "decision_tree");
    assert_eq!(first[1], "cuts");
    assert_eq!(first.last().unwrap(), "reference");
    // Columns: algo kind total paths cuts prepare evaluate result
    assert_eq!(first[5..7], ["-", "-"]);
    assert_eq!(bench_row(&table, "shannon").last().unwrap(), "same");
}

#[test]
fn bench_compares_each_kind_on_its_own() {
    let out = netavail(&[
        "bench",
        "Germany_17",
        "0",
        "16",
        "--algo",
        "dfs,path_sdp,cut_disjoint",
    ]);

    assert!(out.status.success(), "{}", stderr(&out));
    let table = stdout(&out);
    assert!(
        table.starts_with("Germany_17: 1 pair, 1 run, 1 thread\n"),
        "{table}"
    );
    assert_eq!(bench_row(&table, "dfs")[1], "paths");
    assert_eq!(bench_row(&table, "dfs").last().unwrap(), "reference");
    assert_eq!(bench_row(&table, "path_sdp").last().unwrap(), "reference");
    assert_eq!(bench_row(&table, "cut_disjoint").last().unwrap(), "same");
    assert!(
        table.ends_with("cut_disjoint takes its cut sets from decision_tree (--cut-algo).\n"),
        "{table}"
    );
}

#[test]
fn bench_out_writes_a_row_per_algorithm_and_pair() {
    let dir = tmp_dir("bench_out");
    let file = dir.join("times.csv");

    let out = netavail(&[
        "bench",
        "Germany_17",
        "--algo",
        "decision_tree,path_sdp",
        "--out",
        file.to_str().unwrap(),
    ]);

    assert!(out.status.success(), "{}", stderr(&out));
    let csv = std::fs::read_to_string(&file).unwrap();
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(
        lines[0],
        "algo,source,target,paths,cuts,paths_ms,cuts_ms,prepare_ms,evaluate_ms,error"
    );
    assert_eq!(lines.len(), 1 + 2 * 136);
    assert!(lines[1].starts_with("decision_tree,0,1,3,"), "{}", lines[1]);
    assert!(lines[137].starts_with("path_sdp,0,1,3,,"), "{}", lines[137]);
}

#[test]
fn bench_needs_known_algorithms() {
    let missing = netavail(&["bench", "Germany_17"]);
    assert!(!missing.status.success());
    assert!(stderr(&missing).contains("--algo"), "{}", stderr(&missing));

    let unknown = netavail(&["bench", "Germany_17", "--algo", "dfs,nope"]);
    assert!(!unknown.status.success());
    assert!(
        stderr(&unknown).contains("unknown algorithm \"nope\"; see `netavail algorithms`"),
        "{}",
        stderr(&unknown)
    );
}

#[test]
fn out_writes_one_pair_as_csv() {
    let dir = tmp_dir("one_pair_out");
    for (cmd, header) in [
        ("paths", "source,target,pathsets,length"),
        ("cuts", "source,target,mincutsets,length"),
        ("avail", "source,target,0.9 Availability"),
    ] {
        let file = dir.join(format!("{cmd}.csv"));
        let out = netavail(&[
            cmd,
            "Germany_17",
            "0",
            "16",
            "--out",
            file.to_str().unwrap(),
        ]);

        assert!(out.status.success(), "{}", stderr(&out));
        assert!(stdout(&out).is_empty(), "{}", stdout(&out));
        let csv = std::fs::read_to_string(&file).unwrap();
        assert!(csv.starts_with(header), "{csv}");
        assert_eq!(csv.lines().count(), 2, "{csv}");
    }
}

#[test]
fn avail_prints_every_pair_as_a_table() {
    let out = netavail(&["avail", "Germany_17", "--p", "0.9,0.99"]);

    assert!(out.status.success(), "{}", stderr(&out));
    let text = stdout(&out);
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines.len(), 1 + 136);
    assert_eq!(
        lines[0].split_whitespace().collect::<Vec<_>>(),
        ["pair", "0.9", "0.99"]
    );
    assert_eq!(
        lines[1].split_whitespace().collect::<Vec<_>>(),
        ["0", "->", "1", "0.8066829690", "0.9800951965"]
    );
}

#[test]
fn sets_lines_show_how_many_sets_a_pair_has() {
    let out = netavail(&["cuts", "Germany_17"]);

    assert!(out.status.success(), "{}", stderr(&out));
    let text = stdout(&out);
    assert!(
        text.starts_with("0 -> 1 (7): [0], [1], [2, 13, 14], "),
        "{text}"
    );
    assert_eq!(text.lines().last().unwrap(), "136 pairs, 1282 cut sets");
}

#[test]
fn algorithms_columns_line_up() {
    let text = stdout(&netavail(&["algorithms"]));
    let lines: Vec<&str> = text.lines().collect();
    let column = lines[0].find("summary").unwrap();

    for line in &lines[1..] {
        let (before, _) = line.split_at(column);
        assert!(before.ends_with("  "), "{line}");
        assert_ne!(line.as_bytes()[column], b' ', "{line}");
    }
}

fn json(out: &Output) -> serde_json::Value {
    assert!(out.status.success(), "{}", stderr(out));
    serde_json::from_slice(&out.stdout).unwrap()
}

#[test]
fn format_json_prints_one_pair_with_its_sets() {
    let doc = json(&netavail(&[
        "cuts",
        "Germany_17",
        "0",
        "16",
        "--format",
        "json",
    ]));

    assert_eq!(doc["topology"], "Germany_17");
    assert_eq!(doc["kind"], "cuts");
    assert_eq!(doc["algo"], "decision_tree");
    let pairs = doc["pairs"].as_array().unwrap();
    assert_eq!(pairs.len(), 1);
    assert_eq!(pairs[0]["src"], "0");
    assert_eq!(pairs[0]["dst"], "16");
    assert_eq!(pairs[0]["sets"].as_array().unwrap().len(), 10);
    assert_eq!(pairs[0]["sets"][2], serde_json::json!(["9", "12"]));
}

#[test]
fn format_json_prints_every_pair_in_the_same_shape() {
    let doc = json(&netavail(&["paths", "Germany_17", "--format", "json"]));

    assert_eq!(doc["kind"], "paths");
    let pairs = doc["pairs"].as_array().unwrap();
    assert_eq!(pairs.len(), 136);
    assert_eq!(
        pairs[0]["sets"][0],
        serde_json::json!(["0", "13", "1"]),
        "{}",
        pairs[0]
    );
}

#[test]
fn format_csv_prints_what_out_writes() {
    let printed = netavail(&["cuts", "Germany_17", "--format", "csv"]);

    assert!(printed.status.success(), "{}", stderr(&printed));
    assert_eq!(
        stdout(&printed),
        csv_out("format_csv", &["cuts", "Germany_17"])
    );
}

#[test]
fn out_writes_the_format_given() {
    let dir = tmp_dir("out_format");
    for (format, start) in [("text", "[0]\n"), ("json", "{\"topology\":")] {
        let file = dir.join(format);
        let args = ["cuts", "Germany_17", "0", "16", "--format", format, "--out"];
        let out = netavail(&[&args[..], &[file.to_str().unwrap()]].concat());

        assert!(out.status.success(), "{}", stderr(&out));
        assert!(stdout(&out).is_empty(), "{}", stdout(&out));
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.starts_with(start), "{text}");
    }
}

#[test]
fn format_rejects_an_unknown_value() {
    let out = netavail(&["cuts", "Germany_17", "--format", "xml"]);

    assert!(!out.status.success());
    assert!(stderr(&out).contains("text, csv, json"), "{}", stderr(&out));
}

#[test]
fn avail_format_json_keeps_full_precision() {
    let doc = json(&netavail(&[
        "avail",
        "Germany_17",
        "0",
        "16",
        "--p",
        "0.9,0.99",
        "--format",
        "json",
    ]));

    assert_eq!(doc["topology"], "Germany_17");
    assert_eq!(doc["kind"], "avail");
    assert_eq!(doc["algo"], "path_sdp");
    assert_eq!(doc["cut_algo"], serde_json::Value::Null);
    assert_eq!(doc["p"], serde_json::json!([0.9, 0.99]));
    assert_eq!(doc["link_prob"], serde_json::Value::Null);
    let pairs = doc["pairs"].as_array().unwrap();
    assert_eq!(pairs.len(), 1);
    assert_eq!(
        (&pairs[0]["src"], &pairs[0]["dst"]),
        (&"0".into(), &"16".into())
    );
    // Text rounds this to 0.7974173790
    let a = pairs[0]["availability"][0].as_f64().unwrap();
    assert!((a - 0.797417379).abs() < 1e-12 && a != 0.797417379, "{a}");
}

#[test]
fn avail_format_json_records_the_cut_algorithm_and_link_prob() {
    let doc = json(&netavail(&[
        "avail",
        &labelled_path("avail_json_links"),
        "--algo",
        "cut_disjoint",
        "--p",
        "0.9",
        "--link-prob",
        "0.99",
        "--format",
        "json",
    ]));

    assert_eq!(doc["cut_algo"], "decision_tree");
    assert_eq!(doc["link_prob"], 0.99);
    let pairs = doc["pairs"].as_array().unwrap();
    assert_eq!(pairs.len(), 3);
    assert_eq!(pairs[0]["availability"].as_array().unwrap().len(), 1);
}

#[test]
fn avail_format_csv_and_text_follow_the_flag() {
    let args = ["avail", "Germany_17", "--p", "0.9,0.99"];
    let printed = netavail(&[&args[..], &["--format", "csv"]].concat());
    assert!(printed.status.success(), "{}", stderr(&printed));
    assert_eq!(stdout(&printed), csv_out("avail_format_csv", &args));

    let file = tmp_dir("avail_format_text").join("table.txt");
    let written = netavail(
        &[
            &args[..],
            &["--format", "text", "--out", file.to_str().unwrap()],
        ]
        .concat(),
    );
    assert!(written.status.success(), "{}", stderr(&written));
    assert_eq!(
        std::fs::read_to_string(&file).unwrap(),
        stdout(&netavail(&args))
    );
}

#[test]
fn expr_ends_with_the_availability_that_avail_prints() {
    let pair = ["Germany_17", "0", "16", "--p", "0.99"];
    let avail = stdout(&netavail(&[&["avail"][..], &pair].concat()));
    let expected = avail.lines().last().unwrap().split_whitespace().last();

    for algo in ["path_sdp", "path_sdp_parallel", "path_disjoint", "mcs"] {
        let out = netavail(&[&["expr"][..], &pair, &["--algo", algo]].concat());

        assert!(out.status.success(), "{algo}");
        let text = stdout(&out);
        let a = text.lines().rfind(|l| l.starts_with("   A = ")).unwrap();
        assert_eq!(a.split_whitespace().last(), expected, "{algo}");
    }
}

#[test]
fn expr_writes_every_term_with_out_and_twenty_to_the_terminal() {
    let file = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("expr.txt");
    let args = ["expr", "Abilene", "0", "5", "--algo", "cut_disjoint"];

    let terminal = stdout(&netavail(&args));
    let out = netavail(&[&args[..], &["--out", file.to_str().unwrap()]].concat());

    assert!(out.status.success());
    assert!(terminal.contains("   ... 3 more terms; use --out FILE to see all 23\n"));
    let full = std::fs::read_to_string(file).unwrap();
    assert!(!full.contains(" more term"));
    assert!(full.lines().count() > terminal.lines().count());
}

#[test]
fn expr_rejects_unknown_and_equal_nodes() {
    for (dst, message) in [("99", "no node"), ("0", "same node")] {
        let out = netavail(&["expr", "Abilene", "0", dst]);

        assert!(!out.status.success());
        assert!(String::from_utf8_lossy(&out.stderr).contains(message));
    }
}
