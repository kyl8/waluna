use crate::domain::models::{AnimeDetail, AnimeSummary, Artwork};
use crate::infra::external::fanarttv::FanartTvArtwork;

pub fn apply_to_summary(summary: &mut AnimeSummary, artwork: &FanartTvArtwork) -> bool {
    apply_to_artwork(&mut summary.artwork, artwork)
}

pub fn apply_to_detail(detail: &mut AnimeDetail, artwork: &FanartTvArtwork) -> bool {
    apply_to_artwork(&mut detail.artwork, artwork)
}

fn apply_to_artwork(target: &mut Artwork, source: &FanartTvArtwork) -> bool {
    let mut changed = false;

    if target.logo.is_none() {
        if let Some(logo) = non_empty(source.logo.as_deref()) {
            target.logo = Some(logo.to_string());
            changed = true;
        }
    }

    if target.fanart_no_logo.is_none() {
        if let Some(background) = source
            .backgrounds
            .first()
            .and_then(|url| non_empty(Some(url)))
        {
            target.fanart_no_logo = Some(background.to_string());
            changed = true;
        }
    }

    if target.fanart_no_logo_2.is_none() {
        if let Some(background) = source
            .backgrounds
            .get(1)
            .and_then(|url| non_empty(Some(url)))
        {
            target.fanart_no_logo_2 = Some(background.to_string());
            changed = true;
        }
    }

    if target.poster.is_none() {
        if let Some(poster) = non_empty(source.poster.as_deref()) {
            target.poster = Some(poster.to_string());
            changed = true;
        }
    }

    if target.poster_no_logo.is_none() {
        if let Some(poster) = non_empty(source.poster_no_logo.as_deref()) {
            target.poster_no_logo = Some(poster.to_string());
            changed = true;
        }
    }

    changed
}

fn non_empty(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|value| !value.is_empty())
}
