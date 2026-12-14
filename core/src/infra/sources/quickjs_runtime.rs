use async_trait::async_trait;
use futures::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION, COOKIE, SET_COOKIE};
use reqwest::{Client, Method};
use rquickjs::{Context, Ctx, Error as JsError, Function, Promise, Runtime};
use serde::Deserialize;
use serde_json::{json, Value as JsonValue};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant, SystemTime};
use tokio::runtime::Handle;
use tokio::task;
use tokio::time;
use tracing::{debug, info, warn};

use crate::infra::profiles::{
    types::{now_ms, SourceSession, StoredCookie},
    ProfileManager,
};

use super::runtime::{
    BrowserInspectRequest, BrowserInspectResult, SourceBrowserInspector, SourceRuntime,
};
use super::types::{LoadedSource, SourceAuthConfig, SourceContext, SourceError, SourceErrorCode};

pub(crate) const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";
const DEFAULT_HTTP_TIMEOUT_MS: u64 = 10_000;
const MAX_HTTP_TIMEOUT_MS: u64 = 45_000;
const DEFAULT_HTTP_CONNECT_TIMEOUT_MS: u64 = 1_500;
const DEFAULT_MEMORY_LIMIT: usize = 64 * 1024 * 1024;
const SOURCE_SCRIPT_CACHE_MAX_ITEMS: usize = 64;
const DEFAULT_STACK_LIMIT: usize = 1024 * 1024;
const MAX_SOURCE_HTTP_RESPONSE_BYTES: usize = 16 * 1024 * 1024;

#[derive(Clone)]
pub struct QuickJsSourceRuntime {
    sources_dir: PathBuf,
    profiles: ProfileManager,
    source_cache: Arc<RwLock<HashMap<PathBuf, CachedSourceScript>>>,
    http: Client,
    browser_inspector: Option<Arc<dyn SourceBrowserInspector>>,
}

#[derive(Clone)]
struct CachedSourceScript {
    modified: Option<SystemTime>,
    len: u64,
    script: Arc<str>,
}

impl QuickJsSourceRuntime {
    pub fn new(sources_dir: PathBuf, profiles: ProfileManager) -> Self {
        Self {
            sources_dir,
            profiles,
            source_cache: Arc::new(RwLock::new(HashMap::new())),
            http: build_http_client(),
            browser_inspector: None,
        }
    }

    pub fn with_browser_inspector(
        mut self,
        inspector: Option<Arc<dyn SourceBrowserInspector>>,
    ) -> Self {
        self.browser_inspector = inspector;
        self
    }

    fn call_blocking(
        &self,
        source: LoadedSource,
        method: String,
        args: Vec<JsonValue>,
        context: SourceContext,
        timeout: Duration,
        handle: Handle,
    ) -> Result<JsonValue, SourceError> {
        let source_path = self.resolve_source_file(&source)?;
        let script = self.load_source_script(&source_path)?;

        let args_json = serde_json::to_string(&args).map_err(|err| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Failed to encode source args: {}", err),
            )
        })?;
        let context_json = serde_json::to_string(&context).map_err(|err| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Failed to encode source context: {}", err),
            )
        })?;

        debug!(
            source = %source.manifest.id,
            method = %method,
            file = %source_path.display(),
            "Calling QuickJS source runtime"
        );

        let rt = Runtime::new().map_err(map_quickjs_runtime_error)?;
        rt.set_memory_limit(DEFAULT_MEMORY_LIMIT);
        rt.set_max_stack_size(DEFAULT_STACK_LIMIT);
        let deadline = Instant::now() + timeout;
        rt.set_interrupt_handler(Some(Box::new(move || Instant::now() >= deadline)));

        let ctx = Context::full(&rt).map_err(map_quickjs_runtime_error)?;
        let profile_id = context
            .profile_id
            .clone()
            .or_else(|| {
                context
                    .source_auth
                    .as_ref()
                    .map(|auth| auth.profile_id.clone())
            })
            .unwrap_or_else(|| "default".to_string());
        let auth_source_id = context
            .source_auth
            .as_ref()
            .map(|auth| auth.source_id.clone())
            .or_else(|| source.manifest.auth_session_source.clone())
            .unwrap_or_else(|| source.manifest.id.clone());
        let auth_config = context
            .source_auth
            .as_ref()
            .and_then(|auth| auth.auth.clone())
            .or_else(|| source.manifest.auth.clone());

        let host = QuickJsHost {
            source_id: source.manifest.id.clone(),
            auth_source_id,
            operation_id: context
                .extra
                .get("__waluna_operation_id")
                .and_then(JsonValue::as_str)
                .map(ToOwned::to_owned),
            profile_id,
            has_auth: source.manifest.has_auth,
            auth_config,
            profiles: self.profiles.clone(),
            http: self.http.clone(),
            browser_inspector: self.browser_inspector.clone(),
            handle,
            deadline,
        };

        ctx.with(|ctx| {
            install_host_api(ctx.clone(), host.clone())
                .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?;
            ctx.eval::<(), _>(QUICKJS_BOOTSTRAP)
                .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?;
            ctx.eval::<(), _>(script.as_ref())
                .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?;

            let invoker: Function = ctx
                .globals()
                .get("__walunaInvoke")
                .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?;
            let raw_result = invoker
                .call::<_, rquickjs::Value<'_>>((
                    method.as_str(),
                    args_json.as_str(),
                    context_json.as_str(),
                ))
                .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?;

            let result_json = if raw_result.is_promise() {
                let promise = Promise::from_value(raw_result)
                    .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?;
                promise
                    .finish::<String>()
                    .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?
            } else {
                raw_result
                    .get::<String>()
                    .map_err(|err| map_quickjs_error(&ctx, err, &source.manifest.id, &method))?
            };

            serde_json::from_str::<JsonValue>(&result_json).map_err(|err| {
                SourceError::new(
                    SourceErrorCode::InvalidJson,
                    format!(
                        "Source '{}' method '{}' returned invalid JSON: {}. Output: {}",
                        source.manifest.id, method, err, result_json
                    ),
                )
            })
        })
    }

    fn resolve_source_file(&self, source: &LoadedSource) -> Result<PathBuf, SourceError> {
        let path = PathBuf::from(&source.absolute_file);
        let absolute = path.canonicalize().map_err(|err| {
            SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!(
                    "QuickJS source file '{}' is not available: {}",
                    path.display(),
                    err
                ),
            )
        })?;
        let sources_dir = self.sources_dir.canonicalize().map_err(|err| {
            SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!(
                    "QuickJS sources directory '{}' is not available: {}",
                    self.sources_dir.display(),
                    err
                ),
            )
        })?;

        if !absolute.starts_with(&sources_dir) {
            return Err(SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!(
                    "Refusing to load source '{}' outside sources directory '{}'",
                    absolute.display(),
                    sources_dir.display()
                ),
            ));
        }

        Ok(absolute)
    }

    fn load_source_script(&self, source_path: &PathBuf) -> Result<Arc<str>, SourceError> {
        let metadata = fs::metadata(source_path).map_err(|err| {
            SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!(
                    "QuickJS source file '{}' is not available: {}",
                    source_path.display(),
                    err
                ),
            )
        })?;
        let modified = metadata.modified().ok();
        let len = metadata.len();

        if let Ok(cache) = self.source_cache.read() {
            if let Some(cached) = cache.get(source_path) {
                if cached.modified == modified && cached.len == len {
                    return Ok(cached.script.clone());
                }
            }
        }

        let raw = fs::read_to_string(source_path).map_err(|err| {
            SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!(
                    "Failed to read QuickJS source '{}': {}",
                    source_path.display(),
                    err
                ),
            )
        })?;
        let script: Arc<str> = Arc::from(strip_esm_export(&raw).into_boxed_str());

        if let Ok(mut cache) = self.source_cache.write() {
            if cache.len() >= SOURCE_SCRIPT_CACHE_MAX_ITEMS && !cache.contains_key(source_path) {
                if let Some(evicted) = cache.keys().next().cloned() {
                    cache.remove(&evicted);
                }
            }
            cache.insert(
                source_path.clone(),
                CachedSourceScript {
                    modified,
                    len,
                    script: script.clone(),
                },
            );
        }

        Ok(script)
    }
}

#[async_trait]
impl SourceRuntime for QuickJsSourceRuntime {
    async fn call(
        &self,
        source: &LoadedSource,
        method: &str,
        args: Vec<JsonValue>,
        context: SourceContext,
        timeout: Duration,
    ) -> Result<JsonValue, SourceError> {
        let runtime = self.clone();
        let source = source.clone();
        let method = method.to_string();
        let handle = Handle::current();
        let task_timeout = timeout + Duration::from_millis(250);

        let task = task::spawn_blocking(move || {
            runtime.call_blocking(source, method, args, context, timeout, handle)
        });

        match time::timeout(task_timeout, task).await {
            Ok(Ok(result)) => result,
            Ok(Err(err)) => Err(SourceError::new(
                SourceErrorCode::RuntimeCrashed,
                format!("QuickJS runtime task failed: {}", err),
            )),
            Err(_) => Err(SourceError::new(
                SourceErrorCode::Timeout,
                format!("QuickJS source timed out after {}ms", timeout.as_millis()),
            )),
        }
    }
}

#[derive(Clone)]
struct QuickJsHost {
    source_id: String,
    auth_source_id: String,
    operation_id: Option<String>,
    profile_id: String,
    has_auth: bool,
    auth_config: Option<SourceAuthConfig>,
    profiles: ProfileManager,
    http: Client,
    browser_inspector: Option<Arc<dyn SourceBrowserInspector>>,
    handle: Handle,
    deadline: Instant,
}

impl QuickJsHost {
    fn browser_inspect(&self, options_json: &str) -> Result<String, String> {
        let req = serde_json::from_str::<BrowserInspectRequest>(options_json)
            .map_err(|err| format!("Invalid ctx.browser options JSON: {}", err))?;
        validate_http_url(&req.url)?;
        let Some(inspector) = self.browser_inspector.as_ref() else {
            return serde_json::to_string(&BrowserInspectResult::default())
                .map_err(|err| err.to_string());
        };
        let remaining = self.deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err("QuickJS source execution timed out".to_string());
        }
        let timeout_ms = req.timeout_ms.unwrap_or(10_000).clamp(1_000, 20_000);
        let timeout = Duration::from_millis(timeout_ms).min(remaining);
        let req_with_timeout = BrowserInspectRequest {
            timeout_ms: Some(timeout.as_millis() as u64),
            ..req
        };
        let inspector = Arc::clone(inspector);
        let result = self.handle.block_on(async {
            match time::timeout(
                timeout + Duration::from_millis(500),
                inspector.inspect(req_with_timeout),
            )
            .await
            {
                Ok(Ok(mut res)) => {
                    res.available = true;
                    Ok(res)
                }
                Ok(Err(err)) => Err(err),
                Err(_) => Err("Browser player inspection timed out".to_string()),
            }
        })?;
        serde_json::to_string(&result).map_err(|err| err.to_string())
    }
    fn http_request(&self, url: &str, options_json: &str) -> Result<String, String> {
        let options =
            serde_json::from_str::<HttpRequestOptions>(if options_json.trim().is_empty() {
                "{}"
            } else {
                options_json
            })
            .map_err(|err| format!("Invalid ctx.http options JSON: {}", err))?;
        let response = self.perform_http_request(url, options)?;
        serde_json::to_string(&response).map_err(|err| err.to_string())
    }

    fn perform_http_request(
        &self,
        url: &str,
        options: HttpRequestOptions,
    ) -> Result<HttpResponsePayload, String> {
        validate_http_url(url)?;

        let method = Method::from_bytes(
            options
                .method
                .as_deref()
                .unwrap_or("GET")
                .to_ascii_uppercase()
                .as_bytes(),
        )
        .map_err(|err| format!("Invalid HTTP method: {}", err))?;
        let remaining = self.deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err("QuickJS source execution timed out".to_string());
        }
        let timeout_ms = options
            .timeout_ms
            .unwrap_or(DEFAULT_HTTP_TIMEOUT_MS)
            .clamp(500, MAX_HTTP_TIMEOUT_MS);
        let timeout = Duration::from_millis(timeout_ms).min(remaining);
        let use_auth = options.auth.unwrap_or(false);

        let mut session = if use_auth && self.has_auth {
            Some(self.require_session()?)
        } else {
            None
        };

        if let Some(session) = session.as_mut() {
            self.renew_session_if_needed(session, false);
        }

        let headers = build_request_headers(
            url,
            options.headers.clone().unwrap_or_default(),
            session.as_ref(),
        )?;

        let raw = self.send_http_request(&method, url, timeout, headers, options.body.as_ref())?;

        if (raw.status.as_u16() == 401 || raw.status.as_u16() == 403) && session.is_some() {
            if let Some(mut active_session) = session.take() {
                if self.renew_session_if_needed(&mut active_session, true) {
                    let retry_headers = build_request_headers(
                        url,
                        options.headers.unwrap_or_default(),
                        Some(&active_session),
                    )?;
                    let retry_raw = self.send_http_request(
                        &method,
                        url,
                        timeout,
                        retry_headers,
                        options.body.as_ref(),
                    )?;
                    return Ok(self.finalize_http_response(Some(active_session), retry_raw));
                }
                let _ = self.remove_session(&format!("upstream-{}", raw.status.as_u16()));
            }
            return Ok(raw.into_payload());
        }

        Ok(self.finalize_http_response(session, raw))
    }

    fn send_http_request(
        &self,
        method: &Method,
        url: &str,
        timeout: Duration,
        mut headers: HeaderMap,
        body_option: Option<&JsonValue>,
    ) -> Result<RawHttpResponse, String> {
        let request_tracker = self.request_tracker(method.as_str(), url);

        let mut request = self.http.request(method.clone(), url).timeout(timeout);
        for (name, value) in headers.drain() {
            if let Some(name) = name {
                request = request.header(name, value);
            }
        }

        if let Some(body) = body_option {
            let body_text = match body {
                JsonValue::String(text) => text.clone(),
                other => serde_json::to_string(other)
                    .map_err(|err| format!("Failed to encode HTTP body: {}", err))?,
            };
            request = request.body(body_text);
        }

        let response = match self.handle.block_on(request.send()) {
            Ok(response) => response,
            Err(err) => {
                let error = format!("ctx.http.{} {} failed: {}", method, url, err);
                request_tracker.fail(error.clone());
                return Err(error);
            }
        };
        let final_url = response.url().to_string();
        let status = response.status();
        let status_text = status.canonical_reason().unwrap_or("").to_string();
        let headers_map = headers_to_json(response.headers());
        let set_cookie_headers = response_set_cookie_headers(response.headers());
        let body = match self.handle.block_on(read_reqwest_response_text(response)) {
            Ok(body) => body,
            Err(error) => {
                request_tracker.finish(status.as_u16(), None, None, 0, Some(error.clone()));
                return Err(error);
            }
        };
        request_tracker.finish(status.as_u16(), Some(body.len() as u64), None, 0, None);
        Ok(RawHttpResponse {
            final_url,
            status,
            status_text,
            headers_map,
            set_cookie_headers,
            body,
        })
    }

    fn finalize_http_response(
        &self,
        session: Option<SourceSession>,
        raw: RawHttpResponse,
    ) -> HttpResponsePayload {
        if let Some(mut session) = session {
            if raw.status.as_u16() == 401 || raw.status.as_u16() == 403 {
                let _ = self.remove_session(&format!("upstream-{}", raw.status.as_u16()));
            } else {
                if !raw.set_cookie_headers.is_empty() {
                    session.cookies = merge_cookies(
                        session.cookies,
                        parse_set_cookie_headers(&raw.set_cookie_headers),
                    );
                    session.raw_cookie = None;
                }
                if raw.status.is_success() {
                    session.metadata.last_successful_request = Some(now_ms());
                }
                session.metadata.updated_at = now_ms();
                let _ = self.save_session(session);
            }
        }

        raw.into_payload()
    }

    fn request_tracker(&self, method: &str, url: &str) -> crate::observability::RequestTracker {
        let tracker = crate::observability::RequestTracker::new(&self.source_id, method, url);
        if let Some(operation_id) = self.operation_id.as_ref() {
            tracker
                .task_id(format!("player.open:{operation_id}:media.resolve"))
                .correlation_id(operation_id)
        } else {
            tracker
        }
    }

    fn get_session_json(&self) -> Result<String, String> {
        let session = if self.has_auth {
            self.read_renewed_session()?
        } else {
            None
        };
        serde_json::to_string(&session).map_err(|err| err.to_string())
    }

    fn get_cookie_header(&self) -> Result<String, String> {
        let Some(session) = self.read_renewed_session()? else {
            return Ok(String::new());
        };
        Ok(cookie_header(&session))
    }

    fn get_bearer_token(&self) -> Result<String, String> {
        let Some(session) = self.read_renewed_session()? else {
            return Ok(String::new());
        };
        Ok(session.access_token.unwrap_or_default())
    }

    fn require_session(&self) -> Result<SourceSession, String> {
        self.read_session()?.ok_or_else(|| {
            format!(
                "AUTH_REQUIRED: Source '{}' requires login for profile '{}'",
                self.source_id, self.profile_id
            )
        })
    }

    fn read_session(&self) -> Result<Option<SourceSession>, String> {
        self.handle
            .block_on(
                self.profiles
                    .read_source_session(&self.profile_id, &self.auth_source_id),
            )
            .map_err(|err| err.to_string())
            .map(|session| {
                session.map(|mut session| {
                    session.profile_id = self.profile_id.clone();
                    session.source_id = self.auth_source_id.clone();
                    session
                })
            })
    }

    fn read_renewed_session(&self) -> Result<Option<SourceSession>, String> {
        let Some(mut session) = self.read_session()? else {
            return Ok(None);
        };
        self.renew_session_if_needed(&mut session, false);
        Ok(Some(session))
    }

    fn force_refresh_session(&self) -> Result<bool, String> {
        if !self.has_auth {
            return Ok(false);
        }
        let Some(mut session) = self.read_session()? else {
            return Ok(false);
        };
        Ok(self.renew_session_if_needed(&mut session, true))
    }

    fn save_session(&self, session: SourceSession) -> Result<SourceSession, String> {
        self.handle
            .block_on(self.profiles.write_source_session(
                &self.profile_id,
                &self.auth_source_id,
                session,
            ))
            .map_err(|err| err.to_string())
    }

    fn remove_session(&self, reason: &str) -> Result<bool, String> {
        warn!(
            source = %self.source_id,
            auth_source = %self.auth_source_id,
            profile = %self.profile_id,
            reason = reason,
            "Removing source auth session"
        );
        self.handle
            .block_on(
                self.profiles
                    .remove_source_session(&self.profile_id, &self.auth_source_id),
            )
            .map_err(|err| err.to_string())
    }

    fn renew_session_if_needed(&self, session: &mut SourceSession, force: bool) -> bool {
        if session.expires_at.is_none() {
            if let Some(access_token) = session.access_token.as_deref() {
                session.expires_at = super::manager::extract_jwt_expires_at_ms(access_token);
            }
        }
        if !force {
            let Some(expires_at) = session.expires_at else {
                return false;
            };
            if expires_at - now_ms() > 20 * 60 * 1000 {
                return false;
            }
        }

        let Some(renew_url) = self
            .auth_config
            .as_ref()
            .and_then(|auth| auth.renew_url.as_deref())
        else {
            return false;
        };
        let Some(refresh_token) = session.refresh_token.clone() else {
            return false;
        };

        let renew_started_at = now_ms();
        let attempted_refresh_token = refresh_token.clone();
        let attempted_access_token = session.access_token.clone();
        session.metadata.last_renew_attempt = Some(renew_started_at);
        let mut request = self
            .http
            .post(renew_url)
            .timeout(Duration::from_millis(DEFAULT_HTTP_TIMEOUT_MS))
            .header("accept", "application/json")
            .header("content-type", "application/json");

        let renew_headers = self
            .auth_config
            .as_ref()
            .and_then(|auth| auth.renew_headers.as_ref());
        let renew_sets_authorization = renew_headers.is_some_and(|headers| {
            headers
                .keys()
                .any(|name| name.eq_ignore_ascii_case("authorization"))
        });

        // Some providers need the current access token; Supabase refresh needs anon auth.
        if !renew_sets_authorization {
            if let Some(token) = session.access_token.as_deref().filter(|t| !t.is_empty()) {
                request = request.header("authorization", format!("Bearer {}", token));
            }
        }

        if let Some(headers) = renew_headers {
            for (name, value) in headers {
                request = request.header(name.as_str(), value.as_str());
            }
        }

        let response = self.handle.block_on(
            request
                .json(&json!({ "refresh_token": refresh_token }))
                .send(),
        );

        match response {
            Ok(response) if response.status().is_success() => {
                if let Ok(payload) = self.handle.block_on(response.json::<JsonValue>()) {
                    if let Some(access_token) =
                        payload.get("access_token").and_then(JsonValue::as_str)
                    {
                        session.access_token = Some(access_token.to_string());
                    }
                    if let Some(refresh_token) =
                        payload.get("refresh_token").and_then(JsonValue::as_str)
                    {
                        session.refresh_token = Some(refresh_token.to_string());
                    }
                    if let Some(expires_at) = payload.get("expires_at").and_then(JsonValue::as_i64)
                    {
                        session.expires_at = Some(expires_at * 1000);
                    } else if let Some(expires_in) =
                        payload.get("expires_in").and_then(JsonValue::as_i64)
                    {
                        session.expires_at = Some(now_ms() + expires_in * 1000);
                    }
                    super::manager::sync_supabase_session_cookies(
                        session,
                        self.auth_config.as_ref(),
                    );
                    session.metadata.renew_failures = 0;
                    session.metadata.updated_at = now_ms();
                    let _ = self.save_session(session.clone());
                    return true;
                }
                false
            }
            Ok(response) => {
                if let Ok(Some(fresh)) = self.read_session() {
                    let session_changed = fresh.refresh_token.as_deref()
                        != Some(attempted_refresh_token.as_str())
                        || fresh.access_token != attempted_access_token;
                    if fresh.metadata.updated_at >= renew_started_at && session_changed {
                        *session = fresh;
                        return true;
                    }
                }
                session.metadata.renew_failures += 1;
                session.metadata.updated_at = now_ms();
                warn!(
                    source = %self.source_id,
                    status = response.status().as_u16(),
                    "Source auth renewal failed"
                );
                let _ = self.save_session(session.clone());
                false
            }
            Err(err) => {
                if let Ok(Some(fresh)) = self.read_session() {
                    let session_changed = fresh.refresh_token.as_deref()
                        != Some(attempted_refresh_token.as_str())
                        || fresh.access_token != attempted_access_token;
                    if fresh.metadata.updated_at >= renew_started_at && session_changed {
                        *session = fresh;
                        return true;
                    }
                }
                session.metadata.renew_failures += 1;
                session.metadata.updated_at = now_ms();
                warn!(
                    source = %self.source_id,
                    error = %err,
                    "Source auth renewal failed"
                );
                let _ = self.save_session(session.clone());
                false
            }
        }
    }

    fn parse_url(&self, input: &str, base: &str) -> Result<String, String> {
        let parsed = if base.trim().is_empty() {
            url::Url::parse(input)
        } else {
            url::Url::parse(base).and_then(|base| base.join(input))
        }
        .map_err(|err| format!("Invalid URL '{}': {}", input, err))?;

        let mut search_params = serde_json::Map::new();
        for (key, value) in parsed.query_pairs() {
            search_params.insert(key.to_string(), JsonValue::String(value.to_string()));
        }

        serde_json::to_string(&json!({
            "href": parsed.as_str(),
            "protocol": parsed.scheme().to_string() + ":",
            "hostname": parsed.host_str().unwrap_or(""),
            "host": parsed.host_str().map(|host| {
                if let Some(port) = parsed.port() {
                    format!("{}:{}", host, port)
                } else {
                    host.to_string()
                }
            }).unwrap_or_default(),
            "port": parsed.port().map(|port| port.to_string()).unwrap_or_default(),
            "pathname": parsed.path(),
            "search": parsed.query().map(|query| format!("?{}", query)).unwrap_or_default(),
            "hash": parsed.fragment().map(|fragment| format!("#{}", fragment)).unwrap_or_default(),
            "origin": parsed.origin().ascii_serialization(),
            "searchParams": search_params,
        }))
        .map_err(|err| err.to_string())
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpRequestOptions {
    #[serde(default)]
    method: Option<String>,
    #[serde(default)]
    headers: Option<HashMap<String, String>>,
    #[serde(default)]
    body: Option<JsonValue>,
    #[serde(default)]
    timeout_ms: Option<u64>,
    #[serde(default)]
    auth: Option<bool>,
}

struct RawHttpResponse {
    final_url: String,
    status: reqwest::StatusCode,
    status_text: String,
    headers_map: HashMap<String, String>,
    set_cookie_headers: Vec<String>,
    body: String,
}

impl RawHttpResponse {
    fn into_payload(self) -> HttpResponsePayload {
        HttpResponsePayload {
            ok: self.status.is_success(),
            status: self.status.as_u16(),
            status_text: self.status_text,
            headers: self.headers_map,
            text: self.body,
            url: self.final_url,
        }
    }
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponsePayload {
    ok: bool,
    status: u16,
    status_text: String,
    headers: HashMap<String, String>,
    text: String,
    url: String,
}

async fn read_reqwest_response_text(response: reqwest::Response) -> Result<String, String> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_SOURCE_HTTP_RESPONSE_BYTES as u64)
    {
        return Err("Source HTTP response exceeded the 16 MiB safety limit".to_string());
    }
    let mut bytes =
        Vec::with_capacity(response.content_length().unwrap_or_default().min(64 * 1024) as usize);
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| format!("Failed to read HTTP response body: {error}"))?;
        if bytes.len().saturating_add(chunk.len()) > MAX_SOURCE_HTTP_RESPONSE_BYTES {
            return Err("Source HTTP response exceeded the 16 MiB safety limit".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(decode_http_text(bytes))
}

fn decode_http_text(bytes: Vec<u8>) -> String {
    String::from_utf8(bytes)
        .unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned())
}

fn install_host_api<'js>(ctx: Ctx<'js>, host: QuickJsHost) -> rquickjs::Result<()> {
    let global = ctx.globals();

    let http_host = host.clone();
    global.set(
        "__walunaHttpRequest",
        Function::new(ctx.clone(), move |url: String, options_json: String| {
            http_host
                .http_request(&url, &options_json)
                .map_err(|err| JsError::new_from_js_message("rust", "http", err))
        })?,
    )?;

    let auth_host = host.clone();
    global.set(
        "__walunaAuthGetSession",
        Function::new(ctx.clone(), move || {
            auth_host
                .get_session_json()
                .map_err(|err| JsError::new_from_js_message("rust", "auth", err))
        })?,
    )?;

    let auth_host = host.clone();
    global.set(
        "__walunaAuthGetCookieHeader",
        Function::new(ctx.clone(), move || {
            auth_host
                .get_cookie_header()
                .map_err(|err| JsError::new_from_js_message("rust", "auth", err))
        })?,
    )?;

    let auth_host = host.clone();
    global.set(
        "__walunaAuthGetBearerToken",
        Function::new(ctx.clone(), move || {
            auth_host
                .get_bearer_token()
                .map_err(|err| JsError::new_from_js_message("rust", "auth", err))
        })?,
    )?;

    let auth_host = host.clone();
    global.set(
        "__walunaAuthRefresh",
        Function::new(ctx.clone(), move || {
            auth_host
                .force_refresh_session()
                .map_err(|err| JsError::new_from_js_message("rust", "auth", err))
        })?,
    )?;

    let log_source = host.source_id.clone();
    global.set(
        "__walunaLog",
        Function::new(ctx.clone(), move |level: String, message: String| {
            match level.as_str() {
                "warn" | "warning" => {
                    warn!(source = %log_source, message = %message, "QuickJS source log")
                }
                "error" => warn!(source = %log_source, message = %message, "QuickJS source error"),
                _ => info!(source = %log_source, message = %message, "QuickJS source log"),
            }
            Ok::<(), JsError>(())
        })?,
    )?;

    let sleep_deadline = host.deadline;
    global.set(
        "__walunaSleep",
        Function::new(ctx.clone(), move |delay_ms: u64| {
            let remaining = sleep_deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(JsError::new_from_js_message(
                    "rust",
                    "timeout",
                    "QuickJS source execution timed out",
                ));
            }
            let capped = Duration::from_millis(delay_ms.min(MAX_HTTP_TIMEOUT_MS)).min(remaining);
            std::thread::sleep(capped);
            Ok::<(), JsError>(())
        })?,
    )?;

    let browser_host = host.clone();
    global.set(
        "__walunaBrowserInspect",
        Function::new(ctx.clone(), move |options_json: String| {
            browser_host
                .browser_inspect(&options_json)
                .map_err(|err| JsError::new_from_js_message("rust", "browser", err))
        })?,
    )?;

    let url_host = host;
    global.set(
        "__walunaParseUrl",
        Function::new(ctx, move |input: String, base: String| {
            url_host
                .parse_url(&input, &base)
                .map_err(|err| JsError::new_from_js_message("rust", "url", err))
        })?,
    )?;

    Ok(())
}

fn validate_http_url(url: &str) -> Result<(), String> {
    let parsed = url::Url::parse(url).map_err(|err| format!("Invalid URL '{}': {}", url, err))?;
    match parsed.scheme() {
        "http" | "https" => Ok(()),
        scheme => Err(format!(
            "ctx.http only supports http/https URLs, got '{}'",
            scheme
        )),
    }
}

fn build_http_client() -> Client {
    Client::builder()
        .user_agent(DEFAULT_USER_AGENT)
        .redirect(reqwest::redirect::Policy::limited(10))
        .connect_timeout(Duration::from_millis(DEFAULT_HTTP_CONNECT_TIMEOUT_MS))
        .pool_idle_timeout(Duration::from_secs(90))
        .pool_max_idle_per_host(8)
        .tcp_keepalive(Duration::from_secs(60))
        .build()
        .unwrap_or_else(|_| Client::new())
}

fn build_request_headers(
    url: &str,
    mut explicit: HashMap<String, String>,
    session: Option<&SourceSession>,
) -> Result<HeaderMap, String> {
    let mut headers = HeaderMap::new();
    insert_header(&mut headers, "accept", "*/*")?;
    insert_header(&mut headers, "user-agent", DEFAULT_USER_AGENT)?;

    if let Some(session) = session {
        if let Some(saved_headers) = &session.headers {
            for (name, value) in saved_headers {
                insert_header(&mut headers, name, value)?;
            }
        }

        let cookie = cookie_header(session);
        if !cookie.is_empty() {
            headers.insert(
                COOKIE,
                HeaderValue::from_str(&cookie).map_err(|err| err.to_string())?,
            );
        }

        if let Some(token) = session
            .access_token
            .as_deref()
            .filter(|token| !token.is_empty())
        {
            if !headers.contains_key(AUTHORIZATION) {
                headers.insert(
                    AUTHORIZATION,
                    HeaderValue::from_str(&format!("Bearer {}", token))
                        .map_err(|err| err.to_string())?,
                );
            }
        }
    }

    if let Ok(parsed) = url::Url::parse(url) {
        let origin_str = parsed.origin().ascii_serialization();
        if !has_header(&explicit, "origin") {
            explicit.insert("origin".to_string(), origin_str.clone());
        }
        if !has_header(&explicit, "referer") {
            explicit.insert(
                "referer".to_string(),
                format!("{}/", origin_str.trim_end_matches('/')),
            );
        }
    }

    for (name, value) in explicit {
        insert_header(&mut headers, &name, &value)?;
    }

    Ok(headers)
}

fn has_header(headers: &HashMap<String, String>, name: &str) -> bool {
    headers.keys().any(|key| key.eq_ignore_ascii_case(name))
}

fn insert_header(headers: &mut HeaderMap, name: &str, value: &str) -> Result<(), String> {
    let name = HeaderName::from_bytes(name.as_bytes()).map_err(|err| err.to_string())?;
    let value = HeaderValue::from_str(value).map_err(|err| err.to_string())?;
    headers.insert(name, value);
    Ok(())
}

fn headers_to_json(headers: &HeaderMap) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for (name, value) in headers {
        let Ok(value) = value.to_str() else {
            continue;
        };
        out.entry(name.as_str().to_ascii_lowercase())
            .and_modify(|existing: &mut String| {
                existing.push_str(", ");
                existing.push_str(value);
            })
            .or_insert_with(|| value.to_string());
    }
    out
}

fn response_set_cookie_headers(headers: &HeaderMap) -> Vec<String> {
    headers
        .get_all(SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok().map(str::to_string))
        .collect()
}

fn cookie_header(session: &SourceSession) -> String {
    let raw = session.raw_cookie.as_deref().unwrap_or("").trim();
    if !raw.is_empty() {
        return raw.to_string();
    }
    serialize_cookies(&session.cookies)
}

fn serialize_cookies(cookies: &[StoredCookie]) -> String {
    let now = now_ms();
    cookies
        .iter()
        .filter(|cookie| !cookie.name.is_empty())
        .filter(|cookie| {
            cookie
                .expires_at
                .map(|expires| expires > now)
                .unwrap_or(true)
        })
        .map(|cookie| format!("{}={}", cookie.name, cookie.value))
        .collect::<Vec<_>>()
        .join("; ")
}

fn parse_set_cookie_headers(headers: &[String]) -> Vec<StoredCookie> {
    headers
        .iter()
        .flat_map(|header| split_set_cookie_header(header))
        .filter_map(|cookie| parse_one_set_cookie(&cookie))
        .collect()
}

fn split_set_cookie_header(value: &str) -> Vec<String> {
    if value.trim().is_empty() {
        return Vec::new();
    }

    let mut out = Vec::new();
    let mut start = 0usize;
    let mut in_expires = false;
    let chars: Vec<char> = value.chars().collect();

    for (index, ch) in chars.iter().enumerate() {
        let prefix_start = index.saturating_sub(8);
        let chunk: String = chars[prefix_start..=index].iter().collect();
        if chunk.to_ascii_lowercase().ends_with("expires=") {
            in_expires = true;
        }
        if in_expires && *ch == ';' {
            in_expires = false;
        }
        if !in_expires && *ch == ',' && looks_like_next_cookie(&chars, index + 1) {
            out.push(
                chars[start..index]
                    .iter()
                    .collect::<String>()
                    .trim()
                    .to_string(),
            );
            start = index + 1;
        }
    }

    out.push(chars[start..].iter().collect::<String>().trim().to_string());
    out.into_iter().filter(|item| !item.is_empty()).collect()
}

fn looks_like_next_cookie(chars: &[char], start: usize) -> bool {
    let lookahead: String = chars
        .iter()
        .skip(start)
        .take(80)
        .collect::<String>()
        .trim_start()
        .to_string();
    let Some(eq_index) = lookahead.find('=') else {
        return false;
    };
    let name = &lookahead[..eq_index];
    !name.is_empty()
        && name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.'))
}

fn parse_one_set_cookie(value: &str) -> Option<StoredCookie> {
    let mut parts = value
        .split(';')
        .map(str::trim)
        .filter(|part| !part.is_empty());
    let name_value = parts.next()?;
    let (name, cookie_value) = name_value.split_once('=')?;
    let mut cookie = StoredCookie {
        name: name.trim().to_string(),
        value: cookie_value.trim().to_string(),
        path: Some("/".to_string()),
        ..StoredCookie::default()
    };
    if cookie.name.is_empty() {
        return None;
    }

    for attribute in parts {
        let (key, attr_value) = attribute.split_once('=').unwrap_or((attribute, ""));
        let key = key.trim().to_ascii_lowercase();
        let attr_value = attr_value.trim();
        match key.as_str() {
            "domain" => cookie.domain = Some(attr_value.to_string()),
            "path" => {
                cookie.path = Some(
                    if attr_value.is_empty() {
                        "/"
                    } else {
                        attr_value
                    }
                    .to_string(),
                )
            }
            "expires" => {
                if let Some(time) = parse_cookie_expires(attr_value) {
                    cookie.expires_at = Some(time);
                }
            }
            "max-age" => {
                if let Ok(seconds) = attr_value.parse::<i64>() {
                    cookie.expires_at = Some(now_ms() + seconds * 1000);
                }
            }
            "httponly" => cookie.http_only = true,
            "secure" => cookie.secure = true,
            "samesite" => cookie.same_site = Some(attr_value.to_string()),
            _ => {}
        }
    }

    Some(cookie)
}

fn parse_cookie_expires(value: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc2822(value)
        .or_else(|_| chrono::DateTime::parse_from_rfc3339(value))
        .ok()
        .map(|time| time.timestamp_millis())
}

fn merge_cookies(existing: Vec<StoredCookie>, incoming: Vec<StoredCookie>) -> Vec<StoredCookie> {
    let mut by_key: HashMap<String, StoredCookie> = HashMap::new();
    for cookie in existing {
        if !cookie.name.is_empty() {
            by_key.insert(cookie_key(&cookie), cookie);
        }
    }

    let now = now_ms();
    for cookie in incoming {
        if cookie.name.is_empty() {
            continue;
        }
        let key = cookie_key(&cookie);
        if cookie
            .expires_at
            .map(|expires| expires <= now)
            .unwrap_or(false)
        {
            by_key.remove(&key);
        } else {
            by_key.insert(key, cookie);
        }
    }

    by_key.into_values().collect()
}

fn cookie_key(cookie: &StoredCookie) -> String {
    format!(
        "{}|{}|{}",
        cookie.name,
        cookie.domain.as_deref().unwrap_or("").to_ascii_lowercase(),
        cookie.path.as_deref().unwrap_or("/")
    )
}

fn map_quickjs_runtime_error(err: JsError) -> SourceError {
    SourceError::new(
        SourceErrorCode::RuntimeUnavailable,
        format!("Failed to initialize QuickJS runtime: {}", err),
    )
}

fn map_quickjs_error(ctx: &Ctx<'_>, err: JsError, source_id: &str, method: &str) -> SourceError {
    if err.is_exception() {
        let exception = ctx.catch();
        let details = exception_details(exception);
        if let Some(auth_error) = map_auth_required_error(&details.message, source_id, method) {
            return auth_error;
        }
        let code = match details.code.as_deref() {
            Some("method_missing") => SourceErrorCode::MethodMissing,
            Some("invalid_json") => SourceErrorCode::InvalidJson,
            Some("timeout") => SourceErrorCode::Timeout,
            _ => SourceErrorCode::JsError,
        };
        let mut message = format!(
            "QuickJS source '{}' method '{}' failed: {}",
            source_id, method, details.message
        );
        if let Some(stack) = details.stack.filter(|stack| !stack.trim().is_empty()) {
            message.push('\n');
            message.push_str(&stack);
        }
        return SourceError::new(code, message);
    }

    let code = if err.to_string().to_ascii_lowercase().contains("interrupted") {
        SourceErrorCode::Timeout
    } else {
        SourceErrorCode::JsError
    };
    if let Some(auth_error) = map_auth_required_error(&err.to_string(), source_id, method) {
        return auth_error;
    }
    SourceError::new(
        code,
        format!(
            "QuickJS source '{}' method '{}' failed: {}",
            source_id, method, err
        ),
    )
}

fn map_auth_required_error(message: &str, source_id: &str, method: &str) -> Option<SourceError> {
    let lower = message.to_ascii_lowercase();
    let auth_missing = lower.contains("auth_required")
        || lower.contains("requires login")
        || lower.contains("auth missing")
        || lower.contains("connect the source");
    if !auth_missing {
        return None;
    }

    let source_name = pretty_source_name(source_id);
    let action = if method == "testAuth" {
        "validar a sessão"
    } else {
        "usar esta source"
    };
    Some(SourceError::new(
        SourceErrorCode::AuthRequired,
        format!(
            "{} precisa de login para {} neste perfil.",
            source_name, action
        ),
    ))
}

fn pretty_source_name(source_id: &str) -> String {
    let mut out = String::new();
    let mut capitalize_next = true;
    for ch in source_id.chars() {
        if ch == '-' || ch == '_' {
            out.push(' ');
            capitalize_next = true;
        } else if capitalize_next {
            for upper in ch.to_uppercase() {
                out.push(upper);
            }
            capitalize_next = false;
        } else {
            out.push(ch);
        }
    }
    if out.is_empty() {
        "Source".to_string()
    } else {
        out
    }
}

struct JsExceptionDetails {
    code: Option<String>,
    message: String,
    stack: Option<String>,
}

fn exception_details(value: rquickjs::Value<'_>) -> JsExceptionDetails {
    if let Some(object) = value.as_object() {
        return JsExceptionDetails {
            code: object.get::<_, String>("code").ok(),
            message: object
                .get::<_, String>("message")
                .ok()
                .filter(|message| !message.is_empty())
                .or_else(|| object.get::<_, String>("name").ok())
                .unwrap_or_else(|| format!("{:?}", value)),
            stack: object.get::<_, String>("stack").ok(),
        };
    }
    JsExceptionDetails {
        code: None,
        message: value
            .get::<String>()
            .unwrap_or_else(|_| format!("{:?}", value)),
        stack: None,
    }
}

/// Convert ES module `export default ...` to `globalThis.source = ...` so that
/// QuickJS can evaluate the script as a plain script (it doesn't support ES module
/// syntax in `eval`). This is a simple text replacement that handles the common
/// pattern used by Waluna source plugins.
fn strip_esm_export(script: &str) -> String {
    // Match `export default` at the start of a line (with optional leading whitespace)
    // and replace with `globalThis.source =`
    let re = regex::Regex::new(r"(?m)^(\s*)export\s+default\b").unwrap();
    re.replace(script, "${1}globalThis.source =").into_owned()
}

const QUICKJS_BOOTSTRAP: &str = r#"
(function () {
  const formatLogItem = (item) => {
    if (typeof item === "string") return item;
    if (item instanceof Error) return item.stack || item.message || String(item);
    try { return JSON.stringify(item); } catch { return String(item); }
  };

  const log = (level, items) => {
    try { __walunaLog(level, items.map(formatLogItem).join(" ")); } catch {}
  };

  globalThis.console = Object.freeze({
    log: (...items) => log("info", items),
    info: (...items) => log("info", items),
    warn: (...items) => log("warn", items),
    error: (...items) => log("error", items),
    debug: (...items) => log("debug", items),
  });

  for (const name of ["require", "process", "fs", "child_process", "Deno", "Bun", "Buffer", "__dirname", "__filename"]) {
    try {
      Object.defineProperty(globalThis, name, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {}
  }

  if (typeof String.prototype.normalize !== "function") {
    Object.defineProperty(String.prototype, "normalize", {
      value: function () { return String(this); },
    });
  }
  if (typeof Array.prototype.at !== "function") {
    Object.defineProperty(Array.prototype, "at", {
      value: function (index) {
        const resolved = index < 0 ? this.length + index : index;
        return this[resolved];
      },
    });
  }
  globalThis.setTimeout = (callback, delay = 0, ...args) => {
    const ms = Math.max(0, Math.min(Number(delay) || 0, 8000));
    __walunaSleep(ms);
    if (typeof callback === "function") callback(...args);
    return 0;
  };
  globalThis.clearTimeout = () => {};
  globalThis.setInterval = globalThis.setTimeout;
  globalThis.clearInterval = globalThis.clearTimeout;

  const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  globalThis.btoa = (input) => {
    const str = String(input);
    let out = "";
    for (let i = 0; i < str.length; i += 3) {
      const a = str.charCodeAt(i);
      const b = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      const c = i + 2 < str.length ? str.charCodeAt(i + 2) : 0;
      if (a > 255 || b > 255 || c > 255) throw new Error("btoa: character out of Latin1 range");
      const triple = (a << 16) | (b << 8) | c;
      out += BASE64_CHARS[(triple >> 18) & 63];
      out += BASE64_CHARS[(triple >> 12) & 63];
      out += i + 1 < str.length ? BASE64_CHARS[(triple >> 6) & 63] : "=";
      out += i + 2 < str.length ? BASE64_CHARS[triple & 63] : "=";
    }
    return out;
  };
  globalThis.atob = (input) => {
    const clean = String(input).replace(/[\t\n\f\r ]+/g, "").replace(/=+$/, "");
    if (clean.length % 4 === 1) throw new Error("atob: invalid base64 string");
    let out = "";
    let buffer = 0;
    let bits = 0;
    for (let i = 0; i < clean.length; i += 1) {
      const idx = BASE64_CHARS.indexOf(clean[i]);
      if (idx === -1) throw new Error("atob: invalid character");
      buffer = (buffer << 6) | idx;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out += String.fromCharCode((buffer >> bits) & 255);
      }
    }
    return out;
  };

  class WalunaURL {
    constructor(input, base) {
      const parsed = JSON.parse(__walunaParseUrl(String(input), base == null ? "" : String(base)));
      this.href = parsed.href;
      this.protocol = parsed.protocol;
      this.hostname = parsed.hostname;
      this.host = parsed.host;
      this.port = parsed.port;
      this.pathname = parsed.pathname;
      this.search = parsed.search;
      this.hash = parsed.hash;
      this.origin = parsed.origin;
      this.searchParams = {
        get: (key) => {
          const value = parsed.searchParams[String(key)];
          return value == null ? null : String(value);
        },
      };
    }
    toString() {
      return this.href;
    }
  }
  globalThis.URL = WalunaURL;

  globalThis.fetch = (url, options = {}) => {
    const method = String(options.method || "GET").toUpperCase();
    const headers = options.headers || {};
    const reqOptions = { method, headers };
    if (options.body != null) reqOptions.body = options.body;
    if (options.auth != null) reqOptions.auth = options.auth;
    if (options.timeoutMs != null) reqOptions.timeoutMs = options.timeoutMs;
    if (options.timeout_ms != null) reqOptions.timeoutMs = options.timeout_ms;
    const raw = __walunaHttpRequest(String(url), JSON.stringify(reqOptions));
    const response = JSON.parse(raw);
    const text = response.text ?? response.body ?? "";
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.status_text || response.statusText || "",
      url: response.url || String(url),
      headers: {
        get: (key) => (response.headers || {})[String(key).toLowerCase()] ?? null,
        entries: () => Object.entries(response.headers || {}),
      },
      text: () => text,
      json: () => text ? JSON.parse(text) : null,
      body: text,
    };
  };

  const parseOrNull = (raw) => {
    if (!raw) return null;
    return JSON.parse(raw);
  };

  const makeResponse = (raw) => {
    const response = JSON.parse(raw);
    response.text = response.text ?? response.body ?? "";
    response.body = response.body ?? response.text ?? "";
    response.json = () => {
      const text = response.text ?? response.body ?? "";
      return text ? JSON.parse(text) : null;
    };
    return response;
  };

  const createRuntimeContext = (baseContext) => {
    const auth = Object.freeze({
      hasAuth: Boolean(baseContext.sourceAuth?.hasAuth),
      getSession: () => parseOrNull(__walunaAuthGetSession()),
      getCookieHeader: () => __walunaAuthGetCookieHeader(),
      getBearerToken: () => __walunaAuthGetBearerToken(),
      refreshSession: () => Boolean(__walunaAuthRefresh()),
    });
    const http = {};
    http.request = (url, options = {}) => makeResponse(__walunaHttpRequest(String(url), JSON.stringify(options || {})));
    http.get = (url, options = {}) => http.request(url, { ...(options || {}), method: "GET" });
    http.post = (url, options = {}) => http.request(url, { ...(options || {}), method: "POST" });

    const browser = Object.freeze({
      inspect: (url, options = {}) =>
        JSON.parse(
          __walunaBrowserInspect(
            JSON.stringify({
              url: String(url || ""),
              ...(options || {}),
            }),
          ),
        ),
    });

    return Object.freeze({
      ...baseContext,
      sourceId: baseContext.sourceId || baseContext.sourceAuth?.sourceId,
      profileId: baseContext.profileId || baseContext.sourceAuth?.profileId || "default",
      auth,
      http,
      browser,
      log: (...items) => log("info", items),
    });
  };

  globalThis.__walunaInvoke = async (method, argsJson, contextJson) => {
    const plugin = globalThis.source;
    if (!plugin || typeof plugin !== "object") {
      const error = new Error("Source did not assign globalThis.source");
      error.code = "runtime_crashed";
      throw error;
    }
    if (typeof plugin[method] !== "function") {
      const sourceId = plugin.id || "unknown";
      const error = new Error(`Source '${sourceId}' does not implement '${method}'`);
      error.code = "method_missing";
      throw error;
    }
    const args = JSON.parse(argsJson || "[]");
    const context = createRuntimeContext(JSON.parse(contextJson || "{}"));
    const data = await plugin[method](...args, context);
    return JSON.stringify(data === undefined ? null : data);
  };
})();
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::profiles::types::{SourceSessionMetadata, UserProfile};
    use crate::infra::sources::types::{
        RuntimeSourceAuthContext, SourceAuthType, SourceInfo, SourceManifest,
    };
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::thread;

    static TEST_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

    #[test]
    fn cookie_split_parse_merge_and_serialize() {
        let parsed = parse_set_cookie_headers(&[String::from(
            "a=1; Path=/; HttpOnly, b=2; Expires=Wed, 21 Oct 2037 07:28:00 GMT; Path=/x",
        )]);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].name, "a");
        assert!(parsed[0].http_only);
        assert_eq!(parsed[1].name, "b");
        assert_eq!(parsed[1].path.as_deref(), Some("/x"));

        let merged = merge_cookies(
            vec![StoredCookie {
                name: "a".to_string(),
                value: "old".to_string(),
                path: Some("/".to_string()),
                ..StoredCookie::default()
            }],
            parsed,
        );
        assert!(serialize_cookies(&merged).contains("a=1"));
        assert!(serialize_cookies(&merged).contains("b=2"));
    }

    #[tokio::test]
    async fn quickjs_executes_source_methods_and_json_roundtrip() {
        let (runtime, source, context, _profiles, _dir) = setup_runtime(
            r#"
            globalThis.source = {
              id: "mock",
              search(query, ctx) {
                return [{ id: "mock-1", title: "Mock " + query, url: "/mock-1", sourceId: ctx.sourceId }];
              },
              getAnime(anime) {
                return { ...anime, loaded: true };
              },
              getEpisodes() {
                return [{ id: "ep-1", number: 1, title: "Episode 1" }];
              },
              getStreams() {
                return [{ url: "https://example.com/video.mp4", quality: "HD", type: "mp4" }];
              },
              testAuth(ctx) {
                return { ok: true, hasAuth: ctx.auth.hasAuth };
              },
            };
            "#,
            false,
        )
        .await;

        let search = runtime
            .call(
                &source,
                "search",
                vec![JsonValue::String("Query".to_string())],
                context.clone(),
                Duration::from_secs(2),
            )
            .await
            .unwrap();
        assert_eq!(search[0]["title"], "Mock Query");
        assert_eq!(search[0]["sourceId"], "mock");

        let anime = runtime
            .call(
                &source,
                "getAnime",
                vec![json!({ "id": "a1", "nested": { "ok": true } })],
                context.clone(),
                Duration::from_secs(2),
            )
            .await
            .unwrap();
        assert_eq!(anime["loaded"], true);
        assert_eq!(anime["nested"]["ok"], true);

        let episodes = runtime
            .call(
                &source,
                "getEpisodes",
                vec![json!({})],
                context.clone(),
                Duration::from_secs(2),
            )
            .await
            .unwrap();
        assert_eq!(episodes[0]["number"], 1);

        let streams = runtime
            .call(
                &source,
                "getStreams",
                vec![json!({})],
                context.clone(),
                Duration::from_secs(2),
            )
            .await
            .unwrap();
        assert_eq!(streams[0]["quality"], "HD");

        let auth = runtime
            .call(&source, "testAuth", vec![], context, Duration::from_secs(2))
            .await
            .unwrap();
        assert_eq!(auth["ok"], true);
        assert_eq!(auth["hasAuth"], false);
    }

    #[tokio::test]
    async fn quickjs_reports_missing_method_and_js_exception() {
        let (runtime, source, context, _profiles, _dir) = setup_runtime(
            r#"
            globalThis.source = {
              id: "mock",
              search() { throw new Error("boom"); },
            };
            "#,
            false,
        )
        .await;

        let missing = runtime
            .call(
                &source,
                "getAnime",
                vec![],
                context.clone(),
                Duration::from_secs(2),
            )
            .await
            .unwrap_err();
        assert!(matches!(missing.code, SourceErrorCode::MethodMissing));
        assert!(missing.message.contains("getAnime"));

        let thrown = runtime
            .call(&source, "search", vec![], context, Duration::from_secs(2))
            .await
            .unwrap_err();
        assert!(matches!(thrown.code, SourceErrorCode::JsError));
        assert!(thrown.message.contains("boom"));
    }

    #[tokio::test]
    async fn quickjs_does_not_expose_node_apis_and_exposes_fetch() {
        let (runtime, source, context, _profiles, _dir) = setup_runtime(
            r#"
            globalThis.source = {
              id: "mock",
              search() {
                return {
                  process: typeof process,
                  require: typeof require,
                  fs: typeof fs,
                  childProcess: typeof child_process,
                  buffer: typeof Buffer,
                  fetch: typeof fetch,
                };
              },
            };
            "#,
            false,
        )
        .await;

        let result = runtime
            .call(&source, "search", vec![], context, Duration::from_secs(2))
            .await
            .unwrap();
        assert_eq!(result["process"], "undefined");
        assert_eq!(result["require"], "undefined");
        assert_eq!(result["fs"], "undefined");
        assert_eq!(result["childProcess"], "undefined");
        assert_eq!(result["buffer"], "undefined");
        // Fetch is an intentional browser-compatible bridge implemented below;
        // it is not a Node API.
        assert_eq!(result["fetch"], "function");
    }

    #[tokio::test]
    async fn quickjs_interrupts_infinite_loop() {
        let (runtime, source, context, _profiles, _dir) = setup_runtime(
            r#"
            globalThis.source = {
              id: "mock",
              search() { while (true) {} },
            };
            "#,
            false,
        )
        .await;

        let err = runtime
            .call(
                &source,
                "search",
                vec![],
                context,
                Duration::from_millis(50),
            )
            .await
            .unwrap_err();
        assert!(matches!(
            err.code,
            SourceErrorCode::Timeout | SourceErrorCode::JsError
        ));
    }

    #[tokio::test]
    async fn quickjs_resolves_timeout_promises() {
        let (runtime, source, context, _profiles, _dir) = setup_runtime(
            r#"
            function sleep(ms) {
              return new Promise((resolve) => setTimeout(resolve, ms));
            }
            globalThis.source = {
              id: "mock",
              async search() {
                await sleep(1);
                return [{ id: "ok", title: "ok" }];
              },
            };
            "#,
            false,
        )
        .await;

        let result = runtime
            .call(&source, "search", vec![], context, Duration::from_secs(2))
            .await
            .unwrap();
        assert_eq!(result[0]["id"], "ok");
    }

    #[tokio::test]
    async fn quickjs_http_get_and_post_use_rust_client() {
        let base_url = spawn_http_server(2);
        let (runtime, source, mut context, _profiles, _dir) = setup_runtime(
            r#"
            globalThis.source = {
              id: "mock",
              async search(_, ctx) {
                const getResponse = await ctx.http.get(ctx.extra.baseUrl + "/get");
                const postResponse = await ctx.http.post(ctx.extra.baseUrl + "/post", {
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ ok: true }),
                });
                return {
                  getStatus: getResponse.status,
                  getText: getResponse.text,
                  postStatus: postResponse.status,
                  postJson: await postResponse.json(),
                };
              },
            };
            "#,
            false,
        )
        .await;
        context
            .extra
            .insert("baseUrl".to_string(), JsonValue::String(base_url));

        let result = runtime
            .call(
                &source,
                "search",
                vec![JsonValue::String("x".to_string())],
                context,
                Duration::from_secs(5),
            )
            .await
            .unwrap();
        assert_eq!(result["getStatus"], 200);
        assert_eq!(result["getText"], "GET OK");
        assert_eq!(result["postStatus"], 201);
        assert_eq!(result["postJson"]["method"], "POST");
    }

    #[tokio::test]
    async fn quickjs_auth_applies_and_updates_session_cookies() {
        let base_url = spawn_http_server(1);
        let (runtime, source, mut context, profiles, _dir) = setup_runtime(
            r#"
            globalThis.source = {
              id: "mock",
              async testAuth(ctx) {
                const response = await ctx.http.get(ctx.extra.baseUrl + "/auth", { auth: true });
                return {
                  ok: response.ok,
                  echoedCookie: response.text,
                  cookieHeader: ctx.auth.getCookieHeader(),
                  hasSession: Boolean(ctx.auth.getSession()),
                };
              },
            };
            "#,
            true,
        )
        .await;
        context
            .extra
            .insert("baseUrl".to_string(), JsonValue::String(base_url));
        profiles
            .write_source_session(
                "default",
                "mock",
                SourceSession {
                    profile_id: "default".to_string(),
                    source_id: "mock".to_string(),
                    cookies: vec![StoredCookie {
                        name: "session".to_string(),
                        value: "old".to_string(),
                        path: Some("/".to_string()),
                        ..StoredCookie::default()
                    }],
                    raw_cookie: None,
                    access_token: Some("token".to_string()),
                    refresh_token: None,
                    headers: None,
                    expires_at: None,
                    metadata: SourceSessionMetadata::default(),
                },
            )
            .await
            .unwrap();

        let result = runtime
            .call(&source, "testAuth", vec![], context, Duration::from_secs(5))
            .await
            .unwrap();
        assert_eq!(result["ok"], true);
        assert_eq!(result["echoedCookie"], "session=old");
        assert_eq!(result["cookieHeader"], "session=new");
        assert_eq!(result["hasSession"], true);

        let session = profiles
            .read_source_session("default", "mock")
            .await
            .unwrap()
            .unwrap();
        assert!(serialize_cookies(&session.cookies).contains("session=new"));
        assert!(session.metadata.last_successful_request.is_some());
    }

    #[tokio::test]
    async fn repository_sources_load_in_quickjs() {
        let pool = in_memory_pool().await;
        let profiles = ProfileManager::new_with_pool(pool);
        let sources_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("core/bundled/sources");
        let runtime = QuickJsSourceRuntime::new(sources_dir.clone(), profiles);

        let manifests: Vec<SourceManifest> = serde_json::from_slice(
            &std::fs::read(sources_dir.join("index.json")).unwrap(),
        ).unwrap();
        assert!(!manifests.is_empty());
        for manifest in manifests {
            let id = manifest.id.clone();
            let path = sources_dir.join(&manifest.file);
            let has_auth = manifest.has_auth;
            let source = LoadedSource {
                info: SourceInfo::from_manifest(&manifest, path.to_string_lossy().to_string()),
                manifest,
                absolute_file: path.to_string_lossy().to_string(),
            };
            let context = SourceContext {
                profile_id: Some("default".to_string()),
                source_id: Some(id.clone()),
                source_auth: Some(RuntimeSourceAuthContext {
                    profile_id: "default".to_string(),
                    source_id: id.clone(),
                    has_auth,
                    auth: source.manifest.auth.clone(),
                    source_auth_dir: sources_dir.to_string_lossy().to_string(),
                    session_path: sources_dir
                        .join(format!("{}.session.json", id))
                        .to_string_lossy()
                        .to_string(),
                    cache_base_dir: sources_dir.to_string_lossy().to_string(),
                }),
                ..SourceContext::default()
            };
            let err = runtime
                .call(
                    &source,
                    "__walunaMissingMethod",
                    vec![],
                    context,
                    Duration::from_secs(2),
                )
                .await
                .unwrap_err();
            assert!(
                matches!(err.code, SourceErrorCode::MethodMissing),
                "source {} failed to load: {}",
                id,
                err.message
            );
        }
    }

    #[test]
    fn source_info_reports_quickjs_runtime() {
        let manifest = base_manifest(false);
        let info = SourceInfo::from_manifest(&manifest, "mock.js".to_string());
        assert_eq!(info.runtime, "quickjs");
    }

    #[tokio::test]
    async fn shared_auth_source_reads_parent_session_cookies() {
        let (runtime, mut source, mut context, profiles, dir) = setup_runtime(
            r#"export default {
                id: "child-source",
                testAuth(ctx) {
                    return { cookie: ctx.auth.getCookieHeader(), bearer: ctx.auth.getBearerToken() };
                }
            }"#,
            true,
        )
        .await;

        source.manifest.id = "child-source".to_string();
        source.manifest.auth_session_source = Some("parent-source".to_string());
        context.source_id = Some("child-source".to_string());
        context.source_auth = Some(RuntimeSourceAuthContext {
            profile_id: "default".to_string(),
            source_id: "parent-source".to_string(),
            has_auth: true,
            auth: source.manifest.auth.clone(),
            source_auth_dir: dir.to_string_lossy().to_string(),
            session_path: dir.join("parent.session.json").to_string_lossy().to_string(),
            cache_base_dir: dir.to_string_lossy().to_string(),
        });

        let session = SourceSession {
            profile_id: "default".to_string(),
            source_id: "parent-source".to_string(),
            cookies: vec![StoredCookie {
                name: "sb-auth-auth-token".to_string(),
                value: "shared-cookie".to_string(),
                ..StoredCookie::default()
            }],
            raw_cookie: None,
            access_token: Some("shared-jwt".to_string()),
            refresh_token: Some("shared-rt".to_string()),
            headers: None,
            expires_at: Some(now_ms() + 3_600_000),
            metadata: SourceSessionMetadata::default(),
        };
        profiles
            .write_source_session("default", "parent-source", session)
            .await
            .unwrap();

        let value = runtime
            .call(&source, "testAuth", vec![], context, Duration::from_secs(2))
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(value["cookie"], "sb-auth-auth-token=shared-cookie");
        assert_eq!(value["bearer"], "shared-jwt");
    }

    async fn setup_runtime(
        source_code: &str,
        has_auth: bool,
    ) -> (
        QuickJsSourceRuntime,
        LoadedSource,
        SourceContext,
        ProfileManager,
        PathBuf,
    ) {
        let pool = in_memory_pool().await;
        let profiles = ProfileManager::new_with_pool(pool);
        let dir = test_sources_dir();
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("mock.js");
        std::fs::write(&file, source_code).unwrap();

        let runtime = QuickJsSourceRuntime::new(dir.clone(), profiles.clone());
        let manifest = base_manifest(has_auth);
        let source = LoadedSource {
            info: SourceInfo::from_manifest(&manifest, file.to_string_lossy().to_string()),
            manifest,
            absolute_file: file.to_string_lossy().to_string(),
        };
        let context = SourceContext {
            profile_id: Some("default".to_string()),
            source_id: Some("mock".to_string()),
            source_auth: Some(RuntimeSourceAuthContext {
                profile_id: "default".to_string(),
                source_id: "mock".to_string(),
                has_auth,
                auth: source.manifest.auth.clone(),
                source_auth_dir: dir.to_string_lossy().to_string(),
                session_path: dir.join("mock.session.json").to_string_lossy().to_string(),
                cache_base_dir: dir.to_string_lossy().to_string(),
            }),
            ..SourceContext::default()
        };

        (runtime, source, context, profiles, dir)
    }

    fn base_manifest(has_auth: bool) -> SourceManifest {
        SourceManifest {
            id: "mock".to_string(),
            name: "Mock".to_string(),
            version: "1.0.0".to_string(),
            file: "./mock.js".to_string(),
            description: None,
            source_type: super::super::types::SourceType::Anime,
            content_type: None,
            enabled: true,
            priority: 50,
            has_dubbed_filtering: false,
            has_images: true,
            content_source: false,
            auth_session_source: None,
            has_auth,
            auth: Some(SourceAuthConfig {
                    desktop: None,
                auth_type: if has_auth {
                    SourceAuthType::Browser
                } else {
                    SourceAuthType::None
                },
                login_url: None,
                renew_url: None,
                test_url: None,
                renew_headers: None,
                mobile: None,
            }),
            matching: Default::default(),
            endpoints: Vec::new(),
            icon_url: None,
            country: None,
            language: Vec::new(),
            timeout_ms: 20_000,
        }
    }

    async fn in_memory_pool() -> sqlx::SqlitePool {
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .create_if_missing(true)
            .pragma("foreign_keys", "ON");
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/001_initial_schema.sql"))
            .execute(&pool)
            .await
            .unwrap();
        let profile = UserProfile::default_profile(now_ms());
        sqlx::query(
            "INSERT INTO profiles (id, name, avatar, accent_color, preferences_json, playback_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&profile.id)
        .bind(&profile.name)
        .bind(&profile.avatar)
        .bind(&profile.accent_color)
        .bind(serde_json::to_string(&profile.preferences).unwrap())
        .bind(serde_json::to_string(&profile.playback).unwrap())
        .bind(profile.created_at)
        .bind(profile.updated_at)
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    fn test_sources_dir() -> PathBuf {
        let counter = TEST_DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "waluna-quickjs-test-{}-{}-{}",
            std::process::id(),
            now_ms(),
            counter
        ))
    }

    fn spawn_http_server(request_count: usize) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        thread::spawn(move || {
            for mut stream in listener.incoming().flatten().take(request_count) {
                let mut buffer = [0_u8; 4096];
                let read = stream.read(&mut buffer).unwrap_or(0);
                let request = String::from_utf8_lossy(&buffer[..read]);
                let is_post = request.starts_with("POST ");
                let is_auth = request.starts_with("GET /auth ");
                let cookie = request
                    .lines()
                    .find_map(|line| {
                        line.strip_prefix("cookie: ")
                            .or_else(|| line.strip_prefix("Cookie: "))
                    })
                    .unwrap_or("");
                let (status, body, set_cookie) = if is_auth {
                    (
                        "200 OK",
                        cookie.to_string(),
                        Some("session=new; Path=/; HttpOnly"),
                    )
                } else if is_post {
                    ("201 Created", r#"{"method":"POST"}"#.to_string(), None)
                } else {
                    ("200 OK", "GET OK".to_string(), None)
                };
                let set_cookie_header = set_cookie
                    .map(|cookie| format!("Set-Cookie: {}\r\n", cookie))
                    .unwrap_or_default();
                let response = format!(
                    "HTTP/1.1 {}\r\nContent-Type: application/json\r\n{}Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                    status,
                    set_cookie_header,
                    body.len(),
                    body
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        format!("http://{}", addr)
    }

    fn spawn_scripted_http_server<F>(max_requests: usize, handler: F) -> String
    where
        F: Fn(&str, &str) -> (&'static str, &'static str, String) + Send + Sync + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handler = std::sync::Arc::new(handler);
        thread::spawn(move || {
            for mut stream in listener.incoming().flatten().take(max_requests) {
                let mut buffer = [0_u8; 8192];
                let read = stream.read(&mut buffer).unwrap_or(0);
                let request = String::from_utf8_lossy(&buffer[..read]).to_string();
                let first_line = request.lines().next().unwrap_or("");
                let mut parts = first_line.split_whitespace();
                let _method = parts.next().unwrap_or("GET");
                let path = parts.next().unwrap_or("/");
                let body = request.split("\r\n\r\n").nth(1).unwrap_or("");
                let (status, content_type, resp_body) = handler(path, body);
                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_body}",
                    resp_body.len()
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        format!("http://{}", addr)
    }

    #[tokio::test]
    async fn bundled_manifest_and_four_new_sources_execute_in_quickjs() {
        let bundled_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("core/bundled/sources");
        let manifest_raw = std::fs::read_to_string(bundled_dir.join("index.json")).unwrap();
        let manifests: Vec<SourceManifest> = serde_json::from_str(&manifest_raw).unwrap();
        for expected_id in ["animefire", "animesfhd", "otakulogia", "onlinecc", "sushi"] {
            let manifest = manifests
                .iter()
                .find(|entry| entry.id == expected_id)
                .unwrap_or_else(|| panic!("missing {expected_id} in index.json"));
            assert!(manifest.enabled);
            assert!(bundled_dir
                .join(manifest.file.trim_start_matches("./"))
                .is_file());
        }

        // 1. AnimesFHD
        let fhd_base = spawn_scripted_http_server(4, |path, _| {
            if path.starts_with("/api/series?") {
                (
                    "200 OK",
                    "application/json",
                    r#"{"series":[{"id":2892965276363214,"title":"Frieren","alt_titles":"Sousou no Frieren","cover_image":"/frieren.jpg","audios":["legendado"],"year":2023}],"has_more":false}"#.to_string(),
                )
            } else if path.starts_with("/api/series/2892965276363214") {
                (
                    "200 OK",
                    "application/json",
                    r#"{"series":{"id":2892965276363214,"title":"Frieren","category":"legendado"},"seo":{"season":1},"versions":[],"episodes":[{"id":9001,"episode_number":1,"title":"Episodio 1"}],"has_more":false}"#.to_string(),
                )
            } else if path == "/api/episodes/9001" {
                (
                    "200 OK",
                    "application/json",
                    r#"{"episode":{"id":9001,"series_id":2892965276363214,"episode_number":1},"versions":[],"sources":[{"url":"/cdn/ep1/master.m3u8","kind":"hls","media_kind":"s6","audio":"legendado","native_video":true}]}"#.to_string(),
                )
            } else {
                ("404 Not Found", "text/plain", String::new())
            }
        });
        let fhd_js = std::fs::read_to_string(bundled_dir.join("animesfhd.js"))
            .unwrap()
            .replace("https://animesfhd.net", &fhd_base);
        let (rt, mut src, ctx, _p, _d) = setup_runtime(&fhd_js, false).await;
        src.manifest.id = "animesfhd".to_string();
        let res = rt.call(&src, "search", vec![JsonValue::String("Frieren".into())], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert_eq!(res[0]["id"], "2892965276363214");
        let eps = rt.call(&src, "getEpisodes", vec![res[0].clone()], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert_eq!(eps[0]["id"], "9001");
        let streams = rt.call(&src, "getStreams", vec![eps[0].clone()], ctx, Duration::from_secs(3)).await.unwrap();
        assert_eq!(streams[0]["streamType"], "hls");
        assert!(streams[0]["url"].as_str().unwrap().ends_with("/cdn/ep1/master.m3u8"));

        // 2. Otakulogia
        let otaku_base = spawn_scripted_http_server(4, |_, body| {
            if body.contains("SearchAnimes") {
                ("200 OK", "application/json", r#"{"data":{"searchAnimes":{"total":1,"offset":0,"limit":20,"items":[{"upstreamCid":292,"name":"Naruto","slug":"naruto","nameEn":"NARUTO","posterUrl":"https://img.example/naruto.jpg","year":2002,"audioMix":"Misto"}]}}}"#.to_string())
            } else if body.contains("AnimeCatalogDetail") {
                ("200 OK", "application/json", r#"{"data":{"animeCatalogDetail":{"anime":{"upstreamCid":292,"name":"Naruto","slug":"naruto"},"seasons":[{"upstreamTid":10,"name":"Temporada 1 | Dublado","audioType":"DUB"},{"upstreamTid":20,"name":"Temporada 1 | Legendado","audioType":"LEG"}],"episodes":[{"upstreamId":101,"title":"T01 EP. 01 - Voltando","episodeNumber":1,"upstreamTempId":10,"videoUrlFhd":"https://cdn.example/dub.mp4","videoType":"mp4","audioType":"DUB"},{"upstreamId":202,"title":"T01 EP. 01 - Return","episodeNumber":1,"upstreamTempId":20,"videoUrl":"https://cdn.example/sub.mp4","videoType":"mp4","audioType":"LEG"}]}}}"#.to_string())
            } else if body.contains("202") {
                ("200 OK", "application/json", r#"{"data":{"requiresVipToWatch":true}}"#.to_string())
            } else {
                ("200 OK", "application/json", r#"{"data":{"requiresVipToWatch":false}}"#.to_string())
            }
        });
        let otaku_js = std::fs::read_to_string(bundled_dir.join("otakulogia.js"))
            .unwrap()
            .replace("https://api.otakulogia.com/graphql", &format!("{otaku_base}/graphql"))
            .replace("https://otakulogia.com", &otaku_base);
        let (rt, mut src, ctx, _p, _d) = setup_runtime(&otaku_js, false).await;
        src.manifest.id = "otakulogia".to_string();
        let res = rt.call(&src, "search", vec![JsonValue::String("Naruto".into())], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert_eq!(res[0]["id"], "292");
        let eps = rt.call(&src, "getEpisodes", vec![res[0].clone()], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert_eq!(eps.as_array().unwrap().len(), 1);
        assert_eq!(eps[0]["season"], 1);
        let streams = rt.call(&src, "getStreams", vec![eps[0].clone()], ctx, Duration::from_secs(3)).await.unwrap();
        assert_eq!(streams.as_array().unwrap().len(), 1);
        assert_eq!(streams[0]["url"], "https://cdn.example/dub.mp4");

        // 3. AnimesOnlineCC
        let cc_base = spawn_scripted_http_server(5, |path, _| {
            if path.starts_with("/search/") {
                ("200 OK", "text/html", r#"<div class="items"><article><div class="data"><h3><a href="/anime/jjk">Jujutsu Kaisen</a></h3></div><img data-src="/jjk.jpg"></article></div>"#.to_string())
            } else if path == "/anime/jjk" {
                ("200 OK", "text/html", r#"<h1>Jujutsu Kaisen</h1><div class="se-c"><div class="se-q"><span class="se-t">2</span></div><div class="se-a"><ul class="episodios"><li><div class="numerando">Ep - 5</div><div class="episodiotitle"><a href="/ep/5">Episodio 5</a></div></li></ul></div></div>"#.to_string())
            } else if path == "/ep/5" {
                ("200 OK", "text/html", r##"<ul class="sourceslist"><li><a href="#option-1">Dublado</a></li><li><a href="#option-2">Legendado</a></li></ul><div id="option-1"><div class="wrap"><iframe src="/dub"></iframe></div></div><div id="option-2"><iframe src="/sub" referrerpolicy="no-referrer"></iframe></div>"##.to_string())
            } else {
                ("200 OK", "application/vnd.apple.mpegurl", "#EXTM3U\n#EXT-X-ENDLIST\n".to_string())
            }
        });
        let cc_js = std::fs::read_to_string(bundled_dir.join("onlinecc.js"))
            .unwrap()
            .replace("https://animesonlinecc.to", &cc_base);
        let (rt, mut src, ctx, _p, _d) = setup_runtime(&cc_js, false).await;
        src.manifest.id = "onlinecc".to_string();
        let res = rt.call(&src, "search", vec![JsonValue::String("Jujutsu".into())], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert!(res[0]["url"].as_str().unwrap().ends_with("/anime/jjk"));
        let eps = rt.call(&src, "getEpisodes", vec![res[0].clone()], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert_eq!(eps[0]["season"], 2);
        assert_eq!(eps[0]["number"], 5.0);
        let streams = rt.call(&src, "getStreams", vec![eps[0].clone()], ctx, Duration::from_secs(3)).await.unwrap();
        assert_eq!(streams.as_array().unwrap().len(), 2);

        // 4. Sushi Animes
        let sushi_base = spawn_scripted_http_server(4, |path, _| {
            if path.starts_with("/search/") {
                ("200 OK", "text/html", r#"<div class="list-item"><a class="list-title" href="/anime/bleach">Bleach (Dublado)</a><img data-src="/bleach.jpg"></div>"#.to_string())
            } else if path == "/anime/bleach" {
                ("200 OK", "text/html", r##"<h1>Bleach</h1><button data-bs-target="#season-1">Temporada 1</button><div class="tab-pane" id="season-1"><a class="epx-card" href="/anime/bleach-1-season-3-episode"><span>Continuar</span><span>3º Episódio</span><span class="epx-title" title="Ep 3">Ep 3</span></a></div>"##.to_string())
            } else if path == "/anime/bleach-1-season-3-episode" {
                ("200 OK", "text/html", r#"<input type="hidden" name="_TOKEN" value="tok"><button class="btn-service selected" data-id="71" data-player-name="Dublado"></button>"#.to_string())
            } else if path == "/ajax/embed" {
                ("200 OK", "text/html", r#"<iframe srcdoc="&lt;script&gt;var playerEmbed=&quot;https://cdn.example/bleach/ep3.m3u8&quot;;&lt;/script&gt;"></iframe>"#.to_string())
            } else {
                ("404 Not Found", "text/plain", String::new())
            }
        });
        let sushi_js = std::fs::read_to_string(bundled_dir.join("sushi.js"))
            .unwrap()
            .replace("https://sushianimes.com.br", &sushi_base);
        let (rt, mut src, ctx, _p, _d) = setup_runtime(&sushi_js, false).await;
        src.manifest.id = "sushi".to_string();
        let res = rt.call(&src, "search", vec![JsonValue::String("Bleach".into())], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert_eq!(res[0]["dubbed"], true);
        let eps = rt.call(&src, "getEpisodes", vec![res[0].clone()], ctx.clone(), Duration::from_secs(3)).await.unwrap();
        assert_eq!(eps[0]["season"], 1);
        assert_eq!(eps[0]["number"], 3.0);
        let streams = rt.call(&src, "getStreams", vec![eps[0].clone()], ctx, Duration::from_secs(3)).await.unwrap();
        assert_eq!(streams[0]["url"], "https://cdn.example/bleach/ep3.m3u8");
        assert_eq!(streams[0]["streamType"], "hls");
    }

    struct MockBrowserInspector {
        stream_url: String,
    }

    #[async_trait::async_trait]
    impl SourceBrowserInspector for MockBrowserInspector {
        async fn inspect(
            &self,
            _req: BrowserInspectRequest,
        ) -> Result<BrowserInspectResult, String> {
            Ok(BrowserInspectResult {
                available: true,
                blocked: false,
                ad_interstitial: false,
                urls: vec![super::super::runtime::BrowserInspectCandidate {
                    url: self.stream_url.clone(),
                    referrer_policy: String::new(),
                }],
                error: None,
            })
        }
    }

    #[tokio::test]
    async fn onlinecc_resolves_packed_js_and_browser_inspector_fallback() {
        let bundled_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("core/bundled/sources");
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let base = format!("http://{addr}");
        let packed_html = format!(
            r#"<script>eval(function(p,a,c,k,e,d){{while(c--)if(k[c])p=p.replace(new RegExp('\\b'+c.toString(a)+'\\b','g'),k[c]);return p}}('0({{1:"2://3/4/5.6"}});',10,7,'setup|file|http|{addr}|vid|ep1|m3u8'.split('|')))</script>"#
        );
        thread::spawn(move || {
            for mut stream in listener.incoming().flatten().take(6) {
                let mut buffer = [0_u8; 4096];
                let read = stream.read(&mut buffer).unwrap_or(0);
                let request = String::from_utf8_lossy(&buffer[..read]).to_string();
                let path = request
                    .lines()
                    .next()
                    .unwrap_or("")
                    .split_whitespace()
                    .nth(1)
                    .unwrap_or("/");
                let (ct, body) = if path == "/ep/packed" {
                    ("text/html", packed_html.clone())
                } else if path == "/ep/dynamic" {
                    (
                        "text/html",
                        r#"<div id="video_player"></div><script>/* runtime populated */</script>"#
                            .to_string(),
                    )
                } else {
                    (
                        "application/vnd.apple.mpegurl",
                        "#EXTM3U\n#EXT-X-ENDLIST\n".to_string(),
                    )
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: {ct}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });

        let packed_js = std::fs::read_to_string(bundled_dir.join("onlinecc.js"))
            .unwrap()
            .replace("https://animesonlinecc.to", &base);
        let (rt, mut src, ctx, _p, _d) = setup_runtime(&packed_js, false).await;
        src.manifest.id = "onlinecc".to_string();

        // Layer 1: Dean Edwards packer purely in QuickJS (no browser inspector attached)
        let packed_ep = serde_json::json!({ "id": format!("{base}/ep/packed"), "url": format!("{base}/ep/packed") });
        let streams = rt
            .call(&src, "getStreams", vec![packed_ep], ctx.clone(), Duration::from_secs(3))
            .await
            .unwrap();
        assert_eq!(streams[0]["streamType"], "hls");
        assert!(streams[0]["url"].as_str().unwrap().ends_with("/vid/ep1.m3u8"));

        // Layer 2: ctx.browser.inspect fallback resolves dynamic player URL
        let rt_with_browser = rt.with_browser_inspector(Some(Arc::new(MockBrowserInspector {
            stream_url: format!("{base}/rendered/stream.m3u8"),
        })));
        let dyn_ep = serde_json::json!({ "id": format!("{base}/ep/dynamic"), "url": format!("{base}/ep/dynamic") });
        let streams = rt_with_browser
            .call(&src, "getStreams", vec![dyn_ep], ctx, Duration::from_secs(3))
            .await
            .unwrap();
        assert_eq!(streams[0]["streamType"], "hls");
        assert!(streams[0]["url"].as_str().unwrap().ends_with("/rendered/stream.m3u8"));
    }

    #[tokio::test]
    async fn onlinecc_resolves_draft_blogger_before_sourceslist() {
        let bundled_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("core/bundled/sources");
        let base = spawn_scripted_http_server(3, |path, _| {
            if path == "/ep/overgeared-1" {
                (
                    "200 OK",
                    "text/html",
                    r##"<div id="option-1" class="play-box-iframe"><iframe src="https://draft.blogger.com/video.g?token=TOK123"></iframe></div><nav class="player"><ul class="options"><li><ul class="idTabs sourceslist scrolling"><li><a class="options" href="#option-1"><b></b> HD </a></li></ul></li></ul></nav>"##.to_string(),
                )
            } else {
                (
                    "200 OK",
                    "application/json",
                    ")]}'\n\n[[\"wrb.fr\",\"WcwnYd\",\"[1,null,[[\\\"https://cdn.googlevideo.example/videoplayback?itag=22\\\",[22]]]]\"]]".to_string(),
                )
            }
        });

        let js = std::fs::read_to_string(bundled_dir.join("onlinecc.js"))
            .unwrap()
            .replace("https://animesonlinecc.to", &base)
            .replace("parsed.protocol}//${parsed.host}/_/BloggerVideoPlayerUi", "parsed.protocol}//MOCK_BLOGGER_HOST/_/BloggerVideoPlayerUi")
            .replace("${parsed.protocol}//MOCK_BLOGGER_HOST", &base);
        let (rt, mut src, ctx, _p, _d) = setup_runtime(&js, false).await;
        src.manifest.id = "onlinecc".to_string();

        let ep = serde_json::json!({ "id": format!("{base}/ep/overgeared-1"), "url": format!("{base}/ep/overgeared-1") });
        let streams = rt
            .call(&src, "getStreams", vec![ep], ctx, Duration::from_secs(3))
            .await
            .unwrap();
        assert_eq!(streams[0]["url"], "https://cdn.googlevideo.example/videoplayback?itag=22");
        assert_eq!(streams[0]["quality"], "720p");
        assert_eq!(streams[0]["streamType"], "direct");
    }
}
