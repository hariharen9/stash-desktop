use super::{clear_suppress, emit_changed, prune_state, set_suppress};
use crate::db;
use crate::models::{Clip, SnipInfo};
use crate::state::AppState;
use crate::watcher;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use clipboard_rs::common::RustImage;
use clipboard_rs::{Clipboard, ClipboardContent, ClipboardContext, RustImageData};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

fn show_snip_window(app: &AppHandle, mx: i32, my: i32, mw: u32, mh: u32) {
    if let Some(window) = app.get_webview_window("snip") {
        let _ = window.set_position(tauri::PhysicalPosition::new(mx, my));
        let _ = window.set_size(tauri::PhysicalSize::new(mw, mh));
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.emit("snip-started", ());
        return;
    }
    let state = app.state::<AppState>();
    if state.snip_building.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let res = (|| -> Result<(), String> {
            let window =
                WebviewWindowBuilder::new(&app, "snip", WebviewUrl::App("index.html".into()))
                    .title("Stash Snip")
                    .inner_size(800.0, 600.0)
                    .resizable(false)
                    .decorations(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .visible(false)
                    .build()
                    .map_err(|e| e.to_string())?;
            let _ = window.set_position(tauri::PhysicalPosition::new(mx, my));
            let _ = window.set_size(tauri::PhysicalSize::new(mw, mh));
            let _ = window.show();
            let _ = window.set_focus();
            let _ = window.emit("snip-started", ());
            Ok(())
        })();
        app.state::<AppState>()
            .snip_building
            .store(false, Ordering::SeqCst);
        if let Err(e) = res {
            eprintln!("[stash] failed to create snip window: {e}");
        }
    });
}

fn close_snip_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("snip") {
        let _ = window.hide();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(250));
            let _ = window.destroy();
        });
    }
}

pub(crate) fn open_snip(app: &AppHandle) -> Result<(), String> {
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    if monitors.is_empty() {
        return Err("No monitor available for screen capture".into());
    }
    let idx = monitors
        .iter()
        .position(|m| m.is_primary().unwrap_or(false))
        .unwrap_or(0);
    let monitor = &monitors[idx];
    let mx = monitor.x().map_err(|e| e.to_string())?;
    let my = monitor.y().map_err(|e| e.to_string())?;
    let mw = monitor.width().map_err(|e| e.to_string())?;
    let mh = monitor.height().map_err(|e| e.to_string())?;
    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    let state = app.state::<AppState>();
    *state.snip.lock().unwrap() = Some(image);
    show_snip_window(app, mx, my, mw, mh);
    Ok(())
}

#[tauri::command]
pub fn start_snip(app: AppHandle) -> Result<(), String> {
    open_snip(&app)
}

#[tauri::command]
pub fn get_snip_info(state: State<'_, AppState>) -> Result<SnipInfo, String> {
    let guard = state.snip.lock().unwrap();
    let image = guard.as_ref().ok_or("No active snip")?;
    let png = watcher::encode_png(image)?;
    Ok(SnipInfo {
        data_url: format!("data:image/png;base64,{}", STANDARD.encode(png)),
        width: image.width(),
        height: image.height(),
    })
}

#[tauri::command]
pub fn finish_snip(
    app: AppHandle,
    state: State<'_, AppState>,
    x: i64,
    y: i64,
    width: i64,
    height: i64,
) -> Result<Clip, String> {
    let image = {
        let mut guard = state.snip.lock().unwrap();
        guard.take().ok_or("No active snip")?
    };
    close_snip_window(&app);
    let (iw, ih) = image.dimensions();
    if iw == 0 || ih == 0 {
        return Err("Empty screenshot".into());
    }
    let x = x.clamp(0, iw as i64 - 1) as u32;
    let y = y.clamp(0, ih as i64 - 1) as u32;
    let w = width.clamp(1, (iw - x) as i64) as u32;
    let h = height.clamp(1, (ih - y) as i64) as u32;
    if w < 4 || h < 4 {
        return Err("Selection is too small".into());
    }
    let cropped = image::imageops::crop_imm(&image, x, y, w, h).to_image();
    let png = watcher::encode_png(&cropped)?;
    let raw = cropped.clone().into_raw();
    let hash = format!("img:{}", watcher::sha256_hex(&raw));
    let blob_name = format!("{}.png", watcher::sha256_hex(hash.as_bytes()));
    let blob_path = state.blobs_dir.join(&blob_name);
    let _ = std::fs::write(&blob_path, &png);
    let thumb_data = watcher::thumbnail_data_url(&cropped);
    let new = db::NewClip {
        kind: "image".into(),
        text: String::new(),
        title: Some("Snip".into()),
        description: None,
        site_name: None,
        thumbnail_url: None,
        favicon_url: None,
        html: None,
        rtf: None,
        files: Vec::new(),
        blob_path: Some(blob_path.to_string_lossy().to_string()),
        thumb_data,
        image_width: Some(w as i64),
        image_height: Some(h as i64),
        source_app: Some("Snip".into()),
        source_window: None,
        tags: Vec::new(),
        sensitive: false,
        loading: false,
        content_hash: hash.clone(),
        size_bytes: png.len() as i64,
    };
    let (clip, _) = {
        let conn = state.db.lock().unwrap();
        db::insert_or_bump_clip(&conn, new)?
    };
    if let Ok(clipboard) = ClipboardContext::new() {
        set_suppress(&state, hash);
        let img_data = RustImageData::from_dynamic_image(image::DynamicImage::ImageRgba8(cropped));
        if clipboard
            .set(vec![ClipboardContent::Image(img_data)])
            .is_err()
        {
            clear_suppress(&state);
        }
    }
    prune_state(&state);
    emit_changed(&app);
    let _ = app.emit("snip-saved", ());
    Ok(clip)
}

#[tauri::command]
pub fn cancel_snip(app: AppHandle, state: State<'_, AppState>) {
    *state.snip.lock().unwrap() = None;
    close_snip_window(&app);
}
