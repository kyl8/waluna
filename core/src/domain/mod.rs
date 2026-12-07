pub mod adapters;
pub mod anime;
pub mod enrichment;
pub mod episode;
pub mod models;

pub use episode::{EpisodeList, EpisodeSearchResult};

pub use models::{
    AnimeDetail, AnimeDetailResponse, AnimeFormat, AnimeIds, AnimeMeta, AnimeSeason, AnimeStatus,
    AnimeSummary, Artwork, CharacterEdge, CharacterNode, DateParts, EpisodeAnimeId, EpisodeArtwork,
    EpisodeSource, EpisodeTitles, EpisodesResponse, NextAiringEpisode, PaginatedAnimeResponse,
    PersonName, RelationEdge, ResponseSource, StaffEdge, StaffNode, Studio, Titles, Trailer,
};
