use crate::db::{self, NewClip};
use crate::platform;
use crate::state::AppState;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::imageops::FilterType;
use image::{ImageEncoder, RgbaImage};
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

static TICK: AtomicU64 = AtomicU64::new(0);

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

        loop {
            std::thread::sleep(Duration::from_millis(320));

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
            let Some(captured) = captured else { continue };

            let (source_app, source_window) = platform::foreground_info();
            let state = app.state::<AppState>();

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

                    let suppressed = {
                        let mut guard = state.suppress_hash.lock().unwrap();
                        if guard.as_deref() == Some(hash.as_str()) {
                            *guard = None;
                            true
                        } else {
                            false
                        }
                    };
                    if suppressed {
                        continue;
                    }

                    let sensitive = platform::is_sensitive(&text);
                    if sensitive && settings.ignore_sensitive {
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
                        content_hash: hash,
                    };
                    let result = {
                        let conn = state.db.lock().unwrap();
                        db::insert_or_bump_clip(&conn, new)
                    };
                    if result.is_ok() {
                        let _ = app.emit("clips-changed", ());
                        if tick % 50 == 0 {
                            prune_old(&state);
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

                    let suppressed = {
                        let mut guard = state.suppress_hash.lock().unwrap();
                        if guard.as_deref() == Some(hash.as_str()) {
                            *guard = None;
                            true
                        } else {
                            false
                        }
                    };
                    if suppressed {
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
                        let _ = app.emit("clips-changed", ());
                        if tick % 50 == 0 {
                            prune_old(&state);
                        }
                    }
                }
            }
        }
    });
}

fn prune_old(state: &AppState) {
    let retention = {
        let guard = state.settings.lock().unwrap();
        guard.retention_days
    };
    if retention <= 0 {
        return;
    }
    let blobs = {
        let conn = state.db.lock().unwrap();
        db::purge_old_history(&conn, retention).unwrap_or_default()
    };
    for b in blobs {
        let _ = std::fs::remove_file(b);
    }
}
