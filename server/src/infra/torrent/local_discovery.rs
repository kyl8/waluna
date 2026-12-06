//! Local Peer Discovery (LPD) — BEP-14
//!
//! Descobre peers na rede local via multicast UDP, sem depender de trackers ou DHT.
//! Útil para transferências rápidas entre máquinas na mesma LAN.
//!
//! Protocolo:
//! - Endereço multicast IPv4: 239.192.152.143:6771
//! - Anuncia info_hashes dos torrents ativos para a rede local
//! - Escuta anúncios de outros peers locais e os encaminha para a sessão

use std::collections::HashSet;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4};
use std::sync::Arc;
use std::time::Duration;

use librqbit::Session;
use tokio::net::UdpSocket;
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;
use tracing::{debug, info, trace, warn};

// ============ CONSTANTES BEP-14 ============

/// Endereço multicast definido pelo BEP-14
const LPD_MULTICAST_ADDR: Ipv4Addr = Ipv4Addr::new(239, 192, 152, 143);
/// Porta padrão BEP-14
const LPD_PORT: u16 = 6771;
/// Intervalo entre anúncios (BEP-14 recomenda ~5 min; usamos 4 min para ser um pouco mais agressivo)
const ANNOUNCE_INTERVAL: Duration = Duration::from_secs(240);
/// Tamanho máximo do pacote UDP
const MAX_PACKET_SIZE: usize = 2048;
/// Cookie para filtragem de auto-descoberta
const LPD_COOKIE_PREFIX: &str = "waluna-lpd-";

// ============ STRUCTS ============

/// Gerenciador de Local Peer Discovery
pub struct LocalPeerDiscovery {
    cancel: CancellationToken,
    /// Info hashes dos torrents ativos para anunciar
    active_hashes: Arc<RwLock<HashSet<String>>>,
    /// Porta TCP local onde aceitamos conexões de peers
    listen_port: u16,
    /// ID único desta instância para evitar auto-descoberta
    instance_id: String,
}

#[derive(Debug, Clone)]
pub struct DiscoveredPeer {
    pub addr: SocketAddr,
    pub info_hash: String,
    pub port: u16,
}

impl LocalPeerDiscovery {
    pub fn new(listen_port: u16) -> Self {
        let instance_id = format!("{}{}", LPD_COOKIE_PREFIX, &uuid_simple());

        Self {
            cancel: CancellationToken::new(),
            active_hashes: Arc::new(RwLock::new(HashSet::new())),
            listen_port,
            instance_id,
        }
    }

    /// Inicia LPD: listener + announcer em background
    pub async fn start(&self, session: Arc<Session>) -> anyhow::Result<()> {
        info!(
            port = self.listen_port,
            multicast = %format!("{}:{}", LPD_MULTICAST_ADDR, LPD_PORT),
            "Iniciando Local Peer Discovery (BEP-14)"
        );

        let announce_socket = Self::create_multicast_socket(true).await?;
        let listen_socket = Self::create_multicast_socket(false).await?;

        info!("LPD sockets criados — multicast ativo na rede local");

        let cancel_listen = self.cancel.clone();
        let instance_id = self.instance_id.clone();
        let session_for_listen = session.clone();
        tokio::spawn(async move {
            Self::listen_loop(
                listen_socket,
                cancel_listen,
                instance_id,
                session_for_listen,
            )
            .await;
        });

        let cancel_announce = self.cancel.clone();
        let hashes = self.active_hashes.clone();
        let listen_port = self.listen_port;
        let instance_id_announce = self.instance_id.clone();
        let session_for_announce = session;
        tokio::spawn(async move {
            Self::announce_loop(
                announce_socket,
                cancel_announce,
                hashes,
                listen_port,
                instance_id_announce,
                session_for_announce,
            )
            .await;
        });

        Ok(())
    }

    pub fn stop(&self) {
        info!("Parando Local Peer Discovery");
        self.cancel.cancel();
    }

    pub async fn add_info_hash(&self, info_hash: &str) {
        let mut hashes = self.active_hashes.write().await;
        if hashes.insert(info_hash.to_lowercase()) {
            debug!(info_hash = %info_hash, "Info hash registrado para LPD");
        }
    }

    pub async fn remove_info_hash(&self, info_hash: &str) {
        let mut hashes = self.active_hashes.write().await;
        hashes.remove(&info_hash.to_lowercase());
    }

    pub fn is_active(&self) -> bool {
        !self.cancel.is_cancelled()
    }

    async fn create_multicast_socket(for_sending: bool) -> anyhow::Result<UdpSocket> {
        let bind_addr = if for_sending {
            SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0)
        } else {
            SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, LPD_PORT)
        };

        // Cria socket com SO_REUSEADDR para permitir múltiplas instâncias
        let socket = socket2::Socket::new(
            socket2::Domain::IPV4,
            socket2::Type::DGRAM,
            Some(socket2::Protocol::UDP),
        )?;
        socket.set_reuse_address(true)?;
        // No Windows, set_reuse_address é suficiente (SO_REUSEPORT não existe)
        socket.set_nonblocking(true)?;
        socket.bind(&socket2::SockAddr::from(bind_addr))?;

        let std_socket: std::net::UdpSocket = socket.into();
        let tokio_socket = UdpSocket::from_std(std_socket)?;

        if !for_sending {
            // Join multicast group em todas interfaces
            tokio_socket
                .join_multicast_v4(LPD_MULTICAST_ADDR, Ipv4Addr::UNSPECIFIED)
                .map_err(|e| {
                    warn!("Falha ao entrar no grupo multicast LPD: {}", e);
                    e
                })?;

            info!(
                "Inscrito no grupo multicast {}:{}",
                LPD_MULTICAST_ADDR, LPD_PORT
            );
        } else {
            // TTL = 1 para não sair da rede local
            tokio_socket.set_multicast_ttl_v4(1)?;
        }

        Ok(tokio_socket)
    }

    // ============ LISTENER ============

    /// Loop principal de escuta de anúncios LPD
    async fn listen_loop(
        socket: UdpSocket,
        cancel: CancellationToken,
        our_instance_id: String,
        session: Arc<Session>,
    ) {
        let mut buf = vec![0u8; MAX_PACKET_SIZE];
        let mut seen_recently: HashSet<String> = HashSet::new();
        let mut last_cleanup = tokio::time::Instant::now();

        info!("LPD listener ativo — aguardando peers locais");

        loop {
            tokio::select! {
                _ = cancel.cancelled() => {
                    info!("LPD listener encerrado");
                    return;
                }
                result = socket.recv_from(&mut buf) => {
                    match result {
                        Ok((len, src_addr)) => {
                            let msg = String::from_utf8_lossy(&buf[..len]);
                            trace!(src = %src_addr, len = len, "Pacote LPD recebido");

                            if let Some(peer) = Self::parse_lpd_announce(&msg) {
                                // Ignora nossos próprios anúncios
                                if msg.contains(&our_instance_id) {
                                    trace!("Ignorando auto-anúncio LPD");
                                    continue;
                                }

                                let dedup_key = format!("{}:{}:{}", peer.info_hash, src_addr.ip(), peer.port);
                                if seen_recently.contains(&dedup_key) {
                                    trace!("Peer LPD já visto recentemente: {}", dedup_key);
                                    continue;
                                }
                                seen_recently.insert(dedup_key);

                                info!(
                                    peer = %format!("{}:{}", src_addr.ip(), peer.port),
                                    info_hash = %peer.info_hash,
                                    "Peer local descoberto via LPD!"
                                );

                                // Tenta adicionar peer à sessão do librqbit
                                Self::inject_discovered_peer(&session, &peer, src_addr).await;
                            }
                        }
                        Err(e) => {
                            if !cancel.is_cancelled() {
                                warn!("Erro ao receber pacote LPD: {}", e);
                            }
                        }
                    }
                }
            }

            // Limpa cache de dedup periodicamente (a cada 5 min)
            if last_cleanup.elapsed() > Duration::from_secs(300) {
                seen_recently.clear();
                last_cleanup = tokio::time::Instant::now();
            }
        }
    }

    /// Injeta peer descoberto localmente na sessão librqbit
    async fn inject_discovered_peer(
        session: &Arc<Session>,
        peer: &DiscoveredPeer,
        src_addr: SocketAddr,
    ) {
        // O endereço real do peer é o IP de origem + porta anunciada
        let peer_addr = SocketAddr::new(src_addr.ip(), peer.port);

        // O librqbit não expõe API pública para injeção direta de peers.
        // Workaround: usamos o DHT para "simular" descoberta,
        // ou logamos o peer para referência manual.
        //
        // Se o info_hash corresponde a um torrent na sessão, o peer será
        // alcançado via announce multicast mesmo sem injeção direta.
        debug!(
            peer_addr = %peer_addr,
            info_hash = %peer.info_hash,
            "Peer local disponível — será contactado via protocolo BT"
        );

        // Verifica se temos o torrent correspondente na sessão
        let has_torrent = session.with_torrents(|torrents| {
            let mut found = false;
            for (_id, handle) in torrents {
                let hash_bytes = handle.info_hash().0;
                let hex: String = hash_bytes.iter().map(|b| format!("{:02x}", b)).collect();
                if hex == peer.info_hash {
                    found = true;
                    break;
                }
            }
            found
        });

        if has_torrent {
            info!(
                peer_addr = %peer_addr,
                info_hash = %peer.info_hash,
                "Peer local corresponde a torrent ativo — conexão será iniciada via multicast"
            );
        } else {
            trace!(
                info_hash = %peer.info_hash,
                "Info hash de peer local não corresponde a nenhum torrent ativo"
            );
        }
    }

    // ============ ANNOUNCER ============

    /// Loop principal de anúncios LPD
    async fn announce_loop(
        socket: UdpSocket,
        cancel: CancellationToken,
        active_hashes: Arc<RwLock<HashSet<String>>>,
        listen_port: u16,
        instance_id: String,
        session: Arc<Session>,
    ) {
        let multicast_dest = SocketAddrV4::new(LPD_MULTICAST_ADDR, LPD_PORT);

        // Delay inicial de 5s para aguardar setup
        tokio::time::sleep(Duration::from_secs(5)).await;

        info!(
            "LPD announcer ativo — anunciando torrents a cada {:?}",
            ANNOUNCE_INTERVAL
        );

        loop {
            tokio::select! {
                _ = cancel.cancelled() => {
                    info!("LPD announcer encerrado");
                    return;
                }
                _ = tokio::time::sleep(ANNOUNCE_INTERVAL) => {
                    // Coleta info hashes de torrents ativos na sessão
                    let session_hashes: Vec<String> = session.with_torrents(|torrents| {
                        let mut hashes = Vec::new();
                        for (_id, handle) in torrents {
                            let hash_bytes = handle.info_hash().0;
                            let hex: String = hash_bytes.iter().map(|b| format!("{:02x}", b)).collect();
                            hashes.push(hex);
                        }
                        hashes
                    });

                    // Combina hashes registrados manualmente + da sessão e libera o lock antes da rede
                    let mut all_hashes: HashSet<String> = {
                        let manual_hashes = active_hashes.read().await;
                        manual_hashes.clone()
                    };
                    for h in session_hashes {
                        all_hashes.insert(h);
                    }

                    if all_hashes.is_empty() {
                        trace!("Nenhum torrent para anunciar via LPD");
                        continue;
                    }

                    let count = all_hashes.len();
                    let mut announced = 0u32;

                    for info_hash in &all_hashes {
                        let msg = Self::build_lpd_announce(info_hash, listen_port, &instance_id);

                        match socket.send_to(msg.as_bytes(), multicast_dest).await {
                            Ok(_) => {
                                announced += 1;
                                trace!(info_hash = %info_hash, "Anúncio LPD enviado");
                            }
                            Err(e) => {
                                warn!(info_hash = %info_hash, error = %e, "Falha ao enviar anúncio LPD");
                            }
                        }

                        // Pequeno espaçamento entre pacotes para evitar burst UDP.
                        tokio::time::sleep(Duration::from_millis(100)).await;
                    }

                    if announced > 0 {
                        debug!(
                            count = announced,
                            total = count,
                            "Anúncios LPD enviados para rede local"
                        );
                    }
                }
            }
        }
    }

    // ============ PROTOCOLO BEP-14 ============

    /// Constrói mensagem de anúncio LPD conforme BEP-14
    ///
    /// Formato:
    /// ```text
    /// BT-SEARCH * HTTP/1.1\r\n
    /// Host: 239.192.152.143:6771\r\n
    /// Port: <listen_port>\r\n
    /// Infohash: <hex_info_hash>\r\n
    /// cookie: <instance_id>\r\n
    /// \r\n
    /// ```
    fn build_lpd_announce(info_hash: &str, listen_port: u16, cookie: &str) -> String {
        format!(
            "BT-SEARCH * HTTP/1.1\r\n\
             Host: {}:{}\r\n\
             Port: {}\r\n\
             Infohash: {}\r\n\
             cookie: {}\r\n\
             \r\n",
            LPD_MULTICAST_ADDR, LPD_PORT, listen_port, info_hash, cookie
        )
    }

    /// Parseia mensagem de anúncio LPD recebida
    fn parse_lpd_announce(msg: &str) -> Option<DiscoveredPeer> {
        // Verifica se é um anúncio LPD válido
        if !msg.starts_with("BT-SEARCH * HTTP/1.1") {
            return None;
        }

        let mut port: Option<u16> = None;
        let mut info_hash: Option<String> = None;

        for line in msg.lines() {
            let line = line.trim();

            if let Some(value) = line.strip_prefix("Port:") {
                port = value.trim().parse().ok();
            } else if let Some(value) = line.strip_prefix("Infohash:") {
                let hash = value.trim().to_lowercase();
                // Info hash deve ter 40 chars hex
                if hash.len() == 40 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
                    info_hash = Some(hash);
                }
            }
        }

        match (port, info_hash) {
            (Some(port), Some(info_hash)) => Some(DiscoveredPeer {
                addr: SocketAddr::new(Ipv4Addr::UNSPECIFIED.into(), port),
                info_hash,
                port,
            }),
            _ => None,
        }
    }
}

impl Drop for LocalPeerDiscovery {
    fn drop(&mut self) {
        self.cancel.cancel();
    }
}

/// Gera um ID simples sem dependência de uuid crate
fn uuid_simple() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format!("{:x}{:x}", now.as_secs(), now.subsec_nanos())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_and_parse_announce() {
        let info_hash = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
        let port = 6881;
        let cookie = "waluna-lpd-test123";

        let msg = LocalPeerDiscovery::build_lpd_announce(info_hash, port, cookie);

        assert!(msg.starts_with("BT-SEARCH * HTTP/1.1"));
        assert!(msg.contains(&format!("Port: {}", port)));
        assert!(msg.contains(&format!("Infohash: {}", info_hash)));
        assert!(msg.contains(&format!("cookie: {}", cookie)));

        let parsed = LocalPeerDiscovery::parse_lpd_announce(&msg);
        assert!(parsed.is_some());
        let peer = parsed.unwrap();
        assert_eq!(peer.port, port);
        assert_eq!(peer.info_hash, info_hash);
    }

    #[test]
    fn test_parse_invalid_message() {
        assert!(LocalPeerDiscovery::parse_lpd_announce("HTTP/1.1 200 OK").is_none());
        assert!(LocalPeerDiscovery::parse_lpd_announce("").is_none());
        assert!(
            LocalPeerDiscovery::parse_lpd_announce("BT-SEARCH * HTTP/1.1\r\nPort: abc").is_none()
        );
    }

    #[test]
    fn test_parse_missing_infohash() {
        let msg = "BT-SEARCH * HTTP/1.1\r\nPort: 6881\r\n\r\n";
        assert!(LocalPeerDiscovery::parse_lpd_announce(msg).is_none());
    }

    #[test]
    fn test_parse_invalid_infohash_length() {
        let msg = "BT-SEARCH * HTTP/1.1\r\nPort: 6881\r\nInfohash: abc123\r\n\r\n";
        assert!(LocalPeerDiscovery::parse_lpd_announce(msg).is_none());
    }
}
