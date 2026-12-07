use async_trait::async_trait;
use serde_json::Value;
use std::time::Duration;

use super::types::{LoadedSource, SourceContext, SourceError};

#[async_trait]
pub trait SourceRuntime: Send + Sync {
    async fn call(
        &self,
        source: &LoadedSource,
        method: &str,
        args: Vec<Value>,
        context: SourceContext,
        timeout: Duration,
    ) -> Result<Value, SourceError>;
}
