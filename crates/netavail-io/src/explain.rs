//! Explains one pair's availability as text: the sets, the formula built from them,
//! the node probabilities, and the formula with the numbers put in.

use std::fmt::Write;

use netavail_core::availability::{AvailabilityAlgorithm, Factor, Formula, Product, Rule, SumOf};
use netavail_core::sets::minimalcuts::CutAlgorithm;
use netavail_core::types::{Lit, NodeId, SetFamily, SetKind};
use netavail_core::{Cache, Control, Error, Plan, ProbabilityMap, registry, run_pair_cached};

use crate::Topology;
use crate::results::significant;

/// Lines of the formula break after this many characters, between two factors.
const WIDTH: usize = 96;

/// Low in its line, so a bar is close to the text under it; see `underlined` for its gaps.
const BAR: char = '_';

/// The text of `explain` for a terminal: bars become underlined spaces, because many fonts
/// leave gaps between `_`.
pub fn underlined(text: &str) -> String {
    let is_bars = |line: &str| line.contains(BAR) && line.chars().all(|c| c == BAR || c == ' ');
    let mut out = String::new();
    for line in text.lines() {
        if !is_bars(line) {
            out += line;
        } else {
            for (i, part) in line.split(' ').enumerate() {
                if i > 0 {
                    out.push(' ');
                }
                if !part.is_empty() {
                    write!(out, "\x1b[4m{}\x1b[24m", " ".repeat(part.len())).unwrap();
                }
            }
        }
        out.push('\n');
    }
    out
}

/// Between two parts of the text. One blank line would look like the line of a bar.
const GAP: &str = "\n\n";

/// Shows at most `count` sets and terms; `see_all` tells the reader how to get the rest.
#[derive(Clone, Copy)]
pub struct Limit<'a> {
    pub count: usize,
    pub see_all: &'a str,
}

/// Computes the availability of src -> dst and explains it. `cuts` is used only if `algo`
/// works from cut sets. Without a `limit` every set and term is written.
#[allow(clippy::too_many_arguments)]
pub fn explain(
    topo: &Topology,
    (src, dst): (NodeId, NodeId),
    algo: &'static dyn AvailabilityAlgorithm,
    cuts: &'static dyn CutAlgorithm,
    p: &ProbabilityMap,
    limit: Option<Limit>,
    ctl: &dyn Control,
) -> Result<String, Error> {
    let dfs = registry::find_path("dfs").expect("dfs is registered");
    let cuts = (algo.input() == SetKind::Cuts).then_some(cuts);
    let plan = Plan::new(dfs, cuts, Some(algo))?;
    let g = topo.graph();
    let mut cache = Cache::new(g);
    let result = run_pair_cached(&plan, g, src, dst, &[], ctl, &mut cache);
    if let Some(e) = result.error {
        return Err(e);
    }
    let keys = plan.keys(cache.graph(), src, dst);
    let paths = cache.paths(&keys.paths).expect("paths ran");
    let sets = match keys.cuts {
        Some(key) => cache.cuts(&key).expect("cuts ran"),
        None => paths,
    };
    let prepared = keys.prepare.and_then(|key| cache.prepared(&key));
    let writer = Writer {
        names: Names::new(topo),
        sets,
        formula: prepared.expect("prepare ran").formula(),
        p,
        limit,
    };
    let info = algo.info();
    let mut out = writer.title(topo, info.id);
    if paths.sets.is_empty() {
        out += "\nNo path connects the two nodes, so A = 0.\n";
        return Ok(out);
    }
    writer.sets(&mut out);
    writer.formula(&mut out);
    writer.probabilities(&mut out);
    writer.numbers(&mut out);
    writer.legend(&mut out, topo);
    if let Some(paper) = &info.citation {
        writeln!(out, "{GAP}Paper\n   {}", paper.text).unwrap();
        if let Some(url) = paper.url {
            writeln!(out, "   {url}").unwrap();
        }
    }
    Ok(out)
}

/// The number that stands for each node: its id if all ids are numbers, else its position.
struct Names {
    numbers: Vec<String>,
    are_ids: bool,
}

impl Names {
    fn new(topo: &Topology) -> Names {
        let ids = topo.ids();
        let is_number = |id: &&str| id.parse::<u32>().is_ok_and(|n| n.to_string() == **id);
        let are_ids = ids.iter().all(is_number);
        let numbers = match are_ids {
            true => ids.iter().map(|id| id.to_string()).collect(),
            false => (0..ids.len()).map(|i| i.to_string()).collect(),
        };
        Names { numbers, are_ids }
    }

    fn number(&self, node: NodeId) -> &str {
        &self.numbers[node as usize]
    }

    /// `x₁₂`, or `p₁₂` with another letter.
    fn symbol(&self, letter: char, node: NodeId) -> String {
        let subscript = |d: char| char::from_u32('₀' as u32 + d.to_digit(10).unwrap()).unwrap();
        std::iter::once(letter)
            .chain(self.number(node).chars().map(subscript))
            .collect()
    }

    fn product(&self, nodes: &[NodeId]) -> String {
        let symbols: Vec<String> = nodes.iter().map(|&n| self.symbol('x', n)).collect();
        symbols.join("·")
    }
}

/// Text with bars over parts of it, drawn on the line above so that every terminal aligns them.
#[derive(Default)]
struct Barred {
    bars: String,
    text: String,
}

impl Barred {
    fn plain(text: &str) -> Barred {
        Barred::default().add(text)
    }

    fn add(mut self, text: &str) -> Barred {
        self.push(text, ' ');
        self
    }

    fn bar(mut self, text: &str) -> Barred {
        self.push(text, BAR);
        self
    }

    fn push(&mut self, text: &str, above: char) {
        self.text += text;
        self.bars.extend(text.chars().map(|_| above));
    }

    fn width(&self) -> usize {
        self.bars.chars().count()
    }

    /// One line, or two if there is a bar.
    fn write(&self, out: &mut String) {
        if self.bars.contains(BAR) {
            writeln!(out, "{}", self.bars.trim_end()).unwrap();
        }
        writeln!(out, "{}", self.text.trim_end()).unwrap();
    }
}

struct Writer<'a> {
    names: Names,
    sets: &'a SetFamily,
    formula: Formula,
    p: &'a ProbabilityMap,
    limit: Option<Limit<'a>>,
}

impl Writer<'_> {
    /// `items` up to the limit, and how many are left out.
    fn shown<'t, T>(&self, items: &'t [T]) -> (&'t [T], usize) {
        let count = self.limit.map_or(items.len(), |l| l.count.min(items.len()));
        (&items[..count], items.len() - count)
    }

    /// `... 35 more terms<detail>; <see_all> to see all 55`, or nothing if none are left out.
    fn more(&self, out: &mut String, left: usize, total: usize, what: &str, detail: &str) {
        if let (1.., Some(limit)) = (left, self.limit) {
            let s = if left == 1 { "" } else { "s" };
            let see_all = limit.see_all;
            writeln!(
                out,
                "   ... {left} more {what}{s}{detail}; {see_all} to see all {total}"
            )
            .unwrap();
        }
    }

    fn title(&self, topo: &Topology, algo: &str) -> String {
        let ids = topo.ids();
        let node = |n: NodeId| match self.names.are_ids {
            true => ids[n as usize].to_string(),
            false => format!("{} (node {n})", ids[n as usize]),
        };
        let name = match topo.name() {
            "" => String::new(),
            name => format!(" in {name}"),
        };
        let (src, dst) = (node(self.sets.src), node(self.sets.dst));
        format!("Availability A of {src} -> {dst}{name}, computed by {algo}\n")
    }

    fn sets(&self, out: &mut String) {
        let (src, dst) = self.ends();
        let (letter, rule, what) = match self.sets.kind {
            SetKind::Paths => (
                'P',
                format!(
                    "Node {src} can reach node {dst} when all nodes of at least one path set are up"
                ),
                "path set",
            ),
            SetKind::Cuts => (
                'C',
                format!(
                    "Node {src} cannot reach node {dst} when all nodes of at least one cut set are down"
                ),
                "cut set",
            ),
        };
        writeln!(out, "{GAP}1. {rule}.\n").unwrap();
        let (shown, left) = self.shown(&self.sets.sets);
        let width = shown.len().to_string().len();
        for (i, set) in shown.iter().enumerate() {
            let nodes: Vec<&str> = set.iter().map(|&n| self.names.number(n)).collect();
            let i = i + 1;
            writeln!(out, "   {letter}{i:<width$} = {{{}}}", nodes.join(", ")).unwrap();
        }
        self.more(out, left, self.sets.sets.len(), what, "");
    }

    fn ends(&self) -> (&str, &str) {
        (
            self.names.number(self.sets.src),
            self.names.number(self.sets.dst),
        )
    }

    fn formula(&self, out: &mut String) {
        writeln!(
            out,
            "{GAP}2. Add up the terms below. No two of them can be true at once.\n"
        )
        .unwrap();
        self.symbols(out);
        out.push_str(GAP);
        if self.formula.terms.len() > 1 {
            self.rules(out);
            out.push_str(GAP);
        }
        if let SumOf::Unavailability { src, dst } = self.formula.sum {
            let ends = self.names.product(&[src, dst]);
            writeln!(out, "   A = {ends}·(1 - U)\n").unwrap();
        }
        let terms = &self.formula.terms;
        if terms.is_empty() {
            writeln!(
                out,
                "   {} = 0, because there are no other sets",
                self.total_name()
            )
            .unwrap();
        }
        let (shown, left) = self.shown(terms);
        for (i, term) in shown.iter().enumerate() {
            let start = match i {
                0 => format!("   {} = ", self.total_name()),
                _ => "     + ".to_string(),
            };
            self.term(out, &start, term);
        }
        self.more(out, left, terms.len(), "term", "");
    }

    /// What x, a bar and U mean; a long bar is explained only if the formula has one.
    fn symbols(&self, out: &mut String) {
        out.push_str("   xᵢ = node i is up\n");
        let bars = || {
            let factors = self.formula.terms.iter().flat_map(|t| &t.0);
            factors.filter(|f| f.negated)
        };
        if bars().next().is_some() {
            Barred::plain("   ")
                .bar("xᵢ")
                .add(" = node i is down")
                .write(out);
        }
        let long = bars().filter(|f| f.nodes.len() > 1);
        if let Some(factor) = long.min_by_key(|f| f.nodes.len()) {
            let nodes: Vec<String> = (factor.nodes.iter())
                .map(|&n| format!("node {} is down", self.names.number(n)))
                .collect();
            let several = if nodes.len() == 2 { "both" } else { "several" };
            Barred::plain("   ")
                .bar(&self.names.product(&factor.nodes))
                .add(&format!(" = {}, or {several}", nodes.join(", or ")))
                .write(out);
        }
        if let SumOf::Unavailability { .. } = self.formula.sum {
            let (src, dst) = self.ends();
            writeln!(
                out,
                "   U = node {src} cannot reach node {dst} although both are up"
            )
            .unwrap();
        }
    }

    fn total_name(&self) -> char {
        match self.formula.sum {
            SumOf::Availability => 'A',
            SumOf::Unavailability { .. } => 'U',
        }
    }

    /// One term after `start`, broken between factors if it gets too long.
    fn term(&self, out: &mut String, start: &str, term: &Product) {
        let mut line = Barred::plain(start);
        let mut first = true;
        for factor in &term.0 {
            // Nodes that are up may be split over lines, a bar may not
            let parts: Vec<&[NodeId]> = match factor.negated {
                true => vec![&factor.nodes],
                false => factor.nodes.chunks(1).collect(),
            };
            for nodes in parts {
                let text = self.names.product(nodes);
                if !first {
                    line = line.add("·");
                    if line.width() + text.chars().count() > WIDTH {
                        line.write(out);
                        line = Barred::plain("       ");
                    }
                }
                first = false;
                line = match factor.negated {
                    true => line.bar(&text),
                    false => line.add(&text),
                };
            }
        }
        line.write(out);
    }

    /// The identities that turn the sets into the terms.
    fn rules(&self, out: &mut String) {
        // `_a·b_` marks a bar over a·b. A cut set is a product of bars, so its complement is 1 - ...
        let rules = match (self.sets.kind, self.formula.rule) {
            (SetKind::Cuts, _) => ["_a_·(1 - _a_·_b_) = _a_·b", "1 - _a_·_b_ = a + _a_·b"],
            (SetKind::Paths, Rule::SplitByNode) => ["a·_a·b_ = a·_b_", "_a·b_ = _a_ + a·_b_"],
            (SetKind::Paths, Rule::NegateEarlierPaths) => {
                ["a·_a·b_ = a·_b_", "_a·b_·_a·c_ = _a_ + a·_b_·_c_"]
            }
        };
        out.push_str("   Rules used to simplify the terms (a, b, c stand for any nodes):\n");
        for rule in rules {
            let mut line = Barred::plain("      ");
            for (i, part) in rule.split('_').enumerate() {
                line = if i % 2 == 1 {
                    line.bar(part)
                } else {
                    line.add(part)
                };
            }
            line.write(out);
        }
    }

    /// Every node in the sets, once, in node order.
    fn nodes(&self) -> Vec<NodeId> {
        let mut nodes: Vec<NodeId> = self.sets.sets.iter().flatten().copied().collect();
        nodes.extend([self.sets.src, self.sets.dst]);
        nodes.sort_unstable();
        nodes.dedup();
        nodes
    }

    fn up(&self, node: NodeId) -> f64 {
        self.p.get(Lit::up(node))
    }

    /// The probability shared by every node in the sets, if there is one.
    fn uniform(&self) -> Option<f64> {
        let nodes = self.nodes();
        let p = self.up(nodes[0]);
        nodes.iter().all(|&n| self.up(n) == p).then_some(p)
    }

    fn probabilities(&self, out: &mut String) {
        writeln!(out, "{GAP}3. pᵢ is the probability that node i is up.\n").unwrap();
        match self.uniform() {
            Some(p) => writeln!(out, "   p = {p} for every node").unwrap(),
            None => {
                for n in self.nodes() {
                    writeln!(out, "   {} = {}", self.names.symbol('p', n), self.up(n)).unwrap();
                }
            }
        }
    }

    fn numbers(&self, out: &mut String) {
        writeln!(
            out,
            "{GAP}4. Replace xᵢ with pᵢ, and a bar with 1 - (the product under it).\n"
        )
        .unwrap();
        let terms = &self.formula.terms;
        let (shown, left) = self.shown(terms);
        let lines: Vec<String> = shown.iter().map(|t| self.term_numbers(t)).collect();
        let longest = lines.iter().map(|l| l.chars().count()).max().unwrap_or(0);
        let width = longest.min(WIDTH / 2);
        for (line, term) in lines.iter().zip(shown) {
            writeln!(out, "   {line:<width$} = {}", number(term.evaluate(self.p))).unwrap();
        }
        let rest: f64 = terms[shown.len()..]
            .iter()
            .map(|t| t.evaluate(self.p))
            .sum();
        let detail = format!(", together {}", number(rest));
        self.more(out, left, terms.len(), "term", &detail);
        if !terms.is_empty() {
            out.push('\n');
        }
        let a = number(self.formula.evaluate(self.p));
        match self.formula.sum {
            SumOf::Availability => writeln!(out, "   A = {a}").unwrap(),
            SumOf::Unavailability { src, dst } => {
                let u = number(self.formula.total(self.p));
                writeln!(out, "   U = {u}").unwrap();
                let (src, dst) = (self.up(src), self.up(dst));
                writeln!(out, "   A = {src} · {dst} · (1 - U) = {a}").unwrap();
            }
        }
    }

    /// A term as numbers: `0.9^6 · (1 - 0.9^2)`, or `0.9·0.8 · (1 - 0.7)` if nodes differ.
    fn term_numbers(&self, term: &Product) -> String {
        let uniform = self.uniform();
        let product = |nodes: &[NodeId]| match uniform {
            Some(p) => power(&p.to_string(), nodes.len()),
            None => {
                let ps: Vec<String> = nodes.iter().map(|&n| self.up(n).to_string()).collect();
                ps.join("·")
            }
        };
        let mut factors: Vec<(String, usize)> = Vec::new();
        for Factor { negated, nodes } in &term.0 {
            let text = match negated {
                true => format!("(1 - {})", product(nodes)),
                false => product(nodes),
            };
            // Equal factors in a row become a power
            match factors.last_mut() {
                Some((last, times)) if *negated && *last == text => *times += 1,
                _ => factors.push((text, 1)),
            }
        }
        let factors: Vec<String> = factors.iter().map(|(f, times)| power(f, *times)).collect();
        factors.join(" · ")
    }

    /// Ids and labels behind the node numbers, for the nodes used above.
    fn legend(&self, out: &mut String, topo: &Topology) {
        let named = |n: &NodeId| {
            let node = &topo.nodes()[*n as usize];
            !self.names.are_ids || node.label != node.id
        };
        let nodes: Vec<NodeId> = self.nodes().into_iter().filter(named).collect();
        if nodes.is_empty() {
            return;
        }
        writeln!(out, "{GAP}Nodes").unwrap();
        let numbers = nodes.iter().map(|&n| self.names.number(n).len());
        let width = numbers.max().unwrap_or(0);
        for n in nodes {
            let node = &topo.nodes()[n as usize];
            let name = match (self.names.are_ids, node.label == node.id) {
                (true, _) => node.label.clone(),
                (false, true) => node.id.clone(),
                (false, false) => format!("{} ({})", node.id, node.label),
            };
            writeln!(out, "   {:>width$} = {name}", self.names.number(n)).unwrap();
        }
    }
}

fn power(base: &str, times: usize) -> String {
    match times {
        1 => base.to_string(),
        _ => format!("{base}^{times}"),
    }
}

/// Ten significant digits, as `avail` prints.
fn number(x: f64) -> String {
    significant(x, 10)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::topology::Prob;
    use netavail_core::NoControl;

    const PAPER: &str = "\n\nPaper\n";

    fn run(json: &str, algo: &str, p: Prob, limit: Option<Limit>) -> String {
        let topo = Topology::from_json(json).unwrap();
        let pair = (0, topo.nodes().len() as u32 - 1);
        let algo = registry::find_availability(algo).unwrap();
        let cuts = registry::find_cut("decision_tree").unwrap();
        let p = topo.scenario(p, None).unwrap();
        explain(&topo, pair, algo, cuts, &p, limit, &NoControl).unwrap()
    }

    /// Chains 0-1-3-5 and 0-2-4-5.
    fn chains() -> String {
        let nodes: Vec<String> = (0..6).map(|i| format!(r#"{{"id": "{i}"}}"#)).collect();
        let edges: Vec<String> = [(0, 1), (1, 3), (3, 5), (0, 2), (2, 4), (4, 5)]
            .map(|(a, b)| format!(r#"{{"source": "{a}", "target": "{b}"}}"#))
            .to_vec();
        format!(
            r#"{{"name": "T", "nodes": [{}], "edges": [{}]}}"#,
            nodes.join(","),
            edges.join(",")
        )
    }

    const P: Prob = Prob::Uniform(0.9);

    #[test]
    fn sdp_explains_sets_formula_and_numbers() {
        let text = run(&chains(), "path_sdp", P, None);

        let body = text.split(PAPER).next().unwrap();
        assert_eq!(
            body,
            "\
Availability A of 0 -> 5 in T, computed by path_sdp


1. Node 0 can reach node 5 when all nodes of at least one path set are up.

   P1 = {0, 1, 3, 5}
   P2 = {0, 2, 4, 5}


2. Add up the terms below. No two of them can be true at once.

   xᵢ = node i is up
   __
   xᵢ = node i is down
   _____
   x₁·x₃ = node 1 is down, or node 3 is down, or both


   Rules used to simplify the terms (a, b, c stand for any nodes):
        ___     _
      a·a·b = a·b
      ___ ___   _     _ _
      a·b·a·c = a + a·b·c


   A = x₀·x₁·x₃·x₅
                   _____
     + x₀·x₂·x₄·x₅·x₁·x₃


3. pᵢ is the probability that node i is up.

   p = 0.9 for every node


4. Replace xᵢ with pᵢ, and a bar with 1 - (the product under it).

   0.9^4               = 0.6561000000
   0.9^4 · (1 - 0.9^2) = 0.1246590000

   A = 0.7807590000
"
        );
        assert!(text.contains("https://ieeexplore.ieee.org/document/11317672"));
    }

    #[test]
    fn cut_disjoint_goes_through_the_unavailability() {
        let text = run(&chains(), "cut_disjoint", P, None);

        assert!(text.contains(
            "Node 0 cannot reach node 5 when all nodes of at least one cut set are down"
        ));
        assert!(text.contains("   U = node 0 cannot reach node 5 although both are up\n"));
        assert!(text.contains("   A = x₀·x₅·(1 - U)\n"));
        assert!(text.contains("   A = 0.9 · 0.9 · (1 - U) = 0.7807590000\n"));
        assert!(text.contains("(1 - 0.9)^2"));
        assert!(text.contains("      _      _ _    _\n      a·(1 - a·b) = a·b\n"));
        assert!(text.contains("          _ _       _\n      1 - a·b = a + a·b\n"));
        assert!(text.contains("https://ieeexplore.ieee.org/document/11073792"));
    }

    #[test]
    fn terminal_bars_are_underlined_spaces() {
        let text = "   __ _\n   x₁·a_b\n";

        let shown = underlined(text);

        assert_eq!(shown, "   \x1b[4m  \x1b[24m \x1b[4m \x1b[24m\n   x₁·a_b\n");
    }

    /// A formula with short bars only does not explain long ones.
    #[test]
    fn long_bars_are_explained_only_when_they_occur() {
        let text = run(&chains(), "path_disjoint", P, None);

        assert!(text.contains("node i is down"));
        assert!(!text.contains(", or both"));
    }

    #[test]
    fn left_out_terms_are_counted_and_summed() {
        let limit = Limit {
            count: 1,
            see_all: "use --out FILE",
        };

        let text = run(&chains(), "path_sdp", P, Some(limit));

        assert!(text.contains("   ... 1 more path set; use --out FILE to see all 2\n"));
        assert!(text.contains("   ... 1 more term; use --out FILE to see all 2\n"));
        assert!(
            text.contains(
                "   ... 1 more term, together 0.1246590000; use --out FILE to see all 2\n"
            )
        );
        assert!(text.contains("   A = 0.7807590000\n"));
    }

    /// Ids that are not numbers become positions, named at the end; each node has its own p.
    #[test]
    fn named_nodes_get_numbers_and_a_legend() {
        let json = r#"{"name": "T",
            "nodes": [{"id": "a", "label": "Berlin", "prob": 0.9}, {"id": "b", "prob": 0.8},
                      {"id": "c", "prob": 0.7}],
            "edges": [{"source": "a", "target": "b"}, {"source": "b", "target": "c"}]}"#;

        let text = run(json, "path_sdp", Prob::File, None);

        assert!(text.starts_with("Availability A of a (node 0) -> c (node 2) in T"));
        assert!(text.contains("   A = x₀·x₁·x₂\n"));
        assert!(text.contains("   p₀ = 0.9\n   p₁ = 0.8\n   p₂ = 0.7\n"));
        assert!(text.contains("   0.9·0.8·0.7 = 0.5040000000\n"));
        assert!(text.contains("\nNodes\n   0 = a (Berlin)\n   1 = b\n   2 = c\n"));
        assert!(!text.contains("node i is down"));
    }

    #[test]
    fn adjacent_and_disconnected_pairs() {
        let pair = r#"{"nodes": [{"id": "0"}, {"id": "1"}],
                       "edges": [{"source": "0", "target": "1"}]}"#;
        let apart = r#"{"nodes": [{"id": "0"}, {"id": "1"}], "edges": []}"#;

        let adjacent = run(pair, "cut_disjoint", P, None);

        assert!(adjacent.contains("   U = 0, because there are no other sets\n"));
        assert!(adjacent.contains("= 0.8100000000\n"));
        for algo in ["path_sdp", "cut_disjoint"] {
            assert!(run(apart, algo, P, None).ends_with("so A = 0.\n"), "{algo}");
        }
    }

    #[test]
    fn long_terms_break_between_factors() {
        let topo = crate::Topology::from_json(&chains()).unwrap();
        let nodes: Vec<NodeId> = (0..6).cycle().take(60).collect();
        let family = SetFamily {
            kind: SetKind::Paths,
            src: 0,
            dst: 5,
            sets: vec![nodes.clone()],
        };
        let term = Product(vec![
            Factor {
                negated: false,
                nodes: nodes.clone(),
            },
            Factor {
                negated: true,
                nodes: vec![1, 2],
            },
        ]);
        let writer = Writer {
            names: Names::new(&topo),
            sets: &family,
            formula: Formula {
                sum: SumOf::Availability,
                rule: Rule::NegateEarlierPaths,
                terms: vec![],
            },
            p: &ProbabilityMap::uniform(6, 0.9),
            limit: None,
        };
        let mut out = String::new();

        writer.term(&mut out, "   A = ", &term);

        assert!(out.lines().all(|l| l.chars().count() <= WIDTH + 1), "{out}");
        assert_eq!(out.matches('x').count(), 62);
        let lines: Vec<&str> = out.lines().collect();
        let [bar, text] = lines[lines.len() - 2..] else {
            panic!("{out}")
        };
        assert_eq!(bar.chars().count(), text.chars().count());
        assert!(bar.ends_with("_____"));
    }
}
