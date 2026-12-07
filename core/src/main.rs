use waluna_back::config::AppConfig;
use waluna_back::core::{self, CoreOptions};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    core::init_tracing();

    let app_config = AppConfig::load();
    let options = CoreOptions::web(app_config);

    core::serve_integrated_http(options).await
}
