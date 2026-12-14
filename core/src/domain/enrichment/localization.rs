use crate::domain::models::{AnimeFormat, AnimeSeason, AnimeStatus};

/// Return true when a normalized or raw locale targets Portuguese (`pt`, `pt-BR`, `pt-PT`).
pub fn is_portuguese_locale(locale: &str) -> bool {
    let trimmed = locale.trim().to_ascii_lowercase();
    trimmed == "pt" || trimmed.starts_with("pt-") || trimmed.starts_with("pt_")
}

/// Localize an AniList / TMDB genre label into Portuguese when possible.
pub fn localize_genre(genre: &str) -> String {
    let trimmed = genre.trim();
    match trimmed.to_ascii_lowercase().as_str() {
        "action" => "Ação".to_string(),
        "adventure" => "Aventura".to_string(),
        "comedy" => "Comédia".to_string(),
        "drama" => "Drama".to_string(),
        "ecchi" => "Ecchi".to_string(),
        "fantasy" => "Fantasia".to_string(),
        "horror" => "Terror".to_string(),
        "mahou shoujo" => "Mahou Shoujo".to_string(),
        "mecha" => "Mecha".to_string(),
        "music" => "Música".to_string(),
        "mystery" => "Mistério".to_string(),
        "psychological" => "Psicológico".to_string(),
        "romance" => "Romance".to_string(),
        "sci-fi" | "science fiction" => "Ficção Científica".to_string(),
        "slice of life" => "Cotidiano".to_string(),
        "sports" => "Esportes".to_string(),
        "supernatural" => "Sobrenatural".to_string(),
        "thriller" => "Suspense".to_string(),
        "kids" => "Infantil".to_string(),
        _ => trimmed.to_string(),
    }
}

/// Localize an AnimeFormat enum to a Portuguese display label.
pub fn localize_format(format: AnimeFormat) -> String {
    match format {
        AnimeFormat::Tv => "Série".to_string(),
        AnimeFormat::Movie => "Filme".to_string(),
        AnimeFormat::Ova => "OVA".to_string(),
        AnimeFormat::Ona => "ONA".to_string(),
        AnimeFormat::Special => "Especial".to_string(),
        AnimeFormat::Unknown => "Desconhecido".to_string(),
    }
}

/// Localize an AnimeStatus enum to a Portuguese display label.
pub fn localize_status(status: AnimeStatus) -> String {
    match status {
        AnimeStatus::Finished => "Completo".to_string(),
        AnimeStatus::Releasing => "Em lançamento".to_string(),
        AnimeStatus::NotYetReleased => "Em breve".to_string(),
        AnimeStatus::Cancelled => "Cancelado".to_string(),
        AnimeStatus::Unknown => "Desconhecido".to_string(),
    }
}

/// Localize an AnimeSeason enum to a Portuguese display label.
pub fn localize_season(season: AnimeSeason) -> String {
    match season {
        AnimeSeason::Winter => "Inverno".to_string(),
        AnimeSeason::Spring => "Primavera".to_string(),
        AnimeSeason::Summer => "Verão".to_string(),
        AnimeSeason::Fall => "Outono".to_string(),
    }
}
