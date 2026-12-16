//! Local Peer Discovery (LPD) — BEP-14
//!
//! Disabled because `librqbit` does not expose a public peer-injection API for
//! locally discovered peers. `Client::connectivity_info()` therefore reports
//! `has_lpd: false` truthfully instead of running a no-op multicast listener.

/// Placeholder type retained for module export compatibility while BEP-14 peer
/// injection is unsupported by `librqbit`.
#[derive(Debug, Default)]
pub struct LocalPeerDiscovery;

impl LocalPeerDiscovery {
    pub const fn is_active(&self) -> bool {
        false
    }
}
