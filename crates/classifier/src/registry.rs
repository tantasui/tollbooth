//! Lookup over `shared/facilitators.json`.

use std::collections::HashMap;

use crate::contract::{FacilitatorEntry, FacilitatorRegistry, Network};

/// Index of registry entries by (network, address).
#[derive(Debug, Default)]
pub struct Registry {
    by_address: HashMap<(Network, String), FacilitatorEntry>,
}

/// The registry shipped in `shared/facilitators.json`, built into the binary.
pub const BUILTIN: &str = include_str!("../../../shared/facilitators.json");

impl Registry {
    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        let raw: FacilitatorRegistry = serde_json::from_str(json)?;
        let mut by_address = HashMap::new();
        for (network, entries) in raw.networks {
            for e in entries {
                by_address.insert((network, e.address.clone()), e);
            }
        }
        Ok(Self { by_address })
    }

    pub fn lookup(&self, network: Network, address: &str) -> Option<&FacilitatorEntry> {
        self.by_address.get(&(network, address.to_owned()))
    }

    /// All entries for one network.
    pub fn entries(&self, network: Network) -> impl Iterator<Item = &FacilitatorEntry> {
        self.by_address
            .iter()
            .filter(move |((n, _), _)| *n == network)
            .map(|(_, e)| e)
    }

    pub fn len(&self) -> usize {
        self.by_address.len()
    }

    pub fn is_empty(&self) -> bool {
        self.by_address.is_empty()
    }
}
