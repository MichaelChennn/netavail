//! `netavail topologies`: the built-in examples and their sources.

use std::fmt::Write;

use netavail_io::examples::{EXAMPLES, Source};

/// What `netavail topologies` prints.
pub fn table() -> String {
    let mut out = format!(
        "{:<12} {:>5}  {:>5}  {}\n",
        "name", "nodes", "edges", "source"
    );
    for e in &EXAMPLES {
        let topo = e.topology();
        writeln!(
            out,
            "{:<12} {:>5}  {:>5}  {}",
            e.name,
            topo.nodes().len(),
            topo.edges().len(),
            e.source.name()
        )
        .unwrap();
    }
    out.push_str("\nSources:\n");
    for s in Source::ALL {
        writeln!(out, "  {:<13} {}", s.name(), s.citation()).unwrap();
    }
    out.push_str(
        "\nUse a name in place of a topology file, e.g. `netavail cuts Germany_17 0 16`.\n",
    );
    out
}
