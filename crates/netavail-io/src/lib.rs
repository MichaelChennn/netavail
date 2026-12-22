//! netavail-io: topology files, result files and reference answers.
//!
//! Takes text, not paths, so it also works in the browser.

pub mod bench;
#[cfg(feature = "examples")]
pub mod examples;
pub mod explain;
pub mod reference;
pub mod results;
pub mod topology;

pub use topology::{Prob, Topology};
