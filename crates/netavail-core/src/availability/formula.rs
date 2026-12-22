//! The formula an availability algorithm evaluates, for showing it to the user.

use crate::prob::ProbabilityMap;
use crate::types::{Lit, NodeId, NodeSet, Term};

/// The node pair's availability as a sum of terms, no two of which hold at once.
#[derive(Clone, PartialEq, Debug)]
pub struct Formula {
    pub sum: SumOf,
    pub rule: Rule,
    pub terms: Vec<Product>,
}

/// What the terms of a [`Formula`] add up to.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SumOf {
    /// A = sum
    Availability,
    /// The unavailability while src and dst are up: A = P(src) * P(dst) * (1 - sum)
    Unavailability { src: NodeId, dst: NodeId },
}

/// How an algorithm turns overlapping sets into terms that exclude each other.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Rule {
    /// Splits each set on the nodes only the first set has, one node at a time.
    SplitByNode,
    /// Joins each path with "no earlier path is up", then splits groups that share nodes.
    NegateEarlierPaths,
}

/// Independent factors multiplied together: at most one normal factor, then the negated ones.
#[derive(Clone, PartialEq, Debug)]
pub struct Product(pub Vec<Factor>);

/// All nodes of `nodes` are up, or (negated) at least one is down. `nodes` is sorted.
#[derive(Clone, PartialEq, Debug)]
pub struct Factor {
    pub negated: bool,
    pub nodes: NodeSet,
}

impl Formula {
    /// The sum of the terms.
    pub fn total(&self, p: &ProbabilityMap) -> f64 {
        self.terms.iter().map(|term| term.evaluate(p)).sum()
    }

    /// The availability.
    pub fn evaluate(&self, p: &ProbabilityMap) -> f64 {
        let total = self.total(p);
        match self.sum {
            SumOf::Availability => total,
            SumOf::Unavailability { src, dst } => {
                p.get(Lit::up(src)) * p.get(Lit::up(dst)) * (1.0 - total)
            }
        }
    }
}

impl Product {
    /// Joins the nodes that must be up into one factor; `negated` factors follow it.
    pub(crate) fn new(mut up: NodeSet, negated: impl IntoIterator<Item = NodeSet>) -> Product {
        up.sort_unstable();
        let normal = (!up.is_empty()).then_some(Factor {
            negated: false,
            nodes: up,
        });
        let negated = negated.into_iter().map(|nodes| Factor {
            negated: true,
            nodes,
        });
        Product(normal.into_iter().chain(negated).collect())
    }

    /// One negated factor per down node.
    pub(crate) fn from_term(term: &Term) -> Product {
        let nodes = |down: bool| {
            let lits = term.iter().filter(move |lit| lit.is_down() == down);
            lits.map(|lit| lit.node())
        };
        let mut down: NodeSet = nodes(true).collect();
        down.sort_unstable();
        Product::new(nodes(false).collect(), down.into_iter().map(|n| vec![n]))
    }

    pub fn evaluate(&self, p: &ProbabilityMap) -> f64 {
        self.0.iter().map(|factor| factor.evaluate(p)).product()
    }
}

impl Factor {
    pub fn evaluate(&self, p: &ProbabilityMap) -> f64 {
        let all_up: f64 = self.nodes.iter().map(|&n| p.get(Lit::up(n))).product();
        if self.negated { 1.0 - all_up } else { all_up }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::availability::{AvailabilityAlgorithm, CutDisjoint, PathDisjoint, PathSdp};
    use crate::control::NoControl;
    use crate::types::SetFamily;

    fn formula(algo: &dyn AvailabilityAlgorithm, sets: &[&[NodeId]]) -> Formula {
        let family = SetFamily {
            kind: algo.input(),
            src: 0,
            dst: 5,
            sets: sets.iter().map(|set| set.to_vec()).collect(),
        };
        algo.prepare(&family, &NoControl).unwrap().formula()
    }

    /// Terms as text: `0 5 !(2 4)` means 0 and 5 are up, and 2 or 4 is down.
    fn text(formula: &Formula) -> Vec<String> {
        let factor = |f: &Factor| {
            let nodes: Vec<String> = f.nodes.iter().map(|n| n.to_string()).collect();
            let nodes = nodes.join(" ");
            if f.negated {
                format!("!({nodes})")
            } else {
                nodes
            }
        };
        let term = |t: &Product| t.0.iter().map(factor).collect::<Vec<_>>().join(" ");
        formula.terms.iter().map(term).collect()
    }

    /// Two parallel chains 0-1-3-5 and 0-2-4-5.
    const PATHS: [&[NodeId]; 2] = [&[0, 1, 3, 5], &[0, 2, 4, 5]];

    #[test]
    fn sdp_negates_a_group_of_nodes() {
        let f = formula(&PathSdp, &PATHS);

        assert_eq!(f.sum, SumOf::Availability);
        assert_eq!(text(&f), ["0 1 3 5", "0 2 4 5 !(1 3)"]);
    }

    #[test]
    fn path_disjoint_negates_single_nodes() {
        let f = formula(&PathDisjoint, &PATHS);

        assert_eq!(f.sum, SumOf::Availability);
        assert_eq!(text(&f), ["0 1 3 5", "0 2 4 5 !(1)", "0 1 2 4 5 !(3)"]);
    }

    #[test]
    fn cut_disjoint_sums_the_unavailability_between_the_ends() {
        let f = formula(&CutDisjoint, &[&[0], &[5], &[1, 2], &[1, 4]]);

        assert_eq!(f.sum, SumOf::Unavailability { src: 0, dst: 5 });
        assert_eq!(text(&f), ["!(1) !(2)", "2 !(1) !(4)"]);
    }

    #[test]
    fn no_path_gives_no_term() {
        assert!(formula(&PathSdp, &[]).terms.is_empty());
        assert!(formula(&PathDisjoint, &[]).terms.is_empty());
    }
}
