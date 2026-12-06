use axum::Json;

pub async fn get_performance_debug() -> Json<crate::perf::PerformanceSnapshot> {
    Json(crate::perf::snapshot())
}
