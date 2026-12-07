use reqwest::Client;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::OnceCell;

static HTTP_CLIENT: OnceCell<Arc<Client>> = OnceCell::const_new();

#[derive(Clone)]
pub struct SharedHttpClient {
    inner: Arc<Client>,
}

impl SharedHttpClient {
    pub async fn global() -> Self {
        let client = HTTP_CLIENT
            .get_or_init(|| async {
                Arc::new(
                    Client::builder()
                        .timeout(Duration::from_secs(30))
                        .pool_max_idle_per_host(10)
                        .pool_idle_timeout(Duration::from_secs(90))
                        .build()
                        .expect("Failed to create HTTP client"),
                )
            })
            .await;

        Self {
            inner: Arc::clone(client),
        }
    }

    pub fn client(&self) -> &Client {
        &self.inner
    }
}

impl std::ops::Deref for SharedHttpClient {
    type Target = Client;

    fn deref(&self) -> &Self::Target {
        &self.inner
    }
}
