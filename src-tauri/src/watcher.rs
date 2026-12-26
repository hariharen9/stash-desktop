use crate::db::{self, NewClip};
use crate::metadata;
use crate::ocr;
use crate::platform;
use crate::state::AppState;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use clipboard_rs::common::RustImage;
use clipboard_rs::{Clipboard, ClipboardContext, ContentFormat};
use image::imageops::FilterType;
use image::{ImageEncoder, RgbaImage};
use regex::Regex;
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

static TICK: AtomicU64 = AtomicU64::new(0);

/// Maximum text clip size we will store (2 MB). Larger copies are skipped.
pub const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024;
/// Maximum image pixel count we will store (~40 MP; 4K is ~8 MP, 8K is ~33 MP).
const MAX_IMAGE_PIXELS: u64 = 40_000_000;
/// Unsaved sensitive clips expire after 60 seconds when auto-clear is enabled.
pub const SENSITIVE_TTL_MS: i64 = 60_000;
/// Sensitive clipboard content default clear delay (fallback).
#[allow(dead_code)]
const SENSITIVE_CLEAR_DELAY: Duration = Duration::from_secs(30);
/// How long our own clipboard write suppression remains valid.
const SUPPRESS_TTL: Duration = Duration::from_secs(3);

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn encode_png(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new_with_quality(
        &mut buf,
        image::codecs::png::CompressionType::Fast,
        image::codecs::png::FilterType::Sub,
    );
    encoder
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgba8,
        )
        .map_err(|e| e.to_string())?;
    Ok(buf)
}

pub fn thumbnail_data_url(img: &RgbaImage) -> Option<String> {
    let max_dim = 320u32;
    let (w, h) = (img.width(), img.height());
    if w == 0 || h == 0 {
        return None;
    }
    let scale = (max_dim as f32 / w.max(h) as f32).min(1.0);
    let tw = ((w as f32 * scale).round() as u32).max(1);
    let th = ((h as f32 * scale).round() as u32).max(1);
    let thumb = if scale < 1.0 {
        image::imageops::resize(img, tw, th, FilterType::Triangle)
    } else {
        img.clone()
    };
    let png = encode_png(&thumb).ok()?;
    Some(format!("data:image/png;base64,{}", STANDARD.encode(png)))
}

fn strip_html(html: &str) -> String {
    static SCRIPT_RE: OnceLock<Regex> = OnceLock::new();
    static STYLE_RE: OnceLock<Regex> = OnceLock::new();
    static TAG_RE: OnceLock<Regex> = OnceLock::new();
    let script = SCRIPT_RE.get_or_init(|| Regex::new(r"(?is)<script[\s\S]*?</script>").unwrap());
    let style = STYLE_RE.get_or_init(|| Regex::new(r"(?is)<style[\s\S]*?</style>").unwrap());
    let tag = TAG_RE.get_or_init(|| Regex::new(r"(?is)<[^>]+>").unwrap());
    let no_script = script.replace_all(html, " ");
    let no_style = style.replace_all(&no_script, " ");
    let text = tag.replace_all(&no_style, " ");
    text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

enum Captured {
    Text {
        text: String,
        html: Option<String>,
        rtf: Option<String>,
    },
    Image {
        width: u32,
        height: u32,
        rgba: Vec<u8>,
    },
    Files(Vec<String>),
}

fn is_ignored(app: &Option<String>, window: &Option<String>, ignore: &[String]) -> bool {
    if let Some(app_name) = app {
        let lower = app_name.trim().to_lowercase();
        if lower == "stash-desktop" || lower == "stash desktop" {
            return true;
        }
    }
    let hay = format!(
        "{} {}",
        app.clone().unwrap_or_default().to_lowercase(),
        window.clone().unwrap_or_default().to_lowercase()
    );
    ignore.iter().any(|rule| {
        let r = rule.trim().to_lowercase();
        !r.is_empty() && hay.contains(&r)
    })
}

/// Returns true if `hash` was written by us (and still within the suppression window).
fn consume_suppress(state: &AppState, hash: &str) -> bool {
    let mut guard = state.suppress_hash.lock().unwrap();
    if let Some((h, at)) = guard.as_ref() {
        if at.elapsed() > SUPPRESS_TTL {
            *guard = None;
            return false;
        }
        if h == hash {
            *guard = None;
            return true;
        }
    }
    false
}

/// Clear the OS clipboard after a delay if it still holds this sensitive text.
pub fn schedule_sensitive_clear(hash: String, delay_secs: i64) {
    let delay = Duration::from_secs(delay_secs.clamp(5, 600) as u64);
    std::thread::spawn(move || {
        std::thread::sleep(delay);
        if let Ok(clipboard) = ClipboardContext::new() {
            if let Ok(current) = clipboard.get_text() {
                let current_hash = format!("txt:{}", sha256_hex(current.as_bytes()));
                if current_hash == hash {
                    let _ = clipboard.set_text(String::new());
                }
            }
        }
    });
}

fn read_clipboard(clipboard: &ClipboardContext) -> Option<Captured> {
    // Files / folders first (Explorer/Finder copies also provide text).
    if clipboard.has(ContentFormat::Files) {
        if let Ok(files) = clipboard.get_files() {
            let files: Vec<String> = files.into_iter().filter(|f| !f.trim().is_empty()).collect();
            if !files.is_empty() {
                return Some(Captured::Files(files));
            }
        }
    }

    // Images / screenshots.
    if let Ok(img) = clipboard.get_image() {
        if let Ok(rgba) = img.to_rgba8() {
            let (w, h) = rgba.dimensions();
            if w > 0 && h > 0 {
                return Some(Captured::Image {
                    width: w,
                    height: h,
                    rgba: rgba.into_raw(),
                });
            }
        }
    }

    // Text + optional rich formats (HTML, RTF).
    let plain = clipboard.get_text().unwrap_or_default();
    let html = if clipboard.has(ContentFormat::Html) {
        clipboard
            .get_html()
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };
    let rtf = if clipboard.has(ContentFormat::Rtf) {
        clipboard
            .get_rich_text()
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };
    if !plain.trim().is_empty() || html.is_some() {
        let text = if !plain.trim().is_empty() {
            plain
        } else {
            html.as_deref().map(strip_html).unwrap_or_default()
        };
        if !text.trim().is_empty() {
            return Some(Captured::Text { text, html, rtf });
        }
    }
    None
}

pub fn spawn_clipboard_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let clipboard = match ClipboardContext::new() {
            Ok(c) => c,
            Err(e) => {
                eprintln!("[stash] clipboard init failed: {e}");
                return;
            }
        };
        let mut last_seq: Option<u32> = None;
        let mut last_polled_hash: Option<String> = None;
        let mut last_prune = Instant::now();

        loop {
            std::thread::sleep(Duration::from_millis(320));

            let state = app.state::<AppState>();
            if last_prune.elapsed() >= Duration::from_secs(10) {
                last_prune = Instant::now();
                crate::prune_state(&state);
            }

            let seq = platform::clipboard_sequence();
            if let Some(s) = seq {
                if last_seq == Some(s) {
                    continue;
                }
            }

            let captured = read_clipboard(&clipboard);
            last_seq = seq;
            let Some(captured) = captured else {
                // Clipboard became empty (or whitespace only): allow the same text
                // to be captured again later on platforms without a sequence number.
                last_polled_hash = None;
                continue;
            };

            let (source_app, source_window) = platform::foreground_info();
            let settings = {
                let guard = state.settings.lock().unwrap();
                guard.clone()
            };
            if is_ignored(&source_app, &source_window, &settings.ignore_apps) {
                continue;
            }

            let tick = TICK.fetch_add(1, Ordering::Relaxed);

            match captured {
                Captured::Text { text, html, rtf } => {
                    let hash_basis = if text.trim().is_empty() {
                        html.as_deref().unwrap_or("")
                    } else {
                        text.as_str()
                    };
                    let hash = format!("txt:{}", sha256_hex(hash_basis.as_bytes()));
                    if seq.is_none() && last_polled_hash.as_deref() == Some(hash.as_str()) {
                        continue;
                    }
                    last_polled_hash = Some(hash.clone());

                    if consume_suppress(&state, &hash) {
                        continue;
                    }

                    let max_bytes = (settings.max_text_kb.clamp(32, 10_240) as usize) * 1024;
                    if text.len() > max_bytes {
                        let _ = app.emit(
                            "clipboard-skipped",
                            format!("Text clip is too large (over {} KB) — not recorded", settings.max_text_kb.clamp(32, 10_240)),
                        );
                        continue;
                    }

                    let (html, rtf) = if settings.capture_rich_formats {
                        (html, rtf)
                    } else {
                        (None, None)
                    };

                    let sensitive = platform::is_sensitive(&text);
                    if sensitive && settings.ignore_sensitive {
                        let _ = app.emit(
                            "clipboard-skipped",
                            "Sensitive text skipped (ignore sensitive is on)",
                        );
                        continue;
                    }
                    let kind = platform::detect_kind(&text);
                    let auto_tags = platform::compute_auto_tags(
                        &kind,
                        &text,
                        &settings.domain_tag_rules,
                        &settings.keyword_tag_rules,
                        settings.auto_tag_enabled,
                    );
                    let is_link = kind == "link";
                    let content_hash = if is_link {
                        format!(
                            "txt:{}",
                            sha256_hex(platform::normalize_url_for_hash(&text).as_bytes())
                        )
                    } else {
                        hash.clone()
                    };
                    let new = NewClip {
                        kind,
                        size_bytes: text.len() as i64,
                        text: text.clone(),
                        title: None,
                        description: None,
                        site_name: None,
                        thumbnail_url: None,
                        favicon_url: None,
                        html,
                        rtf,
                        files: Vec::new(),
                        blob_path: None,
                        thumb_data: None,
                        image_width: None,
                        image_height: None,
                        source_app,
                        source_window,
                        tags: auto_tags,
                        sensitive,
                        loading: is_link,
                        content_hash,
                    };
                    let result = {
                        let conn = state.db.lock().unwrap();
                        db::insert_or_bump_clip(&conn, new)
                    };
                    if let Ok((clip, duplicate)) = result {
                        crate::prune_state(&state);
                        let _ = app.emit("clips-changed", ());
                        if sensitive && settings.auto_clear_sensitive {
                            schedule_sensitive_clear(hash, settings.sensitive_clear_seconds);
                        }
                        if settings.enrich_links
                            && is_link
                            && (clip.title.is_none() || (!duplicate && clip.loading))
                        {
                            metadata::spawn_enrich(app.clone(), clip.id, text);
                        }
                        if tick % 50 == 0 {
                            last_prune = Instant::now();
                        }
                    }
                }
                Captured::Files(files) => {
                    if !settings.capture_files {
                        continue;
                    }
                    let hash = format!("files:{}", sha256_hex(files.join("\n").as_bytes()));
                    if seq.is_none() && last_polled_hash.as_deref() == Some(hash.as_str()) {
                        continue;
                    }
                    last_polled_hash = Some(hash.clone());
                    if consume_suppress(&state, &hash) {
                        continue;
                    }
                    let text = files.join("\n");
                    if text.len() > MAX_TEXT_BYTES {
                        let _ =
                            app.emit("clipboard-skipped", "File list is too large — not recorded");
                        continue;
                    }
                    let auto_tags = platform::compute_auto_tags(
                        "files",
                        &text,
                        &settings.domain_tag_rules,
                        &settings.keyword_tag_rules,
                        settings.auto_tag_enabled,
                    );
                    let size_bytes: i64 = files
                        .iter()
                        .filter_map(|f| std::fs::metadata(f).ok())
                        .map(|m| m.len() as i64)
                        .sum();
                    let title = files
                        .first()
                        .and_then(|f| std::path::Path::new(f).file_name())
                        .map(|n| n.to_string_lossy().to_string());
                    let new = NewClip {
                        kind: "files".into(),
                        text,
                        title,
                        description: None,
                        site_name: None,
                        thumbnail_url: None,
                        favicon_url: None,
                        html: None,
                        rtf: None,
                        files,
                        blob_path: None,
                        thumb_data: None,
                        image_width: None,
                        image_height: None,
                        source_app,
                        source_window,
                        tags: auto_tags,
                        sensitive: false,
                        loading: false,
                        content_hash: hash,
                        size_bytes,
                    };
                    let result = {
                        let conn = state.db.lock().unwrap();
                        db::insert_or_bump_clip(&conn, new)
                    };
                    if result.is_ok() {
                        crate::prune_state(&state);
                        let _ = app.emit("clips-changed", ());
                        if tick % 50 == 0 {
                            last_prune = Instant::now();
                        }
                    }
                }
                Captured::Image {
                    width,
                    height,
                    rgba,
                } => {
                    if !settings.capture_images {
                        continue;
                    }
                    let hash = format!("img:{}", sha256_hex(&rgba));
                    if seq.is_none() && last_polled_hash.as_deref() == Some(hash.as_str()) {
                        continue;
                    }
                    last_polled_hash = Some(hash.clone());

                    if consume_suppress(&state, &hash) {
                        continue;
                    }

                    let pixels = width as u64 * height as u64;
                    if pixels == 0 || pixels > MAX_IMAGE_PIXELS {
                        let _ = app.emit(
                            "clipboard-skipped",
                            "Image is too large to store — not recorded",
                        );
                        continue;
                    }

                    let Some(img) = RgbaImage::from_raw(width, height, rgba) else {
                        continue;
                    };
                    let Ok(png) = encode_png(&img) else { continue };
                    let blob_name = format!("{}.png", sha256_hex(hash.as_bytes()));
                    let blob_path = state.blobs_dir.join(&blob_name);
                    if !blob_path.exists() {
                        let _ = std::fs::write(&blob_path, &png);
                    }
                    let thumb_data = thumbnail_data_url(&img);
                    let blob_path_str = blob_path.to_string_lossy().to_string();
                    let new = NewClip {
                        kind: "image".into(),
                        text: String::new(),
                        title: None,
                        description: None,
                        site_name: None,
                        thumbnail_url: None,
                        favicon_url: None,
                        html: None,
                        rtf: None,
                        files: Vec::new(),
                        blob_path: Some(blob_path_str.clone()),
                        thumb_data,
                        image_width: Some(width as i64),
                        image_height: Some(height as i64),
                        source_app,
                        source_window,
                        tags: Vec::new(),
                        sensitive: false,
                        loading: false,
                        content_hash: hash,
                        size_bytes: png.len() as i64,
                    };
                    let result = {
                        let conn = state.db.lock().unwrap();
                        db::insert_or_bump_clip(&conn, new)
                    };
                    if let Ok((clip, _)) = result {
                        crate::prune_state(&state);
                        let _ = app.emit("clips-changed", ());
                        if settings.ocr_enabled && clip.ocr_text.is_none() {
                            if ocr::available() {
                                ocr::spawn_ocr(app.clone(), clip.id, blob_path_str);
                            }
                        }
                        if tick % 50 == 0 {
                            last_prune = Instant::now();
                        }
                    }
                }
            }
        }
    });
}
