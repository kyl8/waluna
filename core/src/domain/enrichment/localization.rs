use crate::domain::models::{AnimeFormat, AnimeSeason, AnimeStatus};

/// Return true when a normalized or raw locale targets Portuguese (`pt`, `pt-BR`, `pt-PT`).
pub fn is_portuguese_locale(locale: &str) -> bool {
    let trimmed = locale.trim().to_ascii_lowercase();
    trimmed == "pt" || trimmed.starts_with("pt-") || trimmed.starts_with("pt_")
}

/// Localize an AniList / TMDB / Jikan genre label into Portuguese when possible.
pub fn localize_genre(genre: &str) -> String {
    let trimmed = genre.trim();
    match trimmed.to_ascii_lowercase().as_str() {
        "action" => "Ação".to_string(),
        "action & adventure" | "action and adventure" => "Ação e Aventura".to_string(),
        "adventure" => "Aventura".to_string(),
        "animation" => "Animação".to_string(),
        "comedy" => "Comédia".to_string(),
        "crime" => "Crime".to_string(),
        "documentary" => "Documentário".to_string(),
        "drama" => "Drama".to_string(),
        "ecchi" => "Ecchi".to_string(),
        "family" => "Família".to_string(),
        "fantasy" => "Fantasia".to_string(),
        "history" | "historical" => "História".to_string(),
        "horror" => "Terror".to_string(),
        "kids" => "Infantil".to_string(),
        "mahou shoujo" => "Mahou Shoujo".to_string(),
        "martial arts" => "Artes Marciais".to_string(),
        "mecha" => "Mecha".to_string(),
        "military" => "Militar".to_string(),
        "music" => "Música".to_string(),
        "mystery" => "Mistério".to_string(),
        "psychological" => "Psicológico".to_string(),
        "romance" => "Romance".to_string(),
        "school" => "Escolar".to_string(),
        "sci-fi" | "science fiction" => "Ficção Científica".to_string(),
        "sci-fi & fantasy" | "science fiction & fantasy" => {
            "Ficção Científica e Fantasia".to_string()
        }
        "slice of life" => "Cotidiano".to_string(),
        "soap" => "Novela".to_string(),
        "space" => "Espaço".to_string(),
        "sports" => "Esportes".to_string(),
        "super power" | "superpower" => "Superpoderes".to_string(),
        "supernatural" => "Sobrenatural".to_string(),
        "suspense" | "thriller" => "Suspense".to_string(),
        "vampire" => "Vampiros".to_string(),
        "war" => "Guerra".to_string(),
        "war & politics" => "Guerra e Política".to_string(),
        "western" => "Faroeste".to_string(),
        _ => trimmed.to_string(),
    }
}

/// Localize an AnimeFormat enum to a Portuguese display label.
pub fn localize_format(format: AnimeFormat) -> String {
    localize_format_for_locale(format, "pt-BR")
}

pub fn localize_format_for_locale(format: AnimeFormat, locale: &str) -> String {
    if is_portuguese_locale(locale) {
        match format {
            AnimeFormat::Tv => "Série".to_string(),
            AnimeFormat::Movie => "Filme".to_string(),
            AnimeFormat::Ova => "OVA".to_string(),
            AnimeFormat::Ona => "ONA".to_string(),
            AnimeFormat::Special => "Especial".to_string(),
            AnimeFormat::Unknown => "Desconhecido".to_string(),
        }
    } else {
        match format {
            AnimeFormat::Tv => "TV".to_string(),
            AnimeFormat::Movie => "Movie".to_string(),
            AnimeFormat::Ova => "OVA".to_string(),
            AnimeFormat::Ona => "ONA".to_string(),
            AnimeFormat::Special => "Special".to_string(),
            AnimeFormat::Unknown => "Unknown".to_string(),
        }
    }
}

/// Localize an AnimeStatus enum to a Portuguese display label.
pub fn localize_status(status: AnimeStatus) -> String {
    localize_status_for_locale(status, "pt-BR")
}

pub fn localize_status_for_locale(status: AnimeStatus, locale: &str) -> String {
    if is_portuguese_locale(locale) {
        match status {
            AnimeStatus::Finished => "Completo".to_string(),
            AnimeStatus::Releasing => "Em lançamento".to_string(),
            AnimeStatus::NotYetReleased => "Em breve".to_string(),
            AnimeStatus::Cancelled => "Cancelado".to_string(),
            AnimeStatus::Unknown => "Desconhecido".to_string(),
        }
    } else {
        match status {
            AnimeStatus::Finished => "Finished".to_string(),
            AnimeStatus::Releasing => "Releasing".to_string(),
            AnimeStatus::NotYetReleased => "Upcoming".to_string(),
            AnimeStatus::Cancelled => "Cancelled".to_string(),
            AnimeStatus::Unknown => "Unknown".to_string(),
        }
    }
}

/// Localize an AnimeSeason enum to a Portuguese display label.
pub fn localize_season(season: AnimeSeason) -> String {
    localize_season_for_locale(season, "pt-BR")
}

pub fn localize_season_for_locale(season: AnimeSeason, locale: &str) -> String {
    if is_portuguese_locale(locale) {
        match season {
            AnimeSeason::Winter => "Inverno".to_string(),
            AnimeSeason::Spring => "Primavera".to_string(),
            AnimeSeason::Summer => "Verão".to_string(),
            AnimeSeason::Fall => "Outono".to_string(),
        }
    } else {
        match season {
            AnimeSeason::Winter => "Winter".to_string(),
            AnimeSeason::Spring => "Spring".to_string(),
            AnimeSeason::Summer => "Summer".to_string(),
            AnimeSeason::Fall => "Fall".to_string(),
        }
    }
}
