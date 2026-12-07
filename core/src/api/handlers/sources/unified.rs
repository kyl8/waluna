use axum::extract::{Query, State};
use axum::Json;
use futures::future::join_all;
use serde::Deserialize;
use serde_json::json;
use std::time::Instant;
use tracing::{info, warn};

use crate::infra::SourceManager;

#[derive(Debug, Deserialize)]
pub struct UnifiedSearchQuery {
    pub q: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub sources: Option<String>,
    #[serde(default = "default_limit")]
    pub limit: usize,
}

fn default_limit() -> usize {
    10
}

pub async fn unified_search(
    State(manager): State<SourceManager>,
    Query(params): Query<UnifiedSearchQuery>,
) -> Json<serde_json::Value> {
    let query = &params.q;

    let enabled_sources = manager.list_enabled_sources().await;
    let available_source_ids: Vec<String> = enabled_sources.iter().map(|s| s.id.clone()).collect();

    let mut requested_sources = Vec::new();

    if let Some(single_source) = &params.source {
        for source in single_source.split(',') {
            let trimmed = source.trim().to_lowercase();
            if !trimmed.is_empty() && !requested_sources.contains(&trimmed) {
                requested_sources.push(trimmed);
            }
        }
    }

    if let Some(multi_sources) = &params.sources {
        for source in multi_sources.split(',') {
            let trimmed = source.trim().to_lowercase();
            if !trimmed.is_empty() && !requested_sources.contains(&trimmed) {
                requested_sources.push(trimmed);
            }
        }
    }

    info!(
        "Unified search: query='{}' requested_sources={:?} limit={}",
        query, requested_sources, params.limit
    );

    let mut results = serde_json::json!({});

    let sources_to_query: Vec<String> = if requested_sources.is_empty() {
        available_source_ids.clone()
    } else {
        requested_sources
            .iter()
            .filter_map(|s| {
                if available_source_ids.contains(s) {
                    Some(s.clone())
                } else {
                    warn!("Source não reconhecida ou desabilitada: {}", s);
                    None
                }
            })
            .collect()
    };

    info!("Sources a consultar: {:?}", sources_to_query);

    if sources_to_query.is_empty() {
        return Json(json!({
            "ok": false,
            "query": query,
            "error": format!("Nenhuma source válida foi especificada. Disponíveis: {:?}", available_source_ids),
            "available_sources": available_source_ids,
            "sources_queried": Vec::<String>::new()
        }));
    }

    // Registry-based dispatch lets newly enabled sources participate without handler changes.
    let tasks = sources_to_query.iter().map(|source_id| {
        let source_id = source_id.clone();
        let query = query.clone();
        let limit = params.limit;
        let manager = manager.clone();

        async move {
            let start = Instant::now();

            // Usa o manager dinamico; cada source eh um plugin JS carregado em runtime.
            let result = manager.search_with_limit(&source_id, &query, limit).await;

            match result {
                Ok(data) => (
                    source_id,
                    "success".to_string(),
                    start.elapsed().as_millis() as u64,
                    Some(data),
                ),
                Err(e) => {
                    warn!("{} error: {}", source_id, e);
                    (
                        source_id,
                        "error".to_string(),
                        start.elapsed().as_millis() as u64,
                        None,
                    )
                }
            }
        }
    });

    let responses = join_all(tasks).await;

    for (source_id, status, latency, data) in responses {
        let result_obj = if let Some(data) = data {
            json!({
                "status": status,
                "latency_ms": latency,
                "count": data.get("count").unwrap_or(&json!(0)),
                "data": data.get("data").unwrap_or(&json!([]))
            })
        } else {
            json!({
                "status": status,
                "latency_ms": latency,
                "error": "Failed to fetch or no search handler registered",
                "count": 0,
                "data": []
            })
        };

        results[&source_id] = result_obj;
    }

    Json(json!({
        "ok": true,
        "query": query,
        "available_sources": available_source_ids,
        "sources_queried": sources_to_query,
        "limit": params.limit,
        "results": results
    }))
}
