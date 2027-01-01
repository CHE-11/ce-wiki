use base64::Engine;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
const MAX_PASTED_BYTES: usize = 32 * 1024 * 1024;
static MEDIA_SEQ: AtomicU64 = AtomicU64::new(1);
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentAttachment {
    pub name: String,
    pub mime: String,
    pub kind: String,
    pub path: String,
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum MediaKind {
    Image,
    Video,
}

/// Writes pasted image or video bytes to a temp file the prompt can attach.
pub fn save_media(name: &str, mime: &str, data_base64: &str) -> Result<AgentAttachment, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64)
        .map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Err("That file is empty.".into());
    }
    if bytes.len() > MAX_PASTED_BYTES {
        return Err("Pasted media must be 32 MB or smaller. Choose the file instead.".into());
    }
    let file_name = safe_media_name(name, mime);
    let path = std::env::temp_dir().join("ce-wiki-media").join(&file_name);
    let parent = path
        .parent()
        .ok_or_else(|| "Could not choose a folder for the attachment.".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Could not save the attachment: {error}"))?;
    fs::write(&path, &bytes).map_err(|error| format!("Could not save the attachment: {error}"))?;
    let kind = media_kind(&path).ok_or_else(|| format!("{file_name} is not an image or video."))?;
    Ok(AgentAttachment {
        name: file_name,
        mime: mime_for(&path, mime, kind),
        kind: kind_name(kind).into(),
        path: path.display().to_string(),
    })
}
fn kind_name(kind: MediaKind) -> &'static str {
    match kind {
        MediaKind::Image => "image",
        MediaKind::Video => "video",
    }
}

fn media_kind(path: &Path) -> Option<MediaKind> {
    match extension_of(path).as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "avif" | "ico" | "svg" | "heic"
        | "heif" => Some(MediaKind::Image),
        "mp4" | "m4v" | "webm" | "mov" | "mkv" | "avi" | "mpeg" | "mpg" | "ogv" | "wmv" => {
            Some(MediaKind::Video)
        }
        _ => None,
    }
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .map(|value| value.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

fn mime_for(path: &Path, declared: &str, kind: MediaKind) -> String {
    let declared = declared.trim();
    let matches = match kind {
        MediaKind::Image => declared.to_ascii_lowercase().starts_with("image/"),
        MediaKind::Video => declared.to_ascii_lowercase().starts_with("video/"),
    };
    if matches {
        return declared.to_string();
    }
    match extension_of(path).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mpeg" | "mpg" => "video/mpeg",
        "ogv" => "video/ogg",
        "wmv" => "video/x-ms-wmv",
        _ => match kind {
            MediaKind::Image => "image/png",
            MediaKind::Video => "video/mp4",
        },
    }
    .to_string()
}

fn safe_media_name(name: &str, mime: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("media");
    let mut cleaned = String::new();
    for ch in base.chars() {
        if ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' || ch == '_' {
            cleaned.push(ch);
        } else {
            cleaned.push('_');
        }
    }
    let cleaned = cleaned.trim_matches('.').trim();
    let cleaned = if cleaned.is_empty() { "media" } else { cleaned };
    let named = if media_kind(Path::new(cleaned)).is_some() {
        cleaned.to_string()
    } else if let Some(ext) = extension_for_mime(mime) {
        format!("{cleaned}.{ext}")
    } else {
        cleaned.to_string()
    };
    let seq = MEDIA_SEQ.fetch_add(1, Ordering::Relaxed);
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    format!("{stamp}-{seq}-{named}")
}

fn extension_for_mime(mime: &str) -> Option<&'static str> {
    match mime.trim().to_ascii_lowercase().as_str() {
        "image/png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/bmp" => Some("bmp"),
        "image/avif" => Some("avif"),
        "image/x-icon" => Some("ico"),
        "image/svg+xml" => Some("svg"),
        "image/heic" => Some("heic"),
        "image/heif" => Some("heif"),
        "video/mp4" => Some("mp4"),
        "video/webm" => Some("webm"),
        "video/quicktime" => Some("mov"),
        "video/x-matroska" => Some("mkv"),
        "video/x-msvideo" => Some("avi"),
        "video/mpeg" => Some("mpeg"),
        "video/ogg" => Some("ogv"),
        "video/x-ms-wmv" => Some("wmv"),
        _ => None,
    }
}
