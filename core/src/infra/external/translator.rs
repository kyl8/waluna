use std::sync::OnceLock;
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};
use tokio::sync::Mutex;
use tracing::debug;

use crate::infra::external::metadata_cache;
use crate::infra::SharedHttpClient;

const TRANSLATE_ENDPOINT: &str = "https://translate.googleapis.com/translate_a/single";
const TRANSLATE_TIMEOUT: Duration = Duration::from_millis(2500);
const TRANSLATE_CACHE_TTL: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const TRANSLATE_COOLDOWN: Duration = Duration::from_secs(120);
const MAX_CONSECUTIVE_FAILURES: u32 = 3;
const MAX_SINGLE_CHARS: usize = 3500;
const MAX_BATCH_CHARS: usize = 3200;

#[derive(Default)]
struct TranslatorCircuit {
    consecutive_failures: u32,
    open_until: Option<Instant>,
}

static TRANSLATOR_CIRCUIT: OnceLock<Mutex<TranslatorCircuit>> = OnceLock::new();

fn circuit() -> &'static Mutex<TranslatorCircuit> {
    TRANSLATOR_CIRCUIT.get_or_init(|| Mutex::new(TranslatorCircuit::default()))
}

async fn circuit_allows() -> bool {
    let guard = circuit().lock().await;
    match guard.open_until {
        Some(until) => Instant::now() >= until,
        None => true,
    }
}

async fn record_success() {
    let mut guard = circuit().lock().await;
    guard.consecutive_failures = 0;
    guard.open_until = None;
}

async fn record_failure() {
    let mut guard = circuit().lock().await;
    guard.consecutive_failures = guard.consecutive_failures.saturating_add(1);
    if guard.consecutive_failures >= MAX_CONSECUTIVE_FAILURES {
        guard.open_until = Some(Instant::now() + TRANSLATE_COOLDOWN);
    }
}

fn cache_key_for(text: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(text.as_bytes());
    let digest = hex::encode(hasher.finalize());
    format!("v1:translate:pt-BR:{}", &digest[..32])
}

/// Heuristic to avoid wasting requests or mangling text that is already in Portuguese.
pub fn looks_already_portuguese(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return true;
    }

    let has_pt_diacritics = trimmed.chars().any(|ch| {
        matches!(
            ch,
            'ã' | 'õ' | 'ç' | 'ê' | 'â' | 'ô' | 'á' | 'é' | 'í' | 'ó' | 'ú' | 'à'
                | 'Ã' | 'Õ' | 'Ç' | 'Ê' | 'Â' | 'Ô' | 'Á' | 'É' | 'Í' | 'Ó' | 'Ú' | 'À'
        )
    });

    let words: Vec<String> = trimmed
        .to_lowercase()
        .split(|c: char| !c.is_alphabetic())
        .filter(|w| !w.is_empty())
        .map(ToString::to_string)
        .collect();

    if words.is_empty() {
        return true;
    }

    let pt_hits = words
        .iter()
        .filter(|w| {
            matches!(
                w.as_str(),
                "que"
                    | "uma"
                    | "para"
                    | "com"
                    | "não"
                    | "nao"
                    | "por"
                    | "mais"
                    | "como"
                    | "mas"
                    | "seus"
                    | "suas"
                    | "após"
                    | "apos"
                    | "entre"
                    | "sobre"
                    | "enquanto"
                    | "através"
                    | "mundo"
                    | "história"
                    | "historia"
                    | "episódio"
                    | "episodio"
                    | "temporada"
                    | "aventura"
                    | "jornada"
                    | "fim"
                    | "caminho"
                    | "destino"
                    | "quando"
                    | "onde"
                    | "pelo"
                    | "pela"
                    | "pelos"
                    | "pelas"
                    | "também"
                    | "tambem"
                    | "então"
                    | "entao"
                    | "está"
                    | "estão"
                    | "são"
                    | "foi"
                    | "ser"
                    | "ter"
                    | "da"
                    | "dos"
                    | "das"
                    | "nos"
                    | "nas"
                    | "aos"
                    | "seu"
                    | "sua"
                    | "ele"
                    | "ela"
                    | "eles"
                    | "elas"
                    | "você"
                    | "voce"
            )
        })
        .count();

    let en_hits = words
        .iter()
        .filter(|w| {
            matches!(
                w.as_str(),
                "the"
                    | "and"
                    | "with"
                    | "that"
                    | "from"
                    | "this"
                    | "into"
                    | "their"
                    | "they"
                    | "have"
                    | "has"
                    | "was"
                    | "were"
                    | "when"
                    | "where"
                    | "which"
                    | "who"
                    | "his"
                    | "her"
                    | "she"
                    | "after"
                    | "before"
                    | "about"
                    | "through"
                    | "world"
                    | "story"
                    | "episode"
                    | "while"
                    | "will"
                    | "would"
                    | "could"
                    | "been"
                    | "being"
                    | "must"
                    | "finds"
                    | "becomes"
                    | "journey"
                    | "end"
                    | "adventure"
            )
        })
        .count();

    if words.len() <= 5 {
        return en_hits == 0 && (has_pt_diacritics || pt_hits >= 2);
    }

    (pt_hits >= 2 && pt_hits >= en_hits) || (has_pt_diacritics && pt_hits >= 1 && en_hits == 0)
}

/// Strip AniList source attribution footers like `(Source: Crunchyroll)` cleanly before translating.
fn clean_source_footer(text: &str) -> String {
    let trimmed = text.trim();
    if let Some(idx) = trimmed.rfind("(Source:") {
        if trimmed[idx..].ends_with(')') && trimmed.len().saturating_sub(idx) < 80 {
            return trimmed[..idx].trim_end().to_string();
        }
    }
    trimmed.to_string()
}

/// Translate a single English/foreign text into Brazilian Portuguese (`pt-BR`),
/// caching the result in SQLite for 30 days. Strictly fail-open (returns `None` on
/// timeout/offline/rate-limit so callers keep the original text without failing).
pub async fn translate_to_pt_br(raw_text: &str) -> Option<String> {
    let cleaned = clean_source_footer(raw_text);
    if cleaned.is_empty() || looks_already_portuguese(&cleaned) {
        return None;
    }

    let clipped: String = cleaned.chars().take(MAX_SINGLE_CHARS).collect();
    let key = cache_key_for(&clipped);
    if let Some(cached) = metadata_cache::get::<String>(&key, TRANSLATE_CACHE_TTL).await {
        let trimmed = cached.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }

    if !circuit_allows().await {
        return None;
    }

    let translated = request_google_translate(&clipped).await?;
    let trimmed = translated.trim().to_string();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case(&clipped) {
        return None;
    }

    metadata_cache::set(&key, &trimmed, TRANSLATE_CACHE_TTL).await;
    Some(trimmed)
}

/// Batch-translate multiple short texts (e.g. episode titles/synopses) to `pt-BR`
/// using as few HTTP requests as possible, reusing per-item SQLite cache entries.
/// Returns a Vec of the exact same length as `inputs` (`Some(pt)` when translated).
pub async fn translate_batch_to_pt_br(inputs: &[String]) -> Vec<Option<String>> {
    let mut results: Vec<Option<String>> = vec![None; inputs.len()];
    if inputs.is_empty() {
        return results;
    }

    let mut pending: Vec<(usize, String, String)> = Vec::new();
    for (idx, raw) in inputs.iter().enumerate() {
        let cleaned = clean_source_footer(raw);
        if cleaned.is_empty() || looks_already_portuguese(&cleaned) {
            continue;
        }
        let clipped: String = cleaned.chars().take(1200).collect();
        let key = cache_key_for(&clipped);
        if let Some(cached) = metadata_cache::get::<String>(&key, TRANSLATE_CACHE_TTL).await {
            let trimmed = cached.trim();
            if !trimmed.is_empty() {
                results[idx] = Some(trimmed.to_string());
                continue;
            }
        }
        pending.push((idx, clipped, key));
    }

    if pending.is_empty() || !circuit_allows().await {
        return results;
    }

    // Group into chunks under MAX_BATCH_CHARS so we only make 1-2 fast HTTP requests total.
    let mut cursor = 0usize;
    let mut chunks_sent = 0usize;
    const MAX_CHUNKS_PER_CALL: usize = 3;

    while cursor < pending.len() && chunks_sent < MAX_CHUNKS_PER_CALL {
        if !circuit_allows().await {
            break;
        }
        let mut chunk_items: Vec<&(usize, String, String)> = Vec::new();
        let mut combined = String::new();

        while cursor < pending.len() {
            let item = &pending[cursor];
            let sep = if chunk_items.is_empty() {
                ""
            } else {
                "\n|||W|||\n"
            };
            let next_len = combined.len() + sep.len() + item.1.len();
            if !chunk_items.is_empty() && next_len > MAX_BATCH_CHARS {
                break;
            }
            combined.push_str(sep);
            // Flatten internal delimiters if any
            combined.push_str(&item.1.replace("|||W|||", " - "));
            chunk_items.push(item);
            cursor += 1;
        }

        chunks_sent += 1;
        let Some(translated_chunk) = request_google_translate(&combined).await else {
            break;
        };

        let parts: Vec<&str> = translated_chunk.split("|||W|||").collect();
        if parts.len() == chunk_items.len() {
            for (item, part) in chunk_items.iter().zip(parts.iter()) {
                let text = part.trim();
                if !text.is_empty() && !text.eq_ignore_ascii_case(&item.1) {
                    metadata_cache::set(&item.2, &text.to_string(), TRANSLATE_CACHE_TTL).await;
                    results[item.0] = Some(text.to_string());
                }
            }
        } else if chunk_items.len() == 1 {
            let text = translated_chunk.trim();
            if !text.is_empty() && !text.eq_ignore_ascii_case(&chunk_items[0].1) {
                metadata_cache::set(&chunk_items[0].2, &text.to_string(), TRANSLATE_CACHE_TTL)
                    .await;
                results[chunk_items[0].0] = Some(text.to_string());
            }
        }
    }

    results
}

async fn request_google_translate(text: &str) -> Option<String> {
    let http = SharedHttpClient::global().await;
    let resp = match http
        .get(TRANSLATE_ENDPOINT)
        .timeout(TRANSLATE_TIMEOUT)
        .query(&[
            ("client", "gtx"),
            ("sl", "auto"),
            ("tl", "pt-BR"),
            ("dt", "t"),
            ("q", text),
        ])
        .send()
        .await
    {
        Ok(resp) => resp,
        Err(err) => {
            debug!(%err, "PT-BR fallback translation request failed");
            record_failure().await;
            return None;
        }
    };

    if !resp.status().is_success() {
        debug!(status = %resp.status(), "PT-BR fallback translation non-success status");
        record_failure().await;
        return None;
    }

    let payload: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(err) => {
            debug!(%err, "PT-BR fallback translation JSON decode failed");
            record_failure().await;
            return None;
        }
    };

    let translated = parse_google_translate_payload(&payload)?;
    record_success().await;
    Some(translated)
}

fn parse_google_translate_payload(payload: &serde_json::Value) -> Option<String> {
    let segments = payload.get(0)?.as_array()?;
    let mut out = String::new();
    for seg in segments {
        if let Some(piece) = seg.get(0).and_then(|v| v.as_str()) {
            out.push_str(piece);
        }
    }
    let trimmed = out.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_portuguese_vs_english_text_accurately() {
        assert!(looks_already_portuguese(
            "Após a derrota do Rei Demônio, a maga elfa Frieren embarca em uma jornada para entender a humanidade."
        ));
        assert!(looks_already_portuguese("O Fim da Aventura"));
        assert!(!looks_already_portuguese(
            "After a ten-year quest to defeat the Demon King, the elf mage Frieren embarks on a new journey."
        ));
        assert!(!looks_already_portuguese("The Journey's End"));
    }

    #[test]
    fn parses_google_translate_gtx_segments() {
        let payload = serde_json::json!([
            [
                ["A elfa maga Frieren ", "The elf mage Frieren ", null, null, 1],
                ["começa uma nova jornada.", "begins a new journey.", null, null, 1]
            ],
            null,
            "en"
        ]);
        assert_eq!(
            parse_google_translate_payload(&payload).as_deref(),
            Some("A elfa maga Frieren começa uma nova jornada.")
        );
    }

    #[test]
    fn strips_anilist_source_footer_cleanly() {
        assert_eq!(
            clean_source_footer("A great anime story.\n\n(Source: Crunchyroll)"),
            "A great anime story."
        );
        assert_eq!(
            clean_source_footer("No footer here."),
            "No footer here."
        );
    }
}
