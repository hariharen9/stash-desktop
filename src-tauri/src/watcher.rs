use crate::db::{self, NewClip};
use crate::platform;
use crate::state::AppState;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::imageops::FilterType;
use image::{ImageEncoder, RgbaImage};
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

static TICK: AtomicU64 = AtomicU64::new(0);

/// Maximum text clip size we will store (2 MB). Larger copies are skipped.
pub const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024;
/// Maximum image pixel count we will store (~40 MP; 4K is ~8 MP, 8K is ~33 MP).
const MAX_IMAGE_PIXELS: u64 = 40_000_000;
/// Unsaved sensitive clips expire after 60 seconds when auto-clear is enabled.
pub const SENSITIVE_TTL_MS: i64 = 60_000;
/// Sensitive clipboard content is cleared after 30 seconds if still present.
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
    let encoder = image::codecs::png::PngEncoder::new(&mut buf);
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

fn thumbnail_data_url(img: &RgbaImage) -> Option<String> {
    let max_dim = 480u32;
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

enum Captured {
    Text(String),
    Image {
        width: u32,
        height: u32,
        rgba: Vec<u8>,
    },
}

fn is_ignored(app: &Option<String>, window: &Option<String>, ignore: &[String]) -> bool {
    if let Some(app_name) = app {
        if app_name.eq_ignore_ascii_case("stash-desktop") {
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
pub fn schedule_sensitive_clear(hash: String) {
    std::thread::spawn(move || {
        std::thread::sleep(SENSITIVE_CLEAR_DELAY);
        if let Ok(mut clipboard) = arboard::Clipboard::new() {
            if let Ok(current) = clipboard.get_text() {
                let current_hash = format!("txt:{}", sha256_hex(current.as_bytes()));
                if current_hash == hash {
                    let _ = clipboard.set_text(String::new());
                }
            }
        }
    });
}

pub fn spawn_clipboard_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut clipboard = match arboard::Clipboard::new() {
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

            let mut captured: Option<Captured> = None;
            if let Ok(img) = clipboard.get_image() {
                if img.width > 0 && img.height > 0 && !img.bytes.is_empty() {
                    captured = Some(Captured::Image {
                        width: img.width as u32,
                        height: img.height as u32,
                        rgba: img.bytes.into_owned(),
                    });
                }
            }
            if captured.is_none() {
                if let Ok(text) = clipboard.get_text() {
                    if !text.trim().is_empty() {
                        captured = Some(Captured::Text(text));
                    }
                }
            }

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
                Captured::Text(text) => {
                    let hash = format!("txt:{}", sha256_hex(text.as_bytes()));
                    if seq.is_none() && last_polled_hash.as_deref() == Some(hash.as_str()) {
                        continue;
                    }
                    last_polled_hash = Some(hash.clone());

                    if consume_suppress(&state, &hash) {
                        continue;
                    }

                    if text.len() > MAX_TEXT_BYTES {
                        let _ = app.emit(
                            "clipboard-skipped",
                            "Text clip is too large (over 2 MB) — not recorded",
                        );
                        continue;
                    }

                    let sensitive = platform::is_sensitive(&text);
                    if sensitive && settings.ignore_sensitive {
                        let _ = app.emit(
                            "clipboard-skipped",
                            "Sensitive text skipped (ignore sensitive is on)",
                        );
                        continue;
                    }
                    let kind = platform::detect_kind(&text);
                    let new = NewClip {
                        kind,
                        size_bytes: text.len() as i64,
                        text,
                        title: None,
                        html: None,
                        blob_path: None,
                        thumb_data: None,
                        image_width: None,
                        image_height: None,
                        source_app,
                        source_window,
                        sensitive,
                        content_hash: hash.clone(),
                    };
                    let result = {
                        let conn = state.db.lock().unwrap();
                        db::insert_or_bump_clip(&conn, new)
                    };
                    if result.is_ok() {
                        crate::prune_state(&state);
                        let _ = app.emit("clips-changed", ());
                        if sensitive && settings.auto_clear_sensitive {
                            schedule_sensitive_clear(hash);
                        }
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
                    let new = NewClip {
                        kind: "image".into(),
                        text: String::new(),
                        title: None,
                        html: None,
                        blob_path: Some(blob_path.to_string_lossy().to_string()),
                        thumb_data,
                        image_width: Some(width as i64),
                        image_height: Some(height as i64),
                        source_app,
                        source_window,
                        sensitive: false,
                        content_hash: hash,
                        size_bytes: png.len() as i64,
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
            }
        }
    });
}
