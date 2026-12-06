use axum::body::Body;
use axum::extract::{ConnectInfo, Path, Request};
use axum::http::{Method, Uri};
use axum::response::Redirect;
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
use tokio::net::TcpListener;
use tower::ServiceExt;
use tower_http::cors::{AllowHeaders, AllowMethods, AllowOrigin, CorsLayer};
use tower_http::services::ServeDir;
use tracing::{info, warn};

use crate::api::handlers;
use crate::config::AppConfig;
use crate::db;
use crate::infra::{self, LibraryManager, ProfileManager, SourceManager};
use crate::network::{bind_first_free_loopback, inspect_common_local_urls, PortInspectionReport};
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

#[derive(Debug, Clone)]
pub struct CoreOptions {
    pub config: AppConfig,
    pub paths: CoreRuntimePaths,
    pub desktop: bool,
    pub allow_port_fallback: bool,
}

const MAX_NATIVE_API_BODY_BYTES: usize = 8 * 1024 * 1024;

#[derive(Clone)]
pub struct CoreServerHandle {
    pub addr: SocketAddr,
    pub api_url: String,
    pub port_report: PortInspectionReport,
    pub native_api: NativeApiRouter,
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
    pub source_manager: SourceManager,
    pub library_manager: LibraryManager,
    pub plugin_manager: PluginManager,
    pub profile_avatar_registry: crate::plugins::services::ProfileAvatarRegistry,
    pub observability: std::sync::Arc<crate::observability::ObservabilityManager>,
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
}

impl CoreOptions {
    pub fn web(config: AppConfig) -> Self {
        Self {
            paths: CoreRuntimePaths::from_config(&config),
            config,
            desktop: false,
            allow_port_fallback: false,
        }
    }

    pub fn desktop(mut config: AppConfig, paths: CoreRuntimePaths) -> Self {
        config.server.host = "127.0.0.1".to_string();
        config.cache.base_dir = paths.cache_dir.to_string_lossy().to_string();
        config.cache.downloads_dir = paths
            .cache_dir
            .join("downloads")
            .to_string_lossy()
            .to_string();
        config.cache.hls_dir = paths.cache_dir.join("hls").to_string_lossy().to_string();
        config.cache.subtitles_dir = paths
            .cache_dir
            .join("subtitles")
            .to_string_lossy()
            .to_string();

        Self {
            config,
            paths,
            desktop: true,
            allow_port_fallback: true,
        }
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

pub async fn serve_integrated_http(options: CoreOptions) -> anyhow::Result<()> {
    let (listener, mut options, port_report) = bind_listener(options).await?;
    let addr = listener.local_addr()?;
    let api_url = format!(
        "http://{}:{}",
        if addr.ip().is_unspecified() {
            "127.0.0.1".to_string()
        } else {
            addr.ip().to_string()
        },
        addr.port()
    );
    std::env::set_var("WALUNA_API_URL", &api_url);
    options.config.server.host = addr.ip().to_string();
    options.config.server.port = addr.port();
    let app = build_router(initialize_core(options).await?).await;
    info!(?port_report, "Waluna core HTTP port inspection");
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

pub async fn spawn_integrated_http(options: CoreOptions) -> anyhow::Result<CoreServerHandle> {
    crate::observability::manager().set_desktop(options.desktop);
    let (listener, mut options, port_report) = bind_listener(options).await?;
    let addr = listener.local_addr()?;
    let api_url = format!("http://{}", addr);
    std::env::set_var("WALUNA_API_URL", &api_url);
    options.config.server.host = addr.ip().to_string();
    options.config.server.port = addr.port();
    let app = build_router(initialize_core(options).await?).await;
    let native_api = NativeApiRouter {
        router: app.clone(),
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

    info!(?port_report, "Waluna core HTTP port inspection");
    info!(%api_url, "Waluna core HTTP spawned");

    Ok(CoreServerHandle {
        addr,
        api_url,
        port_report,
        native_api,
    })
}

fn is_native_control_route(path: &str, _method: &Method) -> bool {
    if path == "/ws"
        || path == "/stream"
        || path.starts_with("/pair")
        || path.starts_with("/images/")
        || path.starts_with("/api/images/")
        || path.contains("/stream/")
        || path.contains("/proxy/")
        || path.contains("/assets/")
        || path.contains("/avatars/")
    {
        return false;
    }

    if path.starts_with("/cache/") {
        return matches!(path, "/cache/clear" | "/cache/stats");
    }

    [
        "/health",
        "/anime/",
        "/anime",
        "/torrent/",
        "/torrents",
        "/sources",
        "/profiles",
        "/library",
        "/plugins",
        "/app/",
        "/config",
        "/debug/",
        "/system/",
        "/desktop/",
        "/stats",
        "/dht/",
        "/rust_log",
        "/nyaa",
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

async fn bind_listener(
    options: CoreOptions,
) -> anyhow::Result<(TcpListener, CoreOptions, PortInspectionReport)> {
    let requested = options.requested_addr()?;
    if options.desktop {
        let (listener, report) =
            bind_first_free_loopback(requested.port(), options.allow_port_fallback).await?;
        return Ok((listener, options, report));
    }

    match TcpListener::bind(requested).await {
        Ok(listener) => {
            let port_report = inspect_common_local_urls(Some(requested.port()), requested.port());
            Ok((listener, options, port_report))
        }
        Err(err) if options.allow_port_fallback => {
            warn!(
                addr = %requested,
                error = %err,
                "Requested Waluna desktop API port is unavailable, falling back to a free loopback port"
            );
            let fallback = SocketAddr::from((IpAddr::from([127, 0, 0, 1]), 0));
            let listener = TcpListener::bind(fallback).await?;
            let addr = listener.local_addr()?;
            let port_report = inspect_common_local_urls(Some(addr.port()), requested.port());
            Ok((listener, options, port_report))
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
    match db::load_observability_history(&db_pool).await {
        Ok((durations, sessions)) => {
            crate::observability::manager().restore_history(durations, sessions);
        }
        Err(error) => tracing::debug!(%error, "Observability history load skipped"),
    }
    crate::observability::start_persistence(db_pool.clone());

    let profile_manager = ProfileManager::new_with_pool(db_pool.clone());
    {
        let _task = crate::perf::TaskSpan::from_spec(
            crate::observability::TaskSpec::new("startup.profiles", "Carregar perfis")
                .parent(startup_id.clone()),
        );
        migrate_legacy_profiles(&profile_manager).await;
        profile_manager
            .initialize_or_default()
            .await
            .map_err(|e| anyhow::anyhow!("Failed to initialize profiles: {}", e))?;
    }

    let source_manager = match &options.paths.sources_dir {
        Some(sources_dir) => SourceManager::with_profiles_pool_and_paths(
            profile_manager.clone(),
            Some(db_pool.clone()),
            sources_dir.clone(),
        ),
        None => {
            SourceManager::with_profiles_and_pool(profile_manager.clone(), Some(db_pool.clone()))
        }
    };
    let library_manager = LibraryManager::new_with_pool(db_pool.clone(), profile_manager.clone());

    tokio::try_join!(
        async {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new("startup.sources", "Carregar sources")
                    .parent(startup_id.clone()),
            );
            source_manager
                .initialize_or_default("sources/index.json")
                .await
                .map_err(|e| anyhow::anyhow!("Failed to initialize sources: {}", e))
        },
        async {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new("startup.library", "Carregar biblioteca")
                    .parent(startup_id.clone()),
            );
            migrate_legacy_library(&library_manager, &profile_manager).await;
            library_manager
                .initialize_or_default()
                .await
                .map_err(|e| anyhow::anyhow!("Failed to initialize library: {}", e))
        }
    )?;

    let legacy_cache_dir = options.paths.cache_dir.clone();
    let maintenance_profiles = profile_manager.clone();
    let maintenance_startup_id = startup_id.clone();
    tokio::spawn(async move {
        {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new("startup.cache_cleanup", "Verificar cache legado")
                    .parent(maintenance_startup_id.clone())
                    .criticality(crate::observability::TaskCriticality::Deferred),
            );
            if let Err(error) = tokio::task::spawn_blocking(move || {
                remove_legacy_api_cache_dirs(&legacy_cache_dir)
            })
            .await
            .unwrap_or_else(|err| Err(std::io::Error::other(err)))
            {
                tracing::debug!(%error, "Legacy API cache cleanup skipped");
            }
        }
        {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new("startup.cache_prune", "Manter cache persistente")
                    .parent(maintenance_startup_id.clone())
                    .criticality(crate::observability::TaskCriticality::Deferred),
            );
            crate::infra::external::metadata_cache::prune_legacy_versions().await;
            let stale_window = crate::infra::external::metadata_cache::MetadataCacheTtls::load().stale;
            if let Err(error) = db::cache_prune_older_than(stale_window).await {
                tracing::debug!(%error, "SQLite cache pruning skipped");
            }
        }
        {
            let _task = crate::perf::TaskSpan::from_spec(
                crate::observability::TaskSpec::new(
                    "startup.source_sessions",
                    "Migrar sessões de sources",
                )
                .parent(maintenance_startup_id)
                .criticality(crate::observability::TaskCriticality::Deferred),
            );
            migrate_legacy_source_sessions(&maintenance_profiles).await;
        }
    });

    let hook_bus = HookBus::default();
    let plugin_config = PluginConfig::from_env();
    let plugin_event_bus = PluginEventBus::from_config(&plugin_config);
    let player_state_provider = PlayerStateProvider::new();
    let profile_avatar_registry = crate::plugins::services::ProfileAvatarRegistry::new();
    let plugin_ui_registry = crate::plugins::services::PluginUiRegistry::new();
    let plugin_scheduler =
        crate::plugins::services::PluginScheduler::new(options.paths.plugin_storage_dir.clone());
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

    let services = PluginRuntimeServices::new()
        .with_events(plugin_event_bus.clone())
        .with_player_state(player_state_provider.clone())
        .with_discord(discord_rpc.clone())
        .with_profiles(profile_manager.clone())
        .with_profile_avatars(profile_avatar_registry.clone())
        .with_library(library_manager.clone())
        .with_sources(source_manager.clone())
        .with_settings(plugin_settings)
        .with_ui_registry(plugin_ui_registry)
        .with_scheduler(plugin_scheduler);

    let plugin_manager = PluginManager::new(
        options.paths.plugins_dir.clone(),
        options.paths.plugin_storage_dir.clone(),
        options.paths.plugin_log_dir.clone(),
        hook_bus,
    )
    .with_services(services)
    .with_config(plugin_config)
    .with_bundled_dir(options.paths.bundled_plugins_dir.clone());
    if options.desktop {
        spawn_plugin_startup(plugin_manager.clone(), options.desktop);
    } else {
        start_plugin_runtime(plugin_manager.clone(), options.desktop).await;
    }

    Ok(CoreState {
        config: options.config,
        paths: options.paths,
        db_pool,
        profile_manager,
        source_manager,
        library_manager,
        plugin_manager,
        profile_avatar_registry,
        observability: std::sync::Arc::clone(crate::observability::manager()),
    })
}

fn remove_legacy_api_cache_dirs(cache_dir: &std::path::Path) -> std::io::Result<()> {
    for name in ["metadata", "tmdb", "recommendations"] {
        let path = cache_dir.join(name);
        if path.is_dir() {
            std::fs::remove_dir_all(path)?;
        }
    }
    Ok(())
}

fn spawn_plugin_startup(plugin_manager: PluginManager, desktop: bool) {
    let handle = tokio::runtime::Handle::current();
    tokio::task::spawn_blocking(move || {
        handle.block_on(start_plugin_runtime(plugin_manager, desktop));
    });
}

async fn start_plugin_runtime(plugin_manager: PluginManager, desktop: bool) {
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
    let library_manager = state.library_manager.clone();
    let plugin_manager = state.plugin_manager.clone();
    let profile_avatar_registry = state.profile_avatar_registry.clone();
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

    Router::new()
        .merge(torrent_provider_routes)
        .route("/", get(handlers::config::health_check))
        .route("/health", get(handlers::config::health_check))
        .route("/ws", get(handlers::ws::websocket_handler))
        .route("/pair", get(handlers::pair::pair_page))
        .route("/pair/session", post(handlers::pair::create_pair_session))
        .route("/pair/claim", post(handlers::pair::claim_pair_session))
        .route("/pair/devices", get(handlers::pair::list_devices))
        .route(
            "/pair/devices/revoke-all",
            post(handlers::pair::revoke_all_devices),
        )
        .route(
            "/pair/devices/:id/revoke",
            post(handlers::pair::revoke_device),
        )
        .route(
            "/native/playback-ticket",
            post(handlers::native::playback_ticket),
        )
        .route(
            "/api/native/playback-ticket",
            post(handlers::native::playback_ticket),
        )
        .route("/images/proxy", get(handlers::images::proxy_image))
        .route("/api/images/proxy", get(handlers::images::proxy_image))
        .route("/api", any(api_root_compat_redirect))
        .route("/api/*path", any(api_compat_redirect))
        .route("/config", get(handlers::config::get_config))
        .route(
            "/config/subtitles",
            get(handlers::config::get_subtitles_config),
        )
        .route("/config/media", get(handlers::config::get_media_config))
        .route("/config/cache", get(handlers::config::get_cache_config))
        .route(
            "/config/subtitle-template",
            get(handlers::config::get_subtitle_template),
        )
        .route("/config/test_api_key", post(handlers::config::test_api_key))
        .route(
            "/config/api-keys/status",
            get(handlers::config::get_api_key_status),
        )
        .route("/config/init-cache", post(handlers::config::init_cache))
        .nest("/app", handlers::settings::settings_router(state.clone()))
        .route("/desktop/info", get(desktop_info))
        .route("/desktop/ports", get(desktop_ports))
        .route("/cache/clear", post(handlers::anime::clear_cache))
        .route("/cache/stats", get(handlers::anime::cache_stats))
        .route("/debug/cache", get(handlers::debug_cache::get_cache_debug))
        .route(
            "/debug/performance",
            get(handlers::debug_performance::get_performance_debug),
        )
        .route("/system/status", get(handlers::observability::status))
        .route("/system/analytics", get(handlers::observability::analytics))
        .route("/system/metrics", get(handlers::observability::metrics))
        .route("/system/errors", get(handlers::observability::errors))
        .route("/system/tasks", get(handlers::observability::tasks))
        .route("/system/resources", get(handlers::observability::resources))
        .route("/system/diagnostics", get(handlers::observability::export))
        .route(
            "/debug/cache/cleanup",
            post(handlers::debug_cache::cleanup_cache),
        )
        .route("/anime/search", get(handlers::anime::search_anime))
        .route("/anime/trending", get(handlers::anime::get_trending))
        .route("/anime/upcoming", get(handlers::anime::get_upcoming))
        .route("/anime/season", get(handlers::anime::get_season))
        .route("/anime/alltime", get(handlers::anime::get_alltime))
        .route("/anime/calendar", get(handlers::anime::get_calendar))
        .route("/anime/genres", get(handlers::anime::get_genres))
        .route("/anime/:id", get(handlers::anime::get_anime_detail))
        .route(
            "/anime/:id/recommendations",
            get(handlers::recommendations::get_recommendations),
        )
        .route("/anime/:id/episodes", get(handlers::anime::get_episodes))
        .route("/torrent/start", post(handlers::torrent::start_download))
        .route("/torrent/encode", get(handlers::torrent::encode_magnet))
        .route("/torrent/decode", get(handlers::torrent::decode_magnet))
        .route("/torrent/status", get(handlers::torrent::status))
        .route("/torrent/progress", get(handlers::torrent::progress))
        .route("/torrent/stop", post(handlers::torrent::stop_download))
        .route("/torrent/list", get(handlers::torrent::list_files))
        .route(
            "/torrent/files/:id",
            get(handlers::torrent::get_torrent_files),
        )
        .route("/torrent/seed", get(handlers::torrent::seed_list))
        .route("/torrent/peers/:id", get(handlers::torrent::get_peers))
        .route("/stats", get(handlers::torrent::compat_stats))
        .route("/dht/stats", get(handlers::torrent::compat_dht_stats))
        .route("/dht/table", get(handlers::torrent::compat_dht_table))
        .route("/rust_log", post(handlers::torrent::compat_set_rust_log))
        .route(
            "/torrents",
            get(handlers::torrent::compat_list_torrents)
                .post(handlers::torrent::compat_add_torrent),
        )
        .route(
            "/torrents/resolve_magnet",
            post(handlers::torrent::compat_resolve_magnet),
        )
        .route(
            "/torrents/:id",
            get(handlers::torrent::compat_torrent_details),
        )
        .route(
            "/torrents/:id/haves",
            get(handlers::torrent::compat_torrent_haves),
        )
        .route(
            "/torrents/:id/pause",
            post(handlers::torrent::compat_torrent_pause),
        )
        .route(
            "/torrents/:id/start",
            post(handlers::torrent::compat_torrent_start),
        )
        .route(
            "/torrents/:id/forget",
            post(handlers::torrent::compat_torrent_forget),
        )
        .route(
            "/torrents/:id/delete",
            post(handlers::torrent::compat_torrent_delete),
        )
        .route(
            "/torrents/:id/update_only_files",
            post(handlers::torrent::compat_torrent_update_only_files),
        )
        .route(
            "/torrents/:id/stream/:file_id",
            get(handlers::stream::stream_by_file).head(handlers::stream::stream_head_by_file),
        )
        .route(
            "/stream",
            get(handlers::stream::stream).head(handlers::stream::stream_head),
        )
        .nest(
            "/sources",
            handlers::sources::sources_router(source_manager.clone()),
        )
        .nest(
            "/profiles",
            handlers::profiles::profiles_router(
                profile_manager.clone(),
                profile_avatar_registry.clone(),
            ),
        )
        .nest(
            "/library",
            handlers::library::library_router(library_manager.clone()),
        )
        .nest(
            "/plugins",
            handlers::plugins::plugins_router(plugin_manager.clone()),
        )
        .nest_service("/cache", ServeDir::new(cache_static_dir))
        .layer(middleware::from_fn(log_http_requests))
        .layer(cors)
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

async fn desktop_info() -> axum::Json<serde_json::Value> {
    let config = AppConfig::active();
    let ports = inspect_common_local_urls(Some(config.server.port), config.server.port);
    axum::Json(json!({
        "ok": true,
        "desktop": true,
        "apiUrl": format!("http://{}:{}", config.server.host, config.server.port),
        "ports": ports,
        "server": {
            "host": config.server.host,
            "port": config.server.port,
        }
    }))
}

async fn desktop_ports() -> axum::Json<serde_json::Value> {
    let config = AppConfig::active();
    axum::Json(json!({
        "ok": true,
        "data": inspect_common_local_urls(Some(config.server.port), config.server.port),
    }))
}

fn plugin_settings_defaults(options: &CoreOptions) -> serde_json::Value {
    let _ = options;
    crate::api::handlers::settings::default_settings()
}

async fn migrate_legacy_profiles(profile_manager: &ProfileManager) {
    if !legacy_data_import_enabled() {
        return;
    }

    let profiles_json_path = infra::cache::CacheManager::global()
        .paths()
        .base
        .join("profiles")
        .join("profiles.json");
    if !profiles_json_path.exists() {
        return;
    }

    let existing = profile_manager.list_profiles().await;
    if !(existing.is_empty() || existing.len() == 1 && existing[0].id == "default") {
        return;
    }

    if let Ok(content) = std::fs::read_to_string(&profiles_json_path) {
        if let Ok(index) = serde_json::from_str::<serde_json::Value>(&content) {
            if let Some(profiles) = index.get("profiles").and_then(|v| v.as_array()) {
                use infra::profiles::types::UserProfile;
                for p in profiles {
                    if let Ok(profile) = serde_json::from_value::<UserProfile>(p.clone()) {
                        if profile.id != "default" || existing.is_empty() {
                            let _ = profile_manager
                                .create_profile(infra::profiles::types::CreateProfileRequest {
                                    name: profile.name.clone(),
                                    avatar: profile.avatar.clone(),
                                    accent_color: profile.accent_color.clone(),
                                    preferences: Some(profile.preferences.clone()),
                                    playback: Some(profile.playback.clone()),
                                })
                                .await;
                        }
                    }
                }
                info!("[migration] Imported {} profiles from JSON", profiles.len());
            }
        }
    }
}

async fn migrate_legacy_library(
    library_manager: &LibraryManager,
    profile_manager: &ProfileManager,
) {
    if !legacy_data_import_enabled() {
        return;
    }

    let profile_id = profile_manager.active_profile_id().await;
    let cache_base = infra::cache::CacheManager::global().paths().base.clone();
    let library_json_path = cache_base
        .join("profiles")
        .join(&profile_id)
        .join("library.json");
    let legacy_path = cache_base.join("library").join("state.json");
    let json_path = if library_json_path.exists() {
        Some(library_json_path)
    } else if legacy_path.exists() {
        Some(legacy_path)
    } else {
        None
    };

    let Some(path) = json_path else {
        return;
    };

    use infra::library::types::{LibraryProgressRequest, LibraryState, UpsertLibraryAnimeRequest};
    let existing = library_manager.snapshot().await;
    if !existing.anime.is_empty() {
        return;
    }

    if let Ok(content) = std::fs::read_to_string(&path) {
        if let Ok(state) = serde_json::from_str::<LibraryState>(&content) {
            let mut count = 0;
            for anime in &state.anime {
                let _ = library_manager
                    .upsert_anime(UpsertLibraryAnimeRequest {
                        anilist_id: anime.anilist_id,
                        title: anime.title.clone(),
                        poster: anime.poster.clone(),
                        banner: anime.banner.clone(),
                        total_episodes: anime.total_episodes,
                        source_id: anime.source_id.clone(),
                        status: Some(anime.status),
                        favorite: Some(anime.favorite),
                    })
                    .await;
                count += 1;
            }
            for entry in &state.history {
                let _ = library_manager
                    .update_progress(LibraryProgressRequest {
                        anilist_id: entry.anilist_id,
                        title: entry.title.clone(),
                        poster: entry.poster.clone(),
                        banner: entry.banner.clone(),
                        total_episodes: None,
                        source_id: entry.source_id.clone(),
                        source_episode: entry.source_episode.clone(),
                        episode_number: entry.episode_number,
                        episode_title: entry.episode_title.clone(),
                        current_time: Some(entry.current_time),
                        duration: Some(entry.duration),
                        completed: Some(entry.progress_percent >= 90.0),
                    })
                    .await;
            }
            info!(
                "[migration] Imported {} anime + {} history entries from JSON",
                count,
                state.history.len()
            );
        }
    }
}

async fn migrate_legacy_source_sessions(profile_manager: &ProfileManager) {
    if !legacy_data_import_enabled() {
        return;
    }

    use infra::profiles::types::SourceSession;
    let cache_base = infra::cache::CacheManager::global().paths().base.clone();
    let profiles = profile_manager.list_profiles().await;
    let mut migrated = 0u32;

    for profile in &profiles {
        let auth_dir = cache_base
            .join("profiles")
            .join(&profile.id)
            .join("source-auth");
        if !auth_dir.exists() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(&auth_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("json") {
                    continue;
                }
                let filename = path
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string();
                let source_id = filename.trim_end_matches(".session").to_string();
                if source_id.is_empty() {
                    continue;
                }

                let existing = profile_manager
                    .read_source_session(&profile.id, &source_id)
                    .await
                    .ok()
                    .flatten();
                if existing.is_some() {
                    continue;
                }

                if let Ok(content) = std::fs::read_to_string(&path) {
                    if let Ok(session) = serde_json::from_str::<SourceSession>(&content) {
                        let _ = profile_manager
                            .write_source_session(&profile.id, &source_id, session)
                            .await;
                        migrated += 1;
                    }
                }
            }
        }
    }
    if migrated > 0 {
        info!(
            "[migration] Imported {} source auth sessions from JSON",
            migrated
        );
    }
}

fn legacy_data_import_enabled() -> bool {
    std::env::var("WALUNA_IMPORT_LEGACY_DATA")
        .ok()
        .map(|value| matches!(value.trim(), "1" | "true" | "TRUE" | "yes" | "YES"))
        .unwrap_or(false)
}

async fn log_http_requests(
    req: Request,
    next: middleware::Next,
) -> axum::response::Response {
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
        || path.starts_with("/system/")
        || path == "/debug/performance";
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
        || path.starts_with("/images/")
        || path.starts_with("/api/images/")
        || path.starts_with("/hls/")
        || path.starts_with("/stream/")
        || path.contains("/proxy/")
        || path.contains("/segments/")
}

fn classify_control_operation(path: &str) -> Option<(&'static str, &'static str)> {
    if matches!(
        path,
        "/anime/search"
            | "/anime/advanced-search"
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
