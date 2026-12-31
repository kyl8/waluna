use axum::body::Body;
use axum::extract::{ConnectInfo, Path, Request};
use axum::http::{Method, StatusCode, Uri};
use axum::response::{IntoResponse, Redirect};
use axum::{
    middleware,
    routing::{any, get, post},
    Router,
};
use http_body_util::{BodyExt, Limited};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;
use tower::ServiceExt;
use tower_http::cors::{AllowHeaders, AllowMethods, AllowOrigin, CorsLayer};
use tower_http::services::ServeDir;
use tracing::{info, warn};

use crate::api::handlers;
use crate::config::AppConfig;
use crate::db;
use crate::infra::sources::SourceBrowserInspector;
use crate::infra::{self, CosmeticsManager, LibraryManager, OstManager, ProfileManager, RoomManager, SourceManager};
use crate::network::{bind_first_free, is_private_ip, spawn_lan_discovery_responder};
use crate::plugins::{
    resolve_bundled_plugins_dir, DiscordRpcService, HookBus, PlayerStateProvider, PluginConfig,
    PluginContext, PluginEventBus, PluginManager, PluginRuntimeServices,
};

#[derive(Debug, Clone)]
pub struct CoreRuntimePaths {
    pub data_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub database_path: PathBuf,
    pub plugins_dir: PathBuf,
    pub plugin_storage_dir: PathBuf,
    pub plugin_log_dir: PathBuf,
    /// Diretorio com plugins "bundled" (read-only) que sao copiados para
    /// `plugins_dir` no primeiro start. Default: `./plugins` no modo web.
    pub bundled_plugins_dir: Option<PathBuf>,
    pub sources_dir: Option<PathBuf>,
}

#[derive(Clone)]
pub struct CoreOptions {
    pub config: AppConfig,
    pub paths: CoreRuntimePaths,
    pub desktop: bool,
    pub allow_port_fallback: bool,
    pub browser_inspector: Option<Arc<dyn SourceBrowserInspector>>,
}

const MAX_NATIVE_API_BODY_BYTES: usize = 8 * 1024 * 1024;

#[derive(Clone)]
pub struct CoreServerHandle {
    pub addr: SocketAddr,
    pub api_url: String,
    pub native_api: NativeApiRouter,
    pub plugin_ui_registry: crate::plugins::services::PluginUiRegistry,
}

#[derive(Clone)]
pub struct NativeApiRouter {
    router: Router,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeApiRequest {
    pub method: String,
    pub path: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeApiResponse {
    pub status: u16,
    pub headers: HashMap<String, String>,
    pub body: String,
}

impl std::fmt::Debug for NativeApiRouter {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("NativeApiRouter")
            .finish_non_exhaustive()
    }
}

impl NativeApiRouter {
    pub async fn request(&self, input: NativeApiRequest) -> anyhow::Result<NativeApiResponse> {
        let method = Method::from_bytes(input.method.trim().as_bytes())?;
        if !matches!(
            method,
            Method::GET | Method::POST | Method::PATCH | Method::PUT | Method::DELETE
        ) {
            anyhow::bail!("unsupported native API method");
        }

        let uri = input.path.parse::<Uri>()?;
        if uri.scheme().is_some()
            || uri.authority().is_some()
            || !uri.path().starts_with('/')
            || !is_native_control_route(uri.path(), &method)
        {
            anyhow::bail!("route is not available through native IPC");
        }

        let body = input.body.unwrap_or_default();
        if body.len() > MAX_NATIVE_API_BODY_BYTES {
            anyhow::bail!("native API request body is too large");
        }

        let mut builder = axum::http::Request::builder().method(method).uri(uri);
        for (name, value) in input.headers {
            if matches!(
                name.to_ascii_lowercase().as_str(),
                "accept" | "content-type" | "if-match" | "if-none-match"
            ) {
                builder = builder.header(name, value);
            }
        }

        let mut request = builder.body(Body::from(body))?;
        request
            .extensions_mut()
            .insert(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 0))));

        let response = self.router.clone().oneshot(request).await?;
        let status = response.status().as_u16();
        let headers = response
            .headers()
            .iter()
            .filter_map(|(name, value)| {
                value
                    .to_str()
                    .ok()
                    .map(|value| (name.as_str().to_string(), value.to_string()))
            })
            .collect();
        let body = Limited::new(response.into_body(), MAX_NATIVE_API_BODY_BYTES)
            .collect()
            .await
            .map_err(|error| anyhow::anyhow!("native API response body failed: {error}"))?
            .to_bytes();
        let body = String::from_utf8(body.to_vec())?;

        Ok(NativeApiResponse {
            status,
            headers,
            body,
        })
    }
}

#[derive(Clone)]
pub struct CoreState {
    pub config: AppConfig,
    pub paths: CoreRuntimePaths,
    pub db_pool: db::DbPool,
    pub profile_manager: ProfileManager,
    pub cosmetics_manager: CosmeticsManager,
    pub ost_manager: OstManager,
    pub room_manager: RoomManager,
    pub source_manager: SourceManager,
    pub library_manager: LibraryManager,
    pub plugin_manager: PluginManager,
    pub plugin_ui_registry: crate::plugins::services::PluginUiRegistry,
    pub profile_avatar_registry: crate::plugins::services::ProfileAvatarRegistry,
    pub profile_banner_registry: crate::plugins::services::ProfileBannerRegistry,
    pub profile_pack_sync: crate::plugins::services::ProfilePackSyncService,
    pub observability: std::sync::Arc<crate::observability::ObservabilityManager>,
    pub marketplace: crate::infra::marketplace::MarketplaceService,
}

impl CoreRuntimePaths {
    pub fn from_config(config: &AppConfig) -> Self {
        let cache_dir = PathBuf::from(&config.cache.base_dir);
        let bundled_plugins_dir = resolve_bundled_plugins_dir();
        Self {
            data_dir: cache_dir.clone(),
            database_path: cache_dir.join("waluna.db"),
            plugins_dir: cache_dir.join("plugins"),
            plugin_storage_dir: cache_dir.join("plugin-storage"),
            plugin_log_dir: cache_dir.join("logs").join("plugins"),
            bundled_plugins_dir,
            cache_dir,
            sources_dir: None,
        }
    }

    pub fn desktop(data_dir: PathBuf, cache_dir: PathBuf) -> Self {
        let bundled_plugins_dir = resolve_bundled_plugins_dir();
        Self {
            database_path: data_dir.join("data").join("waluna.db"),
            plugins_dir: data_dir.join("data").join("plugins"),
            plugin_storage_dir: data_dir.join("data").join("plugin-storage"),
            plugin_log_dir: data_dir.join("logs").join("plugins"),
            bundled_plugins_dir,
            data_dir,
            cache_dir,
            sources_dir: None,
        }
    }

    pub fn mobile(data_dir: PathBuf, cache_dir: PathBuf) -> Self {
        let sources_dir = data_dir.join("sources");
        Self {
            database_path: data_dir.join("waluna.db"),
            plugins_dir: data_dir.join("plugins"),
            plugin_storage_dir: data_dir.join("plugin-storage"),
            plugin_log_dir: cache_dir.join("logs").join("plugins"),
            bundled_plugins_dir: None,
            data_dir,
            cache_dir,
            sources_dir: Some(sources_dir),
        }
    }
}

impl CoreOptions {
    pub fn web(config: AppConfig) -> Self {
        Self {
            paths: CoreRuntimePaths::from_config(&config),
            config,
            desktop: false,
            allow_port_fallback: false,
            browser_inspector: None,
        }
    }

    pub fn desktop(mut config: AppConfig, paths: CoreRuntimePaths) -> Self {
        config.server.host = "0.0.0.0".to_string();
        config.cache.base_dir = paths.cache_dir.to_string_lossy().to_string();
        config.cache.downloads_dir = paths
            .cache_dir
            .join("downloads")
            .to_string_lossy()
            .to_string();
        Self {
            config,
            paths,
            desktop: true,
            allow_port_fallback: true,
            browser_inspector: None,
        }
    }

    pub fn mobile(mut config: AppConfig, paths: CoreRuntimePaths, allow_lan: bool) -> Self {
        config.server.host = if allow_lan {
            "0.0.0.0".to_string()
        } else {
            "127.0.0.1".to_string()
        };
        config.cache.base_dir = paths.cache_dir.to_string_lossy().to_string();
        config.cache.downloads_dir = paths
            .cache_dir
            .join("downloads")
            .to_string_lossy()
            .to_string();
        Self {
            config,
            paths,
            desktop: false,
            allow_port_fallback: true,
            browser_inspector: None,
        }
    }

    pub fn with_browser_inspector(mut self, inspector: Arc<dyn SourceBrowserInspector>) -> Self {
        self.browser_inspector = Some(inspector);
        self
    }

    fn requested_addr(&self) -> anyhow::Result<SocketAddr> {
        Ok(SocketAddr::from((
            self.config.server.host.parse::<IpAddr>()?,
            self.config.server.port,
        )))
    }
}

pub fn init_tracing() -> crate::logging::LoggingInit {
    crate::logging::init(crate::logging::LoggingOptions::default())
}

pub fn init_tracing_with_log_dir(log_dir: PathBuf) -> crate::logging::LoggingInit {
    crate::logging::init(crate::logging::LoggingOptions::with_log_dir(log_dir))
}

fn local_connect_url(addr: SocketAddr) -> String {
    let host = if addr.ip().is_unspecified() {
        IpAddr::from([127, 0, 0, 1])
    } else {
        addr.ip()
    };
    format!("http://{host}:{}", addr.port())
}

async fn apply_saved_setup_overrides(options: &mut CoreOptions) {
    let Some(saved) = handlers::setup::read_saved_setup_state(&options.paths.database_path).await
    else {
        return;
    };
    if saved.port >= 1024 {
        options.config.server.port = saved.port;
    }
    options.config.server.host = if saved.lan_access {
        "0.0.0.0".to_string()
    } else {
        "127.0.0.1".to_string()
    };
    if !saved.download_dir.trim().is_empty() {
        options.config.cache.downloads_dir = saved.download_dir;
    }
}

pub async fn serve_integrated_http(mut options: CoreOptions) -> anyhow::Result<()> {
    apply_saved_setup_overrides(&mut options).await;
    let listener = bind_listener(&options).await?;
    let addr = listener.local_addr()?;
    let api_url = local_connect_url(addr);
    std::env::set_var("WALUNA_API_URL", &api_url);
    options.config.server.host = addr.ip().to_string();
    options.config.server.port = addr.port();
    let allow_lan = addr.ip().is_unspecified();
    crate::server_identity::init_server_identity(
        &options.paths.data_dir,
        options.desktop,
        addr.port(),
        allow_lan,
    );
    crate::human_logs::emit_human_log(
        crate::human_logs::HumanLogTag::OK,
        format!("Servidor iniciado na porta {}", addr.port()),
    );
    let app = build_router(initialize_core(options).await?).await;
    let _discovery_handle = if allow_lan {
        spawn_lan_discovery_responder(addr.port())
    } else {
        None
    };
    info!("Waluna core HTTP running at http://{}/", addr);
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
        info!("Encerrando Waluna core HTTP e sessão BitTorrent...");
        crate::api::handlers::torrent::shutdown().await;
    })
    .await?;

    Ok(())
}

pub async fn spawn_integrated_http(mut options: CoreOptions) -> anyhow::Result<CoreServerHandle> {
    crate::observability::manager().set_desktop(options.desktop);
    apply_saved_setup_overrides(&mut options).await;
    let listener = bind_listener(&options).await?;
    let addr = listener.local_addr()?;
    let api_url = local_connect_url(addr);
    std::env::set_var("WALUNA_API_URL", &api_url);
    options.config.server.host = addr.ip().to_string();
    options.config.server.port = addr.port();
    let allow_lan = addr.ip().is_unspecified();
    crate::server_identity::init_server_identity(
        &options.paths.data_dir,
        options.desktop,
        addr.port(),
        allow_lan,
    );
    crate::human_logs::emit_human_log(
        crate::human_logs::HumanLogTag::OK,
        format!("Servidor iniciado na porta {}", addr.port()),
    );
    let core_state = initialize_core(options).await?;
    let plugin_ui_registry = core_state.plugin_ui_registry.clone();
    let app = build_router(core_state).await;
    let native_api = NativeApiRouter {
        router: app.clone(),
    };
    let _discovery_handle = if allow_lan {
        spawn_lan_discovery_responder(addr.port())
    } else {
        None
    };
    tokio::spawn(async move {
        if let Err(err) = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        {
            tracing::error!("Waluna core HTTP server error: {}", err);
        }
    });

    info!(%api_url, %addr, "Waluna core HTTP spawned");

    Ok(CoreServerHandle {
        addr,
        api_url,
        native_api,
        plugin_ui_registry,
    })
}

pub async fn spawn_mobile_http(
    mut options: CoreOptions,
    shutdown_rx: tokio::sync::oneshot::Receiver<()>,
) -> anyhow::Result<SocketAddr> {
    let listener = bind_listener(&options).await?;
    let addr = listener.local_addr()?;
    let api_url = local_connect_url(addr);
    std::env::set_var("WALUNA_API_URL", &api_url);
    options.config.server.host = addr.ip().to_string();
    options.config.server.port = addr.port();
    let allow_lan = addr.ip().is_unspecified();
    crate::server_identity::init_server_identity(
        &options.paths.data_dir,
        false,
        addr.port(),
        allow_lan,
    );
    let core_state = initialize_core(options).await?;
    let app = build_router(core_state).await;
    let discovery_handle = if allow_lan {
        spawn_lan_discovery_responder(addr.port())
    } else {
        None
    };
    crate::human_logs::emit_human_log(
        crate::human_logs::HumanLogTag::OK,
        format!("Servidor iniciado na porta {}", addr.port()),
    );
    if allow_lan {
        crate::human_logs::emit_human_log(
            crate::human_logs::HumanLogTag::NET,
            "Descoberta na rede local ativada",
        );
    }
    tokio::spawn(async move {
        let serve_result = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async move {
            let _ = shutdown_rx.await;
            if let Some(handle) = discovery_handle {
                handle.abort();
            }
            crate::api::handlers::torrent::shutdown().await;
        })
        .await;
        if let Err(err) = serve_result {
            crate::human_logs::emit_human_log(
                crate::human_logs::HumanLogTag::ERR,
                format!("Erro no servidor HTTP: {err}"),
            );
        }
    });
    Ok(addr)
}

fn is_native_control_route(path: &str, _method: &Method) -> bool {
    if path == "/ws"
        || path == "/stream"
        || path.starts_with("/images/")
        || path.starts_with("/api/images/")
        || path.starts_with("/rooms/media/")
        || path.starts_with("/api/rooms/media/")
        || path.contains("/stream/")
        || path.contains("/proxy/")
        || path.contains("/assets/")
        || path.contains("/custom/")
        || path.contains("/avatars/")
        || path.contains("/banners/")
        || path.contains("/media/")
        || path.contains("/view/")
    {
        return false;
    }

    if path.starts_with("/cache/") {
        return matches!(path, "/cache/clear" | "/cache/stats");
    }

    [
        "/health",
        "/api/v1/cosmetics",
        "/api/v1/ost",
        "/api/v1/profiles",
        "/anime/",
        "/anime",
        "/torrent/",
        "/torrents",
        "/sources",
        "/profiles",
        "/library",
        "/plugins",
        "/marketplace",
        "/extensions",
        "/playground",
        "/debug",
        "/app/",
        "/config",
        "/setup",
        "/system/",
        "/nyaa",
        "/rooms",
    ]
    .iter()
    .any(|prefix| {
        if prefix.ends_with('/') {
            path.starts_with(prefix)
        } else {
            path == *prefix
                || path
                    .strip_prefix(prefix)
                    .is_some_and(|suffix| suffix.starts_with('/'))
        }
    })
}

async fn bind_listener(options: &CoreOptions) -> anyhow::Result<TcpListener> {
    let requested = options.requested_addr()?;
    if options.desktop {
        return bind_first_free(requested.ip(), requested.port(), options.allow_port_fallback).await;
    }

    match TcpListener::bind(requested).await {
        Ok(listener) => Ok(listener),
        Err(err) if options.allow_port_fallback => {
            warn!(
                addr = %requested,
                error = %err,
                "Requested Waluna desktop API port is unavailable, falling back to a free loopback port"
            );
            let fallback = SocketAddr::from((IpAddr::from([127, 0, 0, 1]), 0));
            Ok(TcpListener::bind(fallback).await?)
        }
        Err(err) => Err(err.into()),
    }
}

async fn initialize_core(options: CoreOptions) -> anyhow::Result<CoreState> {
    let startup_label = if options.desktop {
        "Inicializar Native Core integrado"
    } else {
        "Inicializar Native Core standalone"
    };
    let startup = crate::perf::TaskSpan::from_spec(
        crate::observability::TaskSpec::new("startup.core", startup_label)
            .id("startup.core")
            .message("Preparando serviços essenciais"),
    );
    let startup_id = startup.id().unwrap_or("startup.core").to_string();
    crate::perf::start_process_sampler();
    AppConfig::set_active(options.config.clone());
    {
        let _task = crate::perf::TaskSpan::from_spec(
            crate::observability::TaskSpec::new("startup.cache_dirs", "Preparar diretórios")
                .parent(startup_id.clone()),
        );
        options.config.init_cache_dirs()?;

        for dir in [
            &options.paths.data_dir,
            &options.paths.cache_dir,
            &options.paths.plugins_dir,
            &options.paths.plugin_storage_dir,
            &options.paths.plugin_log_dir,
        ] {
            std::fs::create_dir_all(dir)?;
        }
    }

    let db_pool = {
        let _task = crate::perf::TaskSpan::from_spec(
            crate::observability::TaskSpec::new("startup.database", "Abrir e migrar SQLite")
                .parent(startup_id.clone()),
        );
        db::init_pool(&options.paths.database_path).await?
    };
    db::set_global_pool(db_pool.clone());
    handlers::settings::load_browser_settings_on_startup(&db_pool).await;
    match db::load_observability_history(&db_pool).await {
        Ok((durations, sessions)) => {
            crate::observability::manager().restore_history(durations, sessions);
        }
        Err(error) => tracing::debug!(%error, "Observability history load skipped"),
    }
    crate::observability::start_persistence(db_pool.clone());

    let profile_manager = ProfileManager::new_with_pool_and_data_dir(
        db_pool.clone(),
        options.paths.data_dir.clone(),
    );
    {
        let _task = crate::perf::TaskSpan::from_spec(
            crate::observability::TaskSpec::new("startup.profiles", "Carregar perfis")
                .parent(startup_id.clone()),
        );
        profile_manager
            .initialize_or_default()
            .await
            .map_err(|e| anyhow::anyhow!("Failed to initialize profiles: {}", e))?;
    }

    let local_sources_dir = options.paths.data_dir.join("extensions").join("local").join("sources");
    let installed_sources_dir = options.paths.data_dir.join("extensions").join("installed").join("sources");
    let local_plugins_dir = options.paths.data_dir.join("extensions").join("local").join("plugins");
    let installed_plugins_dir = options.paths.data_dir.join("extensions").join("installed").join("plugins");
    for ext_dir in [
        &local_sources_dir,
        &installed_sources_dir,
        &local_plugins_dir,
        &installed_plugins_dir,
    ] {
        let _ = std::fs::create_dir_all(ext_dir);
    }

    let sources_root = options
        .paths
        .sources_dir
        .clone()
        .unwrap_or_else(SourceManager::default_sources_dir);
    let source_manager = SourceManager::with_all_options(
        profile_manager.clone(),
        Some(db_pool.clone()),
        sources_root.clone(),
        Some(local_sources_dir.clone()),
        Some(installed_sources_dir.clone()),
        options.browser_inspector.clone(),
    );
    let library_manager = LibraryManager::new_with_pool_and_data_dir(
        db_pool.clone(),
        profile_manager.clone(),
        options.paths.data_dir.clone(),
    );

    tokio::try_join!(
        async {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new("startup.sources", "Carregar sources")
                    .parent(startup_id.clone()),
            );
            source_manager
                .reload_sources()
                .await
                .map(|_| ())
                .map_err(|e| anyhow::anyhow!("Failed to initialize sources: {}", e.message))
        },
        async {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new("startup.library", "Carregar biblioteca")
                    .parent(startup_id.clone()),
            );
            library_manager
                .initialize_or_default()
                .await
                .map_err(|e| anyhow::anyhow!("Failed to initialize library: {}", e))
        }
    )?;

    let backup_library_manager = library_manager.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(60)).await;
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(30 * 60));
        loop {
            ticker.tick().await;
            backup_library_manager.run_scheduled_backup_check().await;
        }
    });

    crate::infra::library::anilist_sync::spawn_anilist_sync_worker(db_pool.clone());
    crate::infra::cache_pin::spawn_background_warmup_worker(db_pool.clone());

    let maintenance_startup_id = startup_id.clone();
    tokio::spawn(async move {
        {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new("startup.cache_prune", "Manter cache persistente")
                    .parent(maintenance_startup_id)
                    .criticality(crate::observability::TaskCriticality::Deferred),
            );
            crate::infra::external::metadata_cache::prune_legacy_versions().await;
            let stale_window = crate::infra::external::metadata_cache::MetadataCacheTtls::load().stale;
            if let Err(error) = db::cache_prune_older_than(stale_window).await {
                tracing::debug!(%error, "SQLite cache pruning skipped");
            }
        }
    });

    let hook_bus = HookBus::default();
    crate::plugins::set_global_hook_bus(hook_bus.clone());
    let plugin_config = PluginConfig::from_env();
    let plugin_event_bus = PluginEventBus::from_config(&plugin_config);
    let player_state_provider = PlayerStateProvider::new();
    let profile_avatar_registry = crate::plugins::services::ProfileAvatarRegistry::new();
    let profile_banner_registry = crate::plugins::services::ProfileBannerRegistry::new();
    let profile_pack_sync = crate::plugins::services::ProfilePackSyncService::new(
        profile_avatar_registry.clone(),
        profile_banner_registry.clone(),
    );
    let plugin_ui_registry = crate::plugins::services::PluginUiRegistry::new();
    let plugin_scheduler =
        crate::plugins::services::PluginScheduler::new(options.paths.plugin_storage_dir.clone());
    let plugin_db = crate::plugins::services::PluginDbManager::new();
    let plugin_settings = crate::plugins::services::PluginSettingsService::new(
        db_pool.clone(),
        plugin_settings_defaults(&options),
    );
    let discord_app_id = options.config.discord.resolved_app_id();
    if discord_app_id.is_none() {
        info!(
            "Discord App ID nao configurado: defina [discord].app_id em config.toml \
             ou WALUNA_DISCORD_APP_ID. waluna.discord.* retornara erro nos plugins."
        );
    }
    let discord_rpc = std::sync::Arc::new(DiscordRpcService::new(discord_app_id));

    let cosmetics_manager = CosmeticsManager::new(
        db_pool.clone(),
        options.paths.cache_dir.clone(),
        options.paths.data_dir.clone(),
    );

    let services = PluginRuntimeServices::new()
        .with_events(plugin_event_bus.clone())
        .with_player_state(player_state_provider.clone())
        .with_discord(discord_rpc.clone())
        .with_profiles(profile_manager.clone())
        .with_profile_avatars(profile_avatar_registry.clone())
        .with_profile_banners(profile_banner_registry.clone())
        .with_cosmetics(cosmetics_manager.clone())
        .with_library(library_manager.clone())
        .with_sources(source_manager.clone())
        .with_settings(plugin_settings)
        .with_ui_registry(plugin_ui_registry.clone())
        .with_scheduler(plugin_scheduler)
        .with_plugin_db(plugin_db);

    let plugin_manager = PluginManager::new(
        options.paths.plugins_dir.clone(),
        options.paths.plugin_storage_dir.clone(),
        options.paths.plugin_log_dir.clone(),
        hook_bus,
    )
    .with_db(db_pool.clone())
    .with_desktop(options.desktop)
    .with_services(services)
    .with_config(plugin_config)
    .with_bundled_dir(options.paths.bundled_plugins_dir.clone())
    .with_installed_dir(Some(installed_plugins_dir.clone()))
    .with_local_dir(Some(local_plugins_dir.clone()));
    if options.desktop {
        spawn_plugin_startup(
            plugin_manager.clone(),
            profile_pack_sync.clone(),
            db_pool.clone(),
            options.desktop,
        );
    } else {
        start_plugin_runtime(
            plugin_manager.clone(),
            profile_pack_sync.clone(),
            db_pool.clone(),
            options.desktop,
        )
        .await;
    }

    spawn_extension_hot_reload_watcher(
        source_manager.clone(),
        plugin_manager.clone(),
        vec![sources_root, local_sources_dir, installed_sources_dir],
        {
            let mut dirs = vec![
                options.paths.plugins_dir.clone(),
                local_plugins_dir,
                installed_plugins_dir,
            ];
            if let Some(bundled) = options.paths.bundled_plugins_dir.clone() {
                dirs.push(bundled);
            }
            dirs
        },
    );

    let marketplace = crate::infra::marketplace::MarketplaceService::new(
        db_pool.clone(),
        &options.paths.data_dir,
        source_manager.clone(),
        plugin_manager.clone(),
    );
    if let Err(err) = marketplace.ensure_default_repo().await {
        warn!(error = %err, "Failed to seed default waluna-extensions marketplace repository");
    }
    let mkt_startup = marketplace.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        let _ = mkt_startup.check_updates_on_startup().await;
    });
    crate::infra::library::anilist_sync::spawn_anilist_sync_worker(db_pool.clone());

    let room_manager = RoomManager::new_with_cosmetics(
        profile_manager.clone(),
        cosmetics_manager.clone(),
    );
    let ost_manager = OstManager::new(db_pool.clone(), options.paths.cache_dir.clone());

    Ok(CoreState {
        config: options.config,
        paths: options.paths,
        db_pool,
        profile_manager,
        cosmetics_manager,
        ost_manager,
        room_manager,
        source_manager,
        library_manager,
        plugin_manager,
        plugin_ui_registry,
        profile_avatar_registry,
        profile_banner_registry,
        profile_pack_sync,
        observability: std::sync::Arc::clone(crate::observability::manager()),
        marketplace,
    })
}

fn spawn_extension_hot_reload_watcher(
    source_manager: SourceManager,
    plugin_manager: PluginManager,
    source_dirs: Vec<PathBuf>,
    plugin_dirs: Vec<PathBuf>,
) {
    tokio::spawn(async move {
        let mut last_sources_fp = snapshot_extension_dirs(&source_dirs, &["js", "json"]);
        let mut last_plugins_fp = snapshot_extension_dirs(&plugin_dirs, &["lua", "json"]);
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(2));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        // Skip immediate first tick.
        ticker.tick().await;

        loop {
            ticker.tick().await;
            let s_dirs = source_dirs.clone();
            let p_dirs = plugin_dirs.clone();
            let Ok((next_sources_fp, next_plugins_fp)) = tokio::task::spawn_blocking(move || {
                (
                    snapshot_extension_dirs(&s_dirs, &["js", "json"]),
                    snapshot_extension_dirs(&p_dirs, &["lua", "json"]),
                )
            })
            .await
            else {
                continue;
            };

            if next_sources_fp != last_sources_fp {
                last_sources_fp = next_sources_fp;
                if let Err(err) = source_manager.reload_sources().await {
                    warn!(error = %err.message, "Hot-reload of JS sources failed");
                }
            }
            if next_plugins_fp != last_plugins_fp {
                last_plugins_fp = next_plugins_fp;
                let report = plugin_manager.load_installed().await;
                if !report.errors.is_empty() {
                    warn!(errors = ?report.errors, "Hot-reload of Lua plugins reported errors");
                }
            }
        }
    });
}

fn snapshot_extension_dirs(dirs: &[PathBuf], exts: &[&str]) -> Vec<(PathBuf, u64, u128)> {
    let mut entries = Vec::new();
    for dir in dirs {
        collect_extension_entries(dir, exts, 0, &mut entries);
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));
    entries
}

fn collect_extension_entries(
    dir: &std::path::Path,
    exts: &[&str],
    depth: u8,
    out: &mut Vec<(PathBuf, u64, u128)>,
) {
    if depth > 2 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            collect_extension_entries(&path, exts, depth + 1, out);
        } else if meta.is_file() {
            let ext_ok = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| exts.iter().any(|allowed| e.eq_ignore_ascii_case(allowed)));
            if !ext_ok {
                continue;
            }
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            out.push((path, meta.len(), mtime));
        }
    }
}

fn spawn_plugin_startup(
    plugin_manager: PluginManager,
    pack_sync: crate::plugins::services::ProfilePackSyncService,
    db_pool: db::DbPool,
    desktop: bool,
) {
    let handle = tokio::runtime::Handle::current();
    tokio::task::spawn_blocking(move || {
        handle.block_on(start_plugin_runtime(plugin_manager, pack_sync, db_pool, desktop));
    });
}

async fn start_plugin_runtime(
    plugin_manager: PluginManager,
    pack_sync: crate::plugins::services::ProfilePackSyncService,
    db_pool: db::DbPool,
    desktop: bool,
) {
    let startup = crate::perf::TaskSpan::from_spec(
        crate::observability::TaskSpec::new("startup.plugins", "Inicializar plugins")
            .criticality(crate::observability::TaskCriticality::Deferred),
    );
    let startup_id = startup.id().unwrap_or_default().to_string();
    let report = {
        let _task = crate::perf::TaskSpan::from_spec(
            crate::observability::TaskSpec::new(
                "startup.plugin_manifests",
                "Carregar manifests de plugins",
            )
            .parent(startup_id),
        );
        plugin_manager.load_installed().await
    };
    if !report.errors.is_empty() {
        warn!(errors = ?report.errors, "Some plugins failed to load");
    }
    let ctx = PluginContext::app_start(env!("CARGO_PKG_VERSION"), desktop);
    let _ = plugin_manager
        .emit_hook("on_plugin_loaded", ctx.clone(), json!({}))
        .await;
    let _ = plugin_manager
        .emit_hook("on_app_start", ctx, json!({}))
        .await;
    plugin_manager.start_scheduler();
    if handlers::settings::load_cosmetics_settings(&db_pool)
        .await
        .enable_profile_cosmetics
    {
        pack_sync.sync_startup_packs(&plugin_manager).await;
    }
}

fn build_system_routes(state: &CoreState) -> Router {
    let mut r = Router::new();
    r = r.route("/", get(handlers::config::health_check));
    r = r.route("/health", get(handlers::config::health_check));
    r = r.route(
        "/server/logs",
        get(handlers::config::get_server_logs).delete(handlers::config::clear_server_logs),
    );
    r = r.route("/ws", get(handlers::ws::websocket_handler));
    r = r.route("/native/playback-ticket", post(handlers::native::playback_ticket));
    r = r.route("/api/native/playback-ticket", post(handlers::native::playback_ticket));
    r = r.route("/images/proxy", get(handlers::images::proxy_image));
    r = r.route("/api/images/proxy", get(handlers::images::proxy_image));
    r = r.route("/api", any(api_root_compat_redirect));
    r = r.route("/api/*path", any(api_compat_redirect));
    r = r.route("/config", get(handlers::config::get_config));
    r = r.route("/config/api-keys/status", get(handlers::config::get_api_key_status));
    r = r.route(
        "/config/api-keys",
        axum::routing::put(handlers::config::update_api_keys).with_state(state.clone()),
    );
    r = r.route("/config/test_api_key", post(handlers::config::test_api_key));
    r = r.nest("/app", handlers::settings::settings_router(state.clone()));
    r = r.route("/cache/clear", post(handlers::anime::clear_cache));
    r = r.route("/cache/stats", get(handlers::anime::cache_stats));
    r = r.route("/system/analytics", get(handlers::observability::analytics));
    r = r.route("/system/diagnostics", get(handlers::observability::export));
    r = r.route(
        "/system/disk-space",
        get(handlers::setup::get_disk_space).with_state(state.clone()),
    );
    r = r.route(
        "/setup/status",
        get(handlers::setup::get_setup_status).with_state(state.clone()),
    );
    r = r.route(
        "/setup/complete",
        post(handlers::setup::complete_setup).with_state(state.clone()),
    );
    r = r.route("/anilist/callback", get(anilist_oauth_callback_page));
    r
}

fn build_anime_routes() -> Router {
    let mut r = Router::new();
    r = r.route("/anime/search", get(handlers::anime::search_anime));
    r = r.route("/anime/trending", get(handlers::anime::get_trending));
    r = r.route("/anime/upcoming", get(handlers::anime::get_upcoming));
    r = r.route("/anime/season", get(handlers::anime::get_season));
    r = r.route("/anime/alltime", get(handlers::anime::get_alltime));
    r = r.route("/anime/calendar", get(handlers::anime::get_calendar));
    r = r.route("/anime/genres", get(handlers::anime::get_genres));
    r = r.route("/anime/character/:id", get(handlers::anime::get_character_detail));
    r = r.route("/anime/staff/:id", get(handlers::anime::get_staff_detail));
    r = r.route("/anime/studio/:id", get(handlers::anime::get_studio_detail));
    r = r.route("/anime/media-preview/:id", get(handlers::anime::get_anime_preview));
    r = r.route("/anime/:id", get(handlers::anime::get_anime_detail));
    r = r.route(
        "/anime/:id/recommendations",
        get(handlers::recommendations::get_recommendations),
    );
    r = r.route("/anime/:id/episodes", get(handlers::anime::get_episodes));
    r
}

fn build_torrent_routes() -> Router {
    let mut r = Router::new();
    r = r.route("/torrent/start", post(handlers::torrent::start_download));
    r = r.route("/torrent/status", get(handlers::torrent::status));
    r = r.route("/torrent/stop", post(handlers::torrent::stop_download));
    r = r.route("/torrent/list", get(handlers::torrent::list_files));
    r = r.route("/torrent/files/:id", get(handlers::torrent::get_torrent_files));
    r = r.route("/torrent/seed", get(handlers::torrent::seed_list));
    r = r.route("/torrent/peers/:id", get(handlers::torrent::get_peers));
    r = r.route("/torrents/:id/pause", post(handlers::torrent::torrent_pause));
    r = r.route("/torrents/:id/start", post(handlers::torrent::torrent_start));
    r = r.route(
        "/torrents/:id/update_only_files",
        post(handlers::torrent::torrent_update_only_files),
    );
    r = r.route(
        "/torrents/:id/stream/:file_id",
        get(handlers::stream::stream_by_file).head(handlers::stream::stream_head_by_file),
    );
    r = r.route(
        "/stream",
        get(handlers::stream::stream).head(handlers::stream::stream_head),
    );
    r
}

async fn build_router(state: CoreState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin, _| {
            origin
                .to_str()
                .is_ok_and(handlers::ws::is_allowed_origin_str)
        }))
        .allow_methods(AllowMethods::mirror_request())
        .allow_headers(AllowHeaders::mirror_request())
        .allow_credentials(true);
    let cache_static_dir = infra::cache::CacheManager::global().paths().base.clone();
    let source_manager = state.source_manager.clone();
    let profile_manager = state.profile_manager.clone();
    let cosmetics_manager = state.cosmetics_manager.clone();
    let library_manager = state.library_manager.clone();
    let plugin_manager = state.plugin_manager.clone();
    let profile_avatar_registry = state.profile_avatar_registry.clone();
    let profile_banner_registry = state.profile_banner_registry.clone();
    let profile_pack_sync = state.profile_pack_sync.clone();
    let torrent_provider_routes = Router::new()
        .route("/nyaa", get(handlers::torrent_provider::search_nyaa_compat))
        .route("/torrent/search", get(handlers::torrent_provider::search))
        .route(
            "/torrent/releases",
            get(handlers::torrent_provider::releases),
        )
        .route(
            "/torrent/details/:provider/:id",
            get(handlers::torrent_provider::details),
        )
        .route(
            "/torrent/provider/config",
            get(handlers::torrent_provider::get_provider_config)
                .patch(handlers::torrent_provider::update_provider_config),
        )
        .route(
            "/torrent/provider/test",
            post(handlers::torrent_provider::test_nekobt_connection),
        )
        .with_state(state.clone());

    let mut app = Router::new();
    app = app.merge(torrent_provider_routes);
    app = app.merge(build_system_routes(&state));
    app = app.merge(build_anime_routes());
    app = app.merge(build_torrent_routes());
    app = app.nest(
        "/sources",
        handlers::sources::sources_router(source_manager),
    );
    app = app.nest(
        "/api/v1/cosmetics",
        handlers::cosmetics::cosmetics_router(cosmetics_manager.clone()),
    );
    app = app.nest(
        "/api/v1/ost",
        handlers::ost::ost_router(state.ost_manager.clone()),
    );
    let profiles_routes = handlers::profiles::profiles_router(
        profile_manager,
        cosmetics_manager,
        profile_avatar_registry,
        profile_banner_registry,
        profile_pack_sync,
        plugin_manager.clone(),
    );
    app = app.nest("/profiles", profiles_routes.clone());
    app = app.nest("/api/v1/profiles", profiles_routes);
    app = app.nest("/rooms", handlers::rooms::rooms_router(state.room_manager.clone()));
    app = app.nest(
        "/library",
        handlers::library::library_router(library_manager),
    );
    app = app.nest(
        "/plugins",
        handlers::plugins::plugins_router(plugin_manager),
    );
    app = app.nest(
        "/marketplace",
        handlers::marketplace::marketplace_router(state.marketplace.clone()),
    );
    app = app.nest(
        "/extensions",
        handlers::extensions::extensions_router(state.marketplace.clone()),
    );
    app = app.nest("/playground", handlers::playground::playground_router(state.clone()));
    app = app.nest("/debug", handlers::debug::debug_router(state));
    app = app.nest_service("/cache", ServeDir::new(cache_static_dir));
    app = app.layer(middleware::from_fn(log_http_requests));
    app = app.layer(cors);
    app
}

async fn api_root_compat_redirect(uri: Uri) -> Redirect {
    redirect_preserving_query("/", &uri)
}

async fn api_compat_redirect(Path(path): Path<String>, uri: Uri) -> Redirect {
    let clean = path.trim_start_matches('/');
    redirect_preserving_query(&format!("/{clean}"), &uri)
}

fn redirect_preserving_query(path: &str, uri: &Uri) -> Redirect {
    let mut target = path.to_string();
    if let Some(query) = uri.query() {
        target.push('?');
        target.push_str(query);
    }
    Redirect::temporary(&target)
}

fn plugin_settings_defaults(options: &CoreOptions) -> serde_json::Value {
    let _ = options;
    crate::api::handlers::settings::default_settings()
}

fn record_connected_client_if_new(ip: IpAddr) {
    use std::collections::HashSet;
    use std::sync::{Mutex, OnceLock};
    static SEEN: OnceLock<Mutex<HashSet<IpAddr>>> = OnceLock::new();
    let set = SEEN.get_or_init(|| Mutex::new(HashSet::new()));
    let is_new = set.lock().map(|mut g| g.insert(ip)).unwrap_or(false);
    if is_new {
        let label = if ip.is_loopback() {
            "Cliente local conectado (127.0.0.1)".to_string()
        } else {
            format!("Cliente conectado ({ip})")
        };
        crate::human_logs::emit_human_log(crate::human_logs::HumanLogTag::NET, label);
    }
}

fn emit_human_http_log(path: &str, status: u16, duration_ms: u64) {
    use crate::human_logs::{emit_human_log, HumanLogTag};
    if path == "/health" || path == "/" || path == "/server/logs" || path.starts_with("/images/") || path.starts_with("/api/images/") {
        return;
    }
    if status >= 500 {
        emit_human_log(
            HumanLogTag::ERR,
            format!("Erro interno em {path} (HTTP {status})"),
        );
        return;
    }
    if let Some(rest) = path.strip_prefix("/sources/") {
        let parts: Vec<&str> = rest.split('/').collect();
        if parts.len() >= 2 {
            let source_id = parts[0];
            match parts[1] {
                "search" | "candidates" => {
                    emit_human_log(
                        HumanLogTag::SRC,
                        format!("Busca em {source_id} concluída ({duration_ms}ms)"),
                    );
                }
                "episodes" => {
                    emit_human_log(
                        HumanLogTag::SRC,
                        format!("Episódios de {source_id} carregados ({duration_ms}ms)"),
                    );
                }
                "resolve" | "streams" => {
                    let tag = if status < 400 { HumanLogTag::SRC } else { HumanLogTag::WARN };
                    emit_human_log(
                        tag,
                        format!("Stream de {source_id} resolvido ({duration_ms}ms)"),
                    );
                }
                "auth" => {
                    let tag = if status < 400 { HumanLogTag::OK } else { HumanLogTag::WARN };
                    emit_human_log(
                        tag,
                        format!("Autenticação de {source_id} atualizada"),
                    );
                }
                _ => {}
            }
        }
    } else if path == "/sources/search" {
        emit_human_log(
            HumanLogTag::SRC,
            format!("Busca global nas sources concluída ({duration_ms}ms)"),
        );
    } else if path.starts_with("/library/progress") && status < 400 {
        emit_human_log(HumanLogTag::INFO, "Progresso da biblioteca sincronizado");
    } else if path.starts_with("/anime/search") && status >= 400 {
        emit_human_log(HumanLogTag::ERR, "Falha ao atualizar catálogo");
    }
}

async fn log_http_requests(
    req: Request,
    next: middleware::Next,
) -> axum::response::Response {
    let mut remote_ip_opt: Option<IpAddr> = None;
    if let Some(ConnectInfo(remote)) = req.extensions().get::<ConnectInfo<SocketAddr>>() {
        if !is_private_ip(remote.ip()) {
            return (StatusCode::FORBIDDEN, "Private LAN clients only").into_response();
        }
        remote_ip_opt = Some(remote.ip());
    }
    if let Some(ip) = remote_ip_opt {
        record_connected_client_if_new(ip);
    }
    let method = req.method().to_string();
    let path = req.uri().path().to_string();
    let operation_id = req
        .headers()
        .get("x-waluna-operation-id")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 128
                && value
                    .chars()
                    .all(|character| character.is_ascii_alphanumeric() || "-_".contains(character))
        })
        .map(ToOwned::to_owned);
    let should_skip_log = path == "/health"
        || path == "/"
        || path.starts_with("/system/");
    let should_sample_request = !should_skip_log && !is_high_frequency_data_path(&path);
    let observed_task = classify_control_operation(&path).map(|(category, label)| {
        let mut spec = crate::observability::TaskSpec::new(category, label).message(label);
        if let Some(operation_id) = operation_id.as_ref() {
            spec = spec
                .id(format!("http.request:{operation_id}"))
                .correlation_id(operation_id);
        }
        crate::observability::manager().start_task(spec)
    });
    let observed_task_id = observed_task.as_ref().map(|task| task.id().to_string());
    let start = std::time::Instant::now();
    let response_future = next.run(req);
    let mut response = if let Some(operation_id) = operation_id.as_ref() {
        crate::observability::scope_operation(
            operation_id.clone(),
            observed_task_id,
            response_future,
        )
        .await
    } else {
        response_future.await
    };
    let duration_ms = start.elapsed().as_millis() as u64;
    let status = response.status().as_u16();
    emit_human_http_log(&path, status, duration_ms);
    let response_bytes = response
        .headers()
        .get(axum::http::header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());

    if let Some(task) = observed_task {
        if status < 400 {
            task.complete();
        } else {
            task.fail(format!("HTTP {status}"));
        }
    }
    if let Some(operation_id) = operation_id.as_ref() {
        if let Ok(value) = axum::http::HeaderValue::from_str(operation_id) {
            response
                .headers_mut()
                .insert("x-waluna-operation-id", value);
        }
    }

    if should_sample_request {
        let provider = path
            .trim_start_matches('/')
            .split('/')
            .next()
            .filter(|value| !value.is_empty())
            .unwrap_or("root")
            .to_string();
        crate::observability::manager().record_request(crate::observability::RequestSample {
            timestamp: chrono::Utc::now(),
            provider,
            method: method.clone(),
            endpoint: crate::observability::sanitize_endpoint(&path),
            duration_ms,
            status,
            response_bytes,
            cache: response
                .headers()
                .get("x-cache")
                .and_then(|value| value.to_str().ok())
                .map(ToOwned::to_owned),
            retry: 0,
            error: (status >= 400).then(|| format!("HTTP {status}")),
            task_id: None,
            correlation_id: operation_id.clone(),
        });
    }

    response
}

fn is_high_frequency_data_path(path: &str) -> bool {
    path == "/ws"
        || path == "/stream"
        || path.starts_with("/images/")
        || path.starts_with("/api/images/")
        || path.starts_with("/api/v1/cosmetics/assets/")
        || path.starts_with("/api/v1/cosmetics/custom/")
        || path.starts_with("/api/v1/ost/stream/")
        || path.starts_with("/rooms/media/")
        || path.starts_with("/api/rooms/media/")
        || (path.starts_with("/torrents/") && path.contains("/stream/"))
        || path.contains("/proxy/")
}

async fn anilist_oauth_callback_page() -> impl IntoResponse {
    const HTML: &str = r#"<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Waluna — AniList</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif}
    .card{max-width:360px;padding:24px 28px;border-radius:16px;background:#101013;text-align:center}
    h1{margin:0 0 8px;font-size:16px;font-weight:600}
    p{margin:0;font-size:13px;color:#a1a1aa;line-height:1.45}
  </style>
</head>
<body>
  <div class="card">
    <h1 id="t">Conectando ao Waluna...</h1>
    <p id="m">Concluindo autenticação com o AniList.</p>
  </div>
  <script>
    (async function(){
      var t = document.getElementById('t');
      var m = document.getElementById('m');
      try {
        var params = new URLSearchParams((location.hash || '').replace(/^#/, ''));
        var token = params.get('access_token');
        var expiresIn = Number(params.get('expires_in') || 0);
        if (!token) {
          t.textContent = 'Autorização não concluída';
          m.textContent = params.get('error_description') || params.get('error') || 'Nenhum token recebido.';
          return;
        }
        var activeRes = await fetch('/profiles/active');
        var activeJson = await activeRes.json();
        var pid = (activeJson && activeJson.data && activeJson.data.id) || 'default';
        var body = {
          accessToken: token,
          tokenExpiresAt: expiresIn > 0 ? Date.now() + expiresIn * 1000 : null,
          syncDirection: 'both'
        };
        var saveRes = await fetch('/profiles/' + encodeURIComponent(pid) + '/anilist-sync/auth', {
          method: 'POST',
          headers: {'content-type':'application/json'},
          body: JSON.stringify(body)
        });
        var saveJson = await saveRes.json();
        if (saveRes.ok && saveJson && saveJson.ok) {
          t.textContent = 'AniList conectado';
          m.textContent = 'Você já pode fechar esta janela e voltar ao Waluna.';
          setTimeout(function(){ window.close(); }, 900);
        } else {
          t.textContent = 'Falha ao conectar';
          m.textContent = (saveJson && saveJson.error) || 'Não foi possível validar o token.';
        }
      } catch (e) {
        t.textContent = 'Erro ao conectar';
        m.textContent = String(e || 'Erro inesperado');
      }
    })();
  </script>
</body>
</html>"#;
    (
        StatusCode::OK,
        [(
            axum::http::header::CONTENT_TYPE,
            "text/html; charset=utf-8",
        )],
        HTML,
    )
}

fn classify_control_operation(path: &str) -> Option<(&'static str, &'static str)> {
    if matches!(
        path,
        "/anime/search"
            | "/anime/trending"
            | "/anime/upcoming"
            | "/anime/season"
            | "/anime/alltime"
            | "/anime/genres"
    ) {
        return Some(("catalog.load", "Carregar catálogo"));
    }
    if path == "/anime/calendar" {
        return Some(("calendar.load", "Carregar calendário"));
    }
    if path
        .strip_prefix("/anime/")
        .and_then(|anime_path| anime_path.split('/').next())
        .is_some_and(|id| id.parse::<i32>().is_ok())
    {
        return Some(("metadata.details", "Carregar detalhes do anime"));
    }
    if path.starts_with("/torrent/search") || path == "/nyaa" {
        return Some(("torrent.search", "Buscar torrents"));
    }
    if path.starts_with("/torrent/releases") {
        return Some(("torrent.releases", "Carregar lançamentos"));
    }
    if path.starts_with("/calendar") {
        return Some(("calendar.load", "Carregar calendário"));
    }
    None
}

#[cfg(test)]
mod native_api_tests {
    use super::*;
    use axum::Json;

    #[test]
    fn only_active_media_data_paths_are_excluded_from_request_metrics() {
        assert!(is_high_frequency_data_path("/torrents/abc/stream/1"));
        assert!(is_high_frequency_data_path("/sources/fire/proxy/id/playlist.m3u8"));
        assert!(is_high_frequency_data_path("/stream"));
        assert!(!is_high_frequency_data_path("/torrents/abc"));
    }

    #[test]
    fn observability_classifies_catalog_details_and_torrent_independently() {
        assert_eq!(
            classify_control_operation("/anime/trending"),
            Some(("catalog.load", "Carregar catálogo"))
        );
        assert_eq!(
            classify_control_operation("/anime/21"),
            Some(("metadata.details", "Carregar detalhes do anime"))
        );
        assert_eq!(
            classify_control_operation("/torrent/search"),
            Some(("torrent.search", "Buscar torrents"))
        );
    }

    #[tokio::test]
    async fn dispatches_json_control_routes_without_tcp() {
        let native = NativeApiRouter {
            router: Router::new().route(
                "/health",
                get(|| async { Json(serde_json::json!({ "ok": true })) }),
            ),
        };

        let response = native
            .request(NativeApiRequest {
                method: "GET".to_string(),
                path: "/health".to_string(),
                headers: HashMap::new(),
                body: None,
            })
            .await
            .expect("native response");

        assert_eq!(response.status, 200);
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&response.body).unwrap(),
            serde_json::json!({ "ok": true })
        );
    }

    #[tokio::test]
    async fn dispatches_metadata_key_test_route_with_json_response() {
        let native = NativeApiRouter {
            router: Router::new().route(
                "/config/test_api_key",
                post(handlers::config::test_api_key),
            ),
        };
        let response = native
            .request(NativeApiRequest {
                method: "POST".to_string(),
                path: "/config/test_api_key".to_string(),
                headers: [("content-type".to_string(), "application/json".to_string())]
                    .into_iter()
                    .collect(),
                body: Some(r#"{"provider":"unknown","key":"test-key"}"#.to_string()),
            })
            .await
            .expect("metadata key test response");

        assert_eq!(response.status, 200);
        let body: serde_json::Value = serde_json::from_str(&response.body).unwrap();
        assert_eq!(body["ok"], false);
        assert!(body["error"].is_string());
    }

    #[tokio::test]
    async fn cosmetics_v1_routes_take_precedence_over_api_compat_redirect() {
        let n: u64 = rand::random();
        let temp_dir = std::env::temp_dir().join(format!("waluna_routes_test_{n:016x}"));
        std::fs::create_dir_all(&temp_dir).expect("create tempdir");
        let pool = db::init_pool(&temp_dir.join("routes.db"))
            .await
            .expect("init pool");
        let mgr = CosmeticsManager::new(
            pool,
            temp_dir.join("cache"),
            temp_dir.join("data"),
        );
        let router = Router::new()
            .route("/api", any(api_root_compat_redirect))
            .route("/api/*path", any(api_compat_redirect))
            .nest("/api/v1/cosmetics", handlers::cosmetics::cosmetics_router(mgr));

        let req = axum::http::Request::builder()
            .method("GET")
            .uri("/api/v1/cosmetics/packs")
            .body(Body::empty())
            .unwrap();
        let resp = router.oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body = resp.into_body().collect().await.unwrap().to_bytes();
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["ok"], true);
        assert_eq!(json["enabled"], true);
        assert!(is_native_control_route("/api/v1/cosmetics/packs", &Method::GET));
        assert!(!is_native_control_route("/api/v1/cosmetics/assets/abc", &Method::GET));
        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[tokio::test]
    async fn rejects_binary_media_routes_from_json_ipc() {
        let native = NativeApiRouter {
            router: Router::new(),
        };
        let error = native
            .request(NativeApiRequest {
                method: "GET".to_string(),
                path: "/torrents/id/stream/0".to_string(),
                headers: HashMap::new(),
                body: None,
            })
            .await
            .expect_err("media must not cross JSON IPC");
        assert!(error
            .to_string()
            .contains("not available through native IPC"));
    }
}
