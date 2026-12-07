use std::collections::BTreeSet;
use std::net::{IpAddr, SocketAddr};

use serde::Serialize;
use tokio::net::TcpListener;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortCandidate {
    pub host: String,
    pub port: u16,
    pub url: String,
    pub free: bool,
    pub selected: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInspectionReport {
    pub preferred_port: u16,
    pub selected_port: Option<u16>,
    pub selected_url: Option<String>,
    pub candidates: Vec<PortCandidate>,
}

pub fn api_candidate_ports(preferred_port: u16) -> Vec<u16> {
    let mut ports = BTreeSet::new();
    ports.insert(preferred_port);
    ports.extend(8080..=8090);
    ports.into_iter().collect()
}

pub async fn bind_first_free_loopback(
    preferred_port: u16,
    allow_port_fallback: bool,
) -> anyhow::Result<(TcpListener, PortInspectionReport)> {
    let mut candidates = if allow_port_fallback {
        api_candidate_ports(preferred_port)
    } else {
        vec![preferred_port]
    };

    if allow_port_fallback {
        candidates.push(0);
    }

    let mut report = PortInspectionReport {
        preferred_port,
        selected_port: None,
        selected_url: None,
        candidates: Vec::new(),
    };

    for port in candidates {
        let addr = SocketAddr::from((IpAddr::from([127, 0, 0, 1]), port));
        match TcpListener::bind(addr).await {
            Ok(listener) => {
                let selected_addr = listener.local_addr()?;
                let selected_port = selected_addr.port();
                report.selected_port = Some(selected_port);
                report.selected_url = Some(format!("http://127.0.0.1:{}", selected_port));
                report.candidates.push(PortCandidate {
                    host: "127.0.0.1".to_string(),
                    port: selected_port,
                    url: format!("http://127.0.0.1:{}", selected_port),
                    free: true,
                    selected: true,
                    reason: None,
                });
                return Ok((listener, report));
            }
            Err(err) => {
                report.candidates.push(PortCandidate {
                    host: "127.0.0.1".to_string(),
                    port,
                    url: format!("http://127.0.0.1:{}", port),
                    free: false,
                    selected: false,
                    reason: Some(err.to_string()),
                });
            }
        }
    }

    Err(anyhow::anyhow!(
        "no free loopback port found for Waluna API"
    ))
}

pub fn inspect_common_local_urls(
    active_port: Option<u16>,
    preferred_port: u16,
) -> PortInspectionReport {
    let mut ports = BTreeSet::new();
    ports.insert(preferred_port);
    ports.insert(3000);
    ports.insert(5173);
    ports.insert(1420);
    ports.extend(8080..=8090);
    if let Some(port) = active_port {
        ports.insert(port);
    }

    let mut candidates = Vec::new();
    for port in ports {
        let selected = active_port == Some(port);
        candidates.push(inspect_host_port("127.0.0.1", port, selected));
        candidates.push(inspect_host_port("localhost", port, selected));
    }

    PortInspectionReport {
        preferred_port,
        selected_port: active_port,
        selected_url: active_port.map(|port| format!("http://127.0.0.1:{}", port)),
        candidates,
    }
}

fn inspect_host_port(host: &str, port: u16, selected: bool) -> PortCandidate {
    if selected && host == "127.0.0.1" {
        return PortCandidate {
            host: host.to_string(),
            port,
            url: format!("http://{}:{}", host, port),
            free: false,
            selected: true,
            reason: Some("in use by Waluna".to_string()),
        };
    }

    let addr = format!("{}:{}", host, port);
    match std::net::TcpListener::bind(&addr) {
        Ok(listener) => {
            drop(listener);
            PortCandidate {
                host: host.to_string(),
                port,
                url: format!("http://{}:{}", host, port),
                free: true,
                selected,
                reason: None,
            }
        }
        Err(err) => PortCandidate {
            host: host.to_string(),
            port,
            url: format!("http://{}:{}", host, port),
            free: false,
            selected,
            reason: Some(err.to_string()),
        },
    }
}
