//! Availability algorithms.

mod cut_disjoint;
mod disjoint;
mod formula;
mod path_disjoint;
mod path_sdp;

pub use cut_disjoint::CutDisjoint;
pub use formula::{Factor, Formula, Product, Rule, SumOf};
pub use path_disjoint::PathDisjoint;
pub use path_sdp::PathSdp;
#[cfg(feature = "parallel")]
pub use path_sdp::PathSdpParallel;

use crate::control::Control;
use crate::error::Error;
use crate::prob::ProbabilityMap;
use crate::registry::AlgoInfo;
use crate::types::{SetFamily, SetKind};

/// Computes availability from path sets or cut sets in two steps:
/// a slow `prepare` that ignores probabilities, then a fast `evaluate` per scenario.
pub trait AvailabilityAlgorithm: Sync {
    fn info(&self) -> &'static AlgoInfo;
    /// The kind of sets `prepare` accepts.
    fn input(&self) -> SetKind;
    fn prepare(&self, sets: &SetFamily, ctl: &dyn Control) -> Result<Box<dyn Prepared>, Error>;
}

/// Result of [`AvailabilityAlgorithm::prepare`]; can be evaluated many times.
pub trait Prepared: Send + Sync {
    fn evaluate(&self, p: &ProbabilityMap) -> f64;
    /// What `evaluate` computes, as a formula; can be as long as the prepared terms.
    fn formula(&self) -> Formula;
}
