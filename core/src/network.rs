use std::collections::BTreeSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;

use serde_json::json;
use socket2::{Domain, Protocol, Socket, Type};
use tokio::net::{TcpListener, UdpSocket};

pub const WALUNA_DISCOVERY_PORT: u16 = 45889;
pub const WALUNA_DISCOVER_MAGIC: &[u8] = b"WALUNA_DISCOVER_V1";

pub fn api_candidate_ports(preferred_port: u16) -> Vec<u16> {
    let mut ports = BTreeSet::new();
    ports.insert(preferred_port);
    ports.extend(8080..=8090);
    ports.into_iter().collect()
}

pub fn is_private_ip(addr: IpAddr) -> bool {
    match addr {
        IpAddr::V4(ip) => {
            ip.is_loopback()
                || ip.is_private()
                || (ip.octets()[0] == 169 && ip.octets()[1] == 254)
        }
        IpAddr::V6(ip) => {
            if let Some(v4) = ip.to_ipv4_mapped() {
                is_private_ip(IpAddr::V4(v4))
            } else {
                ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local()
            }
        }
    }
}

pub async fn bind_first_free(
    host: IpAddr,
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
        let addr = SocketAddr::from((host, port));
        match TcpListener::bind(addr).await {
            Ok(listener) => return Ok(listener),
            Err(err) if !allow_port_fallback => return Err(err.into()),
            Err(err) => tracing::debug!(%addr, error = %err, "Waluna API port unavailable"),
        }
    }

    anyhow::bail!("no free port found for Waluna API on {host}")
}

pub async fn bind_first_free_loopback(
    preferred_port: u16,
    allow_port_fallback: bool,
) -> anyhow::Result<TcpListener> {
    bind_first_free(IpAddr::from([127, 0, 0, 1]), preferred_port, allow_port_fallback).await
}

pub fn discovery_reply_payload(api_port: u16) -> Vec<u8> {
    let identity = crate::server_identity::current_server_identity();
    json!({
        "service": "waluna",
        "ok": true,
        "serverId": identity.server_id,
        "name": identity.name,
        "platform": identity.platform,
        "version": identity.version,
        "port": api_port,
    })
    .to_string()
    .into_bytes()
}

pub fn bind_discovery_socket(port: u16) -> anyhow::Result<UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    socket.set_reuse_address(true)?;
    socket.set_broadcast(true)?;
    socket.set_nonblocking(true)?;
    let addr = SocketAddr::from((Ipv4Addr::UNSPECIFIED, port));
    socket.bind(&addr.into())?;
    let std_socket: std::net::UdpSocket = socket.into();
    Ok(UdpSocket::from_std(std_socket)?)
}

pub async fn run_lan_discovery_responder(socket: Arc<UdpSocket>, api_port: u16) {
    let mut buf = [0u8; 512];
    let payload = discovery_reply_payload(api_port);
    loop {
        match socket.recv_from(&mut buf).await {
            Ok((len, peer)) => {
                if !is_private_ip(peer.ip()) {
                    continue;
                }
                if buf[..len].starts_with(WALUNA_DISCOVER_MAGIC) {
                    if let Err(err) = socket.send_to(&payload, peer).await {
                        tracing::debug!(%peer, error = %err, "Failed to reply to LAN discovery probe");
                    }
                }
            }
            Err(err) => {
                tracing::debug!(error = %err, "LAN discovery UDP recv error");
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
        }
    }
}

pub fn spawn_lan_discovery_responder(api_port: u16) -> Option<tokio::task::JoinHandle<()>> {
    match bind_discovery_socket(WALUNA_DISCOVERY_PORT) {
        Ok(socket) => {
            tracing::info!(
                udp_port = WALUNA_DISCOVERY_PORT,
                api_port,
                "Waluna LAN UDP discovery responder listening"
            );
            Some(tokio::spawn(run_lan_discovery_responder(
                Arc::new(socket),
                api_port,
            )))
        }
        Err(err) => {
            tracing::warn!(
                udp_port = WALUNA_DISCOVERY_PORT,
                error = %err,
                "Failed to bind Waluna LAN UDP discovery responder"
            );
            None
        }
    }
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

    #[test]
    fn recognizes_private_and_mapped_ipv4_addresses() {
        assert!(is_private_ip("127.0.0.1".parse().unwrap()));
        assert!(is_private_ip("192.168.1.3".parse().unwrap()));
        assert!(is_private_ip("10.0.2.2".parse().unwrap()));
        assert!(is_private_ip("172.26.192.1".parse().unwrap()));
        assert!(is_private_ip("::ffff:192.168.1.3".parse().unwrap()));
        assert!(!is_private_ip("8.8.8.8".parse().unwrap()));
        assert!(!is_private_ip("::ffff:8.8.8.8".parse().unwrap()));
    }

    #[tokio::test]
    async fn discovery_responder_replies_with_bound_api_port() {
        let server_socket = Arc::new(bind_discovery_socket(0).unwrap());
        let server_port = server_socket.local_addr().unwrap().port();
        let handle = tokio::spawn(run_lan_discovery_responder(server_socket, 43210));

        let client = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        client
            .send_to(WALUNA_DISCOVER_MAGIC, SocketAddr::from(([127, 0, 0, 1], server_port)))
            .await
            .unwrap();

        let mut buf = [0u8; 512];
        let (len, _) = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            client.recv_from(&mut buf),
        )
        .await
        .unwrap()
        .unwrap();

        let parsed: serde_json::Value = serde_json::from_slice(&buf[..len]).unwrap();
        assert_eq!(parsed["service"], "waluna");
        assert_eq!(parsed["ok"], true);
        assert_eq!(parsed["port"], 43210);
        handle.abort();
    }
}
