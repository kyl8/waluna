use std::collections::BTreeSet;
use std::net::{IpAddr, SocketAddr};

use tokio::net::TcpListener;

pub fn api_candidate_ports(preferred_port: u16) -> Vec<u16> {
    let mut ports = BTreeSet::new();
    ports.insert(preferred_port);
    ports.extend(8080..=8090);
    ports.into_iter().collect()
}

pub async fn bind_first_free_loopback(
    preferred_port: u16,
    allow_port_fallback: bool,
) -> anyhow::Result<TcpListener> {
    let mut candidates = if allow_port_fallback {
        api_candidate_ports(preferred_port)
    } else {
        vec![preferred_port]
    };

    if allow_port_fallback {
        candidates.push(0);
    }

    for port in candidates {
        let addr = SocketAddr::from((IpAddr::from([127, 0, 0, 1]), port));
        match TcpListener::bind(addr).await {
            Ok(listener) => return Ok(listener),
            Err(err) if !allow_port_fallback => return Err(err.into()),
            Err(err) => tracing::debug!(%addr, error = %err, "Waluna API port unavailable"),
        }
    }

    anyhow::bail!("no free loopback port found for Waluna API")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_desktop_can_use_an_os_assigned_loopback_port() {
        let listener = bind_first_free_loopback(0, true).await.unwrap();
        let addr = listener.local_addr().unwrap();
        assert!(addr.ip().is_loopback());
        assert_ne!(addr.port(), 0);
    }
}
