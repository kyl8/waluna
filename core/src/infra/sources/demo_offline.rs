pub const DEMO_OFFLINE_ID: &str = "demo-offline";

pub const DEMO_OFFLINE_MANIFEST_JSON: &str = r#"{
  "id": "demo-offline",
  "name": "Demo Offline",
  "version": "1.0.0",
  "file": "./demo-offline.js",
  "description": "Source 100% offline para testar o Waluna SDK v2 no Playground e em testes automatizados.",
  "sourceType": "anime",
  "contentType": "direct_streaming",
  "enabled": true,
  "priority": 99,
  "hasDubbedFiltering": false,
  "hasImages": false,
  "hasAuth": false,
  "language": ["pt-BR", "en"],
  "platforms": ["desktop", "mobile"],
  "nsfw": false
}"#;

pub const DEMO_OFFLINE_JS: &str = r#"globalThis.source = {
  id: "demo-offline",
  search(query) {
    const sampleHtml = '<ul class="results"><li data-id="demo-1"><a href="/anime/demo-1">Frieren Demo</a></li><li data-id="demo-2"><a href="/anime/demo-2">Lain Demo</a></li></ul>';
    const doc = waluna.html.parse(sampleHtml);
    const term = String(query || "").trim().toLowerCase();
    return doc.select(".results li")
      .map((el) => {
        const link = el.first("a");
        const title = link ? link.text() : el.text();
        return {
          id: el.attr("data-id") || title,
          title,
          url: link ? link.attr("href") : "",
          digest: waluna.crypto.sha256(title).slice(0, 12),
        };
      })
      .filter((item) => !term || item.title.toLowerCase().includes(term));
  },
  getEpisodes(anime) {
    const id = anime?.id || "demo-1";
    const parsed = waluna.media.parseTitle("[WalunaDemo] " + (anime?.title || "Frieren Demo") + " - 01 (1080p).mkv");
    return [
      {
        id: id + "-ep-1",
        number: parsed.episode || 1,
        title: (parsed.title || "Demo") + " - Episodio 1",
        url: "/watch/" + id + "/1",
        resolution: parsed.resolution || "1080p",
      },
      {
        id: id + "-ep-2",
        number: 2,
        title: (parsed.title || "Demo") + " - Episodio 2",
        url: "/watch/" + id + "/2",
        resolution: "1080p",
      },
    ];
  },
  getStreams(episode) {
    return [
      {
        id: "demo-hls",
        url: "https://example.invalid/demo/" + encodeURIComponent(episode?.id || "ep-1") + ".m3u8",
        streamType: "hls",
        quality: "1080p",
        title: "Demo Offline HLS (simulado)",
      },
    ];
  },
};
"#;

pub const DEMO_OFFLINE_LUA: &str = r#"function on_playground_test(ctx, payload)
  waluna.log.info("Executando plugin demo no Playground")
  local query = payload and payload.query or "Frieren"
  return {
    ok = true,
    plugin = waluna.plugin.id,
    query = query,
    message = "Sandbox Lua v2 operacional",
  }
end
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[tokio::test]
    async fn demo_offline_executes_search_episodes_and_streams_in_quickjs() {
        let pool = sqlx::SqlitePool::connect_lazy("sqlite::memory:").unwrap();
        let profiles = crate::infra::profiles::ProfileManager::new_with_pool(pool);
        let rt = crate::infra::sources::quickjs_runtime::QuickJsSourceRuntime::new(
            std::env::temp_dir(),
            profiles,
        );
        let (results, _logs, _) = rt
            .eval_ephemeral(
                DEMO_OFFLINE_ID,
                DEMO_OFFLINE_JS,
                "search",
                vec![serde_json::json!("Frieren")],
                crate::infra::sources::SourceContext::default(),
                Duration::from_secs(3),
            )
            .await;
        let results = results.unwrap();
        assert_eq!(results.as_array().unwrap().len(), 1);
        assert_eq!(results[0]["title"], "Frieren Demo");

        let (eps, _, _) = rt
            .eval_ephemeral(
                DEMO_OFFLINE_ID,
                DEMO_OFFLINE_JS,
                "getEpisodes",
                vec![results[0].clone()],
                crate::infra::sources::SourceContext::default(),
                Duration::from_secs(3),
            )
            .await;
        let eps = eps.unwrap();
        assert_eq!(eps.as_array().unwrap().len(), 2);

        let (streams, _, _) = rt
            .eval_ephemeral(
                DEMO_OFFLINE_ID,
                DEMO_OFFLINE_JS,
                "getStreams",
                vec![eps[0].clone()],
                crate::infra::sources::SourceContext::default(),
                Duration::from_secs(3),
            )
            .await;
        let streams = streams.unwrap();
        assert_eq!(streams[0]["streamType"], "hls");
    }
}
