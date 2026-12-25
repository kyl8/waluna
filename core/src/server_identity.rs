use std::path::Path;
use std::sync::{OnceLock, RwLock};

use rand::RngCore;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerIdentity {
    pub server_id: String,
    pub name: String,
    pub platform: String,
    pub version: String,
    pub port: u16,
    pub allow_lan: bool,
    pub started_at_ms: i64,
}

static IDENTITY: OnceLock<RwLock<ServerIdentity>> = OnceLock::new();

fn default_identity() -> ServerIdentity {
    let (name, platform) = default_name_and_platform(false);
    ServerIdentity {
        server_id: generate_uuid_v4(),
        name: name.to_string(),
        platform: platform.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        port: 8080,
        allow_lan: false,
        started_at_ms: chrono::Utc::now().timestamp_millis(),
    }
}

fn default_name_and_platform(desktop: bool) -> (&'static str, &'static str) {
    if cfg!(target_os = "android") {
        ("Waluna Mobile", "android")
    } else if desktop {
        ("Waluna Desktop", "desktop")
    } else {
        ("Waluna Server", "server")
    }
}

pub fn init_server_identity(
    data_dir: &Path,
    desktop: bool,
    port: u16,
    allow_lan: bool,
) -> ServerIdentity {
    let server_id = load_or_create_server_id(data_dir);
    let (default_name, platform) = default_name_and_platform(desktop);
    let custom_name = std::env::var("WALUNA_SERVER_NAME")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let next = ServerIdentity {
        server_id,
        name: custom_name.unwrap_or_else(|| default_name.to_string()),
        platform: platform.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        port,
        allow_lan,
        started_at_ms: chrono::Utc::now().timestamp_millis(),
    };

    let cell = IDENTITY.get_or_init(|| RwLock::new(next.clone()));
    if let Ok(mut guard) = cell.write() {
        *guard = next.clone();
    }
    next
}

pub fn current_server_identity() -> ServerIdentity {
    let cell = IDENTITY.get_or_init(|| RwLock::new(default_identity()));
    cell.read()
        .map(|g| g.clone())
        .unwrap_or_else(|_| default_identity())
}

fn load_or_create_server_id(data_dir: &Path) -> String {
    let id_file = data_dir.join("server-id.txt");
    if let Ok(existing) = std::fs::read_to_string(&id_file) {
        let trimmed = existing.trim();
        if trimmed.len() >= 16 {
            return trimmed.to_string();
        }
    }
    let generated = generate_uuid_v4();
    let _ = std::fs::create_dir_all(data_dir);
    let _ = std::fs::write(&id_file, &generated);
    generated
}

fn generate_uuid_v4() -> String {
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0],
        bytes[1],
        bytes[2],
        bytes[3],
        bytes[4],
        bytes[5],
        bytes[6],
        bytes[7],
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15],
    )
}
