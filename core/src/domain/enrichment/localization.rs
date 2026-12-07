use crate::domain::models::{AnimeFormat, AnimeSeason, AnimeStatus};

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
