use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use futures::StreamExt;
use librqbit::api::{TorrentIdOrHash, TorrentStats};
use librqbit::{
    AddTorrent, AddTorrentOptions, AddTorrentResponse, Api, ListOnlyResponse, ManagedTorrent,
    PeerConnectionOptions, Session, SessionOptions, SessionPersistenceConfig, TorrentMetadata,
    TorrentStatsState,
};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use tokio::sync::RwLock;
use tracing::{debug, error, info, warn};
use url::Url;
use walkdir::WalkDir;

use crate::infra::cache::{CacheManager, SessionLockGuard, TorrentCacheFile, TorrentCacheState};
use crate::process::tokio_command_no_window;

use super::local_discovery::LocalPeerDiscovery;
use super::stream_priority::{FilePieceBounds, StreamPriorityManager};

/// Alias para o handle de torrent gerenciado (Arc<ManagedTorrent>)
type ManagedTorrentHandle = Arc<ManagedTorrent>;

// ============ CONSTANTES ============

const CONNECT_TIMEOUT_SECS: u64 = 10;
const READ_WRITE_TIMEOUT_SECS: u64 = 30;
const KEEP_ALIVE_INTERVAL_SECS: u64 = 15;
const PROGRESS_CHECK_INTERVAL_SECS: u64 = 2;
const SEEDING_PROGRESS_CHECK_INTERVAL_SECS: u64 = 30;
const METADATA_WAIT_ATTEMPTS: u32 = 50;
const METADATA_WAIT_DELAY_MS: u64 = 100;
const LOG_INTERVAL_SECS: u64 = 10;
const STALL_WARNING_SECS: u64 = 30;
const MAPPING_DELAY_SECS: u64 = 1;
const STALL_WARNING_INTERVAL_SECS: u64 = 30;
const TORRENT_STATE_PERSIST_INTERVAL_SECS: u64 = 10;
const UPDATE_ONLY_FILES_ATTEMPTS: u32 = 30;
const UPDATE_ONLY_FILES_DELAY_MS: u64 = 500;
const PENDING_DOWNLOAD_WAIT_ATTEMPTS: u32 = 200;
const TORRENT_METADATA_HTTP_TIMEOUT_SECS: u64 = 12;
const TORRENT_METADATA_CACHE_BUDGET_SECS: u64 = 4;
const TORRENT_METADATA_RESOLVE_TIMEOUT_SECS: u64 = 90;
const TORRENT_METADATA_MAX_BYTES: usize = 64 * 1024 * 1024;
const NYAA_SEARCH_MAX_BYTES: usize = 2 * 1024 * 1024;
static TORRENT_METADATA_HTTP_CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
static NYAA_DOWNLOAD_HREF_RE: OnceLock<regex::Regex> = OnceLock::new();

const VIDEO_EXTENSIONS: [&str; 10] = [
    "mp4", "mkv", "avi", "mov", "flv", "wmv", "webm", "m4v", "ogv", "ogg",
];
const BROWSER_PLAYABLE_VIDEO_EXTENSIONS: [&str; 5] = ["mp4", "m4v", "webm", "ogv", "ogg"];

fn progress_check_interval(status: &str) -> Duration {
    if status == "seeding" {
        Duration::from_secs(SEEDING_PROGRESS_CHECK_INTERVAL_SECS)
    } else {
        Duration::from_secs(PROGRESS_CHECK_INTERVAL_SECS)
    }
}

/// Trackers públicos populares para melhorar peer discovery
const PUBLIC_TRACKERS: &[&str] = &[
    "http://nyaa.tracker.wf:7777/announce",
    "udp://open.stealth.si:80/announce",
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://exodus.desync.com:6969/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://open.demonii.com:1337/announce",
    "udp://tracker.openbittorrent.com:6969/announce",
    "udp://tracker.moeking.me:6969/announce",
    "udp://tracker.tiny-vps.com:6969/announce",
    "udp://tracker.pomf.se:80/announce",
    "udp://p4p.arenabg.com:1337/announce",
    "http://tracker.openbittorrent.com:80/announce",
];

// ============ TYPES ============

type DownloadsMap = Arc<RwLock<HashMap<String, ActiveDownload>>>;

// ============ STRUCTS ============

#[derive(Serialize, Clone, Debug)]
pub struct ConnectivityInfo {
    pub tcp_listen_port: Option<u16>,
    pub has_dht: bool,
    pub has_pex: bool,
    pub has_lpd: bool,
    pub upnp_enabled: bool,
}

/// Cliente BitTorrent usando librqbit
pub struct Client {
    session: Arc<Session>,
    active_downloads: DownloadsMap,
    pending_downloads: Arc<RwLock<HashSet<String>>>,
    pending_download_errors: Arc<RwLock<HashMap<String, String>>>,
    progress_monitors: Arc<RwLock<HashSet<String>>>,
    stream_priorities: Arc<StreamPriorityManager>,
    lpd: Option<LocalPeerDiscovery>,
    cache: CacheManager,
    _session_lock: SessionLockGuard,
}

#[derive(Serialize, Clone, Debug)]
pub struct DownloadInfo {
    pub download_id: String,
    pub magnet_url: String,
    pub progress: f64,
    pub status: String,
    pub downloaded: u64,
    pub total: u64,
    pub name: String,
    pub download_speed: u64,
    pub upload_speed: u64,
    pub uploaded_total: u64,
    pub peers: u32,
    pub peers_seen: u32,
    pub peers_queued: u32,
    pub peers_dead: u32,
    pub estimated_seeders: u32,
    pub estimated_leechers: u32,
    pub age_secs: u64,
    pub eta: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
pub struct TorrentFileInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub index: usize,
}

pub fn recommended_video_file(files: &[TorrentFileInfo]) -> Option<TorrentFileInfo> {
    let browser_playable = |file: &&TorrentFileInfo| {
        Path::new(&file.name)
            .extension()
            .and_then(|extension| extension.to_str())
            .map(|extension| {
                BROWSER_PLAYABLE_VIDEO_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str())
            })
            .unwrap_or(false)
    };
    files
        .iter()
        .filter(browser_playable)
        .max_by_key(|file| (file.size, std::cmp::Reverse(file.index)))
        .or_else(|| {
            files
                .iter()
                .max_by_key(|file| (file.size, std::cmp::Reverse(file.index)))
        })
        .cloned()
}

#[derive(Clone)]
pub struct TorrentStreamTarget {
    pub download_id: String,
    pub file_id: usize,
    pub file_name: String,
    pub file_len: u64,
    pub piece_length: u64,
    pub bounds: FilePieceBounds,
    pub handle: ManagedTorrentHandle,
}

#[derive(Serialize, Clone, Debug)]
pub struct TorrentSeedInfo {
    pub id: usize,
    pub download_id: String,
    pub name: String,
    pub state: String,
    pub progress: f64,
    pub progress_bytes: u64,
    pub total_bytes: u64,
    pub uploaded_bytes: u64,
    pub download_speed_mbps: f64,
    pub upload_speed_mbps: f64,
    pub peers_connected: u32,
    pub peers_seen: u32,
    pub peers_queued: u32,
    pub peers_dead: u32,
    pub finished: bool,
    pub is_seeding: bool,
    pub eta: Option<String>,
    pub error: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct PeerInfo {
    pub ip: String,
    pub peer_ip: String,
    pub is_live: bool,
    pub state: String,
    pub downloaded_bytes: u64,
    pub uploaded_bytes: u64,
    pub connection_time_ms: u64,
    pub errors: u32,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct PeerStatsSummary {
    pub peers_live: u32,
    pub peers_seen: u32,
    pub peers_queued: u32,
    pub peers_dead: u32,
    pub estimated_seeders: u32,
    pub estimated_leechers: u32,
    pub age_secs: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
pub struct CompatPeerStatsResponse {
    pub peers: Vec<PeerInfo>,
    pub summary: PeerStatsSummary,
}

#[derive(Serialize, Clone, Debug)]
pub struct CompatTorrentFile {
    pub index: usize,
    pub path: String,
    pub size: u64,
}

#[derive(Serialize, Debug)]
pub struct CompatTorrentDetails {
    pub id: String,
    pub name: String,
    pub info_hash: String,
    pub stats: TorrentStats,
    pub files: Vec<CompatTorrentFile>,
}

#[derive(Clone, Debug)]
pub struct ResolvedMagnet {
    pub torrent_bytes: Vec<u8>,
    pub suggested_name: Option<String>,
}

#[derive(Clone)]
struct ActiveDownload {
    torrent_id: usize,
    handle: ManagedTorrentHandle,
    torrent_name: String,
    source: String,
    info: DownloadInfo,
    added_at: Instant,
    last_update: Instant,
    last_downloaded: u64,
    last_uploaded: u64,
    last_persisted: Instant,
}

// ============ IMPLEMENTAÇÃO ============

impl Client {
    /// Cria nova instância do cliente BitTorrent
    #[tracing::instrument]
    pub async fn new() -> Result<Self> {
        let cache = CacheManager::global();
        cache.prepare_startup()?;
        let session_lock = cache.acquire_session_lock()?;
        let downloads_dir = cache.paths().download_files.clone();
        tokio::fs::create_dir_all(&downloads_dir).await?;
        info!(downloads_dir = ?downloads_dir, "Inicializando cliente BitTorrent");

        let session = Self::create_session(&downloads_dir, &cache.paths().session, true).await?;

        // Log listen port e configura firewall
        if let Some(port) = session.tcp_listen_port() {
            info!(
                port = port,
                "TCP listener ativo na porta {} — peers podem conectar para seeding", port
            );
            // Tenta adicionar regra no Windows Firewall automaticamente
            Self::ensure_firewall_rule(port).await;
        } else {
            warn!("AVISO: Nenhuma porta TCP em escuta! Seeding de entrada não vai funcionar.");
            warn!("Verifique listen_port_range na configuração da sessão.");
        }

        if session.get_dht().is_some() {
            info!("DHT ativo — peer discovery distribuído habilitado");
        }

        // PEX (Peer Exchange / BEP-11) está sempre ativo no librqbit
        info!("PEX (Peer Exchange) ativo — troca de peers automática entre conexões");

        // Inicia Local Peer Discovery (BEP-14)
        let lpd = match session.tcp_listen_port() {
            Some(port) => {
                let lpd = LocalPeerDiscovery::new(port);
                match lpd.start(session.clone()).await {
                    Ok(()) => {
                        info!(
                            "LPD (Local Peer Discovery) ativo — descoberta de peers na rede local"
                        );
                        Some(lpd)
                    }
                    Err(e) => {
                        warn!(
                            "Falha ao iniciar LPD: {} — continuando sem descoberta local",
                            e
                        );
                        None
                    }
                }
            }
            None => {
                warn!("LPD desabilitado: sem porta TCP em escuta");
                None
            }
        };

        info!("Sessão librqbit inicializada (DHT + PEX + LPD + UPnP + TCP listener para seeding)");

        let client = Self {
            session,
            active_downloads: Arc::new(RwLock::new(HashMap::new())),
            pending_downloads: Arc::new(RwLock::new(HashSet::new())),
            pending_download_errors: Arc::new(RwLock::new(HashMap::new())),
            progress_monitors: Arc::new(RwLock::new(HashSet::new())),
            stream_priorities: Arc::new(StreamPriorityManager::new()),
            lpd,
            cache,
            _session_lock: session_lock,
        };

        client.restore_session_downloads().await;
        // Rate limits are immutable policy, not a value that needs polling.
        // Apply once when the torrent session is created.
        client.enforce_upload_speed_ratio().await;

        Ok(client)
    }

    async fn restore_session_downloads(&self) {
        let restored = self.session.with_torrents(|torrents| {
            torrents
                .map(|(id, handle)| (id, handle.clone()))
                .collect::<Vec<_>>()
        });

        if restored.is_empty() {
            info!("Nenhum torrent restaurado da sessão persistida");
            return;
        }

        info!(
            count = restored.len(),
            "Restaurando torrents da sessão persistida"
        );
        for (torrent_id, handle) in restored {
            let download_id = Self::info_hash_hex(&handle);
            let torrent_name = Self::compat_torrent_name(&handle);
            self.register_download(
                download_id.clone(),
                "restored-session",
                torrent_id,
                &torrent_name,
                handle,
            )
            .await;
            self.start_progress_monitoring(download_id).await;
        }
    }

    /// Tenta criar regra no Windows Firewall para permitir conexões de entrada
    async fn ensure_firewall_rule(port: u16) {
        let rule_name = format!("Waluna BitTorrent TCP {}", port);

        // Verifica se a regra já existe
        let check = tokio_command_no_window("netsh")
            .args([
                "advfirewall",
                "firewall",
                "show",
                "rule",
                &format!("name={}", rule_name),
            ])
            .output()
            .await;

        if let Ok(output) = check {
            if output.status.success() {
                info!(
                    port = port,
                    "Regra de firewall já existe para porta {}", port
                );
                return;
            }
        }

        let result = tokio_command_no_window("netsh")
            .args([
                "advfirewall",
                "firewall",
                "add",
                "rule",
                &format!("name={}", rule_name),
                "dir=in",
                "action=allow",
                "protocol=TCP",
                &format!("localport={}", port),
                "profile=any",
            ])
            .output()
            .await;

        match result {
            Ok(output) if output.status.success() => {
                info!(
                    port = port,
                    "Regra de firewall criada com sucesso para porta {}", port
                );
            }
            Ok(output) => {
                let stderr = String::from_utf8_lossy(&output.stderr);
                warn!(
                    port = port,
                    "Não foi possível criar regra de firewall (execute como admin): {}",
                    stderr.trim()
                );
                info!("Dica: Execute o servidor como Administrador ou crie manualmente:");
                info!("  netsh advfirewall firewall add rule name=\"Waluna BitTorrent\" dir=in action=allow protocol=TCP localport={}", port);
            }
            Err(e) => {
                warn!("Erro ao executar netsh: {}", e);
            }
        }

        // Também cria regra para UDP (DHT + uTP)
        let udp_rule_name = format!("Waluna BitTorrent UDP {}", port);
        let _ = tokio_command_no_window("netsh")
            .args([
                "advfirewall",
                "firewall",
                "add",
                "rule",
                &format!("name={}", udp_rule_name),
                "dir=in",
                "action=allow",
                "protocol=UDP",
                &format!("localport={}", port),
                "profile=any",
            ])
            .output()
            .await;
    }

    /// Cria uma sessão com configurações padrão
    async fn create_session(
        downloads_dir: &Path,
        persistence_dir: &Path,
        enable_dht: bool,
    ) -> Result<Arc<Session>> {
        let peer_opts = PeerConnectionOptions {
            connect_timeout: Some(Duration::from_secs(CONNECT_TIMEOUT_SECS)),
            read_write_timeout: Some(Duration::from_secs(READ_WRITE_TIMEOUT_SECS * 2)), // Mais tolerante para manter peers
            keep_alive_interval: Some(Duration::from_secs(KEEP_ALIVE_INTERVAL_SECS)),
        };

        // Trackers públicos para seeding/peer discovery
        let trackers: HashSet<Url> = PUBLIC_TRACKERS
            .iter()
            .filter_map(|u| Url::parse(u).ok())
            .collect();

        std::fs::create_dir_all(persistence_dir).with_context(|| {
            format!(
                "Não foi possível criar diretório de sessão torrent em {}. Ação tomada: falhar antes de iniciar librqbit.",
                persistence_dir.display()
            )
        })?;

        let options = SessionOptions {
            disable_dht: !enable_dht,
            disable_dht_persistence: false,
            enable_upnp_port_forwarding: true,
            fastresume: true,
            persistence: Some(SessionPersistenceConfig::Json {
                folder: Some(persistence_dir.to_path_buf()),
            }),
            peer_opts: Some(peer_opts),
            listen_port_range: Some(6881..6889),
            trackers,
            ..Default::default()
        };

        Session::new_with_opts(downloads_dir.to_path_buf(), options)
            .await
            .with_context(|| {
                format!(
                    "Não foi possível salvar/carregar a sessão torrent em {}. Ação tomada: validar cache/recovery antes de permitir fallback.",
                    persistence_dir.display()
                )
            })
    }

    /// Retorna referência à sessão principal (para rate limiting dinâmico)
    pub fn session(&self) -> &Arc<Session> {
        &self.session
    }

    /// Retorna o gerenciador RAII de prioridades e pré-buffer de streams HTTP.
    pub fn stream_priorities(&self) -> &Arc<StreamPriorityManager> {
        &self.stream_priorities
    }

    /// Encerra a sessão librqbit e tarefas auxiliares de forma limpa.
    pub async fn shutdown(&self) {
        self.stream_priorities.shutdown();
        if let Some(ref lpd) = self.lpd {
            lpd.stop();
        }
        self.session.stop().await;
    }

    /// Retorna informações de conectividade para diagnóstico
    pub fn connectivity_info(&self) -> ConnectivityInfo {
        let tcp_port = self.session.tcp_listen_port();
        let has_dht = self.session.get_dht().is_some();
        let has_lpd = self.lpd.as_ref().map(|l| l.is_active()).unwrap_or(false);
        ConnectivityInfo {
            tcp_listen_port: tcp_port,
            has_dht,
            has_pex: true, // PEX sempre ativo no librqbit (BEP-11)
            has_lpd,
            upnp_enabled: true, // sempre habilitado na config
        }
    }

    /// Coleta (total_download_bps, has_active_downloads) de uma sessão
    fn collect_session_speeds(session: &Session) -> (f64, bool) {
        session.with_torrents(|torrents| {
            let mut total_dl: f64 = 0.0;
            let mut has_active = false;
            for (_id, handle) in torrents {
                let stats = handle.stats();
                if let Some(ref live) = stats.live {
                    let dl_bps = live.download_speed.mbps * 1_048_576.0;
                    total_dl += dl_bps;
                    if !stats.finished && dl_bps > 0.0 {
                        has_active = true;
                    }
                }
            }
            (total_dl, has_active)
        })
    }

    /// Garante upload ilimitado para maximizar seeding.
    /// Filosofia: nunca limitar upload — queremos sempre seedar o máximo possível.
    /// O rate limit de upload fica None (sem teto) em todas as situações.
    pub async fn enforce_upload_speed_ratio(&self) {
        // Upload sempre ilimitado — maximiza seeding
        self.session.ratelimits.set_upload_bps(None);
        // Download sem limite também
        self.session.ratelimits.set_download_bps(None);

        // Log de speeds para monitoramento
        let (total_dl, _) = Self::collect_session_speeds(&self.session);
        if total_dl > 0.0 {
            debug!(
                download_bps = total_dl as u64,
                "Upload ilimitado — seeding sem restrições"
            );
        }
    }

    /// Inicia download a partir de um magnet link
    #[tracing::instrument(skip(self, magnet_url))]
    pub async fn start_download(
        &self,
        magnet_url: &str,
        only_files: Option<Vec<usize>>,
    ) -> Result<String> {
        let start_time = Instant::now();
        let download_id = self.generate_download_id(magnet_url);
        debug!(download_id = %download_id, "Download ID gerado");

        let (torrent_id, handle) = self
            .add_torrent_primary(magnet_url, &download_id, only_files)
            .await?;

        info!(
            download_id = %download_id,
            torrent_id = torrent_id,
            elapsed = format!("{:.2}s", start_time.elapsed().as_secs_f64()),
            "Torrent adicionado"
        );

        // Nao bloqueia a UI esperando metadata. Alguns magnets multifile podem
        // demorar para resolver nome/arquivos; o monitor atualiza o nome depois.
        let torrent_name =
            Self::suggested_name_from_magnet(magnet_url).unwrap_or_else(|| download_id.clone());

        // Registra download no mapa de downloads ativos (inclui handle para seeding)
        self.register_download(
            download_id.clone(),
            magnet_url,
            torrent_id,
            &torrent_name,
            handle.clone(),
        )
        .await;

        // Registra info hash no LPD para descoberta local de peers
        if let Some(ref lpd) = self.lpd {
            lpd.add_info_hash(&download_id).await;
            debug!(download_id = %download_id, "Info hash registrado no LPD");
        }

        // Inicia monitoramento de progresso
        self.start_progress_monitoring(download_id.clone()).await;

        // Spawn task que aguarda conclusão e garante transição para seeding
        {
            let dl_id = download_id.clone();
            let h = handle.clone();
            tokio::spawn(async move {
                match h.wait_until_completed().await {
                    Ok(()) => {
                        info!(download_id = %dl_id, "Download verificado e completo — seeding ativo via librqbit");
                    }
                    Err(e) => {
                        error!(download_id = %dl_id, error = %e, "Erro ao aguardar conclusão do torrent");
                    }
                }
            });
        }

        Ok(download_id)
    }

    /// Starts a magnet in the background for the file-picker flow.
    ///
    /// librqbit resolves magnet metadata before returning a handle. That can take
    /// a while for multifile magnets, so the UI gets the deterministic info-hash
    /// id immediately and keeps polling files until metadata is available.
    pub async fn start_download_for_file_selection(self: &Arc<Self>, magnet_url: &str) -> String {
        let download_id = self.generate_download_id(magnet_url);

        {
            let downloads = self.active_downloads.read().await;
            if downloads.contains_key(&download_id) {
                return download_id;
            }
        }

        {
            let mut pending = self.pending_downloads.write().await;
            if !pending.insert(download_id.clone()) {
                return download_id;
            }
        }
        self.pending_download_errors
            .write()
            .await
            .remove(&download_id);

        let client = Arc::clone(self);
        let magnet = magnet_url.to_string();
        let task_download_id = download_id.clone();
        tokio::spawn(async move {
            // Private magnets (e.g. nekoBT passkey trackers) must resolve directly
            // with their tracker intact instead of hitting public .torrent mirrors.
            let cached = if Self::magnet_has_private_tracker(&magnet) {
                Ok(None)
            } else {
                tokio::time::timeout(
                    Duration::from_secs(TORRENT_METADATA_CACHE_BUDGET_SECS),
                    Self::fetch_torrent_metadata_by_hash(&task_download_id),
                )
                .await
                .unwrap_or(Ok(None))
            };
            let result = match cached {
                Ok(Some(bytes)) => {
                    match client
                        .start_download_from_torrent_bytes(
                            &magnet,
                            bytes,
                            Some(Vec::new()),
                            Some(&task_download_id),
                        )
                        .await
                    {
                        Ok(id) => Ok(id),
                        Err(err) => {
                            warn!(
                                download_id = %task_download_id,
                                error = %err,
                                "Cache .torrent rejeitado; resolvendo diretamente pelo magnet"
                            );
                            match tokio::time::timeout(
                                Duration::from_secs(TORRENT_METADATA_RESOLVE_TIMEOUT_SECS),
                                client.start_download(&magnet, Some(Vec::new())),
                            )
                            .await
                            {
                                Ok(res) => res,
                                Err(_) => Err(anyhow::anyhow!(
                                    "Tempo esgotado ao resolver metadata do magnet. Tente novamente ou use o arquivo .torrent direto."
                                )),
                            }
                        }
                    }
                }
                Ok(None) | Err(_) => {
                    if let Err(error) = cached {
                        debug!(
                            download_id = %task_download_id,
                            error = %error,
                            "Falha ao buscar cache externo de metadata; tentando resolver magnet diretamente"
                        );
                    }
                    match tokio::time::timeout(
                        Duration::from_secs(TORRENT_METADATA_RESOLVE_TIMEOUT_SECS),
                        client.start_download(&magnet, Some(Vec::new())),
                    )
                    .await
                    {
                        Ok(result) => result,
                        Err(_) => Err(anyhow::anyhow!(
                            "Tempo esgotado ao resolver metadata do magnet. Tente novamente ou use o arquivo .torrent direto."
                        )),
                    }
                }
            };

            client
                .pending_downloads
                .write()
                .await
                .remove(&task_download_id);

            if let Err(error) = result {
                client
                    .pending_download_errors
                    .write()
                    .await
                    .insert(task_download_id.clone(), error.to_string());
                error!(
                    download_id = %task_download_id,
                    error = %error,
                    "Falha ao preparar torrent em background"
                );
            }
        });

        download_id
    }

    pub async fn is_download_pending(&self, download_id: &str) -> bool {
        let key = download_id.to_ascii_lowercase();
        self.pending_downloads.read().await.contains(&key)
    }

    pub async fn pending_download_error(&self, download_id: &str) -> Option<String> {
        let key = download_id.to_ascii_lowercase();
        self.pending_download_errors
            .read()
            .await
            .get(&key)
            .cloned()
    }

    async fn fetch_torrent_metadata_by_hash(info_hash: &str) -> Result<Option<Vec<u8>>> {
        if info_hash.len() != 40 || !info_hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Ok(None);
        }

        let client = match TORRENT_METADATA_HTTP_CLIENT.get_or_init(|| {
            reqwest::Client::builder()
                .timeout(Duration::from_secs(TORRENT_METADATA_HTTP_TIMEOUT_SECS))
                .redirect(reqwest::redirect::Policy::limited(5))
                .pool_idle_timeout(Duration::from_secs(90))
                .tcp_keepalive(Duration::from_secs(60))
                .user_agent("Waluna/2.0 torrent-metadata")
                .build()
                .map_err(|error| error.to_string())
        }) {
            Ok(client) => client,
            Err(error) => anyhow::bail!("failed to build torrent metadata HTTP client: {error}"),
        };

        match Self::fetch_torrent_from_nyaa(client, info_hash).await {
            Ok(Some(bytes)) => return Ok(Some(bytes)),
            Ok(None) => {}
            Err(error) => debug!(error = %error, "Cache de metadata do Nyaa indisponivel"),
        }

        let upper = info_hash.to_ascii_uppercase();
        let urls = [
            format!("https://itorrents.org/torrent/{upper}.torrent"),
            format!("https://torrage.info/torrent.php?h={upper}"),
            format!("https://btcache.me/torrent/{upper}"),
        ];

        for url in urls {
            match Self::fetch_torrent_url(client, &url).await {
                Ok(Some(bytes)) => return Ok(Some(bytes)),
                Ok(None) => {}
                Err(error) => debug!(url = %url, error = %error, "Cache de metadata indisponivel"),
            }
        }

        Ok(None)
    }

    async fn fetch_torrent_from_nyaa(
        client: &reqwest::Client,
        info_hash: &str,
    ) -> Result<Option<Vec<u8>>> {
        let url = format!("https://nyaa.si/?f=0&c=0_0&q={info_hash}");
        let response = match client.get(&url).send().await {
            Ok(response) => response,
            Err(error) => {
                debug!(error = %error, "Falha ao consultar Nyaa por info-hash");
                return Ok(None);
            }
        };

        if !response.status().is_success() {
            debug!(status = %response.status(), "Nyaa nao retornou resultado de metadata");
            return Ok(None);
        }

        let Some(html_bytes) = Self::read_response_limited(response, NYAA_SEARCH_MAX_BYTES).await?
        else {
            debug!("Resposta de busca do Nyaa excedeu o limite seguro");
            return Ok(None);
        };
        let html = String::from_utf8_lossy(&html_bytes);
        let re = NYAA_DOWNLOAD_HREF_RE.get_or_init(|| {
            regex::Regex::new(r#"href=["'](?P<href>/download/\d+\.torrent)["']"#)
                .expect("valid nyaa download regex")
        });
        let Some(href) = re
            .captures(&html)
            .and_then(|captures| captures.name("href"))
            .map(|m| m.as_str())
        else {
            return Ok(None);
        };

        Self::fetch_torrent_url(client, &format!("https://nyaa.si{href}")).await
    }

    async fn fetch_torrent_url(client: &reqwest::Client, url: &str) -> Result<Option<Vec<u8>>> {
        let response = client.get(url).send().await?;
        if !response.status().is_success() {
            return Ok(None);
        }

        let Some(bytes) = Self::read_response_limited(response, TORRENT_METADATA_MAX_BYTES).await?
        else {
            debug!(url = %url, "Resposta de metadata excedeu o limite seguro");
            return Ok(None);
        };
        if bytes.len() < 32 || bytes.len() > TORRENT_METADATA_MAX_BYTES {
            return Ok(None);
        }

        if bytes.first() != Some(&b'd') {
            debug!(url = %url, bytes = bytes.len(), "Resposta de metadata nao parece bencode");
            return Ok(None);
        }

        Ok(Some(bytes))
    }

    async fn read_response_limited(
        response: reqwest::Response,
        max_bytes: usize,
    ) -> Result<Option<Vec<u8>>> {
        if response
            .content_length()
            .is_some_and(|length| length > max_bytes as u64)
        {
            return Ok(None);
        }

        let initial_capacity = response
            .content_length()
            .unwrap_or_default()
            .min(max_bytes as u64)
            .min(64 * 1024) as usize;
        let mut bytes = Vec::with_capacity(initial_capacity);
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk?;
            if bytes.len().saturating_add(chunk.len()) > max_bytes {
                return Ok(None);
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(Some(bytes))
    }

    fn suggested_name_from_magnet(magnet_url: &str) -> Option<String> {
        let trimmed = magnet_url.trim();
        if !trimmed.to_ascii_lowercase().starts_with("magnet:?") {
            return None;
        }
        let query = &trimmed["magnet:?".len()..];
        url::form_urlencoded::parse(query.as_bytes()).find_map(|(key, value)| {
            if key.eq_ignore_ascii_case("dn") {
                let name = value.trim();
                if name.is_empty() {
                    None
                } else {
                    Some(name.to_string())
                }
            } else {
                None
            }
        })
    }

    /// Gera ID do download a partir do info hash ou timestamp
    fn generate_download_id(&self, magnet_url: &str) -> String {
        self.extract_info_hash(magnet_url).unwrap_or_else(|| {
            format!(
                "dl_{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_secs()
            )
        })
    }

    fn extract_trackers_from_magnet(magnet_url: &str) -> Vec<String> {
        let trimmed = magnet_url.trim();
        if !trimmed.to_ascii_lowercase().starts_with("magnet:?") {
            return Vec::new();
        }
        let query = &trimmed["magnet:?".len()..];
        let mut trackers = Vec::new();
        for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
            if key.eq_ignore_ascii_case("tr") {
                let tracker = value.trim();
                if !tracker.is_empty() && !trackers.iter().any(|existing| existing == tracker) {
                    trackers.push(tracker.to_string());
                }
            }
        }
        trackers
    }

    fn magnet_has_private_tracker(magnet_url: &str) -> bool {
        Self::extract_trackers_from_magnet(magnet_url)
            .iter()
            .any(|tracker| {
                let lower = tracker.to_ascii_lowercase();
                lower.contains("nekobt")
                    || lower.contains("passkey=")
                    || lower.contains("token=")
                    || lower.contains("/private/")
            })
    }

    /// Adiciona torrent na sessão principal (que já possui DHT, PEX, UPnP e TCP listener).
    async fn add_torrent_primary(
        &self,
        magnet_url: &str,
        download_id: &str,
        only_files: Option<Vec<usize>>,
    ) -> Result<(usize, ManagedTorrentHandle)> {
        info!("[{}] Adicionando torrent...", download_id);

        match self
            .try_add_torrent(&self.session, magnet_url, only_files)
            .await
        {
            Ok((torrent_id, handle)) => {
                info!("[{}] Torrent adicionado com sucesso", download_id);
                Ok((torrent_id, handle))
            }
            Err(e) => {
                let reason = e.to_string();
                if Self::is_session_persistence_error(&reason) {
                    error!(
                        "[{}] Não foi possível salvar/carregar a sessão torrent em {}. Motivo: {}.",
                        download_id,
                        self.cache.paths().session.display(),
                        reason
                    );
                    return Err(anyhow::anyhow!(
                        "Não foi possível salvar/carregar a sessão torrent em {}. Motivo: {}.",
                        self.cache.paths().session.display(),
                        reason
                    ));
                }

                error!("[{}] Falha ao adicionar torrent: '{}'", download_id, reason);
                Err(anyhow::anyhow!("Falha ao adicionar torrent: {}", reason))
            }
        }
    }

    fn is_session_persistence_error(message: &str) -> bool {
        let lower = message.to_ascii_lowercase();
        lower.contains("session.json")
            || lower.contains(".session")
            || lower.contains("persistence")
            || lower.contains("permission denied")
            || lower.contains("access is denied")
            || lower.contains("acesso negado")
            || lower.contains("error opening")
            || lower.contains("error renaming persistence file")
    }

    /// Tenta adicionar torrent a uma sessão específica, retornando o handle para seeding
    async fn try_add_torrent(
        &self,
        session: &Arc<Session>,
        magnet_url: &str,
        only_files: Option<Vec<usize>>,
    ) -> Result<(usize, ManagedTorrentHandle)> {
        self.ensure_torrent_cache_layout()?;
        let add_torrent = AddTorrent::from_url(magnet_url);
        let include_public_trackers = !Self::magnet_has_private_tracker(magnet_url);
        let opts = Self::add_torrent_opts(only_files, &[], include_public_trackers);

        match session.add_torrent(add_torrent, Some(opts)).await? {
            AddTorrentResponse::Added(id, handle) => Ok((id, handle)),
            AddTorrentResponse::AlreadyManaged(id, handle) => Ok((id, handle)),
            AddTorrentResponse::ListOnly(_) => Err(anyhow::anyhow!(
                "Torrent adicionado em modo somente leitura"
            )),
        }
    }

    /// Aguarda metadados e retorna o nome do torrent (usa handle diretamente)
    async fn wait_for_torrent_name(
        &self,
        download_id: &str,
        handle: &ManagedTorrentHandle,
    ) -> String {
        for _ in 0..METADATA_WAIT_ATTEMPTS {
            if let Some(metadata) = handle.metadata.load_full() {
                if let Some(name) = &metadata.name {
                    info!(download_id = %download_id, "Nome do torrent: {}", name);
                    return name.clone();
                }
            }
            tokio::time::sleep(Duration::from_millis(METADATA_WAIT_DELAY_MS)).await;
        }

        download_id.to_string()
    }

    fn peer_list_from_handle(handle: &ManagedTorrentHandle) -> Option<Vec<PeerInfo>> {
        let live = handle.live()?;
        let filter = serde_json::from_value(serde_json::json!({ "state": "All" })).ok()?;
        let snap = live.per_peer_stats_snapshot(filter);
        let mut peers = Vec::new();

        for (ip, stats) in snap.peers {
            let state = stats.state.to_string();
            let peer_ip = ip
                .parse::<std::net::SocketAddr>()
                .map(|address| address.ip().to_string())
                .unwrap_or_else(|_| ip.clone());
            peers.push(PeerInfo {
                ip,
                peer_ip,
                is_live: state.to_ascii_lowercase().contains("live"),
                state,
                downloaded_bytes: stats.counters.fetched_bytes,
                uploaded_bytes: 0,
                connection_time_ms: stats.counters.total_time_connecting_ms,
                errors: stats.counters.errors,
            });
        }

        peers.sort_unstable_by(|left, right| {
            right
                .is_live
                .cmp(&left.is_live)
                .then_with(|| left.peer_ip.cmp(&right.peer_ip))
        });

        Some(peers)
    }

    fn find_session_torrent_by_name(
        session: &Session,
        target_name: &str,
    ) -> Option<ManagedTorrentHandle> {
        session.with_torrents(|torrents| {
            for (_id, handle) in torrents {
                let name = handle
                    .metadata
                    .load_full()
                    .and_then(|m| m.name.clone())
                    .unwrap_or_default();

                if name == target_name {
                    return Some(handle.clone());
                }
            }

            None
        })
    }

    fn info_hash_hex(handle: &ManagedTorrentHandle) -> String {
        handle
            .info_hash()
            .0
            .iter()
            .map(|b| format!("{:02x}", b))
            .collect()
    }

    fn compat_torrent_files(handle: &ManagedTorrentHandle) -> Vec<CompatTorrentFile> {
        handle
            .metadata
            .load_full()
            .map(|m| {
                m.file_infos
                    .iter()
                    .enumerate()
                    .map(|(index, file_info)| CompatTorrentFile {
                        index,
                        path: file_info.relative_filename.to_string_lossy().to_string(),
                        size: file_info.len,
                    })
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    }

    fn compat_torrent_name(handle: &ManagedTorrentHandle) -> String {
        handle
            .metadata
            .load_full()
            .and_then(|m| m.name.clone())
            .unwrap_or_else(|| Self::info_hash_hex(handle))
    }

    async fn resolve_torrent_with_session(
        &self,
        identifier: &str,
    ) -> Result<(Arc<Session>, ManagedTorrentHandle)> {
        let active_download = {
            let downloads = self.active_downloads.read().await;
            downloads
                .get(identifier)
                .map(|download| download.handle.clone())
        };
        if let Some(handle) = active_download {
            return Ok((self.session.clone(), handle));
        }

        if let Ok(tid) = TorrentIdOrHash::parse(identifier) {
            if let Some(handle) = self.session.get(tid) {
                return Ok((self.session.clone(), handle));
            }
        }

        if let Some(handle) = Self::find_session_torrent_by_name(&self.session, identifier) {
            return Ok((self.session.clone(), handle));
        }

        anyhow::bail!("Torrent not found: {}", identifier)
    }

    fn add_torrent_opts(
        only_files: Option<Vec<usize>>,
        extra_trackers: &[String],
        include_public_trackers: bool,
    ) -> AddTorrentOptions {
        let mut trackers: Vec<String> = extra_trackers.to_vec();
        if include_public_trackers {
            for tracker in PUBLIC_TRACKERS {
                if !trackers.iter().any(|existing| existing == tracker) {
                    trackers.push((*tracker).to_string());
                }
            }
        }
        AddTorrentOptions {
            overwrite: true,
            force_tracker_interval: Some(Duration::from_secs(180)),
            trackers: (!trackers.is_empty()).then_some(trackers),
            only_files,
            ..Default::default()
        }
    }

    fn ensure_torrent_cache_layout(&self) -> Result<()> {
        self.cache.ensure_layout().with_context(|| {
            format!(
                "Falha ao preparar diretórios de cache torrent antes de usar librqbit; session_dir={}",
                self.cache.paths().session.display()
            )
        })
    }

    /// Retorna os detalhes dos peers conectados para um determinado torrent
    pub async fn get_peers(&self, download_id: &str) -> Result<Vec<PeerInfo>> {
        let downloads = self.active_downloads.read().await;
        if let Some(active_dl) = downloads.get(download_id) {
            if let Some(peers) = Self::peer_list_from_handle(&active_dl.handle) {
                return Ok(peers);
            }
        }
        drop(downloads);

        // Se não encontrar pelo ID, pode ser info hash
        if let Ok(tid) = TorrentIdOrHash::parse(download_id) {
            if let Some(mgr) = self.session.get(tid) {
                if let Some(peers) = Self::peer_list_from_handle(&mgr) {
                    return Ok(peers);
                }
            }
        }

        if let Some(mgr) = Self::find_session_torrent_by_name(&self.session, download_id) {
            if let Some(peers) = Self::peer_list_from_handle(&mgr) {
                return Ok(peers);
            }
        }

        anyhow::bail!("Torrent not found or not live")
    }

    pub async fn add_from_bytes_or_url(
        &self,
        data: Vec<u8>,
        is_url: Option<bool>,
    ) -> Result<String> {
        let payload = data;
        self.ensure_torrent_cache_layout()?;
        let add = match is_url {
            Some(true) => {
                let url = String::from_utf8(payload).context("invalid utf-8 for URL payload")?;
                AddTorrent::Url(url.trim().to_string().into())
            }
            Some(false) => AddTorrent::TorrentFileBytes(payload.into()),
            None => {
                let as_utf8 = std::str::from_utf8(&payload)
                    .ok()
                    .map(str::trim)
                    .unwrap_or_default();
                if as_utf8.starts_with("magnet:")
                    || as_utf8.starts_with("http://")
                    || as_utf8.starts_with("https://")
                {
                    AddTorrent::Url(as_utf8.to_string().into())
                } else {
                    AddTorrent::TorrentFileBytes(payload.into())
                }
            }
        };

        let include_public = match &add {
            AddTorrent::Url(url) => !Self::magnet_has_private_tracker(url.as_ref()),
            AddTorrent::TorrentFileBytes(_) => false,
        };
        let added = self
            .session
            .add_torrent(add, Some(Self::add_torrent_opts(None, &[], include_public)))
            .await?;

        let (torrent_id, handle) = match added {
            AddTorrentResponse::Added(id, handle) => (id, handle),
            AddTorrentResponse::AlreadyManaged(id, handle) => (id, handle),
            AddTorrentResponse::ListOnly(_) => {
                anyhow::bail!("unexpected list_only response while adding torrent")
            }
        };

        let download_id = Self::info_hash_hex(&handle);
        let torrent_name = self.wait_for_torrent_name(&download_id, &handle).await;
        self.register_download(
            download_id.clone(),
            "compat-api",
            torrent_id,
            &torrent_name,
            handle,
        )
        .await;

        self.start_progress_monitoring(download_id.clone()).await;
        Ok(download_id)
    }

    pub async fn list_torrents_compat(&self) -> Vec<CompatTorrentDetails> {
        self.session.with_torrents(|iter| {
            iter.map(|(_id, handle)| CompatTorrentDetails {
                id: Self::info_hash_hex(handle),
                name: Self::compat_torrent_name(handle),
                info_hash: Self::info_hash_hex(handle),
                stats: handle.stats(),
                files: Self::compat_torrent_files(handle),
            })
            .collect::<Vec<_>>()
        })
    }

    pub async fn torrent_details_compat(&self, identifier: &str) -> Result<CompatTorrentDetails> {
        let (_session, handle) = self.resolve_torrent_with_session(identifier).await?;
        let info_hash = Self::info_hash_hex(&handle);
        Ok(CompatTorrentDetails {
            id: info_hash.clone(),
            name: Self::compat_torrent_name(&handle),
            info_hash,
            stats: handle.stats(),
            files: Self::compat_torrent_files(&handle),
        })
    }

    pub async fn torrent_haves(&self, identifier: &str) -> Result<String> {
        let idx = TorrentIdOrHash::parse(identifier)
            .or_else(|_| {
                identifier
                    .parse::<usize>()
                    .map(TorrentIdOrHash::from)
                    .map_err(anyhow::Error::from)
            })
            .context("invalid torrent identifier")?;

        let api = Api::new(self.session.clone(), None);
        if let Ok(haves) = api.api_dump_haves(idx) {
            return Ok(haves);
        }

        anyhow::bail!("failed to collect haves for torrent")
    }

    pub async fn pause_torrent(&self, identifier: &str) -> Result<()> {
        let (session, handle) = self.resolve_torrent_with_session(identifier).await?;
        session.pause(&handle).await?;
        Ok(())
    }

    pub async fn start_torrent(&self, identifier: &str) -> Result<()> {
        let (session, handle) = self.resolve_torrent_with_session(identifier).await?;
        session.unpause(&handle).await?;
        Ok(())
    }

    pub async fn forget_torrent(&self, identifier: &str) -> Result<()> {
        self.stop_download(identifier, false).await
    }

    pub async fn delete_torrent(&self, identifier: &str) -> Result<()> {
        self.stop_download(identifier, true).await
    }

    pub async fn update_only_files(
        &self,
        identifier: &str,
        only_files: &HashSet<usize>,
    ) -> Result<()> {
        let mut resolved = None;
        for attempt in 1..=PENDING_DOWNLOAD_WAIT_ATTEMPTS {
            match self.resolve_torrent_with_session(identifier).await {
                Ok(value) => {
                    resolved = Some(value);
                    break;
                }
                Err(_error)
                    if attempt < PENDING_DOWNLOAD_WAIT_ATTEMPTS
                        && self.is_download_pending(identifier).await =>
                {
                    tokio::time::sleep(Duration::from_millis(UPDATE_ONLY_FILES_DELAY_MS)).await;
                }
                Err(error) => return Err(error),
            }
        }
        let Some((session, handle)) = resolved else {
            anyhow::bail!("Torrent initialization timed out");
        };

        for attempt in 1..=UPDATE_ONLY_FILES_ATTEMPTS {
            if handle.metadata.load_full().is_none() {
                if attempt < UPDATE_ONLY_FILES_ATTEMPTS {
                    tokio::time::sleep(Duration::from_millis(UPDATE_ONLY_FILES_DELAY_MS)).await;
                    continue;
                }
                anyhow::bail!("Torrent metadata is not available yet");
            }
            match session.update_only_files(&handle, only_files).await {
                Ok(()) => {
                    if let Err(err) = session.unpause(&handle).await {
                        debug!(
                            identifier = %identifier,
                            error = %err,
                            "Falha ao despausar torrent apos update_only_files"
                        );
                    }
                    // When selecting a single video file, immediately prebuffer its
                    // head (EBML/Tracks/ftyp) + tail (MKV Cues/MP4 moov) pieces.
                    if only_files.len() == 1 {
                        if let Some(&selected_file_id) = only_files.iter().next() {
                            let download_id = Self::info_hash_hex(&handle);
                            self.stream_priorities
                                .cancel_prebuffers_for(&download_id, Some(selected_file_id));
                            if let Some(metadata) = handle.metadata.load_full() {
                                if let Some(file_info) = metadata.file_infos.get(selected_file_id) {
                                    let piece_length =
                                        metadata.lengths.default_piece_length() as u64;
                                    let bounds = FilePieceBounds::from_file_info(
                                        file_info.offset_in_torrent,
                                        file_info.len,
                                        piece_length,
                                        file_info.piece_range.clone(),
                                    );
                                    self.stream_priorities.ensure_head_tail_prebuffer(
                                        handle.clone(),
                                        &download_id,
                                        selected_file_id,
                                        bounds,
                                    );
                                }
                            }
                        }
                    }
                    return Ok(());
                }
                Err(err) => {
                    let message = err.to_string();
                    let is_initializing = message.to_ascii_lowercase().contains("initializing");
                    if is_initializing && attempt < UPDATE_ONLY_FILES_ATTEMPTS {
                        debug!(
                            identifier = %identifier,
                            attempt,
                            max_attempts = UPDATE_ONLY_FILES_ATTEMPTS,
                            "Torrent ainda inicializando; tentando update_only_files novamente"
                        );
                        tokio::time::sleep(Duration::from_millis(UPDATE_ONLY_FILES_DELAY_MS)).await;
                        continue;
                    }
                    return Err(err);
                }
            }
        }

        anyhow::bail!("Failed to update only_files: retry attempts exhausted")
    }

    async fn start_download_from_torrent_bytes(
        &self,
        source: &str,
        torrent_bytes: Vec<u8>,
        only_files: Option<Vec<usize>>,
        expected_info_hash: Option<&str>,
    ) -> Result<String> {
        self.ensure_torrent_cache_layout()?;
        let extra_trackers = Self::extract_trackers_from_magnet(source);
        let include_public = !Self::magnet_has_private_tracker(source);
        let added = self
            .session
            .add_torrent(
                AddTorrent::TorrentFileBytes(torrent_bytes.into()),
                Some(Self::add_torrent_opts(
                    only_files,
                    &extra_trackers,
                    include_public,
                )),
            )
            .await?;

        let (torrent_id, handle, was_newly_added) = match added {
            AddTorrentResponse::Added(id, handle) => (id, handle, true),
            AddTorrentResponse::AlreadyManaged(id, handle) => (id, handle, false),
            AddTorrentResponse::ListOnly(_) => {
                anyhow::bail!("unexpected list_only response while adding cached torrent")
            }
        };

        let download_id = Self::info_hash_hex(&handle);
        if let Some(expected) = expected_info_hash {
            if !download_id.eq_ignore_ascii_case(expected) {
                if was_newly_added {
                    let _ = self.session.delete(torrent_id.into(), false).await;
                }
                anyhow::bail!(
                    "cached .torrent infohash mismatch (expected {}, got {})",
                    expected,
                    download_id
                );
            }
        }
        let torrent_name = Self::compat_torrent_name(&handle);
        self.register_download(
            download_id.clone(),
            source,
            torrent_id,
            &torrent_name,
            handle.clone(),
        )
        .await;

        if let Some(ref lpd) = self.lpd {
            lpd.add_info_hash(&download_id).await;
            debug!(download_id = %download_id, "Info hash registrado no LPD");
        }

        self.start_progress_monitoring(download_id.clone()).await;

        let dl_id = download_id.clone();
        tokio::spawn(async move {
            match handle.wait_until_completed().await {
                Ok(()) => {
                    info!(download_id = %dl_id, "Download verificado e completo — seeding ativo via librqbit");
                }
                Err(e) => {
                    error!(download_id = %dl_id, error = %e, "Erro ao aguardar conclusão do torrent");
                }
            }
        });

        Ok(download_id)
    }

    pub fn global_stats(&self) -> Value {
        serde_json::to_value(self.session.stats_snapshot())
            .unwrap_or_else(|_| serde_json::json!({}))
    }

    pub fn dht_stats(&self) -> Option<Value> {
        self.session
            .get_dht()
            .map(|dht| serde_json::to_value(dht.stats()).unwrap_or_else(|_| serde_json::json!({})))
    }

    pub fn dht_table(&self) -> Option<Value> {
        self.session.get_dht().and_then(|dht| {
            let table = dht.with_routing_table(|r| r.clone());
            serde_json::to_value(table).ok()
        })
    }

    pub async fn resolve_magnet(&self, url: &str) -> Result<ResolvedMagnet> {
        self.ensure_torrent_cache_layout()?;
        let added = self
            .session
            .add_torrent(
                AddTorrent::from_url(url),
                Some(AddTorrentOptions {
                    list_only: true,
                    ..Default::default()
                }),
            )
            .await?;

        let (info_name, torrent_bytes) = match added {
            AddTorrentResponse::AlreadyManaged(_, handle) => handle.with_metadata(|r| {
                (
                    r.info
                        .name
                        .as_ref()
                        .and_then(|n| std::str::from_utf8(n).ok())
                        .map(|s| s.to_string()),
                    r.torrent_bytes.to_vec(),
                )
            })?,
            AddTorrentResponse::ListOnly(ListOnlyResponse {
                info,
                torrent_bytes,
                ..
            }) => (
                info.name
                    .as_ref()
                    .and_then(|n| std::str::from_utf8(n).ok())
                    .map(|s| s.to_string()),
                torrent_bytes.to_vec(),
            ),
            AddTorrentResponse::Added(_, _) => {
                anyhow::bail!("bug: resolve_magnet unexpectedly added torrent to session")
            }
        };

        Ok(ResolvedMagnet {
            torrent_bytes,
            suggested_name: info_name,
        })
    }

    /// Registra download no mapa de downloads ativos
    async fn register_download(
        &self,
        download_id: String,
        magnet_url: &str,
        torrent_id: usize,
        torrent_name: &str,
        handle: ManagedTorrentHandle,
    ) {
        let initial_info = DownloadInfo {
            download_id: download_id.clone(),
            magnet_url: magnet_url.to_string(),
            progress: 0.0,
            status: "downloading".to_string(),
            downloaded: 0,
            total: 0,
            name: torrent_name.to_string(),
            download_speed: 0,
            upload_speed: 0,
            uploaded_total: 0,
            peers: 0,
            peers_seen: 0,
            peers_queued: 0,
            peers_dead: 0,
            estimated_seeders: 0,
            estimated_leechers: 0,
            age_secs: 0,
            eta: None,
        };

        let mut downloads = self.active_downloads.write().await;
        downloads.insert(
            download_id.clone(),
            ActiveDownload {
                torrent_id,
                handle,
                torrent_name: torrent_name.to_string(),
                source: magnet_url.to_string(),
                info: initial_info,
                added_at: Instant::now(),
                last_update: Instant::now(),
                last_downloaded: 0,
                last_uploaded: 0,
                last_persisted: Instant::now(),
            },
        );

        let persist_snapshot = downloads.get(&download_id).cloned();
        drop(downloads);
        if let Some(active) = persist_snapshot {
            Self::persist_torrent_cache_state_async(self.cache.clone(), active).await;
        }
    }

    /// Monitora progresso do download em background
    #[tracing::instrument(skip(self))]
    async fn start_progress_monitoring(&self, download_id: String) {
        {
            let mut monitors = self.progress_monitors.write().await;
            if !monitors.insert(download_id.clone()) {
                debug!(
                    download_id = %download_id,
                    "Monitoramento de progresso já está ativo; ignorando duplicata"
                );
                return;
            }
        }

        let downloads = self.active_downloads.clone();
        let progress_monitors = self.progress_monitors.clone();

        info!(download_id = %download_id, "Iniciando monitoramento de progresso");

        tokio::spawn(async move {
            let mut mapping_created = false;
            let start = Instant::now();
            let mut last_stall_warning = Instant::now();

            loop {
                let interval = {
                    let downloads_map = downloads.read().await;
                    downloads_map
                        .get(&download_id)
                        .map(|download| progress_check_interval(&download.info.status))
                };
                let Some(interval) = interval else {
                    break;
                };
                tokio::time::sleep(interval).await;

                let should_continue = Self::update_download_progress(
                    &downloads,
                    &download_id,
                    &mut mapping_created,
                    start,
                    &mut last_stall_warning,
                )
                .await;

                if !should_continue {
                    break;
                }
            }

            progress_monitors.write().await.remove(&download_id);
            debug!(download_id = %download_id, "Monitoramento de progresso encerrado");
        });
    }

    /// Atualiza progresso de um download específico
    async fn update_download_progress(
        downloads: &DownloadsMap,
        download_id: &str,
        mapping_created: &mut bool,
        start: Instant,
        last_stall_warning: &mut Instant,
    ) -> bool {
        let mut downloads_map = downloads.write().await;
        let mut persist_snapshot = None;
        let mut mapping_torrent_name = None;

        let Some(active_dl) = downloads_map.get_mut(download_id) else {
            warn!(download_id = %download_id, "Download não encontrado");
            return false;
        };

        let should_continue = match Self::update_torrent_info(active_dl) {
            Ok(should_persist) => {
                if should_persist {
                    persist_snapshot = Some(active_dl.clone());
                }
                if !*mapping_created && start.elapsed().as_secs() > MAPPING_DELAY_SECS {
                    mapping_torrent_name = Some(active_dl.torrent_name.clone());
                }

                if start.elapsed().as_secs().is_multiple_of(LOG_INTERVAL_SECS)
                    && active_dl.info.progress > 0.0
                {
                    info!(
                        download_id = %download_id,
                        progress = format!("{:.1}%", active_dl.info.progress),
                        speed = format!("{:.2} MB/s", active_dl.info.download_speed as f64 / 1_000_000.0),
                        "Progresso"
                    );
                }

                // Download completo -> transição para seeding (continua monitorando)
                if active_dl.info.progress >= 100.0 {
                    if active_dl.info.status != "seeding" {
                        active_dl.info.status = "seeding".to_string();
                        info!(
                            download_id = %download_id,
                            elapsed = format!("{:.2}s", start.elapsed().as_secs_f64()),
                            upload_speed = active_dl.info.upload_speed,
                            "Download completo! Torrent agora está SEEDING"
                        );
                    }
                    // Log periódico de seeding health com peers para diagnóstico
                    if start.elapsed().as_secs().is_multiple_of(30) {
                        let stats = active_dl.handle.stats();
                        let (peers_live, peers_seen, peers_queued) = stats
                            .live
                            .as_ref()
                            .map(|l| {
                                let ps = &l.snapshot.peer_stats;
                                (ps.live as u32, ps.seen as u32, ps.queued as u32)
                            })
                            .unwrap_or((0, 0, 0));
                        info!(
                            download_id = %download_id,
                            status = %active_dl.info.status,
                            upload_speed = format!("{:.2} KB/s", active_dl.info.upload_speed as f64 / 1024.0),
                            uploaded_total = format!("{:.2} MB", active_dl.last_uploaded as f64 / 1_048_576.0),
                            peers_live = peers_live,
                            peers_seen = peers_seen,
                            peers_queued = peers_queued,
                            "Seeding health"
                        );
                    }
                    // Não retorna false — continua o loop para rastrear upload/peers
                }

                // Aviso de stall (apenas uma vez a cada STALL_WARNING_INTERVAL_SECS)
                if active_dl.info.progress == 0.0
                    && start.elapsed().as_secs() > STALL_WARNING_SECS
                    && last_stall_warning.elapsed().as_secs() >= STALL_WARNING_INTERVAL_SECS
                {
                    warn!(
                        download_id = %download_id,
                        elapsed = format!("{:.0}s", start.elapsed().as_secs_f64()),
                        "Aguardando metadata/peers"
                    );
                    *last_stall_warning = Instant::now();
                }

                true
            }
            Err(e) => {
                error!(download_id = %download_id, error = %e, "Erro ao atualizar");
                active_dl.info.status = "error".to_string();
                false
            }
        };
        let progress_snapshot = active_dl.info.clone();
        drop(downloads_map);

        crate::api::handlers::ws::socket_hub().emit_download_progress(
            download_id,
            serde_json::to_value(progress_snapshot).unwrap_or(Value::Null),
        );

        if let Some(active) = persist_snapshot {
            Self::persist_torrent_cache_state_async(CacheManager::global().clone(), active).await;
        }
        if let Some(torrent_name) = mapping_torrent_name {
            let download_id_owned = download_id.to_string();
            let mapping_result = tokio::task::spawn_blocking(move || {
                Self::create_download_mapping(&download_id_owned, &torrent_name)
            })
            .await;
            if matches!(mapping_result, Ok(Ok(()))) {
                *mapping_created = true;
                info!(download_id = %download_id, "Mapeamento criado");
            }
        }

        should_continue
    }

    /// Atualiza informações do torrent a partir das estatísticas (usa handle armazenado)
    fn update_torrent_info(active_dl: &mut ActiveDownload) -> Result<bool> {
        let stats: TorrentStats = active_dl.handle.stats();

        let progress = if stats.total_bytes > 0 {
            (stats.progress_bytes as f64 / stats.total_bytes as f64) * 100.0
        } else {
            0.0
        };

        // Usa velocidades do librqbit (EWMA preciso) quando disponíveis,
        // com fallback para cálculo manual se live stats não existirem
        let (download_speed, upload_speed, eta, peers_live, peers_seen, peers_queued, peers_dead) =
            Self::calculate_speeds(&stats, active_dl);
        let is_actively_seeding =
            stats.finished && stats.total_bytes > 0 && matches!(stats.state, TorrentStatsState::Live);
        // When seeding, connected peers downloading from us are leechers; while downloading, connected peers are seeders/peers.
        let estimated_seeders = if is_actively_seeding { 0 } else { peers_live };
        let estimated_leechers = if is_actively_seeding { peers_live } else { 0 };

        if let Some(name) = active_dl
            .handle
            .metadata
            .load_full()
            .and_then(|metadata| metadata.name.clone())
            .filter(|name| !name.trim().is_empty())
        {
            if active_dl.torrent_name != name {
                active_dl.torrent_name = name.clone();
                active_dl.info.name = name;
            }
        }

        active_dl.info.progress = progress.min(100.0);
        active_dl.info.downloaded = stats.progress_bytes;
        active_dl.info.total = stats.total_bytes;
        if is_actively_seeding {
            active_dl.info.status = "seeding".to_string();
        } else if stats.total_bytes == 0 && matches!(stats.state, TorrentStatsState::Live) {
            active_dl.info.status = "selecting_files".to_string();
        } else {
            active_dl.info.status = Self::format_state(stats.state, stats.finished && stats.total_bytes > 0);
        }
        active_dl.info.download_speed = download_speed;
        active_dl.info.upload_speed = upload_speed;
        active_dl.info.uploaded_total = stats.uploaded_bytes;
        active_dl.info.peers = peers_live;
        active_dl.info.peers_seen = peers_seen;
        active_dl.info.peers_queued = peers_queued;
        active_dl.info.peers_dead = peers_dead;
        active_dl.info.estimated_seeders = estimated_seeders;
        active_dl.info.estimated_leechers = estimated_leechers;
        active_dl.info.age_secs = active_dl.added_at.elapsed().as_secs();
        active_dl.info.eta = eta;

        // Log detalhado de peers para diagnóstico de seeding (antes de resetar last_update)
        if is_actively_seeding
            && peers_live == 0
            && active_dl.info.age_secs.is_multiple_of(30)
        {
            debug!(
                torrent = %active_dl.torrent_name,
                state = ?stats.state,
                uploaded_total = stats.uploaded_bytes,
                "Seeding sem peers conectados — aguardando leechers"
            );
        }

        // Só atualiza last_* para o fallback manual (quando live stats não existirem)
        active_dl.last_update = Instant::now();
        active_dl.last_downloaded = stats.progress_bytes;
        active_dl.last_uploaded = stats.uploaded_bytes;
        let should_persist = active_dl.last_persisted.elapsed()
            >= Duration::from_secs(TORRENT_STATE_PERSIST_INTERVAL_SECS);
        if should_persist {
            active_dl.last_persisted = Instant::now();
        }

        Ok(should_persist)
    }

    async fn persist_torrent_cache_state_async(cache: CacheManager, active_dl: ActiveDownload) {
        if let Err(error) = tokio::task::spawn_blocking(move || {
            Self::persist_torrent_cache_state(&cache, &active_dl)
        })
        .await
        {
            warn!(%error, "Falha ao aguardar persistencia de estado torrent");
        }
    }

    fn persist_torrent_cache_state(cache: &CacheManager, active_dl: &ActiveDownload) {
        let infohash = Self::info_hash_hex(&active_dl.handle);
        let now = chrono::Utc::now().to_rfc3339();
        let existing = std::fs::read_to_string(cache.torrent_state_path(&infohash))
            .ok()
            .and_then(|content| serde_json::from_str::<TorrentCacheState>(&content).ok());

        let metadata_files = active_dl
            .handle
            .metadata
            .load_full()
            .map(|metadata| {
                metadata
                    .file_infos
                    .iter()
                    .enumerate()
                    .map(|(index, file_info)| TorrentCacheFile {
                        index,
                        path: file_info.relative_filename.to_string_lossy().to_string(),
                        size: file_info.len,
                    })
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

        let real_file_path = metadata_files
            .iter()
            .find(|file| Self::is_video_path(Path::new(&file.path)))
            .map(|file| {
                cache
                    .paths()
                    .download_files
                    .join(&file.path)
                    .to_string_lossy()
                    .to_string()
            });

        let state = TorrentCacheState {
            infohash: infohash.clone(),
            name: active_dl.torrent_name.clone(),
            source: active_dl.source.clone(),
            file_index: None,
            files: metadata_files,
            progress: active_dl.info.progress,
            bytes_downloaded: active_dl.info.downloaded,
            total_bytes: active_dl.info.total,
            created_at: existing
                .as_ref()
                .map(|state| state.created_at.clone())
                .unwrap_or_else(|| now.clone()),
            updated_at: now.clone(),
            last_accessed_at: now,
            status: active_dl.info.status.clone(),
            real_file_path,
            hls_sessions: existing.map(|state| state.hls_sessions).unwrap_or_default(),
        };

        if let Err(err) = cache.save_torrent_state(&state) {
            warn!(
                infohash = %infohash,
                error = %err,
                "Falha ao salvar metadados persistentes do torrent"
            );
        }
    }

    /// Calcula velocidades usando live stats do librqbit (EWMA) com fallback manual
    fn calculate_speeds(
        stats: &TorrentStats,
        active_dl: &ActiveDownload,
    ) -> (u64, u64, Option<u64>, u32, u32, u32, u32) {
        // Prefere velocidades do librqbit — são médias móveis ponderadas, muito mais precisas
        if let Some(ref live) = stats.live {
            // librqbit Speed.mbps is in MiB/s
            let dl_bps = (live.download_speed.mbps * 1_048_576.0) as u64;
            let ul_bps = (live.upload_speed.mbps * 1_048_576.0) as u64;
            let peer_stats = &live.snapshot.peer_stats;
            let peers = peer_stats.live as u32;

            let eta = if dl_bps > 0 && stats.total_bytes > stats.progress_bytes {
                Some((stats.total_bytes - stats.progress_bytes) / dl_bps)
            } else {
                None
            };

            return (
                dl_bps,
                ul_bps,
                eta,
                peers,
                peer_stats.seen as u32,
                peer_stats.queued as u32,
                peer_stats.dead as u32,
            );
        }

        // Fallback: cálculo manual (somente quando não há live stats)
        let elapsed = active_dl.last_update.elapsed().as_secs_f64().max(0.1);

        let downloaded_delta = stats
            .progress_bytes
            .saturating_sub(active_dl.last_downloaded);
        let uploaded_delta = stats.uploaded_bytes.saturating_sub(active_dl.last_uploaded);

        let download_speed = (downloaded_delta as f64 / elapsed) as u64;
        let upload_speed = (uploaded_delta as f64 / elapsed) as u64;

        let eta = if download_speed > 0 && stats.total_bytes > stats.progress_bytes {
            Some((stats.total_bytes - stats.progress_bytes) / download_speed)
        } else {
            None
        };

        (download_speed, upload_speed, eta, 0, 0, 0, 0)
    }

    /// Formata estado do torrent
    fn format_state(state: TorrentStatsState, finished: bool) -> String {
        let state_str = format!("{:?}", state);
        if finished {
            format!("{} (finished)", state_str)
        } else {
            state_str
        }
    }

    /// Consulta progresso de um download
    #[tracing::instrument(skip(self))]
    pub async fn get_progress(&self, download_id: &str) -> Result<DownloadInfo> {
        let normalized_id = download_id.trim().to_ascii_lowercase();
        let (info, persist_snapshot) = {
            let mut downloads = self.active_downloads.write().await;
            let lookup_key = if downloads.contains_key(download_id) {
                download_id
            } else {
                normalized_id.as_str()
            };
            let active_dl = downloads
                .get_mut(lookup_key)
                .ok_or_else(|| anyhow::anyhow!("Download não encontrado: {}", download_id))?;
            let should_persist = Self::update_torrent_info(active_dl).unwrap_or(false);
            (
                active_dl.info.clone(),
                should_persist.then(|| active_dl.clone()),
            )
        };
        if let Some(active) = persist_snapshot {
            Self::persist_torrent_cache_state_async(self.cache.clone(), active).await;
        }
        Ok(info)
    }

    /// Lista todos os downloads ativos
    #[tracing::instrument(skip(self))]
    pub async fn list_downloads(&self) -> Vec<DownloadInfo> {
        let downloads = self.active_downloads.read().await;
        downloads.values().map(|dl| dl.info.clone()).collect()
    }

    /// Para e/ou remove um download
    #[tracing::instrument(skip(self))]
    pub async fn stop_download(&self, download_id: &str, trash_files: bool) -> Result<()> {
        self.stream_priorities
            .cancel_prebuffers_for(download_id, None);
        let cleanup_candidates = if trash_files {
            self.torrent_cleanup_candidates(download_id).await
        } else {
            Vec::new()
        };

        // 1. Tenta parsear como ID numérico (que é o que o frontend list_session_torrents usa nativamente)
        if let Ok(numeric_id) = download_id.parse::<usize>() {
            let numeric_tid: TorrentIdOrHash = numeric_id.into();
            let resolved_hash = self
                .session
                .get(numeric_tid)
                .map(|handle| Self::info_hash_hex(&handle));
            if self.session.delete(numeric_tid, trash_files).await.is_ok() {
                let mut removed_hashes = Vec::new();
                if let Some(hash) = resolved_hash {
                    removed_hashes.push(hash);
                }
                let mut downloads = self.active_downloads.write().await;
                downloads.retain(|key, dl| {
                    if dl.torrent_id == numeric_id {
                        removed_hashes.push(key.clone());
                        removed_hashes.push(Self::info_hash_hex(&dl.handle));
                        return false;
                    }
                    true
                });
                drop(downloads);

                for hash in removed_hashes {
                    self.stream_priorities.cancel_prebuffers_for(&hash, None);
                    crate::api::handlers::ws::socket_hub().remove_download(&hash);
                    if let Some(ref lpd) = self.lpd {
                        lpd.remove_info_hash(&hash).await;
                    }
                }

                info!(
                    id = numeric_id,
                    trash_files, "Download encerrado via ID numérico"
                );
                self.finish_stop_cleanup(download_id, trash_files, &cleanup_candidates)
                    .await?;
                return Ok(());
            }
        }

        // 1.5. Fallback por hash/identificador direto na sessão
        if let Ok(tid) = TorrentIdOrHash::parse(download_id) {
            if self.session.delete(tid, trash_files).await.is_ok() {
                let normalized = download_id.to_lowercase();
                let mut downloads = self.active_downloads.write().await;
                downloads.retain(|key, dl| {
                    if key.eq_ignore_ascii_case(&normalized) {
                        return false;
                    }
                    let dl_hash = Self::info_hash_hex(&dl.handle);
                    dl_hash != normalized
                });
                drop(downloads);

                self.stream_priorities.cancel_prebuffers_for(&normalized, None);
                crate::api::handlers::ws::socket_hub().remove_download(&normalized);
                if let Some(ref lpd) = self.lpd {
                    lpd.remove_info_hash(&normalized).await;
                }

                info!(download_id = %download_id, trash_files, "Download encerrado via info hash/identificador");
                self.finish_stop_cleanup(download_id, trash_files, &cleanup_candidates)
                    .await?;
                return Ok(());
            }
        }

        // 2. Fallback por nome do torrent na sessão (UI envia nome em vários fluxos)
        let removed_by_name = self
            .delete_by_torrent_name(download_id, trash_files)
            .await
            .unwrap_or_default();
        if !removed_by_name.is_empty() {
            for hash in removed_by_name {
                self.stream_priorities.cancel_prebuffers_for(&hash, None);
                crate::api::handlers::ws::socket_hub().remove_download(&hash);
                if let Some(ref lpd) = self.lpd {
                    lpd.remove_info_hash(&hash).await;
                }
            }
            info!(name = %download_id, trash_files, "Download encerrado via nome do torrent");
            self.finish_stop_cleanup(download_id, trash_files, &cleanup_candidates)
                .await?;
            return Ok(());
        }

        // 3. Fallback final: procura pelo mapa de downloads ativos
        let mut downloads = self.active_downloads.write().await;

        let Some(active_dl) = downloads.remove(download_id) else {
            drop(downloads);
            let pending_removed = self.clear_pending_download(download_id).await;
            let removed_artifacts = if trash_files {
                self.cleanup_torrent_artifacts(&cleanup_candidates).await?
            } else {
                0
            };

            if pending_removed || removed_artifacts > 0 {
                info!(
                    download_id = %download_id,
                    trash_files,
                    pending_removed,
                    removed_artifacts,
                    "Download removido apenas dos estados pendentes/cache"
                );
                return Ok(());
            }

            return Err(anyhow::anyhow!(
                "Download não encontrado nem como numérico nem ID: {}",
                download_id
            ));
        };
        drop(downloads);

        self.session
            .delete(TorrentIdOrHash::Id(active_dl.torrent_id), trash_files)
            .await?;

        let resolved_hash = Self::info_hash_hex(&active_dl.handle);
        self.stream_priorities.cancel_prebuffers_for(&resolved_hash, None);
        crate::api::handlers::ws::socket_hub().remove_download(&resolved_hash);
        // Remove info hash do LPD
        if let Some(ref lpd) = self.lpd {
            lpd.remove_info_hash(download_id).await;
            lpd.remove_info_hash(&resolved_hash).await;
        }

        info!(download_id = %download_id, trash_files, "Download parado");
        self.finish_stop_cleanup(download_id, trash_files, &cleanup_candidates)
            .await?;
        Ok(())
    }

    /// Tenta remover torrents pelo nome exposto na metadata da sessão.
    async fn delete_by_torrent_name(
        &self,
        torrent_name: &str,
        trash_files: bool,
    ) -> Result<Vec<String>> {
        let mut removed_hashes = Vec::new();

        let main_ids = Self::find_torrent_ids_by_name(&self.session, torrent_name);
        for id in main_ids {
            let tid: TorrentIdOrHash = id.into();
            let resolved_hash = self
                .session
                .get(tid)
                .map(|handle| Self::info_hash_hex(&handle));
            if self.session.delete(tid, trash_files).await.is_ok() {
                if let Some(hash) = resolved_hash {
                    removed_hashes.push(hash);
                }
                let mut downloads = self.active_downloads.write().await;
                downloads.retain(|key, dl| {
                    if dl.torrent_id == id {
                        removed_hashes.push(key.clone());
                        return false;
                    }
                    true
                });
            }
        }

        Ok(removed_hashes)
    }

    async fn finish_stop_cleanup(
        &self,
        download_id: &str,
        trash_files: bool,
        cleanup_candidates: &[String],
    ) -> Result<()> {
        self.clear_pending_download(download_id).await;

        if trash_files {
            let removed = self.cleanup_torrent_artifacts(cleanup_candidates).await?;
            if removed > 0 {
                info!(
                    download_id = %download_id,
                    removed_artifacts = removed,
                    "Artefatos de cache do torrent removidos"
                );
            }
        }

        Ok(())
    }

    async fn clear_pending_download(&self, download_id: &str) -> bool {
        let normalized = download_id.to_ascii_lowercase();
        let mut removed = false;

        {
            let mut pending = self.pending_downloads.write().await;
            removed |= pending.remove(download_id);
            if normalized != download_id {
                removed |= pending.remove(&normalized);
            }
        }

        {
            let mut errors = self.pending_download_errors.write().await;
            removed |= errors.remove(download_id).is_some();
            if normalized != download_id {
                removed |= errors.remove(&normalized).is_some();
            }
        }

        removed
    }

    async fn torrent_cleanup_candidates(&self, identifier: &str) -> Vec<String> {
        let mut candidates = Vec::new();
        Self::push_cleanup_candidate(&mut candidates, identifier);

        if let Some(mapped) = Self::get_torrent_name_from_mapping(identifier) {
            Self::push_cleanup_candidate(&mut candidates, &mapped);
        }

        let numeric_id = identifier.parse::<usize>().ok();
        {
            let downloads = self.active_downloads.read().await;
            for (key, dl) in downloads.iter() {
                let hash = Self::info_hash_hex(&dl.handle);
                let matched = key.eq_ignore_ascii_case(identifier)
                    || hash.eq_ignore_ascii_case(identifier)
                    || dl.torrent_name == identifier
                    || numeric_id.is_some_and(|id| id == dl.torrent_id);

                if matched {
                    Self::push_cleanup_candidate(&mut candidates, key);
                    Self::push_cleanup_candidate(&mut candidates, &hash);
                    Self::push_cleanup_candidate(&mut candidates, &dl.torrent_name);
                }
            }
        }

        if let Some(id) = numeric_id {
            let tid: TorrentIdOrHash = id.into();
            if let Some(handle) = self.session.get(tid) {
                Self::push_handle_cleanup_candidates(&mut candidates, &handle);
            }
        }

        if let Ok(tid) = TorrentIdOrHash::parse(identifier) {
            if let Some(handle) = self.session.get(tid) {
                Self::push_handle_cleanup_candidates(&mut candidates, &handle);
            }
        }

        if let Some(handle) = Self::find_session_torrent_by_name(&self.session, identifier) {
            Self::push_handle_cleanup_candidates(&mut candidates, &handle);
        }

        candidates
    }

    fn push_handle_cleanup_candidates(candidates: &mut Vec<String>, handle: &ManagedTorrentHandle) {
        Self::push_cleanup_candidate(candidates, &Self::info_hash_hex(handle));
        Self::push_cleanup_candidate(candidates, &Self::compat_torrent_name(handle));
    }

    fn push_cleanup_candidate(candidates: &mut Vec<String>, value: &str) {
        let candidate = value.trim();
        if !Self::is_safe_cleanup_candidate(candidate) {
            return;
        }

        if candidates
            .iter()
            .any(|existing| existing.eq_ignore_ascii_case(candidate))
        {
            return;
        }

        candidates.push(candidate.to_string());
    }

    fn is_safe_cleanup_candidate(candidate: &str) -> bool {
        if candidate.is_empty()
            || candidate == "."
            || candidate == ".."
            || candidate.contains('/')
            || candidate.contains('\\')
        {
            return false;
        }

        !matches!(
            candidate.to_ascii_lowercase().as_str(),
            "downloads" | "files" | "torrents" | ".session" | "hls" | "tmp" | "logs"
        )
    }

    async fn cleanup_torrent_artifacts(&self, candidates: &[String]) -> Result<usize> {
        let mut all_candidates = Vec::new();
        let mut hls_streams = Vec::new();
        let mut concrete_paths = Vec::new();

        for candidate in candidates {
            Self::push_cleanup_candidate(&mut all_candidates, candidate);

            let state_path = self.cache.torrent_state_path(candidate);
            if let Ok(content) = std::fs::read_to_string(&state_path) {
                if let Ok(state) = serde_json::from_str::<TorrentCacheState>(&content) {
                    Self::push_cleanup_candidate(&mut all_candidates, &state.infohash);
                    Self::push_cleanup_candidate(&mut all_candidates, &state.name);

                    for stream_id in state.hls_sessions {
                        Self::push_cleanup_candidate(&mut hls_streams, &stream_id);
                    }

                    if let Some(path) = state.real_file_path {
                        concrete_paths.push(PathBuf::from(path));
                    }
                }
            }
        }

        let mut removed = 0;
        let download_roots = self.cache.download_search_roots();

        for path in concrete_paths {
            removed += Self::remove_path_within_any(&download_roots, &path)?;
        }

        for candidate in &all_candidates {
            for root in &download_roots {
                removed += Self::remove_path_within_root(root, &root.join(candidate))?;
            }

            removed += Self::remove_path_within_root(
                &self.cache.paths().downloads,
                &self.cache.legacy_download_meta_path(candidate),
            )?;
            removed += Self::remove_path_within_root(
                &self.cache.paths().torrents,
                &self.cache.torrent_dir(candidate),
            )?;
            removed += Self::remove_path_within_root(
                &self.cache.paths().hls,
                &self.cache.hls_stream_dir(candidate),
            )?;
        }

        for stream_id in hls_streams {
            removed += Self::remove_path_within_root(
                &self.cache.paths().hls,
                &self.cache.hls_stream_dir(&stream_id),
            )?;
        }

        Ok(removed)
    }

    fn remove_path_within_any(roots: &[PathBuf], target: &Path) -> Result<usize> {
        for root in roots {
            let removed = Self::remove_path_within_root(root, target)?;
            if removed > 0 {
                return Ok(removed);
            }
        }

        Ok(0)
    }

    fn remove_path_within_root(root: &Path, target: &Path) -> Result<usize> {
        if !target.exists() {
            return Ok(0);
        }

        let root_abs = std::fs::canonicalize(root)
            .with_context(|| format!("Falha ao resolver cache root {}", root.display()))?;
        let target_abs = std::fs::canonicalize(target)
            .with_context(|| format!("Falha ao resolver cache path {}", target.display()))?;

        if !target_abs.starts_with(&root_abs) || target_abs == root_abs {
            warn!(
                root = %root_abs.display(),
                target = %target_abs.display(),
                "Ignorando limpeza fora da raiz de cache"
            );
            return Ok(0);
        }

        if target_abs.is_dir() {
            std::fs::remove_dir_all(&target_abs)
                .with_context(|| format!("Falha ao remover diretorio {}", target_abs.display()))?;
        } else {
            std::fs::remove_file(&target_abs)
                .with_context(|| format!("Falha ao remover arquivo {}", target_abs.display()))?;
        }

        Ok(1)
    }

    /// Busca IDs de torrent por nome legível exibido na UI.
    fn find_torrent_ids_by_name(session: &Session, target_name: &str) -> Vec<usize> {
        session.with_torrents(|torrents| {
            torrents
                .filter_map(|(id, handle)| {
                    let name = handle
                        .metadata
                        .load_full()
                        .and_then(|m| m.name.clone())
                        .unwrap_or_else(|| format!("torrent_{}", id));

                    if name == target_name {
                        Some(id)
                    } else {
                        None
                    }
                })
                .collect()
        })
    }

    /// Decodifica BTIH base32 (32 chars RFC 4648) para 40 chars hex lowercase.
    fn decode_base32_btih_to_hex(input: &str) -> Option<String> {
        if input.len() != 32 {
            return None;
        }
        let mut bytes = Vec::with_capacity(20);
        let mut buffer: u32 = 0;
        let mut bits: u8 = 0;
        for ch in input.bytes() {
            let val = match ch {
                b'A'..=b'Z' => ch - b'A',
                b'a'..=b'z' => ch - b'a',
                b'2'..=b'7' => ch - b'2' + 26,
                _ => return None,
            };
            buffer = (buffer << 5) | (val as u32);
            bits += 5;
            if bits >= 8 {
                bits -= 8;
                bytes.push(((buffer >> bits) & 0xff) as u8);
            }
        }
        if bytes.len() != 20 {
            return None;
        }
        Some(bytes.iter().map(|b| format!("{:02x}", b)).collect())
    }

    /// Extrai info hash de um magnet link, sempre normalizado para 40 chars hex lowercase.
    pub fn extract_info_hash(&self, magnet_url: &str) -> Option<String> {
        let lower = magnet_url.to_ascii_lowercase();
        let marker = "btih:";
        let start = lower.find(marker)? + marker.len();
        let hash = magnet_url[start..].split('&').next()?.trim();
        if hash.len() == 40 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(hash.to_ascii_lowercase());
        }
        if hash.len() == 32 {
            return Self::decode_base32_btih_to_hex(hash);
        }
        None
    }

    /// Retorna o nome real do torrent para um download_id
    #[tracing::instrument(skip(self))]
    pub async fn get_torrent_name(&self, download_id: &str) -> Option<String> {
        {
            let downloads = self.active_downloads.read().await;
            if let Some(dl) = downloads.get(download_id) {
                return Some(dl.torrent_name.clone());
            }
        }

        if let Some(mapped) = Self::get_torrent_name_from_mapping(download_id) {
            return Some(mapped);
        }

        if let Some(name) = Self::get_torrent_name_from_session(&self.session, download_id) {
            return Some(name);
        }

        None
    }

    /// Lista arquivos de vídeo em um torrent
    #[tracing::instrument(skip(self))]
    pub async fn list_torrent_files(&self, download_id: &str) -> Result<Vec<TorrentFileInfo>> {
        let primary_downloads_dir = self.cache.paths().download_files.clone();
        let torrent_name = self.get_torrent_name(download_id).await;
        let metadata_sizes = self.get_metadata_file_sizes(download_id).await;

        // Metadata is authoritative and available before the selected files have
        // necessarily reached disk. Returning it immediately avoids a recursive
        // filesystem scan on every frontend readiness poll.
        if !metadata_sizes.is_empty() {
            let mut video_files = metadata_sizes
                .iter()
                .filter(|(_, name, _)| Self::is_video_path(Path::new(name)))
                .map(|(index, name, size)| TorrentFileInfo {
                    name: Path::new(name)
                        .file_name()
                        .and_then(|name| name.to_str())
                        .unwrap_or(name)
                        .to_string(),
                    path: primary_downloads_dir
                        .join(name)
                        .to_string_lossy()
                        .to_string(),
                    size: *size,
                    index: *index,
                })
                .collect::<Vec<_>>();
            video_files.sort_by(|a, b| a.name.cmp(&b.name));
            debug!(download_id = %download_id, count = video_files.len(), source = "metadata", "Arquivos de vídeo encontrados");
            return Ok(video_files);
        }

        let search_roots = self.cache.download_search_roots();
        let mut search_paths: Vec<PathBuf> = Vec::new();
        for root in &search_roots {
            search_paths.push(root.join(download_id));
            if let Some(name) = torrent_name.as_ref() {
                search_paths.push(root.join(name));
            }
        }

        let fallback_download_id = download_id.to_owned();
        let fallback_torrent_name = torrent_name.clone();
        let mut video_files = tokio::task::spawn_blocking(move || {
            let mut video_files = Vec::new();
            for base_path in search_paths {
                if !base_path.exists() {
                    continue;
                }

                if base_path.is_file() && Self::is_video_file(&base_path) {
                    video_files.push(Self::create_file_info(&base_path, 0));
                    break;
                } else if base_path.is_dir() {
                    video_files = Self::scan_directory_for_videos(&base_path);
                    if !video_files.is_empty() {
                        break;
                    }
                }
            }

            // Legacy fallback for downloads created before the current cache
            // layout. Keep it off the Tokio worker because WalkDir is blocking.
            if video_files.is_empty() {
                for root in search_roots {
                    video_files = Self::find_videos_by_partial_match(
                        &root,
                        &fallback_download_id,
                        fallback_torrent_name.as_deref(),
                    );
                    if !video_files.is_empty() {
                        break;
                    }
                }
            }
            video_files
        })
        .await
        .map_err(|error| anyhow::anyhow!("legacy torrent file scan failed: {error}"))?;

        // Metadata may have arrived while the legacy scan was running. Use it
        // to restore the real torrent indices without scanning a second time.
        let metadata_sizes = self.get_metadata_file_sizes(download_id).await;
        if !metadata_sizes.is_empty() {
            if video_files.is_empty() {
                for (meta_index, name, size) in metadata_sizes.iter() {
                    if Self::is_video_path(Path::new(name)) {
                        video_files.push(TorrentFileInfo {
                            name: Path::new(name)
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or(name)
                                .to_string(),
                            path: primary_downloads_dir
                                .join(name)
                                .to_string_lossy()
                                .to_string(),
                            size: *size,
                            index: *meta_index,
                        });
                    }
                }
            } else {
                // Enrich existing entries and preserve the real torrent file index.
                for file in &mut video_files {
                    if let Some((meta_index, _, meta_size)) =
                        metadata_sizes.iter().find(|(_, meta_name, _)| {
                            let meta_basename = Path::new(meta_name)
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or(meta_name);
                            meta_basename == file.name
                        })
                    {
                        file.index = *meta_index;
                        if file.size == 0 {
                            file.size = *meta_size;
                        }
                    }
                }
            }
        }

        video_files.sort_by(|a, b| a.name.cmp(&b.name));

        debug!(download_id = %download_id, count = video_files.len(), "Arquivos de vídeo encontrados");
        Ok(video_files)
    }

    /// Obtém arquivo de vídeo pelo índice
    #[tracing::instrument(skip(self))]
    pub async fn get_video_file_by_index(
        &self,
        download_id: &str,
        file_index: usize,
    ) -> Result<TorrentFileInfo> {
        let files = self.list_torrent_files(download_id).await?;
        let total = files.len();
        files
            .into_iter()
            .find(|file| file.index == file_index)
            .ok_or_else(|| {
                anyhow::anyhow!("Arquivo {} não encontrado. Total: {}", file_index, total)
            })
    }

    /// Resolve o alvo de stream usando o handle existente do torrent.
    ///
    /// - `download_id`: opcional. Se ausente, usa o torrent ativo mais recente.
    /// - `file_id`: opcional. Se ausente, seleciona o maior arquivo de vídeo.
    pub async fn resolve_stream_target(
        &self,
        download_id: Option<&str>,
        file_id: Option<usize>,
    ) -> Result<TorrentStreamTarget> {
        let (resolved_id, handle) = self.resolve_stream_handle(download_id).await?;

        let metadata = handle
            .metadata
            .load_full()
            .ok_or_else(|| anyhow::anyhow!("Metadata do torrent ainda não foi resolvida"))?;

        let selected_file_id = Self::pick_video_file_id(&metadata, file_id)?;
        let file_info = metadata
            .file_infos
            .get(selected_file_id)
            .ok_or_else(|| anyhow::anyhow!("Arquivo de vídeo inválido: {}", selected_file_id))?;

        let piece_length = metadata.lengths.default_piece_length() as u64;
        let bounds = FilePieceBounds::from_file_info(
            file_info.offset_in_torrent,
            file_info.len,
            piece_length,
            file_info.piece_range.clone(),
        );

        Ok(TorrentStreamTarget {
            download_id: resolved_id,
            file_id: selected_file_id,
            file_name: file_info.relative_filename.to_string_lossy().to_string(),
            file_len: file_info.len,
            piece_length,
            bounds,
            handle,
        })
    }

    async fn resolve_stream_handle(
        &self,
        download_id: Option<&str>,
    ) -> Result<(String, ManagedTorrentHandle)> {
        if let Some(id) = download_id {
            {
                let downloads = self.active_downloads.read().await;
                if let Some(active) = downloads.get(id) {
                    return Ok((id.to_string(), active.handle.clone()));
                }
            }

            if let Ok(tid) = TorrentIdOrHash::parse(id) {
                if let Some(handle) = self.session.get(tid) {
                    return Ok((Self::info_hash_hex(&handle), handle));
                }
            }

            if let Some(handle) = Self::find_session_torrent_by_name(&self.session, id) {
                return Ok((Self::info_hash_hex(&handle), handle));
            }

            anyhow::bail!("Torrent não encontrado para id/hash/nome: {}", id)
        }

        {
            let downloads = self.active_downloads.read().await;
            if let Some((id, active)) = downloads
                .iter()
                .max_by_key(|(_, active)| active.last_update)
            {
                return Ok((id.clone(), active.handle.clone()));
            }
        }

        if let Some(handle) = self
            .session
            .with_torrents(|torrents| torrents.next().map(|(_, handle)| handle.clone()))
        {
            return Ok((Self::info_hash_hex(&handle), handle));
        }

        anyhow::bail!("Nenhum torrent ativo disponível para stream")
    }

    fn pick_video_file_id(
        metadata: &TorrentMetadata,
        requested_file_id: Option<usize>,
    ) -> Result<usize> {
        if let Some(file_id) = requested_file_id {
            let file_info = metadata
                .file_infos
                .get(file_id)
                .ok_or_else(|| anyhow::anyhow!("file_id inválido: {}", file_id))?;

            if !Self::is_video_path(&file_info.relative_filename) {
                anyhow::bail!(
                    "Arquivo {} não é vídeo",
                    file_info.relative_filename.to_string_lossy()
                );
            }

            return Ok(file_id);
        }

        metadata
            .file_infos
            .iter()
            .enumerate()
            .filter(|(_, file_info)| Self::is_video_path(&file_info.relative_filename))
            .max_by_key(|(_, file_info)| file_info.len)
            .map(|(idx, _)| idx)
            .ok_or_else(|| anyhow::anyhow!("Nenhum arquivo de vídeo encontrado no torrent"))
    }

    // ============ FUNÇÕES AUXILIARES ============

    fn is_video_file(path: &std::path::Path) -> bool {
        path.extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| VIDEO_EXTENSIONS.contains(&ext.to_lowercase().as_str()))
            .unwrap_or(false)
    }

    fn is_video_path(path: &Path) -> bool {
        path.extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| VIDEO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
            .unwrap_or(false)
    }

    fn create_file_info(path: &std::path::Path, index: usize) -> TorrentFileInfo {
        TorrentFileInfo {
            name: path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("unknown")
                .to_string(),
            path: path.to_string_lossy().to_string(),
            size: std::fs::metadata(path).map(|m| m.len()).unwrap_or(0),
            index,
        }
    }

    /// Extracts file names and sizes from the torrent handle metadata.
    /// Returns Vec<(file_index, relative_path_string, size_in_bytes)>.
    /// Used to enrich file listings when files haven't been downloaded yet.
    async fn get_metadata_file_sizes(&self, download_id: &str) -> Vec<(usize, String, u64)> {
        // Try to find the handle in active downloads first
        let handle = {
            let downloads = self.active_downloads.read().await;
            downloads.get(download_id).map(|dl| dl.handle.clone())
        };

        // Fallback: try session lookup
        let handle = match handle {
            Some(h) => h,
            None => {
                if let Ok(tid) = TorrentIdOrHash::parse(download_id) {
                    match self.session.get(tid) {
                        Some(h) => h,
                        None => return Vec::new(),
                    }
                } else if let Some(h) =
                    Self::find_session_torrent_by_name(&self.session, download_id)
                {
                    h
                } else {
                    return Vec::new();
                }
            }
        };

        let Some(metadata) = handle.metadata.load_full() else {
            return Vec::new();
        };

        metadata
            .file_infos
            .iter()
            .enumerate()
            .map(|(index, fi)| {
                (
                    index,
                    fi.relative_filename.to_string_lossy().to_string(),
                    fi.len,
                )
            })
            .collect()
    }

    fn scan_directory_for_videos(dir: &std::path::Path) -> Vec<TorrentFileInfo> {
        WalkDir::new(dir)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.path().is_file() && Self::is_video_file(e.path()))
            .enumerate()
            .map(|(i, e)| Self::create_file_info(e.path(), i))
            .collect()
    }

    fn find_videos_by_partial_match(
        downloads_dir: &std::path::Path,
        download_id: &str,
        torrent_name: Option<&str>,
    ) -> Vec<TorrentFileInfo> {
        let Ok(entries) = std::fs::read_dir(downloads_dir) else {
            return Vec::new();
        };

        for entry in entries.flatten() {
            let path = entry.path();
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");

            let matches = name.contains(download_id)
                || torrent_name.map(|tn| name.contains(tn)).unwrap_or(false);

            if !matches {
                continue;
            }

            if path.is_file() && Self::is_video_file(&path) {
                return vec![Self::create_file_info(&path, 0)];
            } else if path.is_dir() {
                let files = Self::scan_directory_for_videos(&path);
                if !files.is_empty() {
                    return files;
                }
            }
        }

        Vec::new()
    }

    fn create_download_mapping(download_id: &str, torrent_name: &str) -> Result<()> {
        let cache = CacheManager::global();
        let downloads_dir = cache.paths().download_files.clone();
        let meta_file = cache.legacy_download_meta_path(download_id);

        if meta_file.exists() {
            return Ok(());
        }

        // Verifica se torrent existe
        let torrent_path = downloads_dir.join(torrent_name);
        let actual_name = if torrent_path.exists() {
            torrent_name.to_string()
        } else {
            // Procura por nome parcial
            let entries = std::fs::read_dir(&downloads_dir)?;
            entries
                .flatten()
                .find(|e| {
                    let n = e.file_name().to_string_lossy().to_string();
                    n.starts_with(torrent_name) || torrent_name.starts_with(&n)
                })
                .map(|e| e.file_name().to_string_lossy().to_string())
                .ok_or_else(|| anyhow::anyhow!("Torrent não encontrado: {}", torrent_name))?
        };

        let content = serde_json::json!({
            "download_id": download_id,
            "torrent_name": actual_name,
            "created_at": chrono::Utc::now().to_rfc3339()
        });

        cache.atomic_write_json(&meta_file, &content)?;
        info!(download_id = %download_id, torrent_name = %actual_name, "Mapeamento salvo");

        Ok(())
    }

    fn get_torrent_name_from_mapping(download_id: &str) -> Option<String> {
        let cache = CacheManager::global();
        let meta_file = cache.legacy_download_meta_path(download_id);

        std::fs::read_to_string(&meta_file)
            .ok()
            .or_else(|| {
                let legacy = cache
                    .paths()
                    .downloads
                    .join(format!("{}.meta", download_id));
                std::fs::read_to_string(legacy).ok()
            })
            .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok())
            .and_then(|json| json.get("torrent_name")?.as_str().map(String::from))
    }

    fn get_torrent_name_from_session(session: &Session, identifier: &str) -> Option<String> {
        let torrent_id = TorrentIdOrHash::parse(identifier).ok()?;
        let handle = session.get(torrent_id)?;
        handle.metadata.load_full().and_then(|m| m.name.clone())
    }

    /// Lista todos os torrents da sessão com estatísticas detalhadas via librqbit
    pub async fn list_session_torrents(&self) -> Vec<TorrentSeedInfo> {
        Self::collect_session_torrents(&self.session)
    }

    /// Coleta informações de todos os torrents de uma sessão específica
    fn collect_session_torrents(session: &Session) -> Vec<TorrentSeedInfo> {
        session.with_torrents(|torrents| {
            torrents
                .map(|(id, handle)| {
                    let stats = handle.stats();
                    let download_id = Self::info_hash_hex(handle);
                    let name = handle
                        .metadata
                        .load_full()
                        .and_then(|m| m.name.clone())
                        .unwrap_or_else(|| format!("torrent_{}", id));

                    let (
                        dl_speed,
                        ul_speed,
                        peers_live,
                        peers_seen,
                        peers_queued,
                        peers_dead,
                        eta_str,
                    ) = match &stats.live {
                        Some(live) => {
                            let ps = &live.snapshot.peer_stats;
                            (
                                live.download_speed.mbps,
                                live.upload_speed.mbps,
                                ps.live as u32,
                                ps.seen as u32,
                                ps.queued as u32,
                                ps.dead as u32,
                                live.time_remaining.as_ref().map(|t| format!("{}", t)),
                            )
                        }
                        None => (0.0, 0.0, 0u32, 0u32, 0u32, 0u32, None),
                    };

                    // When total_bytes == 0 (e.g. only_files: []), compute from metadata
                    let metadata_total = if stats.total_bytes == 0 {
                        handle
                            .metadata
                            .load_full()
                            .map(|m| m.file_infos.iter().map(|fi| fi.len).sum::<u64>())
                            .unwrap_or(0)
                    } else {
                        0
                    };
                    let effective_total = if stats.total_bytes > 0 {
                        stats.total_bytes
                    } else {
                        metadata_total
                    };

                    let progress = if stats.total_bytes > 0 {
                        (stats.progress_bytes as f64 / stats.total_bytes as f64) * 100.0
                    } else {
                        0.0
                    };

                    let finished = stats.finished && stats.total_bytes > 0;
                    let is_seeding = finished && matches!(stats.state, TorrentStatsState::Live);

                    TorrentSeedInfo {
                        id,
                        download_id,
                        name,
                        state: format!("{}", stats.state),
                        progress: progress.min(100.0),
                        progress_bytes: stats.progress_bytes,
                        total_bytes: effective_total,
                        uploaded_bytes: stats.uploaded_bytes,
                        download_speed_mbps: dl_speed,
                        upload_speed_mbps: ul_speed,
                        peers_connected: peers_live,
                        peers_seen,
                        peers_queued,
                        peers_dead,
                        finished,
                        is_seeding,
                        eta: eta_str,
                        error: stats.error,
                    }
                })
                .collect()
        })
    }
}

#[cfg(test)]
mod resource_tests {
    use super::*;

    #[test]
    fn seeding_progress_monitor_uses_low_frequency_interval() {
        assert_eq!(
            progress_check_interval("downloading"),
            Duration::from_secs(PROGRESS_CHECK_INTERVAL_SECS)
        );
        assert_eq!(
            progress_check_interval("seeding"),
            Duration::from_secs(SEEDING_PROGRESS_CHECK_INTERVAL_SECS)
        );
        assert!(
            progress_check_interval("seeding") > progress_check_interval("downloading"),
            "idle seeding must not poll at the active download frequency"
        );
    }

    #[test]
    fn recommended_file_prefers_browser_playable_then_size() {
        let files = vec![
            TorrentFileInfo {
                name: "episode-remux.mkv".into(),
                path: "episode-remux.mkv".into(),
                size: 8_000,
                index: 0,
            },
            TorrentFileInfo {
                name: "episode-mobile.mp4".into(),
                path: "episode-mobile.mp4".into(),
                size: 2_000,
                index: 1,
            },
            TorrentFileInfo {
                name: "episode-hd.webm".into(),
                path: "episode-hd.webm".into(),
                size: 4_000,
                index: 2,
            },
        ];

        let selected = recommended_video_file(&files).unwrap();
        assert_eq!(selected.index, 2);
    }

    #[test]
    fn base32_btih_normalizes_to_40_char_hex() {
        // 20 zero bytes encoded in base32 = 32 'A's
        assert_eq!(
            Client::decode_base32_btih_to_hex("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
            Some("0000000000000000000000000000000000000000".to_string())
        );
        // RFC 4648 known vector: 20 bytes 0x00..0x13
        // 000102030405060708090a0b0c0d0e0f10111213
        let hex = Client::decode_base32_btih_to_hex("AAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQT").unwrap();
        assert_eq!(hex, "000102030405060708090a0b0c0d0e0f10111213");
        assert_eq!(Client::decode_base32_btih_to_hex("invalid"), None);
    }

    #[test]
    fn private_magnet_trackers_are_extracted_and_detected() {
        let nekobt = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&tr=https%3A%2F%2Fnekobt.to%2Fannounce%3Fpasskey%3Dsecret123";
        let trackers = Client::extract_trackers_from_magnet(nekobt);
        assert_eq!(
            trackers,
            vec!["https://nekobt.to/announce?passkey=secret123".to_string()]
        );
        assert!(Client::magnet_has_private_tracker(nekobt));

        let public = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&tr=http%3A%2F%2Fnyaa.tracker.wf%3A7777%2Fannounce";
        assert!(!Client::magnet_has_private_tracker(public));
    }
}
