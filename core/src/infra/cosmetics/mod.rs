pub mod manager;
pub mod media;

pub use manager::{
    CosmeticPackItem, CosmeticPackManifest, CosmeticPackSummary, CosmeticsManager,
    CosmeticsPacksPayload, NameStyleConfig, ResolvedAvatarDecoration, ResolvedCosmeticItem,
    ResolvedNameplate, ResolvedProfileCosmeticsState,
};
pub use media::{
    inspect_cosmetic_media, inspect_nameplate_media, is_animated_media_bytes,
    InspectedCosmeticMedia, MAX_CUSTOM_COSMETIC_BYTES,
};
