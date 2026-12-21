use std::collections::HashMap;
use std::io::Cursor;

use aes::cipher::{block_padding::NoPadding, block_padding::Pkcs7, BlockDecryptMut, BlockEncryptMut, KeyIvInit};
use base64::Engine;
use hmac::{Hmac, Mac};
use md5::Md5;
use regex::Regex;
use scraper::{Html, Selector};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

type Aes128CbcEnc = cbc::Encryptor<aes::Aes128>;
type Aes128CbcDec = cbc::Decryptor<aes::Aes128>;
type Aes256CbcEnc = cbc::Encryptor<aes::Aes256>;
type Aes256CbcDec = cbc::Decryptor<aes::Aes256>;
type HmacSha256 = Hmac<Sha256>;

const MAX_UNPACK_OUTPUT: usize = 2 * 1024 * 1024;

// --- HTML (scraper) ---

fn parse_html_auto(raw_html: &str) -> Html {
    let sample = &raw_html.as_bytes()[..raw_html.len().min(512)];
    let lower = String::from_utf8_lossy(sample).to_ascii_lowercase();
    if lower.contains("<!doctype") || lower.contains("<html") || lower.contains("<head") {
        Html::parse_document(raw_html)
    } else {
        Html::parse_fragment(raw_html)
    }
}

pub fn html_select(raw_html: &str, css: &str, first_only: bool) -> Result<Value, String> {
    let selector = Selector::parse(css).map_err(|e| format!("invalid css selector '{css}': {e}"))?;
    let document = parse_html_auto(raw_html);
    let mut out = Vec::new();
    for el in document.select(&selector) {
        let mut attrs = serde_json::Map::new();
        for (k, v) in el.value().attrs() {
            attrs.insert(k.to_string(), Value::String(v.to_string()));
        }
        let text = el.text().collect::<Vec<_>>().join("");
        let html = el.html();
        let inner_html = el.inner_html();
        out.push(json!({
            "tag": el.value().name(),
            "text": text,
            "html": html,
            "innerHtml": inner_html,
            "attrs": attrs,
        }));
        if first_only {
            break;
        }
    }
    if first_only {
        Ok(out.into_iter().next().unwrap_or(Value::Null))
    } else {
        Ok(Value::Array(out))
    }
}

pub fn html_root_text(raw_html: &str) -> String {
    let doc = parse_html_auto(raw_html);
    doc.root_element().text().collect::<Vec<_>>().join("")
}

// --- Crypto & Bytes ---

pub fn crypto_md5(input: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn crypto_sha256(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn crypto_hmac_sha256(key: &str, data: &str) -> Result<String, String> {
    let mut mac = HmacSha256::new_from_slice(key.as_bytes())
        .map_err(|e| format!("invalid hmac key: {e}"))?;
    mac.update(data.as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

fn decode_key_or_iv(raw: &str, expected_name: &str) -> Result<Vec<u8>, String> {
    // Accept raw UTF-8 when exact AES length (16/32), otherwise hex if prefixed/valid hex of exact len
    let bytes = raw.as_bytes();
    if bytes.len() == 16 || bytes.len() == 32 {
        return Ok(bytes.to_vec());
    }
    if let Ok(decoded) = hex::decode(raw.trim()) {
        if decoded.len() == 16 || decoded.len() == 32 {
            return Ok(decoded);
        }
    }
    Err(format!(
        "{expected_name} must be 16 or 32 bytes (UTF-8 or hex)"
    ))
}

pub fn crypto_aes_encrypt(
    data: &str,
    key: &str,
    iv: &str,
    mode: Option<&str>,
) -> Result<String, String> {
    let key_bytes = decode_key_or_iv(key, "key")?;
    let iv_bytes = decode_key_or_iv(iv, "iv")?;
    if iv_bytes.len() != 16 {
        return Err("iv must be 16 bytes".to_string());
    }
    let normalized_mode = mode.unwrap_or("cbc").trim().to_ascii_lowercase();
    let plaintext = data.as_bytes();
    let ciphertext = match (key_bytes.len(), normalized_mode.as_str()) {
        (16, "cbc" | "cbc-pkcs7") => {
            Aes128CbcEnc::new_from_slices(&key_bytes, &iv_bytes)
                .map_err(|e| format!("aes-128 init failed: {e}"))?
                .encrypt_padded_vec_mut::<Pkcs7>(plaintext)
        }
        (32, "cbc" | "cbc-pkcs7") => {
            Aes256CbcEnc::new_from_slices(&key_bytes, &iv_bytes)
                .map_err(|e| format!("aes-256 init failed: {e}"))?
                .encrypt_padded_vec_mut::<Pkcs7>(plaintext)
        }
        (16, "cbc-nopadding") => {
            if plaintext.len() % 16 != 0 {
                return Err("plaintext must be multiple of 16 bytes for cbc-nopadding".to_string());
            }
            Aes128CbcEnc::new_from_slices(&key_bytes, &iv_bytes)
                .map_err(|e| format!("aes-128 init failed: {e}"))?
                .encrypt_padded_vec_mut::<NoPadding>(plaintext)
        }
        (32, "cbc-nopadding") => {
            if plaintext.len() % 16 != 0 {
                return Err("plaintext must be multiple of 16 bytes for cbc-nopadding".to_string());
            }
            Aes256CbcEnc::new_from_slices(&key_bytes, &iv_bytes)
                .map_err(|e| format!("aes-256 init failed: {e}"))?
                .encrypt_padded_vec_mut::<NoPadding>(plaintext)
        }
        _ => {
            return Err(format!(
                "unsupported AES mode '{normalized_mode}' or key size {} bytes (use 16 or 32)",
                key_bytes.len()
            ));
        }
    };
    Ok(base64::engine::general_purpose::STANDARD.encode(ciphertext))
}

pub fn crypto_aes_decrypt(
    data_b64: &str,
    key: &str,
    iv: &str,
    mode: Option<&str>,
) -> Result<String, String> {
    let key_bytes = decode_key_or_iv(key, "key")?;
    let iv_bytes = decode_key_or_iv(iv, "iv")?;
    if iv_bytes.len() != 16 {
        return Err("iv must be 16 bytes".to_string());
    }
    let ciphertext = base64::engine::general_purpose::STANDARD
        .decode(data_b64.trim())
        .or_else(|_| base64::engine::general_purpose::URL_SAFE.decode(data_b64.trim()))
        .or_else(|_| hex::decode(data_b64.trim()))
        .map_err(|e| format!("invalid ciphertext encoding (expected base64 or hex): {e}"))?;
    let normalized_mode = mode.unwrap_or("cbc").trim().to_ascii_lowercase();
    let plaintext = match (key_bytes.len(), normalized_mode.as_str()) {
        (16, "cbc" | "cbc-pkcs7") => Aes128CbcDec::new_from_slices(&key_bytes, &iv_bytes)
            .map_err(|e| format!("aes-128 init failed: {e}"))?
            .decrypt_padded_vec_mut::<Pkcs7>(&ciphertext)
            .map_err(|e| format!("aes decrypt failed: {e}"))?,
        (32, "cbc" | "cbc-pkcs7") => Aes256CbcDec::new_from_slices(&key_bytes, &iv_bytes)
            .map_err(|e| format!("aes-256 init failed: {e}"))?
            .decrypt_padded_vec_mut::<Pkcs7>(&ciphertext)
            .map_err(|e| format!("aes decrypt failed: {e}"))?,
        (16, "cbc-nopadding") => Aes128CbcDec::new_from_slices(&key_bytes, &iv_bytes)
            .map_err(|e| format!("aes-128 init failed: {e}"))?
            .decrypt_padded_vec_mut::<NoPadding>(&ciphertext)
            .map_err(|e| format!("aes decrypt failed: {e}"))?,
        (32, "cbc-nopadding") => Aes256CbcDec::new_from_slices(&key_bytes, &iv_bytes)
            .map_err(|e| format!("aes-256 init failed: {e}"))?
            .decrypt_padded_vec_mut::<NoPadding>(&ciphertext)
            .map_err(|e| format!("aes decrypt failed: {e}"))?,
        _ => {
            return Err(format!(
                "unsupported AES mode '{normalized_mode}' or key size {} bytes",
                key_bytes.len()
            ));
        }
    };
    String::from_utf8(plaintext).map_err(|e| format!("decrypted bytes are not valid utf-8: {e}"))
}

pub fn bytes_from_base64(input: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(input.trim())
        .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(input.trim()))
        .or_else(|_| base64::engine::general_purpose::URL_SAFE.decode(input.trim()))
        .map_err(|e| format!("invalid base64: {e}"))
}

pub fn bytes_to_base64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

pub fn bytes_from_hex(input: &str) -> Result<Vec<u8>, String> {
    hex::decode(input.trim()).map_err(|e| format!("invalid hex: {e}"))
}

pub fn bytes_to_hex(bytes: &[u8]) -> String {
    hex::encode(bytes)
}

pub fn bytes_from_utf8(input: &str) -> Vec<u8> {
    input.as_bytes().to_vec()
}

pub fn bytes_to_utf8(bytes: &[u8]) -> Result<String, String> {
    String::from_utf8(bytes.to_vec()).map_err(|e| format!("invalid utf-8: {e}"))
}

// --- Dean Edwards Packer unpacker (no eval, bounded output) ---

pub fn text_unpack(packed_js: &str) -> Result<String, String> {
    let re = Regex::new(
        r#"(?s)\}\(\s*('(?:\\.|[^'])*'|"(?:\\.|[^"])*")\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*('(?:\\.|[^'])*'|"(?:\\.|[^"])*")\.split\(\s*['"]\|['"]\s*\)"#,
    )
    .map_err(|e| format!("unpack regex error: {e}"))?;

    let mut result = String::new();
    let mut found = false;
    for caps in re.captures_iter(packed_js) {
        found = true;
        let payload = unescape_js_string(&caps[1]);
        let radix: usize = caps[2].parse().unwrap_or(10).clamp(2, 62);
        let count: usize = caps[3].parse().unwrap_or(0);
        let dict_raw = unescape_js_string(&caps[4]);
        let dict: Vec<&str> = dict_raw.split('|').collect();
        let unpacked = unpack_single(&payload, radix, count, &dict)?;
        if result.len() + unpacked.len() > MAX_UNPACK_OUTPUT {
            return Err("unpacked output exceeded 2 MiB limit".to_string());
        }
        result.push_str(&unpacked);
    }

    if found {
        Ok(result)
    } else {
        Err("input does not match Dean Edwards packer pattern".to_string())
    }
}

fn unescape_js_string(quoted: &str) -> String {
    let inner = if quoted.len() >= 2 {
        &quoted[1..quoted.len() - 1]
    } else {
        quoted
    };
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            match chars.next() {
                Some('n') => out.push('\n'),
                Some('r') => out.push('\r'),
                Some('t') => out.push('\t'),
                Some('\\') => out.push('\\'),
                Some('\'') => out.push('\''),
                Some('"') => out.push('"'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            }
        } else {
            out.push(ch);
        }
    }
    out
}

fn encode_base(mut num: usize, radix: usize) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    if num == 0 {
        return "0".to_string();
    }
    let mut buf = Vec::new();
    while num > 0 {
        buf.push(DIGITS[num % radix] as char);
        num /= radix;
    }
    buf.into_iter().rev().collect()
}

fn unpack_single(payload: &str, radix: usize, count: usize, dict: &[&str]) -> Result<String, String> {
    let mut symtab: HashMap<String, String> = HashMap::with_capacity(dict.len().min(count));
    let limit = count.max(dict.len()).min(100_000);
    for idx in 0..limit {
        let key = encode_base(idx, radix);
        let value = dict
            .get(idx)
            .copied()
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| key.clone());
        symtab.insert(key, value);
    }

    let word_re = Regex::new(r"\b[0-9a-zA-Z]+\b").map_err(|e| format!("word regex error: {e}"))?;
    let mut out = String::with_capacity(payload.len().min(MAX_UNPACK_OUTPUT));
    let mut last = 0_usize;
    for mat in word_re.find_iter(payload) {
        out.push_str(&payload[last..mat.start()]);
        let token = mat.as_str();
        let replacement = symtab.get(token).map(String::as_str).unwrap_or(token);
        out.push_str(replacement);
        if out.len() > MAX_UNPACK_OUTPUT {
            return Err("unpacked output exceeded 2 MiB limit".to_string());
        }
        last = mat.end();
    }
    out.push_str(&payload[last..]);
    Ok(out)
}

// --- Media title parser (anitomy-pure) ---

pub fn media_parse_title(filename: &str) -> Value {
    use anitomy_pure::{elements::Category, Parser};

    let Ok(elements) = Parser::new(filename).parse() else {
        return json!({
            "title": Value::Null,
            "episode": Value::Null,
            "season": Value::Null,
            "resolution": Value::Null,
            "group": Value::Null,
            "subs": Value::Null,
            "audio": Value::Null,
            "year": Value::Null,
        });
    };
    let find_str = |cat: Category| elements.find(cat).map(|el| el.value);
    let episode = find_str(Category::EpisodeNumber)
        .and_then(|s| s.parse::<f64>().ok())
        .map(|n| json!(n))
        .unwrap_or(Value::Null);
    let season = find_str(Category::AnimeSeason)
        .and_then(|s| s.parse::<i32>().ok())
        .map(|n| json!(n))
        .unwrap_or(Value::Null);
    let year = find_str(Category::AnimeYear)
        .and_then(|s| s.parse::<i32>().ok())
        .map(|n| json!(n))
        .unwrap_or(Value::Null);
    json!({
        "title": find_str(Category::AnimeTitle),
        "episode": episode,
        "season": season,
        "resolution": find_str(Category::VideoResolution),
        "group": find_str(Category::ReleaseGroup),
        "subs": find_str(Category::Subtitles),
        "audio": find_str(Category::AudioTerm),
        "year": year,
    })
}

// --- RSS/Atom feed parser (feed-rs) ---

pub fn feed_parse(xml: &str) -> Result<Value, String> {
    let feed = feed_rs::parser::parse(Cursor::new(xml.as_bytes()))
        .map_err(|e| format!("failed to parse feed xml: {e}"))?;
    let items: Vec<Value> = feed
        .entries
        .into_iter()
        .map(|entry| {
            let title = entry.title.map(|t| t.content).unwrap_or_default();
            let link = entry.links.first().map(|l| l.href.clone());
            let published = entry
                .published
                .or(entry.updated)
                .map(|dt| dt.to_rfc3339());
            let summary = entry
                .summary
                .map(|s| s.content)
                .or_else(|| entry.content.and_then(|c| c.body));
            let enclosures: Vec<Value> = entry
                .media
                .into_iter()
                .flat_map(|m| m.content)
                .filter_map(|c| {
                    c.url.map(|u| {
                        json!({
                            "url": u.to_string(),
                            "type": c.content_type.map(|ct| ct.to_string()),
                            "length": c.size,
                        })
                    })
                })
                .collect();
            json!({
                "title": title,
                "link": link,
                "published": published,
                "summary": summary,
                "enclosures": enclosures,
            })
        })
        .collect();
    Ok(Value::Array(items))
}

// --- Torrent -> Magnet (librqbit) ---

pub fn torrent_to_magnet(torrent_bytes: &[u8]) -> Result<String, String> {
    let meta = librqbit::torrent_from_bytes::<librqbit::ByteBuf>(torrent_bytes)
        .map_err(|e| format!("invalid torrent metadata: {e}"))?;
    let info_hash = meta.info_hash.as_string();
    let mut parts = vec![format!("xt=urn:btih:{info_hash}")];
    if let Some(name) = meta.info.name.as_ref() {
        if let Ok(name_str) = std::str::from_utf8(name.as_ref()) {
            if !name_str.is_empty() {
                parts.push(format!("dn={}", urlencoding::encode(name_str)));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    for tracker in meta.iter_announce() {
        if let Ok(s) = std::str::from_utf8(tracker.as_ref()) {
            let trimmed = s.trim();
            if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                parts.push(format!("tr={}", urlencoding::encode(trimmed)));
            }
        }
    }
    Ok(format!("magnet:?{}", parts.join("&")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_crypto_bytes_unpack_media_feed_work() {
        let selected = html_select(r#"<div class="a"><a href="/ep/1">Ep 1</a></div>"#, "div.a a", true).unwrap();
        assert_eq!(selected["text"], "Ep 1");
        assert_eq!(selected["attrs"]["href"], "/ep/1");

        assert_eq!(crypto_md5("hello"), "5d41402abc4b2a76b9719d911017c592");
        assert_eq!(
            crypto_sha256("hello"),
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        );
        let mac = crypto_hmac_sha256("secret", "hello").unwrap();
        assert_eq!(mac.len(), 64);

        let key = "0123456789abcdef";
        let iv = "abcdef0123456789";
        let enc = crypto_aes_encrypt("waluna-sdk-v2", key, iv, None).unwrap();
        let dec = crypto_aes_decrypt(&enc, key, iv, None).unwrap();
        assert_eq!(dec, "waluna-sdk-v2");

        let b64 = bytes_to_base64(b"waluna");
        assert_eq!(bytes_from_base64(&b64).unwrap(), b"waluna");
        let hx = bytes_to_hex(b"waluna");
        assert_eq!(bytes_from_hex(&hx).unwrap(), b"waluna");

        let packed = r#"eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\b'+c.toString(a)+'\\b','g'),k[c]);return p}('0({1:"2://3/4.5"});',10,6,'setup|file|https|cdn|ep1|m3u8'.split('|')))"#;
        assert_eq!(text_unpack(packed).unwrap(), r#"setup({file:"https://cdn/ep1.m3u8"});"#);

        let parsed = media_parse_title("[SubsPlease] Frieren - 01 (1080p) [ABC12345].mkv");
        assert_eq!(parsed["group"], "SubsPlease");
        assert_eq!(parsed["resolution"], "1080p");

        let rss = r#"<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title><item><title>Ep 1</title><link>https://example.com/1</link><description>Desc</description></item></channel></rss>"#;
        let items = feed_parse(rss).unwrap();
        assert_eq!(items.as_array().unwrap().len(), 1);
        assert_eq!(items[0]["title"], "Ep 1");
    }

    #[test]
    fn torrent_to_magnet_parses_bencoded_torrent() {
        // Minimal valid single-file torrent: d8:announce22:http://tracker/ann4:infod6:lengthi10e4:name4:test12:piece lengthi16384e6:pieces20:01234567890123456789ee
        let mut raw = b"d8:announce21:http://tracker.ex/ann4:infod6:lengthi10e4:name4:test12:piece lengthi16384e6:pieces20:".to_vec();
        raw.extend_from_slice(&[0x11_u8; 20]);
        raw.extend_from_slice(b"ee");
        let magnet = torrent_to_magnet(&raw).unwrap();
        assert!(magnet.starts_with("magnet:?xt=urn:btih:"));
        assert!(magnet.contains("dn=test"));
        assert!(magnet.contains("tr=http%3A%2F%2Ftracker.ex%2Fann"));
    }
}
