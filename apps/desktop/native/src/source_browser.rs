use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use async_trait::async_trait;
use tauri::{
    webview::NewWindowResponse, AppHandle, Manager, Runtime, Url, WebviewUrl, WebviewWindowBuilder,
};
use tokio::sync::{oneshot, Semaphore};
use waluna_back::infra::sources::{
    is_advertising_url, BrowserInspectCandidate, BrowserInspectRequest, BrowserInspectResult,
    SourceBrowserInspector,
};

use super::apply_windows_webview_args;

const RESULT_TITLE_PREFIX: &str = "__WALUNA_RES__:";

const INSPECT_INIT_SCRIPT: &str = r#"
(() => {
  if (window.__walunaInspectInstalled) return;
  window.__walunaInspectInstalled = true;
  const AD_HOST_RE = /(^|\.)(t\.dtscout\.com|crwdcntrl\.net|doubleclick\.net|googlesyndication\.com|googleadservices\.com|googletagmanager\.com|google-analytics\.com|adnxs\.com|adsrvr\.org|taboola\.com|outbrain\.com|popads\.net|popcash\.net|waust\.at|21wiz\.com)$/i;
  const isAdHost = (rawUrl) => {
    try {
      return AD_HOST_RE.test(new URL(rawUrl).hostname || "");
    } catch {
      return true;
    }
  };
  const adAncestor = (el) => {
    let p = el;
    for (let d = 0; p && d < 9; d += 1, p = p.parentElement) {
      const marker = [p.id, p.className, p.getAttribute?.("aria-label"), p.title, p.getAttribute?.("data-ad"), p.getAttribute?.("data-ad-slot")]
        .filter(Boolean).join(" ");
      if (/(^|[-_\s])(ad|ads|advert|advertisement|sponsor|banner|popunder)([-_\s]|$)|mypopads/i.test(marker)) {
        return true;
      }
    }
    return false;
  };
  const isSemanticPlayer = (el) => {
    const marker = [el.id, el.className, el.getAttribute?.("name"), el.getAttribute?.("title"), el.getAttribute?.("data-player"), el.getAttribute?.("data-role")]
      .filter(Boolean).join(" ");
    return /(^|[-_\s])(player|video|embed|stream|episode)([-_\s]|$)/i.test(marker);
  };
  let delivered = false;
  let timer = null;
  const collect = () => {
    if (delivered) return;
    const bodyText = document.body?.innerText || "";
    const blocked = /cloudflare|performing security verification|bot detected|verificação de segurança/i.test(bodyText);
    const adInterstitial = !!document.querySelector('.div-mypopads-protector-iframe,a.mypopads_protector_link,a[href*="/protector/"]');
    const urls = [];
    const seen = new Set();
    const add = (el, raw) => {
      if (typeof raw !== "string") return;
      const trimmed = raw.trim();
      if (!/^https?:\/\//i.test(trimmed) || isAdHost(trimmed) || seen.has(trimmed)) return;
      seen.add(trimmed);
      urls.push({
        url: trimmed,
        referrerPolicy: el?.getAttribute?.("referrerpolicy") || el?.referrerPolicy || "",
      });
    };
    const roots = [...document.querySelectorAll('#video_player,.player-container,.video-player,.video-container,.playvideo,.embed-responsive,.video-player-wrapper')];
    const scopes = roots.length ? roots : [document];
    for (const root of scopes) {
      let elements = [...(root.querySelectorAll?.('iframe[src],iframe[data-src],video[src],video source[src],video[data-src],video,source[src]') || [])]
        .filter((el) => !adAncestor(el));
      if (!roots.length && elements.length > 1) {
        const semantic = elements.filter(isSemanticPlayer);
        elements = semantic.length ? semantic : [];
      }
      for (const el of elements) {
        add(el, el.currentSrc || el.src || el.getAttribute?.("data-src") || "");
      }
    }
    try {
      if (!blocked && !adInterstitial && typeof window.jwplayer === "function") {
        const player = window.jwplayer("video_player");
        const item = player?.getPlaylistItem?.();
        add(null, item?.file || "");
        for (const s of item?.sources || []) add(null, s?.file || "");
        const cfg = player?.getConfig?.();
        add(null, cfg?.file || "");
        for (const s of cfg?.sources || []) add(null, s?.file || "");
        if (!urls.length && player?.play && !window.__walunaPlayTriggered) {
          window.__walunaPlayTriggered = true;
          try { player.setMute?.(true); } catch {}
          try { player.play(); } catch {}
        }
      }
    } catch {}
    if (!blocked && !adInterstitial && !urls.length && !window.__walunaPlayTriggered) {
      const ytBtn = document.querySelector(".ytp-large-play-button, button[aria-label*='Reproduzir'], button[aria-label*='Play']");
      if (ytBtn) {
        window.__walunaPlayTriggered = true;
        try { ytBtn.click(); } catch {}
      }
      for (const root of scopes) {
        const vids = [...(root.querySelectorAll?.("video") || [])].filter(
          (v) => !adAncestor(v) && (roots.length || isSemanticPlayer(v)),
        );
        if (vids[0]) {
          window.__walunaPlayTriggered = true;
          vids[0].muted = true;
          vids[0].playsInline = true;
          try { const p = vids[0].play(); p?.catch?.(() => {}); } catch {}
          break;
        }
      }
    }
    if (blocked || adInterstitial || urls.length > 0) {
      delivered = true;
      if (timer) clearInterval(timer);
      try {
        document.title = "__WALUNA_RES__:" + JSON.stringify({
          blocked,
          adInterstitial,
          urls: urls.slice(0, 8),
        });
      } catch {}
    }
  };
  timer = setInterval(collect, 250);
  window.addEventListener("DOMContentLoaded", collect, { once: true });
})();
"#;

static INSPECT_COUNTER: AtomicU64 = AtomicU64::new(1);

pub(crate) struct TauriBrowserInspector<R: Runtime> {
    app: AppHandle<R>,
    slot: Arc<Semaphore>,
}

impl<R: Runtime> TauriBrowserInspector<R> {
    pub(crate) fn new(app: AppHandle<R>) -> Self {
        Self {
            app,
            slot: Arc::new(Semaphore::new(1)),
        }
    }
}

struct WindowCleanupGuard<R: Runtime> {
    app: AppHandle<R>,
    label: String,
}

impl<R: Runtime> Drop for WindowCleanupGuard<R> {
    fn drop(&mut self) {
        if let Some(window) = self.app.get_webview_window(&self.label) {
            let _ = window.destroy();
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawScriptInspectPayload {
    #[serde(default)]
    blocked: bool,
    #[serde(default)]
    ad_interstitial: bool,
    #[serde(default)]
    urls: Vec<BrowserInspectCandidate>,
}

fn build_inspect_window<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    parsed: Url,
    sender_title: Arc<Mutex<Option<oneshot::Sender<BrowserInspectResult>>>>,
) -> Result<(), String> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(parsed))
        .title("Waluna Inspect")
        .inner_size(1280.0, 720.0)
        .visible(false)
        .skip_taskbar(true)
        .decorations(false)
        .focused(false)
        .initialization_script(INSPECT_INIT_SCRIPT)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_navigation(|nav_url| !is_advertising_url(nav_url.as_str()))
        .on_document_title_changed(move |_win, title| {
            let Some(raw) = title.strip_prefix(RESULT_TITLE_PREFIX) else {
                return;
            };
            if let Ok(parsed) = serde_json::from_str::<RawScriptInspectPayload>(raw) {
                if let Ok(mut guard) = sender_title.lock() {
                    if let Some(tx) = guard.take() {
                        let _ = tx.send(BrowserInspectResult {
                            available: true,
                            blocked: parsed.blocked,
                            ad_interstitial: parsed.ad_interstitial,
                            urls: parsed.urls,
                            error: None,
                        });
                    }
                }
            }
        });

    let _window = apply_windows_webview_args(builder)
        .build()
        .map_err(|err| format!("Falha ao abrir WebView oculta: {err}"))?;
    Ok(())
}

#[async_trait]
impl<R: Runtime> SourceBrowserInspector for TauriBrowserInspector<R> {
    async fn inspect(&self, req: BrowserInspectRequest) -> Result<BrowserInspectResult, String> {
        let parsed = Url::parse(req.url.trim()).map_err(|err| format!("URL inválida: {err}"))?;
        if !matches!(parsed.scheme(), "http" | "https") || is_advertising_url(parsed.as_str()) {
            return Err("URL bloqueada para inspeção no navegador.".to_string());
        }

        let _permit = self
            .slot
            .acquire()
            .await
            .map_err(|_| "Fila do navegador indisponível.".to_string())?;

        let label = format!(
            "source-inspect-{}",
            INSPECT_COUNTER.fetch_add(1, Ordering::Relaxed)
        );
        let (tx, rx) = oneshot::channel::<BrowserInspectResult>();
        let sender = Arc::new(Mutex::new(Some(tx)));
        build_inspect_window(&self.app, &label, parsed, sender)?;

        let _guard = WindowCleanupGuard {
            app: self.app.clone(),
            label,
        };

        let timeout = Duration::from_millis(req.timeout_ms.unwrap_or(10_000).clamp(1_000, 15_000));
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => Ok(res),
            Ok(Err(_)) => Ok(BrowserInspectResult {
                available: true,
                error: Some("WebView de inspeção fechada antes do retorno.".to_string()),
                ..BrowserInspectResult::default()
            }),
            Err(_) => Ok(BrowserInspectResult {
                available: true,
                error: Some("Player dinâmico não publicou mídia dentro do tempo limite.".to_string()),
                ..BrowserInspectResult::default()
            }),
        }
    }
}
