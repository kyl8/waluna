use anyhow::{anyhow, Result};
use sha2::{Digest, Sha256};

/// Hard cap for custom uploaded decorations and cached cosmetic assets (8 MB).
pub const MAX_CUSTOM_COSMETIC_BYTES: usize = 8 * 1024 * 1024;
/// Hard cap for custom uploaded single-layer Profile Effect overlays and cached effect layers (12 MB).
pub const MAX_CUSTOM_PROFILE_EFFECT_BYTES: usize = 12 * 1024 * 1024;

const PNG_SIGNATURE: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
const WEBM_EBML_SIGNATURE: &[u8; 4] = &[0x1A, 0x45, 0xDF, 0xA3];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InspectedCosmeticMedia {
    pub mime_type: &'static str,
    pub ext: &'static str,
    pub animated: bool,
    pub sha256: String,
}

/// Validates avatar decoration media strictly by magic bytes (never trusts file extensions or Content-Type).
/// Supports PNG/APNG (`acTL` chunk detection), WebP (`ANIM` chunk detection), and GIF (multi-frame detection).
/// Rejects SVG, HTML, JPEG (no alpha), or any non-raster payload and enforces the 8 MB size cap.
pub fn inspect_cosmetic_media(bytes: &[u8]) -> Result<InspectedCosmeticMedia> {
    inspect_media_internal(bytes, false, MAX_CUSTOM_COSMETIC_BYTES)
}

/// Validates nameplate or general cosmetic media strictly by magic bytes.
/// Supports PNG/APNG, WebP, GIF, and WebM (EBML header `0x1A 0x45 0xDF 0xA3` with WebM/Matroska doctype).
pub fn inspect_nameplate_media(bytes: &[u8]) -> Result<InspectedCosmeticMedia> {
    inspect_media_internal(bytes, true, MAX_CUSTOM_COSMETIC_BYTES)
}

/// Validates single-layer custom Profile Effect overlays (animated WebP, APNG, or GIF, up to 12 MB).
pub fn inspect_profile_effect_media(bytes: &[u8]) -> Result<InspectedCosmeticMedia> {
    inspect_media_internal(bytes, false, MAX_CUSTOM_PROFILE_EFFECT_BYTES)
}

/// Validates cached pack assets (decorations, nameplates, and profile effect layers up to 12 MB).
pub fn inspect_cached_cosmetic_asset(bytes: &[u8]) -> Result<InspectedCosmeticMedia> {
    inspect_media_internal(bytes, true, MAX_CUSTOM_PROFILE_EFFECT_BYTES)
}

fn inspect_media_internal(
    bytes: &[u8],
    allow_webm: bool,
    max_bytes: usize,
) -> Result<InspectedCosmeticMedia> {
    if bytes.is_empty() {
        return Err(anyhow!("Arquivo de cosmético vazio"));
    }
    if bytes.len() > max_bytes {
        return Err(anyhow!(
            "Arquivo excede o limite máximo de {} MB ({:.2} MB)",
            max_bytes / (1024 * 1024),
            bytes.len() as f64 / (1024.0 * 1024.0)
        ));
    }

    let (mime_type, ext, animated) = if bytes.len() >= 8 && &bytes[..8] == PNG_SIGNATURE {
        ("image/png", "png", detect_apng(bytes)?)
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        ("image/webp", "webp", detect_animated_webp(bytes)?)
    } else if bytes.len() >= 6 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        ("image/gif", "gif", detect_animated_gif(bytes)?)
    } else if allow_webm && is_valid_webm_header(bytes) {
        ("video/webm", "webm", true)
    } else {
        return Err(anyhow!(if allow_webm {
            "Formato não suportado: envie apenas PNG/APNG, WebP, GIF ou WebM válidos"
        } else {
            "Formato não suportado: envie apenas PNG/APNG, WebP ou GIF válidos"
        }));
    };

    let sha256 = sha256_hex(bytes);
    Ok(InspectedCosmeticMedia {
        mime_type,
        ext,
        animated,
        sha256,
    })
}

fn is_valid_webm_header(bytes: &[u8]) -> bool {
    if bytes.len() < 16 || &bytes[..4] != WEBM_EBML_SIGNATURE {
        return false;
    }
    // Check EBML header region for "webm" (or Matroska) DocType signature to reject random binary blobs.
    let head = &bytes[..bytes.len().min(64)];
    head.windows(4).any(|w| w == b"webm") || head.windows(8).any(|w| w == b"matroska")
}

/// Best-effort animation check for any uploaded profile media (avatar/banner/decoration).
pub fn is_animated_media_bytes(bytes: &[u8]) -> bool {
    if bytes.len() >= 8 && &bytes[..8] == PNG_SIGNATURE {
        detect_apng(bytes).unwrap_or(false)
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        detect_animated_webp(bytes).unwrap_or(false)
    } else if bytes.len() >= 6 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        detect_animated_gif(bytes).unwrap_or(false)
    } else {
        false
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

/// Walks PNG chunks and checks for `acTL` (APNG animation control chunk) and a valid `IHDR`.
fn detect_apng(bytes: &[u8]) -> Result<bool> {
    if bytes.len() < 33 {
        return Err(anyhow!("Arquivo PNG corrompido ou truncado"));
    }
    let mut offset = 8usize;
    let mut saw_ihdr = false;
    let mut has_actl = false;

    while offset + 12 <= bytes.len() {
        let chunk_len = u32::from_be_bytes([
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        ]) as usize;
        let chunk_type = &bytes[offset + 4..offset + 8];
        let next_offset = offset
            .checked_add(12)
            .and_then(|v| v.checked_add(chunk_len))
            .ok_or_else(|| anyhow!("Chunk PNG inválido"))?;
        if next_offset > bytes.len() {
            return Err(anyhow!("Arquivo PNG truncado"));
        }

        if chunk_type == b"IHDR" {
            saw_ihdr = true;
        } else if chunk_type == b"acTL" && chunk_len >= 8 {
            let num_frames = u32::from_be_bytes([
                bytes[offset + 8],
                bytes[offset + 9],
                bytes[offset + 10],
                bytes[offset + 11],
            ]);
            if num_frames > 1 {
                has_actl = true;
            }
        } else if chunk_type == b"IEND" {
            break;
        }

        offset = next_offset;
    }

    if !saw_ihdr {
        return Err(anyhow!("Arquivo PNG sem cabeçalho IHDR"));
    }
    Ok(has_actl)
}

/// Walks RIFF/WEBP subchunks and checks for an `ANIM` chunk or VP8X animation flag + `ANMF`.
fn detect_animated_webp(bytes: &[u8]) -> Result<bool> {
    if bytes.len() < 20 {
        return Err(anyhow!("Arquivo WebP corrompido ou truncado"));
    }
    let mut offset = 12usize;
    let mut saw_vp8 = false;
    let mut has_anim_chunk = false;
    let mut anmf_count = 0usize;

    while offset + 8 <= bytes.len() {
        let fourcc = &bytes[offset..offset + 4];
        let chunk_size = u32::from_le_bytes([
            bytes[offset + 4],
            bytes[offset + 5],
            bytes[offset + 6],
            bytes[offset + 7],
        ]) as usize;
        let padded = chunk_size.saturating_add(chunk_size & 1);
        let next_offset = offset
            .checked_add(8)
            .and_then(|v| v.checked_add(padded))
            .ok_or_else(|| anyhow!("Chunk WebP inválido"))?;

        match fourcc {
            b"VP8 " | b"VP8L" | b"VP8X" => saw_vp8 = true,
            b"ANIM" => has_anim_chunk = true,
            b"ANMF" => anmf_count += 1,
            _ => {}
        }

        if next_offset > bytes.len() {
            // Allow last chunk without trailing pad byte when file ends cleanly at chunk_size.
            if offset + 8 + chunk_size == bytes.len() {
                break;
            }
            return Err(anyhow!("Arquivo WebP truncado"));
        }
        offset = next_offset;
    }

    if !saw_vp8 {
        return Err(anyhow!("Arquivo WebP inválido"));
    }
    Ok(has_anim_chunk || anmf_count > 1)
}

/// Walks GIF blocks to count image descriptors (`0x2C`). Returns true if frame count > 1.
fn detect_animated_gif(bytes: &[u8]) -> Result<bool> {
    if bytes.len() < 14 {
        return Err(anyhow!("Arquivo GIF corrompido ou truncado"));
    }
    let packed = bytes[10];
    let mut pos = 13usize;

    // Skip Global Color Table if present
    if (packed & 0x80) != 0 {
        let gct_size = 3usize * (1usize << ((packed & 0x07) + 1));
        pos = pos.saturating_add(gct_size);
        if pos > bytes.len() {
            return Err(anyhow!("Tabela de cores GIF truncada"));
        }
    }

    let mut frames = 0usize;
    while pos < bytes.len() {
        match bytes[pos] {
            0x3B => break, // GIF Trailer
            0x21 => {
                // Extension block: 0x21, label, sub-blocks
                if pos + 2 > bytes.len() {
                    break;
                }
                pos += 2;
                pos = skip_gif_subblocks(bytes, pos)?;
            }
            0x2C => {
                // Image Descriptor: 10 bytes header
                if pos + 10 > bytes.len() {
                    return Err(anyhow!("Frame GIF truncado"));
                }
                frames += 1;
                if frames > 1 {
                    return Ok(true);
                }
                let img_packed = bytes[pos + 9];
                pos += 10;
                if (img_packed & 0x80) != 0 {
                    let lct_size = 3usize * (1usize << ((img_packed & 0x07) + 1));
                    pos = pos.saturating_add(lct_size);
                    if pos > bytes.len() {
                        return Err(anyhow!("Tabela local GIF truncada"));
                    }
                }
                // Skip LZW minimum code size byte
                if pos >= bytes.len() {
                    return Err(anyhow!("Dados LZW GIF truncados"));
                }
                pos += 1;
                pos = skip_gif_subblocks(bytes, pos)?;
            }
            0x00 => {
                pos += 1;
            }
            _ => {
                break;
            }
        }
    }

    if frames == 0 {
        return Err(anyhow!("Arquivo GIF sem frames válidos"));
    }
    Ok(frames > 1)
}

fn skip_gif_subblocks(bytes: &[u8], mut pos: usize) -> Result<usize> {
    while pos < bytes.len() {
        let len = bytes[pos] as usize;
        pos += 1;
        if len == 0 {
            return Ok(pos);
        }
        pos = pos.saturating_add(len);
        if pos > bytes.len() {
            return Err(anyhow!("Sub-bloco GIF truncado"));
        }
    }
    Ok(pos)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_png_chunk(chunk_type: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(12 + data.len());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(chunk_type);
        out.extend_from_slice(data);
        out.extend_from_slice(&0u32.to_be_bytes()); // dummy CRC for structure check
        out
    }

    fn build_minimal_png(with_actl: bool) -> Vec<u8> {
        let mut buf = PNG_SIGNATURE.to_vec();
        buf.extend(make_png_chunk(b"IHDR", &[0u8; 13]));
        if with_actl {
            let mut actl = Vec::new();
            actl.extend_from_slice(&4u32.to_be_bytes()); // 4 frames
            actl.extend_from_slice(&0u32.to_be_bytes()); // infinite loop
            buf.extend(make_png_chunk(b"acTL", &actl));
        }
        buf.extend(make_png_chunk(b"IDAT", &[1, 2, 3]));
        buf.extend(make_png_chunk(b"IEND", &[]));
        buf
    }

    fn build_minimal_webp(animated: bool) -> Vec<u8> {
        let mut body = Vec::new();
        body.extend_from_slice(b"WEBP");
        body.extend_from_slice(b"VP8X");
        body.extend_from_slice(&10u32.to_le_bytes());
        body.extend_from_slice(&[if animated { 0x02 } else { 0x00 }; 10]);
        if animated {
            body.extend_from_slice(b"ANIM");
            body.extend_from_slice(&6u32.to_le_bytes());
            body.extend_from_slice(&[0u8; 6]);
        }
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(body.len() as u32).to_le_bytes());
        out.extend_from_slice(&body);
        out
    }

    fn build_minimal_gif(frames: usize) -> Vec<u8> {
        let mut out = b"GIF89a".to_vec();
        // Logical screen descriptor: 1x1, no GCT
        out.extend_from_slice(&[1, 0, 1, 0, 0x00, 0, 0]);
        for _ in 0..frames {
            out.push(0x2C);
            out.extend_from_slice(&[0, 0, 0, 0, 1, 0, 1, 0, 0x00]); // image descriptor
            out.push(2); // LZW min code size
            out.push(2); // subblock len
            out.extend_from_slice(&[0x4C, 0x01]);
            out.push(0); // block terminator
        }
        out.push(0x3B); // trailer
        out
    }

    #[test]
    fn detects_static_png_vs_apng() {
        let static_png = build_minimal_png(false);
        let res = inspect_cosmetic_media(&static_png).expect("valid static png");
        assert_eq!(res.mime_type, "image/png");
        assert_eq!(res.ext, "png");
        assert!(!res.animated);

        let apng = build_minimal_png(true);
        let res_anim = inspect_cosmetic_media(&apng).expect("valid apng");
        assert_eq!(res_anim.mime_type, "image/png");
        assert!(res_anim.animated);
    }

    #[test]
    fn detects_static_vs_animated_webp() {
        let static_webp = build_minimal_webp(false);
        let res = inspect_cosmetic_media(&static_webp).expect("valid static webp");
        assert_eq!(res.mime_type, "image/webp");
        assert!(!res.animated);

        let anim_webp = build_minimal_webp(true);
        let res_anim = inspect_cosmetic_media(&anim_webp).expect("valid animated webp");
        assert_eq!(res_anim.mime_type, "image/webp");
        assert!(res_anim.animated);
    }

    #[test]
    fn detects_static_vs_animated_gif() {
        let one_frame = build_minimal_gif(1);
        let res = inspect_cosmetic_media(&one_frame).expect("valid 1-frame gif");
        assert_eq!(res.mime_type, "image/gif");
        assert!(!res.animated);

        let two_frames = build_minimal_gif(2);
        let res_anim = inspect_cosmetic_media(&two_frames).expect("valid 2-frame gif");
        assert_eq!(res_anim.mime_type, "image/gif");
        assert!(res_anim.animated);
    }

    #[test]
    fn rejects_svg_and_oversized_payloads() {
        assert!(inspect_cosmetic_media(b"<svg><script>alert(1)</script></svg>").is_err());
        let too_big = vec![0u8; MAX_CUSTOM_COSMETIC_BYTES + 1];
        assert!(inspect_cosmetic_media(&too_big).is_err());
    }

    #[test]
    fn accepts_webm_for_nameplates_only() {
        let mut webm = vec![0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84];
        webm.extend_from_slice(b"webm");
        webm.extend_from_slice(&[0x42, 0x87, 0x81, 0x04]);

        // Rejected for avatar decorations
        assert!(inspect_cosmetic_media(&webm).is_err());
        // Accepted as animated video/webm for nameplates
        let res = inspect_nameplate_media(&webm).expect("valid webm nameplate");
        assert_eq!(res.mime_type, "video/webm");
        assert_eq!(res.ext, "webm");
        assert!(res.animated);
    }
}
