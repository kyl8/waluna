use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::{rngs::OsRng, RngCore};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Url;
use waluna_back::infra::sources::types::SourceAuthConfig;

pub(super) struct PkceLogin {
    pub authorization_url: Url,
    pub redirect_url: Url,
    token_url: Url,
    api_key: String,
    verifier: String,
}

fn https_url(value: &str) -> Result<Url, String> {
    Url::parse(value)
        .ok()
        .filter(|url| {
            url.scheme() == "https"
                && url.host().is_some()
                && url.username().is_empty()
                && url.password().is_none()
        })
        .ok_or_else(|| "O endereço de autenticação deve usar HTTPS.".to_string())
}

impl PkceLogin {
    pub fn from_source(auth: &SourceAuthConfig) -> Result<Option<Self>, String> {
        let Some(desktop) = auth
            .desktop
            .as_ref()
            .and_then(|desktop| desktop.supabase_pkce.as_ref())
        else {
            return Ok(None);
        };
        let mut authorization_url = https_url(&desktop.authorization_url)?;
        let mut token_url = https_url(&desktop.token_url)?;
        if authorization_url.origin() != token_url.origin() {
            return Err("Os endereços de autorização e token devem ter a mesma origem.".into());
        }
        token_url.set_query(Some("grant_type=pkce"));
        let redirect_url = Url::parse(&desktop.redirect_url)
            .ok()
            .filter(|url| {
                (url.scheme() == "https"
                    || (url.scheme() == "http"
                        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))))
                    && url.host().is_some()
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.query().is_none()
                    && url.fragment().is_none()
            })
            .ok_or_else(|| "Endereço de retorno da source inválido.".to_string())?;
        let api_key = auth
            .renew_headers
            .as_ref()
            .and_then(|headers| {
                headers
                    .iter()
                    .find(|(key, _)| key.eq_ignore_ascii_case("apikey"))
            })
            .map(|(_, value)| value.trim())
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "A source não declarou o cabeçalho apikey do provedor.".to_string())?
            .to_string();

        let mut random = [0; 48];
        OsRng
            .try_fill_bytes(&mut random)
            .map_err(|_| "Não foi possível iniciar o login seguro.".to_string())?;
        let verifier = URL_SAFE_NO_PAD.encode(random);
        authorization_url
            .query_pairs_mut()
            .append_pair("redirect_to", redirect_url.as_str())
            .append_pair(
                "code_challenge",
                &URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
            )
            .append_pair("code_challenge_method", "s256");
        Ok(Some(Self {
            authorization_url,
            redirect_url,
            token_url,
            api_key,
            verifier,
        }))
    }

    pub async fn exchange(&self, code: &str) -> Result<Value, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| "Não foi possível iniciar a conexão.".to_string())?;
        let response = client
            .post(self.token_url.clone())
            .header("apikey", &self.api_key)
            .bearer_auth(&self.api_key)
            .json(&json!({ "auth_code": code, "code_verifier": self.verifier }))
            .send()
            .await
            .map_err(|_| "Não foi possível concluir o login com a source.".to_string())?;
        if !response.status().is_success() {
            return Err(format!(
                "O provedor recusou a sessão (HTTP {}).",
                response.status().as_u16()
            ));
        }
        let session: Value = response
            .json()
            .await
            .map_err(|_| "O provedor retornou uma sessão inválida.".to_string())?;
        let token = |key: &str| {
            session[key]
                .as_str()
                .filter(|value| !value.trim().is_empty())
        };
        let Some(access_token) = token("access_token") else {
            return Err("O provedor retornou uma sessão incompleta.".into());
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
            "refreshToken": token("refresh_token"),
            "expiresAt": expires_at,
        }))
    }
}

pub(super) fn callback(expected: &Url, url: &Url) -> Option<Result<String, String>> {
    if url.origin() != expected.origin() || url.path() != expected.path() {
        return None;
    }
    let mut code = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "error" | "error_description" => {
                return Some(Err("A autorização foi recusada.".into()))
            }
            "code" if !value.is_empty() => code = Some(value.into_owned()),
            _ => {}
        }
    }
    Some(code.ok_or_else(|| "O retorno da autorização veio sem código.".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn auth(token_url: &str) -> SourceAuthConfig {
        serde_json::from_value(json!({
            "type": "browser",
            "renewHeaders": { "apikey": "test-only" },
            "desktop": {
                "supabasePkce": {
                    "authorizationUrl": "https://auth.example.invalid/authorize?provider=test",
                    "tokenUrl": token_url,
                    "redirectUrl": "http://localhost:3030/login/complete"
                }
            }
        }))
        .unwrap()
    }

    #[test]
    fn manifest_controls_the_flow_and_callback() {
        let auth = auth("https://auth.example.invalid/token");
        let login = PkceLogin::from_source(&auth).unwrap().unwrap();
        assert_ne!(
            login.verifier,
            PkceLogin::from_source(&auth).unwrap().unwrap().verifier
        );
        assert_eq!(
            login.authorization_url.host_str(),
            Some("auth.example.invalid")
        );
        assert_eq!(
            callback(
                &login.redirect_url,
                &Url::parse("http://localhost:3030/login/complete?code=ready").unwrap()
            ),
            Some(Ok("ready".into()))
        );
        assert!(callback(
            &login.redirect_url,
            &Url::parse("http://localhost:3031/login/complete?code=ready").unwrap()
        )
        .is_none());
    }

    #[test]
    fn token_exchange_never_sends_the_key_to_another_origin() {
        assert!(PkceLogin::from_source(&auth("https://other.example.invalid/token")).is_err());
    }

    #[test]
    fn regular_browser_auth_does_not_require_pkce_or_an_api_key() {
        let auth = serde_json::from_value(json!({
            "type": "cookie",
            "loginUrl": "https://example.invalid/login",
            "desktop": { "accountUrl": "https://id.example.invalid/" }
        }))
        .unwrap();
        assert!(PkceLogin::from_source(&auth).unwrap().is_none());
    }
}
