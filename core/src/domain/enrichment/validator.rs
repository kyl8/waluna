use std::collections::HashSet;

use tracing::warn;
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// Result of metadata validation before enrichment is applied.
#[derive(Debug)]
pub struct ValidationResult {
    pub confidence: f64,
    pub safe_to_apply: bool,
    pub reasons: Vec<String>,
}

const CONFIDENCE_THRESHOLD: f64 = 0.50;

/// Validate whether TMDB metadata is safe to apply to an AniList entry.
///
/// Prevents cross-contamination bugs like "Naruto movie → Aventuras no Alaska".
pub fn validate_tmdb_enrichment(
    anilist_titles: &[&str],
    anilist_year: Option<i32>,
    anilist_format: &str,
    tmdb_title: Option<&str>,
    tmdb_year: Option<i32>,
    tmdb_is_movie: bool,
) -> ValidationResult {
    let mut confidence = 1.0;
    let mut reasons = Vec::new();
    let report_title = anilist_titles
        .iter()
        .copied()
        .find(|title| !title.trim().is_empty())
        .unwrap_or("Unknown Title");

    // ── Title similarity ────────────────────────────────────────────────────
    if let Some(tmdb_t) = tmdb_title {
        let tmdb_normalized = normalize_for_similarity(tmdb_t);
        let mut best_similarity = 0.0;
        let mut best_title = "";

        for title in anilist_titles
            .iter()
            .copied()
            .filter(|title| !title.trim().is_empty())
        {
            let similarity = jaro_winkler(&normalize_for_similarity(title), &tmdb_normalized);

            if similarity > best_similarity {
                best_similarity = similarity;
                best_title = title;
            }
        }

        if best_similarity < 0.4 {
            confidence -= 0.6;
            reasons.push(format!(
                "Title mismatch: '{}' vs '{}' (similarity: {:.2})",
                best_title, tmdb_t, best_similarity
            ));
        } else if best_similarity < 0.65 {
            confidence -= 0.3;
            reasons.push(format!(
                "Weak title match: '{}' vs '{}' (similarity: {:.2})",
                best_title, tmdb_t, best_similarity
            ));
        }

        let franchise_overlap = shared_significant_token_count(best_title, tmdb_t);
        if franchise_overlap == 0 && best_similarity < 0.8 {
            confidence -= 0.25;
            reasons.push(format!(
                "Franchise mismatch: '{}' shares no significant title tokens with '{}'",
                best_title, tmdb_t
            ));
        }
    }

    // ── Year validation ─────────────────────────────────────────────────────
    if let (Some(al_year), Some(tm_year)) = (anilist_year, tmdb_year) {
        let diff = (al_year - tm_year).unsigned_abs();
        if diff > 1 {
            confidence -= 0.45;
            reasons.push(format!(
                "Year mismatch: AniList {} vs TMDB {} (diff: {})",
                al_year, tm_year, diff
            ));
        }
    }

    // ── Format validation ───────────────────────────────────────────────────
    let anilist_is_movie = matches!(anilist_format.to_ascii_uppercase().as_str(), "MOVIE");

    if anilist_is_movie != tmdb_is_movie {
        confidence -= 0.35;
        reasons.push(format!(
            "Format mismatch: AniList '{}' vs TMDB '{}'",
            anilist_format,
            if tmdb_is_movie { "movie" } else { "tv" }
        ));
    }

    let safe = confidence >= CONFIDENCE_THRESHOLD;

    if !safe {
        warn!(
            "🚫 TMDB enrichment REJECTED for '{}' (confidence: {:.2}): {:?}",
            report_title, confidence, reasons
        );
    }

    ValidationResult {
        confidence,
        safe_to_apply: safe,
        reasons,
    }
}

// ─── Jaro-Winkler similarity ────────────────────────────────────────────────────

fn jaro_winkler(s1: &str, s2: &str) -> f64 {
    let jaro = jaro_similarity(s1, s2);
    let prefix_len = s1
        .chars()
        .zip(s2.chars())
        .take(4)
        .take_while(|(a, b)| a == b)
        .count() as f64;
    jaro + prefix_len * 0.1 * (1.0 - jaro)
}

fn jaro_similarity(s1: &str, s2: &str) -> f64 {
    if s1.is_empty() && s2.is_empty() {
        return 1.0;
    }
    if s1.is_empty() || s2.is_empty() {
        return 0.0;
    }

    let s1_chars: Vec<char> = s1.chars().collect();
    let s2_chars: Vec<char> = s2.chars().collect();
    let len1 = s1_chars.len();
    let len2 = s2_chars.len();

    let match_distance = (len1.max(len2) / 2).saturating_sub(1);

    let mut s1_matches = vec![false; len1];
    let mut s2_matches = vec![false; len2];
    let mut matches = 0usize;
    let mut transpositions = 0usize;

    for i in 0..len1 {
        let start = i.saturating_sub(match_distance);
        let end = (i + match_distance + 1).min(len2);

        for j in start..end {
            if s2_matches[j] || s1_chars[i] != s2_chars[j] {
                continue;
            }
            s1_matches[i] = true;
            s2_matches[j] = true;
            matches += 1;
            break;
        }
    }

    if matches == 0 {
        return 0.0;
    }

    let mut k = 0usize;
    for i in 0..len1 {
        if !s1_matches[i] {
            continue;
        }
        while !s2_matches[k] {
            k += 1;
        }
        if s1_chars[i] != s2_chars[k] {
            transpositions += 1;
        }
        k += 1;
    }

    let m = matches as f64;
    (m / len1 as f64 + m / len2 as f64 + (m - transpositions as f64 / 2.0) / m) / 3.0
}

fn normalize_for_similarity(input: &str) -> String {
    input
        .nfd()
        .filter(|ch| !is_combining_mark(*ch))
        .map(|ch| {
            if ch.is_alphanumeric() {
                ch.to_ascii_lowercase()
            } else {
                ' '
            }
        })
        .collect::<String>()
}

fn shared_significant_token_count(left: &str, right: &str) -> usize {
    let left_tokens = significant_tokens(left);
    let right_tokens = significant_tokens(right);
    left_tokens.intersection(&right_tokens).count()
}

fn significant_tokens(input: &str) -> HashSet<String> {
    normalize_for_similarity(input)
        .split_whitespace()
        .filter(|token| is_significant_token(token))
        .map(|token| token.to_string())
        .collect()
}

fn is_significant_token(token: &str) -> bool {
    let token = token.trim().to_ascii_lowercase();

    if token.len() < 3 {
        return false;
    }

    !matches!(
        token.as_str(),
        "a" | "an"
            | "and"
            | "da"
            | "de"
            | "do"
            | "e"
            | "movie"
            | "ova"
            | "ona"
            | "part"
            | "season"
            | "special"
            | "the"
            | "tv"
    )
}
