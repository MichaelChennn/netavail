//! Example topologies built into the program, copied from `web/public/topologies`.
//! Each source is where the topology was first published; `tools/topology_coordinates.py`
//! checks the files against it.

use crate::Topology;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Source {
    Sndlib,
    TopologyZoo,
}

impl Source {
    pub const ALL: [Source; 2] = [Source::Sndlib, Source::TopologyZoo];

    pub fn name(self) -> &'static str {
        match self {
            Source::Sndlib => "SNDlib",
            Source::TopologyZoo => "Topology Zoo",
        }
    }

    pub fn citation(self) -> &'static str {
        match self {
            Source::Sndlib => {
                "S. Orlowski et al., \"SNDlib 1.0—Survivable Network Design Library\", \
                 Networks 55(3), 2010"
            }
            Source::TopologyZoo => {
                "S. Knight et al., \"The Internet Topology Zoo\", IEEE JSAC 29(9), 2011"
            }
        }
    }
}

pub struct Example {
    pub name: &'static str,
    pub json: &'static str,
    pub source: Source,
}

macro_rules! example {
    ($name:literal, $source:ident) => {
        Example {
            name: $name,
            json: include_str!(concat!("../../../web/public/topologies/", $name, ".json")),
            source: Source::$source,
        }
    };
}

/// In the order of `index.json`.
pub const EXAMPLES: [Example; 18] = [
    example!("Abilene", TopologyZoo),
    example!("Austria_24", Sndlib),
    example!("brain", Sndlib),
    example!("dfn-bwin", Sndlib),
    example!("Germany_17", Sndlib),
    example!("Germany_50", Sndlib),
    example!("HiberniaUk", TopologyZoo),
    example!("india35", Sndlib),
    example!("janos-us-ca", Sndlib),
    example!("Nobel_EU", Sndlib),
    example!("Norway", Sndlib),
    example!("pioro40", Sndlib),
    example!("polska", Sndlib),
    example!("Spain", TopologyZoo),
    example!("Sweden", TopologyZoo),
    example!("ta2", Sndlib),
    example!("USA_26", Sndlib),
    example!("zib54", Sndlib),
];

/// The example with this name, ignoring case.
pub fn find(name: &str) -> Option<&'static Example> {
    EXAMPLES.iter().find(|e| e.name.eq_ignore_ascii_case(name))
}

impl Example {
    pub fn topology(&self) -> Topology {
        Topology::from_json(self.json).expect("built-in topologies are valid")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The list must follow the web app's index, which names every file in the folder.
    #[test]
    fn examples_match_the_web_index() {
        let index = include_str!("../../../web/public/topologies/index.json");
        let files: Vec<&str> = index
            .lines()
            .filter_map(|l| l.trim().strip_prefix("\"file\": \""))
            .map(|l| l.trim_end_matches("\","))
            .collect();
        let names: Vec<String> = EXAMPLES
            .iter()
            .map(|e| format!("{}.json", e.name))
            .collect();

        assert_eq!(files, names);
        for e in &EXAMPLES {
            assert_eq!(e.topology().name(), e.name);
        }
    }

    #[test]
    fn find_ignores_case() {
        assert_eq!(find("GERMANY_17").unwrap().name, "Germany_17");
        assert!(find("Atlantis").is_none());
    }
}
