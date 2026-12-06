use std::{
    fs,
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::{rngs::OsRng, RngCore};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{image::Image, Url};

const AUTH_BASE: &str = "https://auth.twicestans.moe/auth/v1";
const REDIRECT: &str = "http://localhost:3000/auth/callback";
const ICON_URL: &str = "https://nuvem.twicestans.moe/favicon.ico";

// Installed builds seed the user source directory only once. Migrate just the
// two legacy bundled records, keeping their IDs and the user's other entries.
pub(super) fn migrate_sources(dir: &Path) -> anyhow::Result<()> {
    let path = dir.join("index.json");
    if !path.is_file() {
        return Ok(());
    }
    let mut entries: Vec<Value> = serde_json::from_str(&fs::read_to_string(&path)?)?;
    let mut changed = false;
    for entry in &mut entries {
        let (file, old_name, new_name, version) = match entry["id"].as_str() {
            Some("anitsu") => ("anitsu.js", "Anitsu", "Twicestans", "1.2.8"),
            Some("anitsu-cartoons") => (
                "anitsu-cartoons.js",
                "Anitsu Desenhos",
                "Twicestans Desenhos",
                "1.0.9",
            ),
            _ => continue,
        };
        if entry["file"] != format!("./{file}")
            || entry["name"] != old_name
            || entry["auth"]["loginUrl"] != "https://anitsu.moe/login/"
        {
            continue;
        }
        let script_path = dir.join(file);
        let script = fs::read_to_string(&script_path)?;
        if script.contains("anitsu.moe") {
            let migrated = script
                .replace("anitsu.moe", "twicestans.moe")
                .replace("Anitsu", "Twicestans");
            replace_file(&script_path, &migrated)?;
        }
        let auth = serde_json::to_string(&entry["auth"])?.replace("anitsu.moe", "twicestans.moe");
        entry["auth"] = serde_json::from_str(&auth)?;
        entry["name"] = json!(new_name);
        entry["version"] = json!(version);
        entry["iconUrl"] = json!(ICON_URL);
        if let Some(description) = entry["description"].as_str() {
            entry["description"] = json!(description.replace("Anitsu", "Twicestans"));
        }
        changed = true;
    }
    if changed {
        replace_file(&path, &serde_json::to_string_pretty(&entries)?)?;
    }
    Ok(())
}

fn replace_file(path: &Path, contents: &str) -> std::io::Result<()> {
    let staging = path.with_extension("twicestans-migration");
    fs::write(&staging, contents)?;
    fs::rename(staging, path)
}

pub(super) fn authorize() -> Result<(Url, String), String> {
    let mut random = [0; 48];
    OsRng
        .try_fill_bytes(&mut random)
        .map_err(|_| "Não foi possível iniciar o login seguro.".to_string())?;
    let verifier = URL_SAFE_NO_PAD.encode(random);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url = Url::parse(&format!("{AUTH_BASE}/authorize")).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("provider", "discord")
        .append_pair("redirect_to", REDIRECT)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "s256");
    Ok((url, verifier))
}

// The WebView intercepts this registered redirect before it hits the network.
pub(super) fn callback(url: &Url) -> Option<Result<String, String>> {
    if url.scheme() != "http"
        || url.host_str() != Some("localhost")
        || url.port() != Some(3000)
        || url.path() != "/auth/callback"
    {
        return None;
    }
    let mut code = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "error" | "error_description" => {
                return Some(Err("A autorização da Twicestans foi recusada.".into()))
            }
            "code" if !value.is_empty() => code = Some(value.into_owned()),
            _ => {}
        }
    }
    Some(code.ok_or_else(|| "O callback da Twicestans chegou sem código.".into()))
}

pub(super) async fn icon() -> Option<Image<'static>> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .ok()?;
    let response = client
        .get(ICON_URL)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    let bytes = response.bytes().await.ok()?;
    Image::from_bytes(&bytes).ok().map(Image::to_owned)
}

pub(super) async fn exchange(code: &str, verifier: &str) -> Result<Value, String> {
    // Use the same published anon key as the bundled source's refresh flow.
    let manifest: Value = serde_json::from_str(include_str!("../../../sources/index.json"))
        .map_err(|_| "Configuração da Twicestans inválida.".to_string())?;
    let api_key = manifest
        .as_array()
        .into_iter()
        .flatten()
        .find(|entry| entry["id"] == "anitsu")
        .and_then(|entry| entry["auth"]["renewHeaders"]["apikey"].as_str())
        .ok_or_else(|| "Chave pública da Twicestans indisponível.".to_string())?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Não foi possível iniciar a conexão.".to_string())?;
    let response = client
        .post(format!("{AUTH_BASE}/token?grant_type=pkce"))
        .header("apikey", api_key)
        .bearer_auth(api_key)
        .json(&json!({ "auth_code": code, "code_verifier": verifier }))
        .send()
        .await
        .map_err(|_| "Não foi possível concluir o login com a Twicestans.".to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "A Twicestans recusou a sessão (HTTP {}).",
            response.status().as_u16()
        ));
    }
    let session: Value = response
        .json()
        .await
        .map_err(|_| "A Twicestans retornou uma sessão inválida.".to_string())?;
    let token = |key: &str| {
        session[key]
            .as_str()
            .filter(|value| !value.trim().is_empty())
    };
    let (Some(access_token), Some(refresh_token)) = (token("access_token"), token("refresh_token"))
    else {
        return Err("A Twicestans retornou uma sessão incompleta.".into());
    };
    let expires_at = session["expires_at"]
        .as_u64()
        .or_else(|| {
            let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();
            now.checked_add(session["expires_in"].as_u64()?)
        })
        .and_then(|seconds| seconds.checked_mul(1000));
    Ok(json!({
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "expiresAt": expires_at,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_preserves_the_source_id_and_user_entries() {
        let dir =
            std::env::temp_dir().join(format!("waluna-twicestans-test-{}", rand::random::<u64>()));
        fs::create_dir(&dir).unwrap();
        let manifest = dir.join("index.json");
        let source = dir.join("anitsu.js");
        let other = json!({"id": "other", "name": "Minha fonte"});
        fs::write(
            &manifest,
            json!([
                {"id":"anitsu", "name":"Anitsu", "file":"./anitsu.js", "enabled":false,
                 "auth":{"loginUrl":"https://anitsu.moe/login/"}},
                other,
            ])
            .to_string(),
        )
        .unwrap();
        fs::write(&source, "const API = 'https://nuvem.anitsu.moe';").unwrap();

        migrate_sources(&dir).unwrap();
        let raw = fs::read_to_string(&manifest).unwrap();
        let migrated: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(migrated[0]["id"], "anitsu");
        assert_eq!(migrated[0]["name"], "Twicestans");
        assert_eq!(migrated[0]["enabled"], false);
        assert_eq!(migrated[1], other);
        assert!(fs::read_to_string(&source)
            .unwrap()
            .contains("nuvem.twicestans.moe"));
        migrate_sources(&dir).unwrap();
        assert_eq!(fs::read_to_string(&manifest).unwrap(), raw);

        fs::remove_file(source).unwrap();
        fs::remove_file(manifest).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn callback_requires_the_registered_endpoint() {
        for value in [
            "https://localhost:3000/auth/callback?code=test",
            "http://localhost:3001/auth/callback?code=test",
            "http://localhost:3000/auth/callback-extra?code=test",
            "http://localhost.example.com:3000/auth/callback?code=test",
        ] {
            assert!(callback(&Url::parse(value).unwrap()).is_none());
        }
        let url = Url::parse(&format!("{REDIRECT}?code=ready")).unwrap();
        assert_eq!(callback(&url), Some(Ok("ready".into())));
        let url = Url::parse(&format!("{REDIRECT}?code=ignored&error=access_denied")).unwrap();
        assert!(callback(&url).unwrap().is_err());
    }

    #[test]
    fn authorization_uses_a_fresh_pkce_pair() {
        let (url, verifier) = authorize().unwrap();
        let expected = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        assert!(url
            .query_pairs()
            .any(|(key, value)| key == "code_challenge" && value == expected));
        assert_ne!(verifier, authorize().unwrap().1);
    }
}
