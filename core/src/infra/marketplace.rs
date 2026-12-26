use std::collections::HashMap;
use std::net::IpAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use tokio::sync::RwLock;

use crate::infra::sources::SourceManager;
use crate::plugins::{PluginAllowConfig, PluginManager};

pub const CURRENT_WALUNA_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const MARKETPLACE_GLOBAL_AUTO_UPDATE_KEY: &str = "marketplace_global_auto_update";
pub const DEFAULT_MARKETPLACE_REPO_URL: &str =
    "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/marketplace.json";
pub const DEFAULT_MARKETPLACE_REPO_NAME: &str = "Waluna Extensions";
const DEFAULT_MARKETPLACE_REPO_SEEDED_KEY: &str = "marketplace_default_repo_seeded_v1";

const MAX_CATALOG_BYTES: usize = 2 * 1024 * 1024;
const MAX_MANIFEST_BYTES: usize = 256 * 1024;
const MAX_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;
const MAX_ASSET_BYTES: usize = 5 * 1024 * 1024;

pub fn current_platform() -> &'static str {
    if cfg!(any(target_os = "android", target_os = "ios")) {
        "mobile"
    } else {
        "desktop"
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceCatalog {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    pub name: String,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub items: Vec<MarketplaceItem>,
}

fn default_schema_version() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceExtraFile {
    pub path: String,
    pub url: String,
    #[serde(default)]
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceItem {
    pub id: String,
    pub kind: String, // "source" | "plugin"
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub min_waluna_version: Option<String>,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub media: Option<String>, // "sub" | "dub" | "both"
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub nsfw: bool,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub icon_url: Option<String>,
    pub manifest_url: String,
    pub payload_url: String,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub allow: PluginAllowConfig,
    #[serde(default)]
    pub unsafe_flags: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<MarketplaceExtraFile>,
    #[serde(default)]
    pub source_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceRepoRecord {
    pub id: String,
    pub name: String,
    pub url: String,
    pub enabled: bool,
    #[serde(default)]
    pub auto_update: bool,
    pub last_fetched_at: Option<i64>,
    pub last_error: Option<String>,
    pub added_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogItemView {
    #[serde(flatten)]
    pub item: MarketplaceItem,
    pub repo_id: String,
    pub repo_name: String,
    pub status: String, // not_installed | installed | update_available | incompatible
    pub installed_version: Option<String>,
    pub update_version: Option<String>,
    pub auto_update: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePreviewResult {
    pub kind: String,
    pub id: String,
    pub current_version: String,
    pub next_version: String,
    pub permissions_changed: bool,
    pub allow_changed: bool,
    pub unsafe_flags_changed: bool,
    pub old_permissions: Vec<String>,
    pub new_permissions: Vec<String>,
    pub old_allow: PluginAllowConfig,
    pub new_allow: PluginAllowConfig,
    pub old_unsafe_flags: Vec<String>,
    pub new_unsafe_flags: Vec<String>,
    pub diff: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRepoEntry {
    pub name: String,
    pub url: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInstalledEntry {
    pub kind: String,
    pub id: String,
    pub repo_url: Option<String>,
    pub version: String,
    pub manifest_url: Option<String>,
    pub payload_url: Option<String>,
    pub sha256: Option<String>,
    pub auto_update: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupBundle {
    pub schema_version: u32,
    pub exported_at: String,
    pub waluna_version: String,
    pub repos: Vec<BackupRepoEntry>,
    pub installed: Vec<BackupInstalledEntry>,
    pub source_settings: HashMap<String, HashMap<String, Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingUpdateSummary {
    pub kind: String,
    pub id: String,
    pub current_version: String,
    pub next_version: String,
    pub security_changed: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupUpdateReport {
    pub updates_found: usize,
    pub auto_updated: usize,
    pub pending: Vec<PendingUpdateSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallRequest {
    pub repo_id: Option<String>,
    pub kind: String,
    pub id: String,
    #[serde(default)]
    pub auto_update: bool,
    #[serde(default)]
    pub manifest_url: Option<String>,
    #[serde(default)]
    pub payload_url: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
}

fn is_loopback_host(host: &str) -> bool {
    let lower = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if lower == "localhost" {
        return true;
    }
    lower.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

fn is_forbidden_ip(ip: IpAddr) -> bool {
    if ip.is_loopback() {
        return false;
    }
    match ip {
        IpAddr::V4(v4) => {
            v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_unspecified()
                || v4.is_multicast()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            v6.is_unspecified()
                || v6.is_multicast()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
        }
    }
}

pub fn validate_remote_url(raw: &str) -> Result<url::Url, String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|e| format!("invalid URL '{raw}': {e}"))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URLs with embedded credentials are not allowed".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must include a valid host".to_string())?;
    let loopback = is_loopback_host(host);
    match parsed.scheme() {
        "https" => {}
        "http" if loopback => {}
        "http" => {
            return Err(format!(
                "insecure http:// URL blocked for remote host '{host}'; use https://"
            ));
        }
        other => {
            return Err(format!("unsupported URL scheme '{other}'"));
        }
    }
    let bare_host = host.trim_matches(['[', ']']);
    if let Ok(ip) = bare_host.parse::<IpAddr>() {
        if is_forbidden_ip(ip) {
            return Err(format!("blocked private/internal IP address '{ip}'"));
        }
    }
    Ok(parsed)
}

pub fn verify_same_repo_origin(repo_url: &str, asset_url: &str) -> Result<(), String> {
    let repo = validate_remote_url(repo_url)?;
    let asset = validate_remote_url(asset_url)?;
    if repo.scheme() != asset.scheme()
        || !repo
            .host_str()
            .unwrap_or_default()
            .eq_ignore_ascii_case(asset.host_str().unwrap_or_default())
        || repo.port_or_known_default() != asset.port_or_known_default()
    {
        return Err(format!(
            "asset URL '{}' does not match repository origin '{}'",
            asset_url,
            repo.origin().ascii_serialization()
        ));
    }
    let raw_lower = asset.path().to_ascii_lowercase();
    if raw_lower.contains("..") || raw_lower.contains("%2e%2e") || raw_lower.contains('\\') {
        return Err(format!("asset URL contains unsafe path traversal: {asset_url}"));
    }
    let repo_dir = match repo.path().rfind('/') {
        Some(idx) => &repo.path()[..=idx],
        None => "/",
    };
    if !asset.path().starts_with(repo_dir) {
        return Err(format!(
            "asset URL '{}' escapes repository path prefix '{}'",
            asset_url, repo_dir
        ));
    }
    Ok(())
}

fn strip_utf8_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes)
}

async fn read_bounded_bytes(
    mut resp: reqwest::Response,
    max_bytes: usize,
    label: &str,
) -> Result<Vec<u8>, String> {
    if let Some(len) = resp.content_length() {
        if len as usize > max_bytes {
            return Err(format!(
                "{label} exceeds maximum allowed size ({len} > {max_bytes} bytes)"
            ));
        }
    }
    let mut out = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("failed reading {label}: {e}"))?
    {
        if out.len().saturating_add(chunk.len()) > max_bytes {
            return Err(format!(
                "{label} exceeds maximum allowed size ({max_bytes} bytes)"
            ));
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

struct SecurityBaseline<'a> {
    permissions: &'a [String],
    allow: &'a PluginAllowConfig,
    unsafe_flags: &'a [String],
}

pub fn normalize_repo_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("repo URL cannot be empty".to_string());
    }

    if let Some(rest) = trimmed.strip_prefix("waluna://") {
        let parsed = url::Url::parse(&format!("waluna://{rest}"))
            .map_err(|e| format!("invalid waluna:// deep link: {e}"))?;
        if parsed.host_str() != Some("add-repo") {
            return Err("unsupported waluna:// deep link action (expected add-repo)".to_string());
        }
        let target = parsed
            .query_pairs()
            .find(|(k, _)| k == "url")
            .map(|(_, v)| v.into_owned())
            .ok_or_else(|| "waluna://add-repo link missing ?url= parameter".to_string())?;
        return normalize_repo_url(&target);
    }

    if let Some(rest) = trimmed.strip_prefix("gh:") {
        return normalize_forge_shortcut(rest, "github.com", "https://raw.githubusercontent.com", "");
    }
    if let Some(rest) = trimmed.strip_prefix("gl:") {
        return normalize_forge_shortcut(rest, "gitlab.com", "https://gitlab.com", "/-/raw");
    }
    if let Some(rest) = trimmed.strip_prefix("bb:") {
        return normalize_forge_shortcut(rest, "bitbucket.org", "https://bitbucket.org", "/raw");
    }
    if let Some(rest) = trimmed.strip_prefix("cb:") {
        return normalize_forge_shortcut(rest, "codeberg.org", "https://codeberg.org", "/raw/branch");
    }

    let parsed = url::Url::parse(trimmed).map_err(|e| format!("invalid repo URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("repo URL must use http, https, gh:, gl:, bb:, cb:, or waluna://add-repo".to_string());
    }

    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let segments: Vec<&str> = parsed.path().split('/').filter(|s| !s.is_empty()).collect();

    if host == "github.com" {
        if segments.len() >= 4 && segments[2] == "blob" {
            return Ok(format!(
                "https://raw.githubusercontent.com/{}/{}/{}/{}",
                segments[0],
                segments[1],
                segments[3],
                segments[4..].join("/")
            ));
        }
        if segments.len() == 2 {
            return Ok(format!(
                "https://raw.githubusercontent.com/{}/{}/main/marketplace.json",
                segments[0], segments[1]
            ));
        }
    } else if host == "gitlab.com" {
        if segments.len() >= 5 && segments[2] == "-" && segments[3] == "blob" {
            return Ok(format!(
                "https://gitlab.com/{}/{}/-/raw/{}/{}",
                segments[0],
                segments[1],
                segments[4],
                segments[5..].join("/")
            ));
        }
        if segments.len() == 2 {
            return Ok(format!(
                "https://gitlab.com/{}/{}/-/raw/main/marketplace.json",
                segments[0], segments[1]
            ));
        }
    } else if host == "bitbucket.org" {
        if segments.len() >= 4 && segments[2] == "src" {
            return Ok(format!(
                "https://bitbucket.org/{}/{}/raw/{}/{}",
                segments[0],
                segments[1],
                segments[3],
                segments[4..].join("/")
            ));
        }
        if segments.len() == 2 {
            return Ok(format!(
                "https://bitbucket.org/{}/{}/raw/main/marketplace.json",
                segments[0], segments[1]
            ));
        }
    } else if host == "codeberg.org" {
        if segments.len() >= 5 && segments[2] == "src" && segments[3] == "branch" {
            return Ok(format!(
                "https://codeberg.org/{}/{}/raw/branch/{}/{}",
                segments[0],
                segments[1],
                segments[4],
                segments[5..].join("/")
            ));
        }
        if segments.len() == 2 {
            return Ok(format!(
                "https://codeberg.org/{}/{}/raw/branch/main/marketplace.json",
                segments[0], segments[1]
            ));
        }
    } else if let Some(blob_idx) = segments.iter().position(|s| *s == "blob") {
        // Generic Gitea / Forgejo / GitBucket blob URL -> raw URL.
        let mut raw_segs = segments.clone();
        raw_segs[blob_idx] = "raw";
        let origin = parsed.origin().ascii_serialization();
        return Ok(format!("{origin}/{}", raw_segs.join("/")));
    }

    Ok(parsed.to_string())
}

fn normalize_forge_shortcut(
    rest: &str,
    label: &str,
    raw_base: &str,
    raw_infix: &str,
) -> Result<String, String> {
    let rest = rest.trim().trim_matches('/');
    let (repo_part, branch) = if let Some((repo, br)) = rest.split_once('@') {
        (repo.trim_matches('/'), br.trim().to_string())
    } else {
        let parts: Vec<&str> = rest.split('/').filter(|p| !p.is_empty()).collect();
        if parts.len() == 2 {
            (rest, "main".to_string())
        } else if parts.len() >= 3 {
            let owner_repo = format!("{}/{}", parts[0], parts[1]);
            let br = parts[2..].join("/");
            return Ok(format!(
                "{raw_base}/{owner_repo}{raw_infix}/{br}/marketplace.json"
            ));
        } else {
            return Err(format!("shortcut for {label} must be owner/repo or owner/repo/branch"));
        }
    };
    let parts: Vec<&str> = repo_part.split('/').filter(|p| !p.is_empty()).collect();
    if parts.len() != 2 {
        return Err(format!("shortcut for {label} must specify owner/repo"));
    }
    let branch = if branch.is_empty() { "main".to_string() } else { branch };
    Ok(format!(
        "{raw_base}/{}/{}{raw_infix}/{branch}/marketplace.json",
        parts[0], parts[1]
    ))
}

pub fn is_version_compatible(min_version: Option<&str>, current_version: &str) -> bool {
    let Some(min_raw) = min_version.map(str::trim).filter(|s| !s.is_empty()) else {
        return true;
    };
    let parse_tuple = |v: &str| -> (u64, u64, u64) {
        let clean = v.trim_start_matches('v').split('-').next().unwrap_or("");
        let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
        (
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
        )
    };
    parse_tuple(current_version) >= parse_tuple(min_raw)
}

pub fn is_newer_version(current_version: &str, candidate_version: &str) -> bool {
    let parse_tuple = |v: &str| -> (u64, u64, u64) {
        let clean = v.trim_start_matches('v').split('-').next().unwrap_or("");
        let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
        (
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
        )
    };
    parse_tuple(candidate_version) > parse_tuple(current_version)
}

pub fn verify_sha256(bytes: &[u8], expected_hex: &str) -> Result<(), String> {
    let expected = expected_hex.trim().to_ascii_lowercase();
    if expected.is_empty() {
        return Ok(());
    }
    let actual = hex::encode(Sha256::digest(bytes));
    if actual != expected {
        return Err(format!(
            "sha256 mismatch: expected {expected}, got {actual}"
        ));
    }
    Ok(())
}

pub fn compute_unified_diff(old_text: &str, new_text: &str) -> String {
    let old_lines: Vec<&str> = old_text.lines().collect();
    let new_lines: Vec<&str> = new_text.lines().collect();
    if old_lines == new_lines {
        return String::new();
    }

    // Fast trim of identical prefix & suffix so single-line edits near top/bottom stay O(N).
    let mut prefix = 0usize;
    let min_len = old_lines.len().min(new_lines.len());
    while prefix < min_len && old_lines[prefix] == new_lines[prefix] {
        prefix += 1;
    }
    let mut suffix = 0usize;
    while suffix + prefix < min_len
        && old_lines[old_lines.len() - 1 - suffix] == new_lines[new_lines.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let old_mid = &old_lines[prefix..old_lines.len() - suffix];
    let new_mid = &new_lines[prefix..new_lines.len() - suffix];

    #[derive(Clone, Copy)]
    enum Op<'a> {
        Equal(&'a str),
        Remove(&'a str),
        Add(&'a str),
    }

    let mut ops: Vec<Op<'_>> = Vec::with_capacity(old_lines.len().max(new_lines.len()) + 8);
    for line in &old_lines[..prefix] {
        ops.push(Op::Equal(line));
    }

    let m = old_mid.len();
    let n = new_mid.len();
    if m.saturating_mul(n) <= 1_500_000 {
        let cols = n + 1;
        let mut dp = vec![0u32; (m + 1) * cols];
        for i in (0..m).rev() {
            for j in (0..n).rev() {
                dp[i * cols + j] = if old_mid[i] == new_mid[j] {
                    dp[(i + 1) * cols + (j + 1)] + 1
                } else {
                    dp[(i + 1) * cols + j].max(dp[i * cols + (j + 1)])
                };
            }
        }
        let (mut i, mut j) = (0usize, 0usize);
        while i < m && j < n {
            if old_mid[i] == new_mid[j] {
                ops.push(Op::Equal(old_mid[i]));
                i += 1;
                j += 1;
            } else if dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)] {
                ops.push(Op::Remove(old_mid[i]));
                i += 1;
            } else {
                ops.push(Op::Add(new_mid[j]));
                j += 1;
            }
        }
        while i < m {
            ops.push(Op::Remove(old_mid[i]));
            i += 1;
        }
        while j < n {
            ops.push(Op::Add(new_mid[j]));
            j += 1;
        }
    } else {
        for line in old_mid {
            ops.push(Op::Remove(line));
        }
        for line in new_mid {
            ops.push(Op::Add(line));
        }
    }

    for line in &old_lines[old_lines.len() - suffix..] {
        ops.push(Op::Equal(line));
    }

    // Group changed indices into unified hunks with 2 lines of surrounding context.
    let context = 2usize;
    let changed: Vec<usize> = ops
        .iter()
        .enumerate()
        .filter_map(|(idx, op)| (!matches!(op, Op::Equal(_))).then_some(idx))
        .collect();
    if changed.is_empty() {
        return String::new();
    }

    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for idx in changed {
        let start = idx.saturating_sub(context);
        let end = (idx + context + 1).min(ops.len());
        if let Some(last) = ranges.last_mut() {
            if start <= last.1 {
                last.1 = last.1.max(end);
                continue;
            }
        }
        ranges.push((start, end));
    }

    let mut out = String::new();
    for (start, end) in ranges {
        let mut old_line = 1usize;
        let mut new_line = 1usize;
        for op in &ops[..start] {
            match op {
                Op::Equal(_) => {
                    old_line += 1;
                    new_line += 1;
                }
                Op::Remove(_) => old_line += 1,
                Op::Add(_) => new_line += 1,
            }
        }
        let mut old_count = 0usize;
        let mut new_count = 0usize;
        for op in &ops[start..end] {
            match op {
                Op::Equal(_) => {
                    old_count += 1;
                    new_count += 1;
                }
                Op::Remove(_) => old_count += 1,
                Op::Add(_) => new_count += 1,
            }
        }
        out.push_str(&format!(
            "@@ -{old_line},{old_count} +{new_line},{new_count} @@\n"
        ));
        for op in &ops[start..end] {
            match op {
                Op::Equal(s) => {
                    out.push(' ');
                    out.push_str(s);
                    out.push('\n');
                }
                Op::Remove(s) => {
                    out.push('-');
                    out.push_str(s);
                    out.push('\n');
                }
                Op::Add(s) => {
                    out.push('+');
                    out.push_str(s);
                    out.push('\n');
                }
            }
            if out.len() > 96 * 1024 {
                out.push_str("... [diff truncado]\n");
                return out;
            }
        }
    }
    out
}

const CATALOG_CACHE_TTL: Duration = Duration::from_secs(60);

#[derive(Clone)]
pub struct MarketplaceService {
    db: SqlitePool,
    installed_root: PathBuf,
    source_manager: SourceManager,
    plugin_manager: PluginManager,
    http: reqwest::Client,
    catalog_cache: Arc<RwLock<HashMap<String, (Instant, MarketplaceCatalog)>>>,
}

impl MarketplaceService {
    pub fn new(
        db: SqlitePool,
        data_dir: &Path,
        source_manager: SourceManager,
        plugin_manager: PluginManager,
    ) -> Self {
        let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                return attempt.error("too many redirects");
            }
            if let Some(prev) = attempt.previous().last() {
                let next = attempt.url();
                let same_host = prev
                    .host_str()
                    .unwrap_or_default()
                    .eq_ignore_ascii_case(next.host_str().unwrap_or_default());
                let downgraded = prev.scheme() == "https" && next.scheme() != "https";
                if !same_host || downgraded {
                    return attempt.error("blocked cross-host or scheme-downgrade redirect");
                }
            }
            attempt.follow()
        });
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(redirect_policy)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            db,
            installed_root: data_dir.join("extensions").join("installed"),
            source_manager,
            plugin_manager,
            http,
            catalog_cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub async fn ensure_default_repo(&self) -> Result<bool, String> {
        let already_seeded = crate::db::repositories::settings::get(
            &self.db,
            DEFAULT_MARKETPLACE_REPO_SEEDED_KEY,
        )
        .await
        .ok()
        .flatten()
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("true"));
        if already_seeded {
            return Ok(false);
        }

        let url = normalize_repo_url(DEFAULT_MARKETPLACE_REPO_URL)?;
        validate_remote_url(&url)?;
        let id = hex::encode(Sha256::digest(url.as_bytes()))[..12].to_string();
        let now = Utc::now().timestamp_millis();

        let res = sqlx::query(
            "INSERT INTO marketplace_repos (id, name, url, enabled, added_at)
             VALUES (?, ?, ?, 1, ?)
             ON CONFLICT(url) DO NOTHING",
        )
        .bind(&id)
        .bind(DEFAULT_MARKETPLACE_REPO_NAME)
        .bind(&url)
        .bind(now)
        .execute(&self.db)
        .await
        .map_err(|e| format!("failed to seed default marketplace repo: {e}"))?;

        let _ = crate::db::repositories::settings::set(
            &self.db,
            DEFAULT_MARKETPLACE_REPO_SEEDED_KEY,
            "true",
            now,
        )
        .await;

        Ok(res.rows_affected() > 0)
    }

    pub async fn list_repos(&self) -> Result<Vec<MarketplaceRepoRecord>, String> {
        let rows: Vec<(String, String, String, i64, i64, Option<i64>, Option<String>, i64)> =
            sqlx::query_as(
                "SELECT id, name, url, enabled, auto_update, last_fetched_at, last_error, added_at
                 FROM marketplace_repos ORDER BY added_at ASC",
            )
            .fetch_all(&self.db)
            .await
            .map_err(|e| format!("failed to list repos: {e}"))?;
        Ok(rows
            .into_iter()
            .map(
                |(id, name, url, enabled, auto_update, last_fetched_at, last_error, added_at)| {
                    MarketplaceRepoRecord {
                        id,
                        name,
                        url,
                        enabled: enabled != 0,
                        auto_update: auto_update != 0,
                        last_fetched_at,
                        last_error,
                        added_at,
                    }
                },
            )
            .collect())
    }

    pub async fn set_repo_auto_update(&self, id: &str, enabled: bool) -> Result<bool, String> {
        let res = sqlx::query("UPDATE marketplace_repos SET auto_update = ? WHERE id = ?")
            .bind(if enabled { 1_i64 } else { 0_i64 })
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(|e| format!("failed updating repo auto_update: {e}"))?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn add_repo(
        &self,
        raw_url: &str,
        name_override: Option<&str>,
    ) -> Result<MarketplaceRepoRecord, String> {
        let url = normalize_repo_url(raw_url)?;
        validate_remote_url(&url)?;
        let id = hex::encode(Sha256::digest(url.as_bytes()))[..12].to_string();
        let now = Utc::now().timestamp_millis();
        let name = name_override
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| derive_repo_name(&url));

        sqlx::query(
            "INSERT INTO marketplace_repos (id, name, url, enabled, added_at)
             VALUES (?, ?, ?, 1, ?)
             ON CONFLICT(url) DO UPDATE SET name = excluded.name, enabled = 1",
        )
        .bind(&id)
        .bind(&name)
        .bind(&url)
        .bind(now)
        .execute(&self.db)
        .await
        .map_err(|e| format!("failed to save repo: {e}"))?;

        let actual = self
            .list_repos()
            .await?
            .into_iter()
            .find(|r| r.url == url)
            .ok_or_else(|| "repo not found after insert".to_string())?;
        self.catalog_cache.write().await.remove(&actual.id);
        Ok(actual)
    }

    pub async fn remove_repo(&self, id: &str) -> Result<bool, String> {
        let res = sqlx::query("DELETE FROM marketplace_repos WHERE id = ?")
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(|e| format!("failed to remove repo: {e}"))?;
        self.catalog_cache.write().await.remove(id);
        Ok(res.rows_affected() > 0)
    }

    async fn fetch_repo_catalog_inner(
        &self,
        repo: &MarketplaceRepoRecord,
        bypass_cache: bool,
    ) -> Result<MarketplaceCatalog, String> {
        if !bypass_cache {
            if let Some((fetched_at, cached)) = self.catalog_cache.read().await.get(&repo.id) {
                if fetched_at.elapsed() < CATALOG_CACHE_TTL {
                    return Ok(cached.clone());
                }
            }
        }
        validate_remote_url(&repo.url)?;
        let now = Utc::now().timestamp_millis();
        match self.http.get(&repo.url).send().await {
            Ok(resp) if resp.status().is_success() => {
                let raw_bytes = read_bounded_bytes(resp, MAX_CATALOG_BYTES, "marketplace.json")
                    .await?;
                let catalog: MarketplaceCatalog = serde_json::from_slice(strip_utf8_bom(&raw_bytes))
                    .map_err(|e| format!("invalid marketplace.json at {}: {e}", repo.url))?;
                let _ = sqlx::query(
                    "UPDATE marketplace_repos SET name = ?, last_fetched_at = ?, last_error = NULL WHERE id = ?",
                )
                .bind(&catalog.name)
                .bind(now)
                .bind(&repo.id)
                .execute(&self.db)
                .await;
                self.catalog_cache
                    .write()
                    .await
                    .insert(repo.id.clone(), (Instant::now(), catalog.clone()));
                Ok(catalog)
            }
            Ok(resp) => {
                let msg = format!("HTTP {} fetching {}", resp.status().as_u16(), repo.url);
                let _ = sqlx::query(
                    "UPDATE marketplace_repos SET last_fetched_at = ?, last_error = ? WHERE id = ?",
                )
                .bind(now)
                .bind(&msg)
                .bind(&repo.id)
                .execute(&self.db)
                .await;
                Err(msg)
            }
            Err(err) => {
                let msg = format!("failed fetching {}: {err}", repo.url);
                let _ = sqlx::query(
                    "UPDATE marketplace_repos SET last_fetched_at = ?, last_error = ? WHERE id = ?",
                )
                .bind(now)
                .bind(&msg)
                .bind(&repo.id)
                .execute(&self.db)
                .await;
                Err(msg)
            }
        }
    }

    async fn fetch_repo_catalog(&self, repo: &MarketplaceRepoRecord) -> Result<MarketplaceCatalog, String> {
        self.fetch_repo_catalog_inner(repo, false).await
    }

    pub async fn fetch_catalog(
        &self,
        include_nsfw: bool,
        kind_filter: Option<&str>,
        lang_filter: Option<&str>,
        media_filter: Option<&str>,
    ) -> Result<Vec<CatalogItemView>, String> {
        let repos = self.list_repos().await?;
        let installed_rows: Vec<(String, String, Option<String>, String, Option<String>, Option<String>, i64)> =
            sqlx::query_as(
                "SELECT kind, id, repo_id, version, sha256, update_available, auto_update FROM marketplace_installed",
            )
            .fetch_all(&self.db)
            .await
            .map_err(|e| format!("failed to read installed marketplace items: {e}"))?;
        let installed_map: HashMap<(String, String), (Option<String>, String, Option<String>, Option<String>, bool)> =
            installed_rows
                .into_iter()
                .map(|(k, id, rid, v, sha, upd, auto_u)| ((k, id), (rid, v, sha, upd, auto_u != 0)))
                .collect();

        let platform = current_platform();
        let mut join_set = tokio::task::JoinSet::new();
        for repo in repos.into_iter().filter(|r| r.enabled) {
            let svc = self.clone();
            join_set.spawn(async move {
                let res = svc.fetch_repo_catalog(&repo).await;
                (repo, res)
            });
        }
        let mut out = Vec::new();
        while let Some(joined) = join_set.join_next().await {
            let Ok((repo, Ok(catalog))) = joined else {
                continue;
            };
            for item in catalog.items {
                if !include_nsfw && item.nsfw {
                    continue;
                }
                if !item.platforms.is_empty()
                    && !item.platforms.iter().any(|p| p.eq_ignore_ascii_case(platform))
                {
                    continue;
                }
                if let Some(k) = kind_filter.filter(|s| !s.is_empty() && *s != "all") {
                    if !item.kind.eq_ignore_ascii_case(k) {
                        continue;
                    }
                }
                if let Some(l) = lang_filter.filter(|s| !s.is_empty() && *s != "all") {
                    if !item.languages.iter().any(|x| x.eq_ignore_ascii_case(l)) {
                        continue;
                    }
                }
                if let Some(m) = media_filter.filter(|s| !s.is_empty() && *s != "all") {
                    if let Some(im) = item.media.as_deref() {
                        if !im.eq_ignore_ascii_case("both") && !im.eq_ignore_ascii_case(m) {
                            continue;
                        }
                    }
                }

                let compatible = is_version_compatible(
                    item.min_waluna_version.as_deref(),
                    CURRENT_WALUNA_VERSION,
                );
                let installed_info = installed_map.get(&(item.kind.clone(), item.id.clone()));
                let (status, installed_version, update_version, auto_update) =
                    match (compatible, installed_info) {
                        (false, info) => (
                            "incompatible".to_string(),
                            info.map(|(_, v, _, _, _)| v.clone()),
                            None,
                            info.is_some_and(|(_, _, _, _, a)| *a),
                        ),
                        (true, Some((inst_repo_id, inst_v, inst_sha, _, auto_u))) => {
                            let same_repo = inst_repo_id
                                .as_deref()
                                .is_none_or(|rid| rid == repo.id.as_str());
                            let has_update = same_repo
                                && has_remote_update(
                                    inst_v,
                                    inst_sha.as_deref(),
                                    &item.version,
                                    item.sha256.as_deref(),
                                );
                            if has_update {
                                (
                                    "update_available".to_string(),
                                    Some(inst_v.clone()),
                                    Some(item.version.clone()),
                                    *auto_u,
                                )
                            } else {
                                (
                                    "installed".to_string(),
                                    Some(inst_v.clone()),
                                    None,
                                    *auto_u,
                                )
                            }
                        }
                        (true, None) => ("not_installed".to_string(), None, None, false),
                    };

                out.push(CatalogItemView {
                    item,
                    repo_id: repo.id.clone(),
                    repo_name: repo.name.clone(),
                    status,
                    installed_version,
                    update_version,
                    auto_update,
                });
            }
        }
        Ok(out)
    }

    async fn resolve_catalog_item(
        &self,
        repo_id: Option<&str>,
        kind: &str,
        id: &str,
    ) -> Result<(Option<String>, Option<String>, MarketplaceItem), String> {
        let repos = self.list_repos().await?;
        for repo in repos {
            if let Some(target) = repo_id {
                if repo.id != target {
                    continue;
                }
            }
            if let Ok(catalog) = self.fetch_repo_catalog(&repo).await {
                if let Some(item) = catalog
                    .items
                    .into_iter()
                    .find(|i| i.kind == kind && i.id == id)
                {
                    return Ok((Some(repo.id), Some(repo.url), item));
                }
            }
        }
        Err(format!("extension '{kind}:{id}' not found in configured repos"))
    }

    pub async fn install_item(&self, req: InstallRequest) -> Result<Value, String> {
        let (resolved_repo_id, repo_url, item) = if req.repo_id.is_some()
            || req.manifest_url.is_none()
            || req.payload_url.is_none()
        {
            match self
                .resolve_catalog_item(req.repo_id.as_deref(), &req.kind, &req.id)
                .await
            {
                Ok(found) => found,
                Err(_) if req.repo_id.is_none() && req.manifest_url.is_some() && req.payload_url.is_some() => {
                    (
                        None,
                        None,
                        MarketplaceItem {
                            id: req.id.clone(),
                            kind: req.kind.clone(),
                            name: req.id.clone(),
                            version: "0.0.0".to_string(),
                            min_waluna_version: None,
                            platforms: Vec::new(),
                            media: None,
                            languages: Vec::new(),
                            nsfw: false,
                            description: None,
                            author: None,
                            icon_url: None,
                            manifest_url: req.manifest_url.clone().unwrap_or_default(),
                            payload_url: req.payload_url.clone().unwrap_or_default(),
                            sha256: req.sha256.clone(),
                            permissions: Vec::new(),
                            allow: PluginAllowConfig::default(),
                            unsafe_flags: Vec::new(),
                            files: Vec::new(),
                            source_type: None,
                        },
                    )
                }
                Err(err) => return Err(err),
            }
        } else {
            (
                None,
                None,
                MarketplaceItem {
                    id: req.id.clone(),
                    kind: req.kind.clone(),
                    name: req.id.clone(),
                    version: "0.0.0".to_string(),
                    min_waluna_version: None,
                    platforms: Vec::new(),
                    media: None,
                    languages: Vec::new(),
                    nsfw: false,
                    description: None,
                    author: None,
                    icon_url: None,
                    manifest_url: req.manifest_url.clone().unwrap_or_default(),
                    payload_url: req.payload_url.clone().unwrap_or_default(),
                    sha256: req.sha256.clone(),
                    permissions: Vec::new(),
                    allow: PluginAllowConfig::default(),
                    unsafe_flags: Vec::new(),
                    files: Vec::new(),
                    source_type: None,
                },
            )
        };
        let first_attempt = self
            .install_resolved_item(
                resolved_repo_id.as_deref(),
                repo_url.as_deref(),
                &item,
                req.auto_update,
                true,
                None,
            )
            .await;

        match first_attempt {
            Ok(res) => Ok(res),
            Err(err) if err.to_ascii_lowercase().contains("sha256") => {
                // Retry once with a fresh catalog in case marketplace.json was cached from an older release.
                self.catalog_cache.write().await.clear();
                let (fresh_repo_id, fresh_repo_url, fresh_item) = self
                    .resolve_catalog_item(req.repo_id.as_deref(), &req.kind, &req.id)
                    .await
                    .map_err(|_| err.clone())?;
                self.install_resolved_item(
                    fresh_repo_id.as_deref(),
                    fresh_repo_url.as_deref(),
                    &fresh_item,
                    req.auto_update,
                    true,
                    None,
                )
                .await
            }
            Err(err) => Err(err),
        }
    }

    async fn install_resolved_item(
        &self,
        repo_id: Option<&str>,
        repo_url: Option<&str>,
        item: &MarketplaceItem,
        auto_update: bool,
        approve_plugin_now: bool,
        strict_auto_update: Option<SecurityBaseline<'_>>,
    ) -> Result<Value, String> {
        if !matches!(item.kind.as_str(), "source" | "plugin") {
            return Err("extension kind must be 'source' or 'plugin'".to_string());
        }
        crate::plugins::types::validate_plugin_id(&item.id)?;
        if !is_version_compatible(item.min_waluna_version.as_deref(), CURRENT_WALUNA_VERSION) {
            return Err(format!(
                "extension '{}' requires Waluna >= {} (current {})",
                item.id,
                item.min_waluna_version.as_deref().unwrap_or("?"),
                CURRENT_WALUNA_VERSION
            ));
        }

        validate_remote_url(&item.manifest_url)?;
        validate_remote_url(&item.payload_url)?;
        if let Some(base_repo_url) = repo_url {
            verify_same_repo_origin(base_repo_url, &item.manifest_url)?;
            verify_same_repo_origin(base_repo_url, &item.payload_url)?;
            for extra in &item.files {
                verify_same_repo_origin(base_repo_url, &extra.url)?;
            }
        } else if strict_auto_update.is_some() {
            return Err("auto-update requires a pinned repository origin".to_string());
        }

        if strict_auto_update.is_some() {
            let has_payload_sha = item
                .sha256
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty());
            if !has_payload_sha {
                return Err("auto-update blocked: missing payload sha256 checksum".to_string());
            }
            if item
                .files
                .iter()
                .any(|f| f.sha256.as_deref().is_none_or(|s| s.trim().is_empty()))
            {
                return Err("auto-update blocked: extra asset missing sha256 checksum".to_string());
            }
        }

        let manifest_resp = self
            .http
            .get(&item.manifest_url)
            .send()
            .await
            .map_err(|e| format!("failed downloading manifest: {e}"))?
            .error_for_status()
            .map_err(|e| format!("manifest download HTTP error: {e}"))?;
        let manifest_bytes =
            read_bounded_bytes(manifest_resp, MAX_MANIFEST_BYTES, "manifest").await?;
        let manifest_clean = strip_utf8_bom(&manifest_bytes).to_vec();

        let payload_resp = self
            .http
            .get(&item.payload_url)
            .send()
            .await
            .map_err(|e| format!("failed downloading payload: {e}"))?
            .error_for_status()
            .map_err(|e| format!("payload download HTTP error: {e}"))?;
        let payload_bytes =
            read_bounded_bytes(payload_resp, MAX_PAYLOAD_BYTES, "payload").await?;

        if let Some(expected_sha) = item.sha256.as_deref() {
            verify_sha256(&payload_bytes, expected_sha)?;
        }

        let (manifest_filename, payload_filename, version, perms_json, allow_json, unsafe_json) =
            if item.kind == "source" {
                let parsed: crate::infra::sources::types::SourceManifest =
                    serde_json::from_slice(&manifest_clean)
                        .map_err(|e| format!("invalid source.json: {e}"))?;
                if parsed.id != item.id {
                    return Err(format!(
                        "source.json id '{}' does not match catalog item '{}'",
                        parsed.id, item.id
                    ));
                }
                let file_name = Path::new(&parsed.file)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("source.js")
                    .to_string();
                (
                    "source.json",
                    file_name,
                    parsed.version,
                    "[]".to_string(),
                    "{}".to_string(),
                    "[]".to_string(),
                )
            } else {
                let parsed: crate::plugins::PluginManifest =
                    serde_json::from_slice(&manifest_clean)
                        .map_err(|e| format!("invalid plugin.json: {e}"))?;
                parsed.validate()?;
                if parsed.id != item.id {
                    return Err(format!(
                        "plugin.json id '{}' does not match catalog item '{}'",
                        parsed.id, item.id
                    ));
                }
                if let Some(baseline) = &strict_auto_update {
                    let unchanged = sorted_eq(baseline.permissions, &parsed.permissions)
                        && *baseline.allow == parsed.allow
                        && sorted_eq(baseline.unsafe_flags, &parsed.unsafe_flags);
                    if !unchanged {
                        return Err(
                            "auto-update blocked: downloaded plugin.json changed permissions, allowlist, or unsafeFlags"
                                .to_string(),
                        );
                    }
                }
                (
                    "plugin.json",
                    parsed.entry,
                    parsed.version,
                    serde_json::to_string(&parsed.permissions).unwrap_or_else(|_| "[]".to_string()),
                    serde_json::to_string(&parsed.allow).unwrap_or_else(|_| "{}".to_string()),
                    serde_json::to_string(&parsed.unsafe_flags).unwrap_or_else(|_| "[]".to_string()),
                )
            };

        let kind_dir = if item.kind == "source" {
            self.installed_root.join("sources")
        } else {
            self.installed_root.join("plugins")
        };
        std::fs::create_dir_all(&kind_dir).map_err(|e| format!("failed creating dir: {e}"))?;
        let target_dir = kind_dir.join(&item.id);
        let tmp_dir = kind_dir.join(format!(
            ".{}.tmp.{}.{}",
            item.id,
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::create_dir_all(&tmp_dir).map_err(|e| format!("failed creating temp dir: {e}"))?;
        std::fs::write(tmp_dir.join(manifest_filename), &manifest_clean)
            .map_err(|e| format!("failed writing manifest: {e}"))?;
        let payload_path = tmp_dir.join(&payload_filename);
        if let Some(parent) = payload_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(&payload_path, &payload_bytes)
            .map_err(|e| format!("failed writing payload: {e}"))?;

        if !item.files.is_empty() {
            for chunk in item.files.chunks(8) {
                let mut set = tokio::task::JoinSet::new();
                for extra in chunk {
                    let rel = safe_extra_file_path(&extra.path)?;
                    let client = self.http.clone();
                    let url = extra.url.clone();
                    let expected_sha = extra.sha256.clone();
                    set.spawn(async move {
                        validate_remote_url(&url)?;
                        let resp = client
                            .get(&url)
                            .send()
                            .await
                            .map_err(|e| format!("failed downloading asset {url}: {e}"))?
                            .error_for_status()
                            .map_err(|e| format!("asset HTTP error {url}: {e}"))?;
                        let bytes = read_bounded_bytes(resp, MAX_ASSET_BYTES, &url).await?;
                        if let Some(expected) = expected_sha.as_deref() {
                            verify_sha256(&bytes, expected)?;
                        }
                        Ok::<(PathBuf, Vec<u8>), String>((rel, bytes))
                    });
                }
                while let Some(joined) = set.join_next().await {
                    let (rel, bytes) = joined
                        .map_err(|e| format!("asset download task failed: {e}"))??;
                    let dest = tmp_dir.join(rel);
                    if let Some(parent) = dest.parent() {
                        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                    }
                    std::fs::write(&dest, &bytes)
                        .map_err(|e| format!("failed writing asset {}: {e}", dest.display()))?;
                }
            }
        }

        let backup_dir = kind_dir.join(format!(".{}.bak", item.id));
        let _ = std::fs::remove_dir_all(&backup_dir);
        if target_dir.exists() {
            std::fs::rename(&target_dir, &backup_dir)
                .map_err(|e| format!("failed moving previous install: {e}"))?;
        }
        if let Err(err) = std::fs::rename(&tmp_dir, &target_dir) {
            if backup_dir.exists() {
                let _ = std::fs::rename(&backup_dir, &target_dir);
            }
            let _ = std::fs::remove_dir_all(&tmp_dir);
            return Err(format!("atomic install swap failed: {err}"));
        }
        let _ = std::fs::remove_dir_all(&backup_dir);

        let computed_sha = hex::encode(Sha256::digest(&payload_bytes));
        let now = Utc::now().timestamp_millis();
        sqlx::query(
            "INSERT INTO marketplace_installed
                (kind, id, repo_id, version, sha256, manifest_url, payload_url,
                 permissions_json, allow_json, unsafe_flags_json, auto_update,
                 update_available, update_sha256, update_payload_url, update_manifest_url,
                 installed_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?)
             ON CONFLICT(kind, id) DO UPDATE SET
                repo_id = excluded.repo_id,
                version = excluded.version,
                sha256 = excluded.sha256,
                manifest_url = excluded.manifest_url,
                payload_url = excluded.payload_url,
                permissions_json = excluded.permissions_json,
                allow_json = excluded.allow_json,
                unsafe_flags_json = excluded.unsafe_flags_json,
                auto_update = excluded.auto_update,
                update_available = NULL,
                update_sha256 = NULL,
                update_payload_url = NULL,
                update_manifest_url = NULL,
                updated_at = excluded.updated_at",
        )
        .bind(&item.kind)
        .bind(&item.id)
        .bind(repo_id)
        .bind(&version)
        .bind(&computed_sha)
        .bind(&item.manifest_url)
        .bind(&item.payload_url)
        .bind(&perms_json)
        .bind(&allow_json)
        .bind(&unsafe_json)
        .bind(if auto_update { 1_i64 } else { 0_i64 })
        .bind(now)
        .bind(now)
        .execute(&self.db)
        .await
        .map_err(|e| format!("failed recording installed extension: {e}"))?;

        if item.kind == "source" {
            let _ = self.source_manager.reload_sources().await;
        } else {
            self.plugin_manager.load_installed().await;
            if approve_plugin_now {
                let _ = self.plugin_manager.approve_plugin(&item.id).await;
            }
        }

        Ok(json!({
            "ok": true,
            "kind": item.kind,
            "id": item.id,
            "version": version,
            "sha256": computed_sha,
        }))
    }

    pub async fn preview_update(&self, kind: &str, id: &str) -> Result<UpdatePreviewResult, String> {
        let row: Option<(Option<String>, String, String, String, String)> = sqlx::query_as(
            "SELECT repo_id, version, permissions_json, allow_json, unsafe_flags_json
             FROM marketplace_installed WHERE kind = ? AND id = ?",
        )
        .bind(kind)
        .bind(id)
        .fetch_optional(&self.db)
        .await
        .map_err(|e| format!("failed reading installed item: {e}"))?;
        let (repo_id, current_version, old_perms_raw, old_allow_raw, old_unsafe_raw) =
            row.ok_or_else(|| format!("extension '{kind}:{id}' is not installed from marketplace"))?;
        let (_, remote_repo_url, remote_item) = self
            .resolve_catalog_item(repo_id.as_deref(), kind, id)
            .await?;
        validate_remote_url(&remote_item.payload_url)?;
        if let Some(base_url) = remote_repo_url.as_deref() {
            verify_same_repo_origin(base_url, &remote_item.manifest_url)?;
            verify_same_repo_origin(base_url, &remote_item.payload_url)?;
        }

        let old_permissions: Vec<String> = serde_json::from_str(&old_perms_raw).unwrap_or_default();
        let old_allow: PluginAllowConfig = serde_json::from_str(&old_allow_raw).unwrap_or_default();
        let old_unsafe_flags: Vec<String> = serde_json::from_str(&old_unsafe_raw).unwrap_or_default();

        let payload_resp = self
            .http
            .get(&remote_item.payload_url)
            .send()
            .await
            .map_err(|e| format!("failed fetching remote payload for diff: {e}"))?
            .error_for_status()
            .map_err(|e| format!("remote payload HTTP error: {e}"))?;
        let payload_bytes =
            read_bounded_bytes(payload_resp, MAX_PAYLOAD_BYTES, "remote payload").await?;
        let new_payload_text = String::from_utf8_lossy(&payload_bytes).into_owned();

        let installed_dir = self
            .installed_root
            .join(if kind == "source" { "sources" } else { "plugins" })
            .join(id);
        let old_payload_text = read_installed_payload_text(&installed_dir, kind);
        let diff = compute_unified_diff(&old_payload_text, &new_payload_text);

        let mut old_p_sorted = old_permissions.clone();
        old_p_sorted.sort();
        let mut new_p_sorted = remote_item.permissions.clone();
        new_p_sorted.sort();
        let mut old_u_sorted = old_unsafe_flags.clone();
        old_u_sorted.sort();
        let mut new_u_sorted = remote_item.unsafe_flags.clone();
        new_u_sorted.sort();

        Ok(UpdatePreviewResult {
            kind: kind.to_string(),
            id: id.to_string(),
            current_version,
            next_version: remote_item.version,
            permissions_changed: old_p_sorted != new_p_sorted,
            allow_changed: old_allow != remote_item.allow,
            unsafe_flags_changed: old_u_sorted != new_u_sorted,
            old_permissions,
            new_permissions: remote_item.permissions,
            old_allow,
            new_allow: remote_item.allow,
            old_unsafe_flags,
            new_unsafe_flags: remote_item.unsafe_flags,
            diff,
        })
    }

    pub async fn apply_update(
        &self,
        kind: &str,
        id: &str,
        accept_permissions: bool,
    ) -> Result<Value, String> {
        let preview = self.preview_update(kind, id).await?;
        let security_changed = preview.permissions_changed
            || preview.allow_changed
            || preview.unsafe_flags_changed;
        if security_changed && !accept_permissions {
            return Err(
                "update changes permissions, allowlist, or unsafeFlags; explicit approval is required"
                    .to_string(),
            );
        }
        let installed_meta: Option<(Option<String>, i64)> = sqlx::query_as(
            "SELECT repo_id, auto_update FROM marketplace_installed WHERE kind = ? AND id = ?",
        )
        .bind(kind)
        .bind(id)
        .fetch_optional(&self.db)
        .await
        .map_err(|e| format!("failed reading installed item metadata: {e}"))?;
        let (pinned_repo_id, auto_u) = installed_meta.unwrap_or((None, 0));
        let (repo_id, repo_url, item) = self
            .resolve_catalog_item(pinned_repo_id.as_deref(), kind, id)
            .await?;
        self.install_resolved_item(
            repo_id.as_deref(),
            repo_url.as_deref(),
            &item,
            auto_u != 0,
            accept_permissions || !security_changed,
            None,
        )
        .await
    }

    pub async fn uninstall_item(&self, kind: &str, id: &str) -> Result<bool, String> {
        crate::plugins::types::validate_plugin_id(id)?;
        let dir = self
            .installed_root
            .join(if kind == "source" { "sources" } else { "plugins" })
            .join(id);
        if kind == "plugin" {
            if let Some(plugin) = self.plugin_manager.get_plugin(id).await {
                self.plugin_manager
                    .cleanup_plugin_resources(id, &plugin.manifest.permissions)
                    .await;
            }
        }
        if dir.exists() {
            let _ = std::fs::remove_dir_all(&dir);
        }
        let res = sqlx::query("DELETE FROM marketplace_installed WHERE kind = ? AND id = ?")
            .bind(kind)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(|e| format!("failed removing installed record: {e}"))?;
        self.catalog_cache.write().await.clear();
        if kind == "source" {
            let _ = self.source_manager.reload_sources().await;
        } else {
            self.plugin_manager.load_installed().await;
        }
        Ok(res.rows_affected() > 0)
    }

    pub async fn is_global_auto_update_enabled(&self) -> bool {
        crate::db::repositories::settings::get(&self.db, MARKETPLACE_GLOBAL_AUTO_UPDATE_KEY)
            .await
            .ok()
            .flatten()
            .is_some_and(|v| v.trim().eq_ignore_ascii_case("true"))
    }

    pub async fn set_global_auto_update_enabled(&self, enabled: bool) -> Result<(), String> {
        let now = Utc::now().timestamp_millis();
        crate::db::repositories::settings::set(
            &self.db,
            MARKETPLACE_GLOBAL_AUTO_UPDATE_KEY,
            if enabled { "true" } else { "false" },
            now,
        )
        .await
        .map_err(|e| format!("failed saving marketplace auto-update setting: {e}"))
    }

    pub async fn list_pending_updates(&self) -> Result<Vec<PendingUpdateSummary>, String> {
        let rows: Vec<(String, String, String, Option<String>)> = sqlx::query_as(
            "SELECT kind, id, version, update_available
             FROM marketplace_installed
             WHERE update_available IS NOT NULL AND TRIM(update_available) != ''",
        )
        .fetch_all(&self.db)
        .await
        .map_err(|e| format!("failed reading pending updates: {e}"))?;
        Ok(rows
            .into_iter()
            .filter_map(|(kind, id, current_version, next_version)| {
                let next_version = next_version?;
                Some(PendingUpdateSummary {
                    kind,
                    id,
                    current_version,
                    next_version,
                    security_changed: false,
                })
            })
            .collect())
    }

    pub async fn check_updates_on_startup(&self) -> StartupUpdateReport {
        let rows: Vec<(
            String,
            String,
            Option<String>,
            String,
            Option<String>,
            String,
            String,
            String,
            i64,
        )> = sqlx::query_as(
            "SELECT kind, id, repo_id, version, sha256, permissions_json, allow_json, unsafe_flags_json, auto_update
             FROM marketplace_installed",
        )
        .fetch_all(&self.db)
        .await
        .unwrap_or_default();
        if rows.is_empty() {
            return StartupUpdateReport::default();
        }
        let global_auto_update = self.is_global_auto_update_enabled().await;
        let repos = self.list_repos().await.unwrap_or_default();
        let mut items_by_repo: HashMap<(String, String, String), (String, bool, MarketplaceItem)> =
            HashMap::new();
        for repo in repos.into_iter().filter(|r| r.enabled) {
            if let Ok(catalog) = self.fetch_repo_catalog_inner(&repo, true).await {
                for item in catalog.items {
                    items_by_repo.insert(
                        (repo.id.clone(), item.kind.clone(), item.id.clone()),
                        (repo.url.clone(), repo.auto_update, item),
                    );
                }
            }
        }

        let mut report = StartupUpdateReport::default();
        for (kind, id, pinned_repo_id, current_ver, current_sha, old_p, old_a, old_u, auto_u) in
            rows
        {
            let Some(repo_id) = pinned_repo_id else {
                continue;
            };
            let Some((repo_url, repo_auto_update, remote)) =
                items_by_repo.get(&(repo_id.clone(), kind.clone(), id.clone()))
            else {
                continue;
            };
            if !has_remote_update(
                &current_ver,
                current_sha.as_deref(),
                &remote.version,
                remote.sha256.as_deref(),
            ) {
                let _ = sqlx::query(
                    "UPDATE marketplace_installed
                     SET update_available = NULL, update_sha256 = NULL, update_payload_url = NULL, update_manifest_url = NULL
                     WHERE kind = ? AND id = ? AND update_available IS NOT NULL",
                )
                .bind(&kind)
                .bind(&id)
                .execute(&self.db)
                .await;
                continue;
            }
            report.updates_found += 1;
            let old_perms: Vec<String> = serde_json::from_str(&old_p).unwrap_or_default();
            let old_allow: PluginAllowConfig = serde_json::from_str(&old_a).unwrap_or_default();
            let old_unsafe: Vec<String> = serde_json::from_str(&old_u).unwrap_or_default();
            let security_unchanged = sorted_eq(&old_perms, &remote.permissions)
                && old_allow == remote.allow
                && sorted_eq(&old_unsafe, &remote.unsafe_flags);
            let should_auto_update = (auto_u != 0 || *repo_auto_update || global_auto_update)
                && security_unchanged
                && is_version_compatible(
                    remote.min_waluna_version.as_deref(),
                    CURRENT_WALUNA_VERSION,
                );

            let mut auto_applied = false;
            if should_auto_update {
                let baseline = SecurityBaseline {
                    permissions: &old_perms,
                    allow: &old_allow,
                    unsafe_flags: &old_unsafe,
                };
                match self
                    .install_resolved_item(
                        Some(&repo_id),
                        Some(repo_url),
                        remote,
                        auto_u != 0,
                        true,
                        Some(baseline),
                    )
                    .await
                {
                    Ok(_) => {
                        auto_applied = true;
                        report.auto_updated += 1;
                    }
                    Err(err) => {
                        tracing::warn!(
                            extension = %format!("{kind}:{id}"),
                            error = %err,
                            "silent auto-update blocked; falling back to manual update prompt"
                        );
                    }
                }
            }

            if !auto_applied {
                let _ = sqlx::query(
                    "UPDATE marketplace_installed
                     SET update_available = ?, update_sha256 = ?, update_payload_url = ?, update_manifest_url = ?
                     WHERE kind = ? AND id = ?",
                )
                .bind(&remote.version)
                .bind(&remote.sha256)
                .bind(&remote.payload_url)
                .bind(&remote.manifest_url)
                .bind(&kind)
                .bind(&id)
                .execute(&self.db)
                .await;
                report.pending.push(PendingUpdateSummary {
                    kind,
                    id,
                    current_version: current_ver,
                    next_version: remote.version.clone(),
                    security_changed: !security_unchanged,
                });
            }
        }

        crate::api::handlers::ws::socket_hub().emit(
            "marketplace.updates",
            None,
            json!({
                "updatesFound": report.updates_found,
                "autoUpdated": report.auto_updated,
                "pending": report.pending,
            }),
        );
        report
    }

    pub async fn export_backup(&self) -> Result<BackupBundle, String> {
        let repos = self.list_repos().await?;
        let repo_url_by_id: HashMap<String, String> =
            repos.iter().map(|r| (r.id.clone(), r.url.clone())).collect();
        let installed_rows: Vec<(
            String,
            String,
            Option<String>,
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            i64,
        )> = sqlx::query_as(
            "SELECT kind, id, repo_id, version, manifest_url, payload_url, sha256, auto_update
             FROM marketplace_installed",
        )
        .fetch_all(&self.db)
        .await
        .map_err(|e| format!("failed reading installed extensions for backup: {e}"))?;

        let source_settings = self.source_manager.export_non_secret_source_settings().await;

        Ok(BackupBundle {
            schema_version: 1,
            exported_at: Utc::now().to_rfc3339(),
            waluna_version: CURRENT_WALUNA_VERSION.to_string(),
            repos: repos
                .into_iter()
                .map(|r| BackupRepoEntry {
                    name: r.name,
                    url: r.url,
                    enabled: r.enabled,
                })
                .collect(),
            installed: installed_rows
                .into_iter()
                .map(
                    |(kind, id, repo_id, version, manifest_url, payload_url, sha256, auto_u)| {
                        BackupInstalledEntry {
                            kind,
                            id,
                            repo_url: repo_id.and_then(|rid| repo_url_by_id.get(&rid).cloned()),
                            version,
                            manifest_url,
                            payload_url,
                            sha256,
                            auto_update: auto_u != 0,
                        }
                    },
                )
                .collect(),
            source_settings,
        })
    }

    pub async fn restore_backup(&self, bundle: BackupBundle, preview: bool) -> Result<Value, String> {
        if preview {
            return Ok(json!({
                "ok": true,
                "preview": true,
                "reposCount": bundle.repos.len(),
                "installedCount": bundle.installed.len(),
                "settingsSourcesCount": bundle.source_settings.len(),
                "repos": bundle.repos,
                "installed": bundle.installed,
            }));
        }

        let mut added_repos = 0usize;
        for repo in &bundle.repos {
            if self.add_repo(&repo.url, Some(&repo.name)).await.is_ok() {
                added_repos += 1;
            }
        }
        let mut installed_count = 0usize;
        let mut failed = Vec::new();
        for ext in &bundle.installed {
            let req = InstallRequest {
                repo_id: None,
                kind: ext.kind.clone(),
                id: ext.id.clone(),
                auto_update: ext.auto_update,
                manifest_url: ext.manifest_url.clone(),
                payload_url: ext.payload_url.clone(),
                sha256: ext.sha256.clone(),
            };
            match self.install_item(req).await {
                Ok(_) => installed_count += 1,
                Err(err) => failed.push(format!("{}:{}: {}", ext.kind, ext.id, err)),
            }
        }
        let mut applied_settings = 0usize;
        for (source_id, values) in bundle.source_settings {
            if let Some(source) = self.source_manager.get_source(&source_id).await {
                let secret_keys: std::collections::HashSet<&str> = source
                    .settings
                    .iter()
                    .filter(|s| s.secret)
                    .map(|s| s.key.as_str())
                    .collect();
                let filtered: HashMap<String, Value> = values
                    .into_iter()
                    .filter(|(k, _)| !secret_keys.contains(k.as_str()))
                    .collect();
                if !filtered.is_empty()
                    && self
                        .source_manager
                        .save_source_settings(&source_id, filtered)
                        .await
                        .is_ok()
                {
                    applied_settings += 1;
                }
            }
        }

        Ok(json!({
            "ok": true,
            "preview": false,
            "addedRepos": added_repos,
            "installed": installed_count,
            "appliedSettingsSources": applied_settings,
            "failed": failed,
        }))
    }
}

fn has_remote_update(
    installed_version: &str,
    installed_sha: Option<&str>,
    remote_version: &str,
    remote_sha: Option<&str>,
) -> bool {
    if is_newer_version(installed_version, remote_version) {
        return true;
    }
    match (
        installed_sha.map(str::trim).filter(|s| !s.is_empty()),
        remote_sha.map(str::trim).filter(|s| !s.is_empty()),
    ) {
        (Some(inst), Some(rem)) => !inst.eq_ignore_ascii_case(rem),
        _ => false,
    }
}

fn safe_extra_file_path(raw: &str) -> Result<PathBuf, String> {
    let candidate = Path::new(raw);
    if candidate.as_os_str().is_empty()
        || candidate.is_absolute()
        || candidate
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return Err(format!("unsafe extra file path in marketplace item: {raw}"));
    }
    Ok(candidate.to_path_buf())
}

fn sorted_eq(a: &[String], b: &[String]) -> bool {
    let mut sa: Vec<_> = a.iter().map(|s| s.trim().to_ascii_lowercase()).collect();
    let mut sb: Vec<_> = b.iter().map(|s| s.trim().to_ascii_lowercase()).collect();
    sa.sort();
    sb.sort();
    sa == sb
}

fn derive_repo_name(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| {
            let segs: Vec<&str> = u.path().split('/').filter(|s| !s.is_empty()).collect();
            if segs.len() >= 2 {
                Some(format!("{}/{}", segs[0], segs[1]))
            } else {
                u.host_str().map(ToString::to_string)
            }
        })
        .unwrap_or_else(|| "Marketplace Repo".to_string())
}

fn read_installed_payload_text(dir: &Path, kind: &str) -> String {
    if kind == "source" {
        if let Ok(raw) = std::fs::read_to_string(dir.join("source.json")) {
            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                if let Some(f) = v.get("file").and_then(Value::as_str) {
                    if let Ok(txt) = std::fs::read_to_string(dir.join(f)) {
                        return txt;
                    }
                }
            }
        }
    } else if let Ok(raw) = std::fs::read_to_string(dir.join("plugin.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            if let Some(f) = v.get("entry").and_then(Value::as_str) {
                if let Ok(txt) = std::fs::read_to_string(dir.join(f)) {
                    return txt;
                }
            }
        }
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_gh_blob_and_waluna_deep_links() {
        assert_eq!(
            normalize_repo_url("gh:waluna/extensions").unwrap(),
            "https://raw.githubusercontent.com/waluna/extensions/main/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("gh:waluna/extensions/dev").unwrap(),
            "https://raw.githubusercontent.com/waluna/extensions/dev/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("https://github.com/waluna/extensions/blob/main/marketplace.json").unwrap(),
            "https://raw.githubusercontent.com/waluna/extensions/main/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("waluna://add-repo?url=gh%3Awaluna%2Fextensions").unwrap(),
            "https://raw.githubusercontent.com/waluna/extensions/main/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("gl:waluna/extensions").unwrap(),
            "https://gitlab.com/waluna/extensions/-/raw/main/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("https://gitlab.com/waluna/extensions/-/blob/main/marketplace.json").unwrap(),
            "https://gitlab.com/waluna/extensions/-/raw/main/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("bb:waluna/extensions").unwrap(),
            "https://bitbucket.org/waluna/extensions/raw/main/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("cb:waluna/extensions").unwrap(),
            "https://codeberg.org/waluna/extensions/raw/branch/main/marketplace.json"
        );
        assert_eq!(
            normalize_repo_url("https://git.example.com/gitbucket/kyl8/ext/blob/main/marketplace.json").unwrap(),
            "https://git.example.com/gitbucket/kyl8/ext/raw/main/marketplace.json"
        );
    }

    #[test]
    fn validates_sha256_semver_and_diff() {
        assert!(verify_sha256(b"hello", "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824").is_ok());
        assert!(verify_sha256(b"hello", "0000").is_err());
        assert!(is_version_compatible(Some("0.1.10"), "0.1.10"));
        assert!(!is_version_compatible(Some("0.2.0"), "0.1.10"));
        assert!(is_newer_version("1.0.0", "1.1.0"));
        assert!(safe_extra_file_path("assets/cursors/a.cur").is_ok());
        assert!(safe_extra_file_path("../escape.txt").is_err());
        assert!(safe_extra_file_path("/etc/passwd").is_err());
        let diff = compute_unified_diff("a\nb\n", "a\nc\n");
        assert!(diff.contains("-b") && diff.contains("+c"));
        // Inserting 1 header line must show only that 1 addition, never shifting the whole file.
        let header_diff = compute_unified_diff("line1\nline2\nline3\nline4\n", "// header\nline1\nline2\nline3\nline4\n");
        assert!(header_diff.contains("+// header"));
        assert!(!header_diff.contains("-line1"));
    }

    #[tokio::test]
    async fn backup_export_never_leaks_secret_settings_and_local_overrides_installed() {
        use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
        let opts = SqliteConnectOptions::new()
            .filename(":memory:")
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new().max_connections(1).connect_with(opts).await.unwrap();
        crate::db::run_migrations(&pool).await.unwrap();

        let root = std::env::temp_dir().join(format!(
            "waluna-mkt-test-{}-{}",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let bundled = root.join("bundled");
        let installed = root.join("extensions").join("installed").join("sources");
        let local = root.join("extensions").join("local").join("sources");
        std::fs::create_dir_all(&bundled).unwrap();
        std::fs::create_dir_all(installed.join("prio-src")).unwrap();
        std::fs::create_dir_all(local.join("prio-src")).unwrap();
        std::fs::write(bundled.join("index.json"), "[]").unwrap();

        let inst_manifest = json!({
            "id": "prio-src",
            "name": "Installed Version",
            "version": "1.0.0",
            "file": "./source.js",
            "settings": [
                { "key": "apiKey", "label": "API Key", "type": "password", "secret": true },
                { "key": "lang", "label": "Language", "type": "text", "default": "pt-BR", "secret": false }
            ]
        });
        let local_manifest = json!({
            "id": "prio-src",
            "name": "Local Override",
            "version": "2.0.0",
            "file": "./source.js",
            "settings": [
                { "key": "apiKey", "label": "API Key", "type": "password", "secret": true },
                { "key": "lang", "label": "Language", "type": "text", "default": "pt-BR", "secret": false }
            ]
        });
        std::fs::write(installed.join("prio-src/source.json"), inst_manifest.to_string()).unwrap();
        std::fs::write(installed.join("prio-src/source.js"), "globalThis.source={};").unwrap();
        std::fs::write(local.join("prio-src/source.json"), local_manifest.to_string()).unwrap();
        std::fs::write(local.join("prio-src/source.js"), "globalThis.source={};").unwrap();

        let profiles = crate::infra::profiles::ProfileManager::new_with_pool(pool.clone());
        let src_mgr = SourceManager::with_all_options(
            profiles,
            Some(pool.clone()),
            bundled,
            Some(local),
            Some(installed),
            None,
        );
        src_mgr.reload_sources().await.unwrap();
        assert_eq!(src_mgr.get_source("prio-src").await.unwrap().name, "Local Override");

        src_mgr
            .save_source_settings(
                "prio-src",
                [
                    ("apiKey".to_string(), json!("TOP-SECRET-KEY")),
                    ("lang".to_string(), json!("en")),
                ]
                .into_iter()
                .collect(),
            )
            .await
            .unwrap();

        let plugin_mgr = PluginManager::new(
            root.join("plugins"),
            root.join("storage"),
            root.join("logs"),
            crate::plugins::HookBus::default(),
        );
        let svc = MarketplaceService::new(pool, &root, src_mgr, plugin_mgr);
        svc.add_repo("gh:waluna/extensions", None).await.unwrap();
        let backup = svc.export_backup().await.unwrap();
        let backup_json = serde_json::to_string(&backup).unwrap();
        assert!(!backup_json.contains("TOP-SECRET-KEY"));
        assert_eq!(backup.source_settings["prio-src"]["lang"], "en");
        assert!(!backup.source_settings["prio-src"].contains_key("apiKey"));

        let preview = svc.restore_backup(backup, true).await.unwrap();
        assert_eq!(preview["preview"], true);
        assert_eq!(preview["reposCount"], 1);

        assert!(!svc.is_global_auto_update_enabled().await);
        svc.set_global_auto_update_enabled(true).await.unwrap();
        assert!(svc.is_global_auto_update_enabled().await);
        svc.set_global_auto_update_enabled(false).await.unwrap();
        assert!(!svc.is_global_auto_update_enabled().await);

        // Default waluna-extensions repo seeds once and stays removed if user deletes it.
        assert!(svc.ensure_default_repo().await.unwrap());
        let seeded = svc.list_repos().await.unwrap();
        let default_repo = seeded
            .iter()
            .find(|r| r.url == DEFAULT_MARKETPLACE_REPO_URL)
            .expect("default waluna-extensions repo should be seeded");
        assert_eq!(default_repo.name, DEFAULT_MARKETPLACE_REPO_NAME);
        assert!(!svc.ensure_default_repo().await.unwrap());
        assert!(svc.remove_repo(&default_repo.id).await.unwrap());
        assert!(!svc.ensure_default_repo().await.unwrap());
        assert!(
            !svc.list_repos()
                .await
                .unwrap()
                .iter()
                .any(|r| r.url == DEFAULT_MARKETPLACE_REPO_URL)
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn blocks_repo_spoofing_ssrf_and_detects_sha_updates() {
        // HTTPS required for remote hosts; loopback HTTP allowed for local tests.
        assert!(validate_remote_url("https://raw.githubusercontent.com/kyl8/waluna-extensions/main/marketplace.json").is_ok());
        assert!(validate_remote_url("http://127.0.0.1:8080/marketplace.json").is_ok());
        assert!(validate_remote_url("http://evil.example.com/marketplace.json").is_err());
        assert!(validate_remote_url("https://169.254.169.254/latest/meta-data").is_err());
        assert!(validate_remote_url("https://192.168.1.10/marketplace.json").is_err());
        assert!(validate_remote_url("https://user:pass@raw.githubusercontent.com/a/b/main/marketplace.json").is_err());

        // Same-origin + repo prefix pinning blocks cross-account GitHub and external URLs.
        let repo = "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/marketplace.json";
        assert!(verify_same_repo_origin(
            repo,
            "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/plugins/discord-rpc/plugin.lua"
        ).is_ok());
        assert!(verify_same_repo_origin(
            repo,
            "https://raw.githubusercontent.com/attacker/evil/main/plugin.lua"
        ).is_err());
        assert!(verify_same_repo_origin(
            repo,
            "https://evil.example.com/plugin.lua"
        ).is_err());
        assert!(verify_same_repo_origin(
            repo,
            "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/../../attacker/evil/plugin.lua"
        ).is_err());

        // Detects updates on version bump OR sha256 change at same version.
        assert!(has_remote_update("1.0.0", Some("aaa"), "1.0.1", Some("aaa")));
        assert!(has_remote_update("1.0.0", Some("aaa"), "1.0.0", Some("bbb")));
        assert!(!has_remote_update("1.0.0", Some("aaa"), "1.0.0", Some("AAA")));
    }
}
