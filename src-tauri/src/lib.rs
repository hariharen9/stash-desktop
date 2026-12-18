mod db;
mod metadata;
mod models;
mod ocr;
mod platform;
mod seed;
mod state;
mod vault;
mod watcher;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use clipboard_rs::common::RustImage;
use clipboard_rs::{Clipboard, ClipboardContent, ClipboardContext, RustImageData};
use models::{
    Clip, ClipPatch, ImportItem, ImportResult, Settings, SnipInfo, Snippet, TargetApp, VaultItem,
    VaultItemPatch, VaultStatus, Workspace,
};
use state::{AppState, PreviousTarget, VaultSession};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use zeroize::Zeroize;

const DEFAULT_HOTKEY: &str = "CmdOrCtrl+Shift+Space";

fn emit_changed(app: &AppHandle) {
    let _ = app.emit("clips-changed", ());
}

fn emit_meta_changed(app: &AppHandle) {
    let _ = app.emit("meta-changed", ());
}

fn set_suppress(state: &AppState, hash: String) {
    *state.suppress_hash.lock().unwrap() = Some((hash, Instant::now()));
}

fn clear_suppress(state: &AppState) {
    *state.suppress_hash.lock().unwrap() = None;
}

fn remove_blob_if_unreferenced(state: &AppState, blob_path: &str) {
    let count = {
        let conn = state.db.lock().unwrap();
        db::blob_ref_count(&conn, blob_path)
    };
    if count == 0 {
        let _ = std::fs::remove_file(blob_path);
    }
}

/// Enforce retention, max history cap, and sensitive auto-expiry.
pub(crate) fn prune_state(state: &AppState) {
    let settings = { state.settings.lock().unwrap().clone() };
    let mut blobs: Vec<String> = Vec::new();
    {
        let conn = state.db.lock().unwrap();
        if let Ok(mut b) = db::purge_old_history(&conn, settings.retention_days) {
            blobs.append(&mut b);
        }
        if let Ok(mut b) = db::enforce_history_limit(&conn, settings.max_history) {
            blobs.append(&mut b);
        }
        if settings.auto_clear_sensitive {
            if let Ok(mut b) = db::purge_expired_sensitive(&conn, watcher::SENSITIVE_TTL_MS) {
                blobs.append(&mut b);
            }
        }
    }
    for b in blobs {
        remove_blob_if_unreferenced(state, &b);
    }
}

fn validate_hotkey(hotkey: &str) -> Result<String, String> {
    let trimmed = hotkey.trim();
    if trimmed.is_empty() {
        return Err("Shortcut cannot be empty".into());
    }
    trimmed
        .parse::<Shortcut>()
        .map_err(|e| format!("Invalid shortcut: {e}"))?;
    Ok(trimmed.to_string())
}

#[tauri::command]
fn list_clips(
    state: State<'_, AppState>,
    filter: Option<String>,
    tag: Option<String>,
    query: Option<String>,
) -> Result<Vec<Clip>, String> {
    let conn = state.db.lock().unwrap();
    db::list_clips(&conn, filter.as_deref(), tag.as_deref(), query.as_deref())
}

#[tauri::command]
fn get_clip(state: State<'_, AppState>, id: String) -> Result<Option<Clip>, String> {
    let conn = state.db.lock().unwrap();
    db::get_clip(&conn, &id)
}

#[tauri::command]
fn create_clip(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: Option<String>,
    text: String,
    title: Option<String>,
    tags: Vec<String>,
    note: Option<String>,
    saved: Option<bool>,
) -> Result<Clip, String> {
    if text.len() > watcher::MAX_TEXT_BYTES {
        return Err("Clip is too large (over 2 MB)".into());
    }
    let settings = { state.settings.lock().unwrap().clone() };
    let sensitive = platform::is_sensitive(&text);
    let kind = kind
        .filter(|k| !k.is_empty())
        .unwrap_or_else(|| platform::detect_kind(&text));
    let auto_tags = platform::compute_auto_tags(
        &kind,
        &text,
        &settings.domain_tag_rules,
        &settings.keyword_tag_rules,
        settings.auto_tag_enabled,
    );
    let merged_tags = {
        let mut merged = tags;
        for t in auto_tags {
            if !merged.contains(&t) {
                merged.push(t);
            }
        }
        merged
    };
    let is_link = kind == "link";
    let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
    let new = db::NewClip {
        kind,
        size_bytes: text.len() as i64,
        text: text.clone(),
        title: title.filter(|t| !t.trim().is_empty()),
        description: None,
        site_name: None,
        thumbnail_url: None,
        favicon_url: None,
        html: None,
        rtf: None,
        files: Vec::new(),
        blob_path: None,
        thumb_data: None,
        image_width: None,
        image_height: None,
        source_app: Some("Stash".into()),
        source_window: None,
        tags: merged_tags,
        sensitive,
        loading: is_link,
        content_hash: hash,
    };
    let (clip, _) = {
        let conn = state.db.lock().unwrap();
        db::insert_or_bump_clip(&conn, new)?
    };
    let patch = ClipPatch {
        tags: Some(clip.tags.clone()),
        note: note.filter(|n| !n.trim().is_empty()),
        saved,
        ..Default::default()
    };
    let updated = {
        let conn = state.db.lock().unwrap();
        db::update_clip(&conn, &clip.id, patch)?
    };
    let final_clip = updated.unwrap_or(clip);
    if is_link && final_clip.title.is_none() {
        metadata::spawn_enrich(app.clone(), final_clip.id.clone(), text);
    }
    prune_state(&state);
    emit_changed(&app);
    Ok(final_clip)
}

#[tauri::command]
fn update_clip(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    patch: ClipPatch,
) -> Result<Option<Clip>, String> {
    let res = {
        let conn = state.db.lock().unwrap();
        db::update_clip(&conn, &id, patch)?
    };
    emit_changed(&app);
    Ok(res)
}

#[tauri::command]
fn trash_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::trash_clip(&conn, &id)?;
    }
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
fn restore_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::restore_clip(&conn, &id)?;
    }
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
fn purge_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let blob = {
        let conn = state.db.lock().unwrap();
        db::purge_clip(&conn, &id)?
    };
    if let Some(b) = blob {
        remove_blob_if_unreferenced(&state, &b);
    }
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
fn empty_trash(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let blobs = {
        let conn = state.db.lock().unwrap();
        db::empty_trash(&conn)?
    };
    for b in blobs {
        remove_blob_if_unreferenced(&state, &b);
    }
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
fn clear_history(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let blobs = {
        let conn = state.db.lock().unwrap();
        db::clear_history(&conn)?
    };
    for b in blobs {
        remove_blob_if_unreferenced(&state, &b);
    }
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
fn get_clip_thumbnail(state: State<'_, AppState>, id: String) -> Option<String> {
    let conn = state.db.lock().unwrap();
    db::get_clip_thumbnail(&conn, &id)
}

#[tauri::command]
fn get_clip_image(state: State<'_, AppState>, id: String) -> Result<Option<String>, String> {
    let clip = {
        let conn = state.db.lock().unwrap();
        db::get_clip(&conn, &id)?
    };
    let Some(clip) = clip else { return Ok(None) };
    let Some(path) = clip.blob_path else {
        return Ok(None);
    };
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    Ok(Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(bytes)
    )))
}

fn maybe_auto_paste(app: &AppHandle, state: &AppState, auto: bool) {
    if !auto {
        return;
    }
    hide_panel_window(app);
    let previous = { state.previous_target.lock().unwrap().take() };
    if let Some(target) = previous {
        if let Some(hwnd) = target.hwnd {
            platform::focus_window(hwnd);
        }
    }
    std::thread::sleep(Duration::from_millis(150));
    platform::simulate_paste();
}

#[tauri::command]
fn paste_clip(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    plain: bool,
    auto: bool,
) -> Result<(), String> {
    let clip = {
        let conn = state.db.lock().unwrap();
        db::get_clip(&conn, &id)?
    };
    let Some(clip) = clip else {
        return Err("Clip not found".into());
    };
    let settings = { state.settings.lock().unwrap().clone() };
    let clipboard = ClipboardContext::new().map_err(|e| e.to_string())?;

    let suppress_hash;
    if clip.kind == "image" {
        if let Some(path) = &clip.blob_path {
            let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
            let img = image::load_from_memory(&bytes)
                .map_err(|e| e.to_string())?
                .to_rgba8();
            let (w, h) = img.dimensions();
            let raw = img.clone().into_raw();
            let hash = format!("img:{}", watcher::sha256_hex(&raw));
            set_suppress(&state, hash.clone());
            let img_data = RustImageData::from_dynamic_image(image::DynamicImage::ImageRgba8(img));
            let contents = vec![ClipboardContent::Image(img_data)];
            if let Err(e) = clipboard.set(contents) {
                clear_suppress(&state);
                return Err(e.to_string());
            }
            let _ = (w, h);
            suppress_hash = hash;
        } else {
            return Err("Image data missing".into());
        }
    } else if clip.kind == "files" && !clip.files.is_empty() && !plain {
        let files_hash = format!(
            "files:{}",
            watcher::sha256_hex(clip.files.join("\n").as_bytes())
        );
        set_suppress(&state, files_hash.clone());
        let mut contents = vec![ClipboardContent::Files(clip.files.clone())];
        if !clip.text.is_empty() {
            contents.push(ClipboardContent::Text(clip.text.clone()));
        }
        if let Err(e) = clipboard.set(contents) {
            clear_suppress(&state);
            return Err(e.to_string());
        }
        suppress_hash = files_hash;
    } else {
        let text = clip.text.clone();
        let basis = if text.trim().is_empty() {
            clip.html.clone().unwrap_or_default()
        } else {
            text.clone()
        };
        let hash = format!("txt:{}", watcher::sha256_hex(basis.as_bytes()));
        set_suppress(&state, hash.clone());
        let mut contents = vec![ClipboardContent::Text(text.clone())];
        if !plain {
            if let Some(html) = clip.html.clone() {
                contents.push(ClipboardContent::Html(html));
            }
            if let Some(rtf) = clip.rtf.clone() {
                contents.push(ClipboardContent::Rtf(rtf));
            }
        }
        if let Err(e) = clipboard.set(contents) {
            clear_suppress(&state);
            return Err(e.to_string());
        }
        if clip.sensitive && settings.auto_clear_sensitive {
            watcher::schedule_sensitive_clear(hash.clone());
        }
        suppress_hash = hash;
    }
    drop(clipboard);
    let _ = suppress_hash;

    {
        let conn = state.db.lock().unwrap();
        let _ = db::mark_used(&conn, &id);
    }
    emit_changed(&app);

    maybe_auto_paste(&app, &state, auto);
    Ok(())
}

#[tauri::command]
fn copy_text(state: State<'_, AppState>, text: String) -> Result<(), String> {
    let clipboard = ClipboardContext::new().map_err(|e| e.to_string())?;
    let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
    set_suppress(&state, hash);
    if let Err(e) = clipboard.set_text(text) {
        clear_suppress(&state);
        return Err(e.to_string());
    }
    Ok(())
}

#[tauri::command]
fn paste_text(
    app: AppHandle,
    state: State<'_, AppState>,
    text: String,
    auto: bool,
) -> Result<(), String> {
    let settings = { state.settings.lock().unwrap().clone() };
    let sensitive = platform::is_sensitive(&text);
    let clipboard = ClipboardContext::new().map_err(|e| e.to_string())?;
    let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
    set_suppress(&state, hash.clone());
    if let Err(e) = clipboard.set_text(text) {
        clear_suppress(&state);
        return Err(e.to_string());
    }
    drop(clipboard);
    if sensitive && settings.auto_clear_sensitive {
        watcher::schedule_sensitive_clear(hash);
    }
    maybe_auto_paste(&app, &state, auto);
    Ok(())
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    show_main(&app);
}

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

fn open_snip(app: &AppHandle) -> Result<(), String> {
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
fn start_snip(app: AppHandle) -> Result<(), String> {
    open_snip(&app)
}

#[tauri::command]
fn get_snip_info(state: State<'_, AppState>) -> Result<SnipInfo, String> {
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
fn finish_snip(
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
fn cancel_snip(app: AppHandle, state: State<'_, AppState>) {
    *state.snip.lock().unwrap() = None;
    close_snip_window(&app);
}

#[tauri::command]
fn list_snippets(state: State<'_, AppState>) -> Result<Vec<Snippet>, String> {
    let conn = state.db.lock().unwrap();
    db::list_snippets(&conn)
}

#[tauri::command]
fn save_snippet(
    app: AppHandle,
    state: State<'_, AppState>,
    id: Option<String>,
    title: String,
    body: String,
) -> Result<Snippet, String> {
    let res = {
        let conn = state.db.lock().unwrap();
        db::save_snippet(&conn, id, title, body)?
    };
    emit_meta_changed(&app);
    Ok(res)
}

#[tauri::command]
fn delete_snippet(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::delete_snippet(&conn, &id)?;
    }
    emit_meta_changed(&app);
    Ok(())
}

#[tauri::command]
fn list_workspaces(state: State<'_, AppState>) -> Result<Vec<Workspace>, String> {
    let conn = state.db.lock().unwrap();
    db::list_workspaces(&conn)
}

#[tauri::command]
fn save_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    id: Option<String>,
    name: String,
) -> Result<Workspace, String> {
    let res = {
        let conn = state.db.lock().unwrap();
        db::save_workspace(&conn, id, name)?
    };
    emit_meta_changed(&app);
    Ok(res)
}

#[tauri::command]
fn delete_workspace(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::delete_workspace(&conn, &id)?;
    }
    emit_meta_changed(&app);
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
fn bulk_import(
    app: AppHandle,
    state: State<'_, AppState>,
    items: Vec<ImportItem>,
    skip_duplicates: Option<bool>,
    enrich_missing_metadata: Option<bool>,
) -> Result<ImportResult, String> {
    let skip = skip_duplicates.unwrap_or(true);
    let enrich = enrich_missing_metadata.unwrap_or(true);
    let outcome = {
        let conn = state.db.lock().unwrap();
        db::bulk_import(&conn, &items, skip, enrich)?
    };
    for (id, url) in &outcome.scheduled {
        metadata::spawn_enrich(app.clone(), id.clone(), url.clone());
    }
    prune_state(&state);
    emit_changed(&app);
    Ok(ImportResult {
        imported: outcome.imported,
        skipped: outcome.skipped,
        enriched: outcome.scheduled.len(),
    })
}

#[tauri::command]
fn save_export(app: AppHandle, filename: String, content: String) -> Result<String, String> {
    let safe: String = filename
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let safe = if safe.trim().is_empty() {
        "stash-export.txt".to_string()
    } else {
        safe
    };
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(safe);
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_target_app(state: State<'_, AppState>) -> Option<TargetApp> {
    let guard = state.previous_target.lock().unwrap();
    guard.as_ref().map(|t| TargetApp {
        app: t.app.clone(),
        window: t.window.clone(),
    })
}

#[tauri::command]
fn ocr_available() -> bool {
    ocr::available()
}

#[tauri::command]
fn ocr_clip(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<String>, String> {
    let clip = {
        let conn = state.db.lock().unwrap();
        db::get_clip(&conn, &id)?
    };
    let Some(clip) = clip else {
        return Err("Clip not found".into());
    };
    let Some(path) = clip.blob_path else {
        return Err("Clip has no image".into());
    };
    if !ocr::available() {
        return Err("Tesseract OCR is not installed or not on PATH".into());
    }
    let Some(text) = ocr::run_ocr(&path) else {
        return Ok(None);
    };
    {
        let conn = state.db.lock().unwrap();
        db::set_ocr_text(&conn, &id, &text)?;
    }
    emit_changed(&app);
    Ok(Some(text))
}

#[tauri::command]
fn enrich_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let clip = {
        let conn = state.db.lock().unwrap();
        db::get_clip(&conn, &id)?
    };
    let Some(clip) = clip else {
        return Err("Clip not found".into());
    };
    if clip.kind != "link" {
        return Err("Only links can be enriched".into());
    }
    metadata::spawn_enrich(app, id, clip.text);
    Ok(())
}

#[tauri::command]
fn load_samples(app: AppHandle, state: State<'_, AppState>) -> Result<usize, String> {
    let count = seed::load_samples(&app, &state)?;
    emit_meta_changed(&app);
    emit_changed(&app);
    Ok(count)
}

#[tauri::command]
fn unload_samples(app: AppHandle, state: State<'_, AppState>) -> Result<usize, String> {
    let count = seed::unload_samples(&state)?;
    emit_meta_changed(&app);
    emit_changed(&app);
    Ok(count)
}

// ---------- Encrypted Vault ----------

fn vault_status_inner(state: &AppState) -> VaultStatus {
    let unlocked = { state.vault.lock().unwrap().is_unlocked() };
    let (exists, item_count, trash_count) = {
        let conn = state.db.lock().unwrap();
        let exists = vault::vault_exists(&conn);
        let (a, t) = if exists {
            vault::vault_counts(&conn)
        } else {
            (0, 0)
        };
        (exists, a, t)
    };
    VaultStatus {
        exists,
        unlocked,
        item_count,
        trash_count,
    }
}

fn emit_vault_changed(app: &AppHandle) {
    let _ = app.emit("vault-changed", ());
}

fn current_vault_dek(state: &AppState) -> Result<Vec<u8>, String> {
    let session = state.vault.lock().unwrap();
    session
        .dek
        .clone()
        .ok_or_else(|| "Vault is locked — unlock or set it up first".to_string())
}

fn touch_vault(state: &AppState) {
    state.vault.lock().unwrap().touch();
}

fn lock_vault_now(app: &AppHandle) {
    let state = app.state::<AppState>();
    {
        let mut session = state.vault.lock().unwrap();
        if session.is_unlocked() {
            session.clear();
            let _ = app.emit("vault-locked", ());
            let _ = app.emit("vault-changed", ());
        }
    }
}

#[tauri::command]
fn vault_status(state: State<'_, AppState>) -> VaultStatus {
    vault_status_inner(&state)
}

#[tauri::command]
fn vault_setup(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<VaultStatus, String> {
    if passphrase.chars().count() < 6 {
        return Err("Passphrase must be at least 6 characters".into());
    }
    let (material, dek) = vault::create_material(&passphrase)?;
    {
        let conn = state.db.lock().unwrap();
        if vault::vault_exists(&conn) {
            return Err("Vault already exists".into());
        }
        vault::insert_vault_row(&conn, &material)?;
    }
    {
        let mut session = state.vault.lock().unwrap();
        session.clear();
        session.dek = Some(dek);
        session.touch();
    }
    emit_vault_changed(&app);
    Ok(vault_status_inner(&state))
}

#[tauri::command]
fn vault_unlock(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<VaultStatus, String> {
    let row = {
        let conn = state.db.lock().unwrap();
        vault::get_vault_row(&conn)?.ok_or_else(|| "Vault is not set up".to_string())?
    };
    let dek = vault::unwrap_dek(&passphrase, &row)?;
    {
        let conn = state.db.lock().unwrap();
        let _ = vault::purge_expired_vault_trash(&conn);
    }
    {
        let mut session = state.vault.lock().unwrap();
        session.clear();
        session.dek = Some(dek);
        session.touch();
    }
    emit_vault_changed(&app);
    Ok(vault_status_inner(&state))
}

#[tauri::command]
fn vault_lock(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut session = state.vault.lock().unwrap();
        session.clear();
    }
    let _ = app.emit("vault-locked", ());
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
fn vault_change_passphrase(
    app: AppHandle,
    state: State<'_, AppState>,
    current_passphrase: String,
    new_passphrase: String,
) -> Result<(), String> {
    if new_passphrase.chars().count() < 6 {
        return Err("New passphrase must be at least 6 characters".into());
    }
    let row = {
        let conn = state.db.lock().unwrap();
        vault::get_vault_row(&conn)?.ok_or_else(|| "Vault is not set up".to_string())?
    };
    let mut dek = vault::unwrap_dek(&current_passphrase, &row)?;
    let material = vault::rewrap_dek(&dek, &new_passphrase)?;
    dek.zeroize();
    {
        let conn = state.db.lock().unwrap();
        vault::update_vault_material(&conn, &material)?;
    }
    {
        let mut session = state.vault.lock().unwrap();
        session.touch();
    }
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
fn vault_destroy(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<(), String> {
    let row = {
        let conn = state.db.lock().unwrap();
        vault::get_vault_row(&conn)?.ok_or_else(|| "Vault is not set up".to_string())?
    };
    let mut dek = vault::unwrap_dek(&passphrase, &row)?;
    dek.zeroize();
    {
        let conn = state.db.lock().unwrap();
        vault::delete_vault(&conn)?;
    }
    {
        let mut session = state.vault.lock().unwrap();
        session.clear();
    }
    let _ = app.emit("vault-locked", ());
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
fn vault_list_items(state: State<'_, AppState>) -> Result<Vec<VaultItem>, String> {
    let mut dek = current_vault_dek(&state)?;
    let result = {
        let conn = state.db.lock().unwrap();
        let _ = vault::purge_expired_vault_trash(&conn);
        vault::decrypt_all_rows(&conn, &dek)
    };
    dek.zeroize();
    result
}

#[tauri::command]
fn vault_create_item(
    app: AppHandle,
    state: State<'_, AppState>,
    text: String,
    kind: Option<String>,
    title: Option<String>,
    tags: Vec<String>,
    note: Option<String>,
) -> Result<VaultItem, String> {
    if text.len() > watcher::MAX_TEXT_BYTES {
        return Err("Clip is too large (over 2 MB)".into());
    }
    let mut dek = current_vault_dek(&state)?;
    let payload = vault::new_text_payload(text, kind, title, tags, note);
    let (ciphertext, iv) = vault::encrypt_payload(&dek, &payload)?;
    dek.zeroize();
    let now = db::now_ms();
    let item = {
        let conn = state.db.lock().unwrap();
        let id = vault::insert_vault_item(&conn, &ciphertext, &iv, false, now)?;
        let row = vault::get_vault_item_row(&conn, &id)?
            .ok_or_else(|| "Vault item missing after insert".to_string())?;
        vault::payload_to_item(&row, payload)
    };
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(item)
}

#[tauri::command]
fn vault_update_item(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    patch: VaultItemPatch,
) -> Result<VaultItem, String> {
    let mut dek = current_vault_dek(&state)?;
    let row = {
        let conn = state.db.lock().unwrap();
        vault::get_vault_item_row(&conn, &id)?.ok_or_else(|| "Vault item not found".to_string())?
    };
    let mut payload = vault::decrypt_payload(&dek, &row.ciphertext, &row.iv)?;
    if let Some(title) = patch.title {
        payload.title = if title.trim().is_empty() {
            None
        } else {
            Some(title.trim().to_string())
        };
    }
    if let Some(text) = patch.text {
        payload.text = text;
    }
    if let Some(tags) = patch.tags {
        payload.tags = db::clean_tags(tags);
    }
    if let Some(note) = patch.note {
        payload.note = if note.trim().is_empty() {
            None
        } else {
            Some(note)
        };
    }
    if let Some(status) = patch.status {
        payload.status = if status.trim().is_empty() {
            None
        } else {
            Some(status)
        };
    }
    if let Some(sensitive) = patch.sensitive {
        payload.sensitive = sensitive;
    }
    let (ciphertext, iv) = vault::encrypt_payload(&dek, &payload)?;
    dek.zeroize();
    let item = {
        let conn = state.db.lock().unwrap();
        vault::update_vault_item_cipher(&conn, &id, &ciphertext, &iv)?;
        let updated_row = vault::get_vault_item_row(&conn, &id)?
            .ok_or_else(|| "Vault item not found".to_string())?;
        vault::payload_to_item(&updated_row, payload)
    };
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(item)
}

#[tauri::command]
fn vault_set_pinned(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    pinned: bool,
) -> Result<(), String> {
    let _ = current_vault_dek(&state)?;
    {
        let conn = state.db.lock().unwrap();
        vault::set_vault_pinned(&conn, &id, pinned)?;
    }
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
fn vault_trash(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let _ = current_vault_dek(&state)?;
    {
        let conn = state.db.lock().unwrap();
        vault::trash_vault_item(&conn, &id)?;
    }
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
fn vault_restore(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let _ = current_vault_dek(&state)?;
    {
        let conn = state.db.lock().unwrap();
        vault::restore_vault_item(&conn, &id)?;
    }
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
fn vault_purge(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let _ = current_vault_dek(&state)?;
    {
        let conn = state.db.lock().unwrap();
        vault::purge_vault_item(&conn, &id)?;
    }
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
fn vault_empty_trash(app: AppHandle, state: State<'_, AppState>) -> Result<usize, String> {
    let _ = current_vault_dek(&state)?;
    let removed = {
        let conn = state.db.lock().unwrap();
        vault::empty_vault_trash(&conn)?
    };
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(removed)
}

#[tauri::command]
fn vault_move_clip(
    app: AppHandle,
    state: State<'_, AppState>,
    clip_id: String,
) -> Result<VaultItem, String> {
    let mut dek = current_vault_dek(&state)?;
    let clip = {
        let conn = state.db.lock().unwrap();
        db::get_clip(&conn, &clip_id)?.ok_or_else(|| "Clip not found".to_string())?
    };
    let image_base64 = if clip.kind == "image" {
        if let Some(path) = &clip.blob_path {
            let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
            Some(STANDARD.encode(bytes))
        } else {
            None
        }
    } else {
        None
    };
    let payload = vault::payload_from_clip(&clip, image_base64);
    let (ciphertext, iv) = vault::encrypt_payload(&dek, &payload)?;
    dek.zeroize();
    let (item, blob_path) = {
        let conn = state.db.lock().unwrap();
        let id = vault::insert_vault_item(&conn, &ciphertext, &iv, clip.pinned, clip.created_at)?;
        let row = vault::get_vault_item_row(&conn, &id)?
            .ok_or_else(|| "Vault item missing after move".to_string())?;
        let blob = db::purge_clip(&conn, &clip_id)?;
        (vault::payload_to_item(&row, payload), blob)
    };
    if let Some(b) = blob_path {
        remove_blob_if_unreferenced(&state, &b);
    }
    touch_vault(&state);
    emit_changed(&app);
    emit_vault_changed(&app);
    Ok(item)
}

#[tauri::command]
fn vault_paste_item(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    plain: bool,
    auto: bool,
) -> Result<(), String> {
    let mut dek = current_vault_dek(&state)?;
    let row = {
        let conn = state.db.lock().unwrap();
        vault::get_vault_item_row(&conn, &id)?.ok_or_else(|| "Vault item not found".to_string())?
    };
    let payload = vault::decrypt_payload(&dek, &row.ciphertext, &row.iv)?;
    dek.zeroize();
    let settings = { state.settings.lock().unwrap().clone() };
    let clipboard = ClipboardContext::new().map_err(|e| e.to_string())?;
    if let Some(image_b64) = &payload.image_base64 {
        let bytes = STANDARD
            .decode(image_b64)
            .map_err(|e| format!("Invalid image data: {e}"))?;
        let img = image::load_from_memory(&bytes)
            .map_err(|e| e.to_string())?
            .to_rgba8();
        let raw = img.clone().into_raw();
        let hash = format!("img:{}", watcher::sha256_hex(&raw));
        set_suppress(&state, hash);
        let img_data = RustImageData::from_dynamic_image(image::DynamicImage::ImageRgba8(img));
        if let Err(e) = clipboard.set(vec![ClipboardContent::Image(img_data)]) {
            clear_suppress(&state);
            return Err(e.to_string());
        }
    } else if payload.kind == "files" && !payload.files.is_empty() && !plain {
        let files_hash = format!(
            "files:{}",
            watcher::sha256_hex(payload.files.join("\n").as_bytes())
        );
        set_suppress(&state, files_hash);
        let mut contents = vec![ClipboardContent::Files(payload.files.clone())];
        if !payload.text.is_empty() {
            contents.push(ClipboardContent::Text(payload.text.clone()));
        }
        if let Err(e) = clipboard.set(contents) {
            clear_suppress(&state);
            return Err(e.to_string());
        }
    } else {
        let text = payload.text.clone();
        let basis = if text.trim().is_empty() {
            payload.html.clone().unwrap_or_default()
        } else {
            text.clone()
        };
        let hash = format!("txt:{}", watcher::sha256_hex(basis.as_bytes()));
        set_suppress(&state, hash.clone());
        let mut contents = vec![ClipboardContent::Text(text)];
        if !plain {
            if let Some(html) = payload.html.clone() {
                contents.push(ClipboardContent::Html(html));
            }
            if let Some(rtf) = payload.rtf.clone() {
                contents.push(ClipboardContent::Rtf(rtf));
            }
        }
        if let Err(e) = clipboard.set(contents) {
            clear_suppress(&state);
            return Err(e.to_string());
        }
        if payload.sensitive && settings.auto_clear_sensitive {
            watcher::schedule_sensitive_clear(hash);
        }
    }
    drop(clipboard);
    touch_vault(&state);
    maybe_auto_paste(&app, &state, auto);
    Ok(())
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: Settings,
) -> Result<Settings, String> {
    let old = { state.settings.lock().unwrap().clone() };
    let new_hotkey = validate_hotkey(&settings.hotkey)?;
    let hotkey_changed = new_hotkey != old.hotkey;

    if hotkey_changed {
        let _ = app.global_shortcut().unregister(old.hotkey.as_str());
        if let Err(e) = app.global_shortcut().register(new_hotkey.as_str()) {
            let _ = app.global_shortcut().register(old.hotkey.as_str());
            return Err(format!("Couldn't register shortcut: {e}"));
        }
    }

    let mut next = settings;
    next.hotkey = new_hotkey;
    let saved = match {
        let conn = state.db.lock().unwrap();
        db::save_settings(&conn, &next)
    } {
        Ok(s) => s,
        Err(e) => {
            if hotkey_changed {
                let _ = app.global_shortcut().unregister(next.hotkey.as_str());
                let _ = app.global_shortcut().register(old.hotkey.as_str());
            }
            return Err(e);
        }
    };
    *state.settings.lock().unwrap() = saved.clone();
    prune_state(&state);
    emit_changed(&app);
    Ok(saved)
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())?;
    } else {
        manager.disable().map_err(|e| e.to_string())?;
    }
    manager.is_enabled().map_err(|e| e.to_string())
}

fn main_is_visible(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .map(|w| w.is_visible().unwrap_or(false))
        .unwrap_or(false)
}

/// Hide the Quick Panel when the main window is open (keep it warm for instant
/// hotkey re-open). When the app is in tray mode, destroy it to release memory.
fn hide_panel_window(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.emit("panel-hidden", ());
        if main_is_visible(app) {
            let _ = panel.hide();
        } else {
            let _ = panel.destroy();
        }
    }
}

/// Close every webview so the tray-only app keeps just the lightweight Rust
/// backend in memory.
fn destroy_all_windows(app: &AppHandle) {
    {
        let state = app.state::<AppState>();
        *state.snip.lock().unwrap() = None;
        *state.previous_target.lock().unwrap() = None;
    }
    for label in ["panel", "snip", "main"] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.destroy();
        }
    }
}

fn build_main_window(app: &AppHandle, open_vault_on_load: bool) -> Result<WebviewWindow, String> {
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Stash Desktop")
        .inner_size(1240.0, 840.0)
        .min_inner_size(940.0, 620.0)
        .resizable(true)
        .center();
    if open_vault_on_load {
        builder = builder.on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished {
                let _ = webview.emit("open-vault", ());
            }
        });
    }
    builder.build().map_err(|e| e.to_string())
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    let state = app.state::<AppState>();
    if state.main_building.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let res = build_main_window(&app, false);
        app.state::<AppState>()
            .main_building
            .store(false, Ordering::SeqCst);
        match res {
            Ok(window) => {
                let _ = window.show();
                let _ = window.set_focus();
            }
            Err(e) => eprintln!("[stash] failed to create main window: {e}"),
        }
    });
}

fn build_panel_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("index.html".into()))
        .title("Stash Quick Panel")
        .inner_size(820.0, 600.0)
        .min_inner_size(640.0, 420.0)
        .resizable(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())
}

/// Position the Quick Panel near the cursor, clamped to the active monitor.
fn position_panel(panel: &WebviewWindow) {
    let cursor = match panel.cursor_position() {
        Ok(p) => p,
        Err(_) => {
            let _ = panel.center();
            return;
        }
    };
    let size = panel
        .outer_size()
        .unwrap_or(tauri::PhysicalSize::new(820, 600));
    let monitor = panel
        .monitor_from_point(cursor.x, cursor.y)
        .ok()
        .flatten()
        .or_else(|| panel.current_monitor().ok().flatten())
        .or_else(|| panel.primary_monitor().ok().flatten());

    let (mx, my, mw, mh) = if let Some(m) = monitor {
        let mp = m.position();
        let ms = m.size();
        (mp.x as f64, mp.y as f64, ms.width as f64, ms.height as f64)
    } else {
        (0.0, 0.0, 1920.0, 1080.0)
    };

    let pw = size.width as f64;
    let ph = size.height as f64;

    let mut x = cursor.x - pw / 2.0;
    let mut y = cursor.y + 18.0;
    if y + ph > my + mh - 10.0 {
        y = cursor.y - ph - 18.0;
    }
    if y < my + 10.0 {
        y = my + 10.0;
    }

    let min_x = mx + 10.0;
    let max_x = mx + mw - pw - 10.0;
    if max_x > min_x {
        x = x.clamp(min_x, max_x);
    } else {
        x = mx + (mw - pw) / 2.0;
    }
    let min_y = my + 10.0;
    let max_y = my + mh - ph - 10.0;
    if max_y > min_y {
        y = y.clamp(min_y, max_y);
    } else {
        y = my + 10.0;
    }

    let _ = panel.set_position(tauri::PhysicalPosition::new(
        x.round() as i32,
        y.round() as i32,
    ));
}

fn show_panel_now(app: &AppHandle) {
    let state = app.state::<AppState>();
    let hwnd = platform::foreground_hwnd();
    let (app_name, window_title) = platform::foreground_info();
    *state.previous_target.lock().unwrap() = Some(PreviousTarget {
        hwnd,
        app: app_name,
        window: window_title,
    });

    if let Some(panel) = app.get_webview_window("panel") {
        position_panel(&panel);
        *state.panel_shown_at.lock().unwrap() = Some(Instant::now());
        let _ = panel.show();
        let _ = panel.set_focus();
        let _ = panel.emit("panel-shown", ());
        return;
    }
    if state.panel_building.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let res = build_panel_window(&app).map(|panel| {
            position_panel(&panel);
            *app.state::<AppState>().panel_shown_at.lock().unwrap() = Some(Instant::now());
            let _ = panel.show();
            let _ = panel.set_focus();
            let _ = panel.emit("panel-shown", ());
        });
        app.state::<AppState>()
            .panel_building
            .store(false, Ordering::SeqCst);
        if let Err(e) = res {
            eprintln!("[stash] failed to create Quick Panel: {e}");
        }
    });
}

fn toggle_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        if panel.is_visible().unwrap_or(false) {
            hide_panel_window(app);
        } else {
            show_panel_now(app);
        }
    } else {
        show_panel_now(app);
    }
}

#[tauri::command]
fn show_panel(app: AppHandle) {
    show_panel_now(&app);
}

#[tauri::command]
fn hide_panel(app: AppHandle) {
    hide_panel_window(&app);
}

#[tauri::command]
fn open_vault_in_main(app: AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        let _ = main.emit("open-vault", ());
        return;
    }
    let state = app.state::<AppState>();
    if state.main_building.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let res = build_main_window(&app, true);
        app.state::<AppState>()
            .main_building
            .store(false, Ordering::SeqCst);
        if let Err(e) = res {
            eprintln!("[stash] failed to create main window: {e}");
        }
    });
}

fn setup_tray(app: &mut tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

    let show_i = MenuItem::with_id(app, "show", "Open Stash", true, None::<&str>)?;
    let panel_i = MenuItem::with_id(app, "panel", "Quick Panel", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_i, &panel_i, &quit_i])?;

    let _tray = TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "panel" => toggle_panel(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_hotkeys() {
        assert_eq!(
            validate_hotkey("  CommandOrControl+Shift+Space ").unwrap(),
            "CommandOrControl+Shift+Space"
        );
        assert!(validate_hotkey("CmdOrCtrl+Alt+K").is_ok());
        assert!(validate_hotkey("").is_err());
        assert!(validate_hotkey("NotAKey").is_err());
        assert!(validate_hotkey("Shift+KeyA+Alt").is_err());
    }
}

pub fn run() {
    let snip_shortcut: Shortcut = "CommandOrControl+Shift+Alt+S"
        .parse()
        .expect("valid snip shortcut");
    let snip_shortcut_handler = snip_shortcut;
    let snip_shortcut_setup = snip_shortcut;

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|arg| arg == "--panel") {
                toggle_panel(app);
            } else {
                show_main(app);
            }
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        if shortcut == &snip_shortcut_handler {
                            if let Err(e) = open_snip(app) {
                                eprintln!("[stash] snip failed: {e}");
                            }
                        } else {
                            toggle_panel(app);
                        }
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
            let blobs_dir = data_dir.join("blobs");
            std::fs::create_dir_all(&blobs_dir).map_err(|e| e.to_string())?;

            let conn = db::open_db(&data_dir.join("stash.db"))?;
            let settings = db::get_settings(&conn);

            app.manage(AppState {
                db: Mutex::new(conn),
                data_dir,
                blobs_dir,
                settings: Mutex::new(settings),
                suppress_hash: Mutex::new(None),
                previous_target: Mutex::new(None),
                snip: Mutex::new(None),
                vault: Mutex::new(VaultSession::new()),
                main_building: AtomicBool::new(false),
                panel_building: AtomicBool::new(false),
                snip_building: AtomicBool::new(false),
                panel_shown_at: Mutex::new(None),
            });

            {
                let state = app.state::<AppState>();
                prune_state(&state);
                let conn = state.db.lock().unwrap();
                let _ = vault::purge_expired_vault_trash(&conn);
            }

            // Register the configured global shortcut, falling back to the default
            // if the stored shortcut is invalid or unavailable.
            {
                let state = app.state::<AppState>();
                let desired = { state.settings.lock().unwrap().hotkey.clone() };
                let desired_ok = validate_hotkey(&desired).is_ok()
                    && app.global_shortcut().register(desired.as_str()).is_ok();
                if !desired_ok {
                    if let Err(e) = app.global_shortcut().register(DEFAULT_HOTKEY) {
                        eprintln!("[stash] failed to register default shortcut: {e}");
                    } else if desired != DEFAULT_HOTKEY {
                        let mut guard = state.settings.lock().unwrap();
                        guard.hotkey = DEFAULT_HOTKEY.to_string();
                        let conn = state.db.lock().unwrap();
                        let _ = db::save_settings(&conn, &guard);
                    }
                }
            }

            // Optional second global shortcut for Snip & Stash.
            if let Err(e) = app.global_shortcut().register(snip_shortcut_setup) {
                eprintln!("[stash] could not register snip shortcut: {e}");
            }

            setup_tray(app)?;

            watcher::spawn_clipboard_watcher(app.handle().clone());
            vault::spawn_vault_auto_lock(app.handle().clone());

            // Autostart (and explicit `--hidden`) boots straight to the tray with
            // zero webviews; windows are created lazily on demand.
            let launched_hidden = std::env::args().any(|arg| arg == "--hidden");
            if !launched_hidden {
                build_main_window(app.handle(), false)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_clips,
            get_clip,
            create_clip,
            update_clip,
            trash_clip,
            restore_clip,
            purge_clip,
            empty_trash,
            clear_history,
            get_clip_image,
            get_clip_thumbnail,
            paste_clip,
            copy_text,
            paste_text,
            show_main_window,
            list_snippets,
            save_snippet,
            delete_snippet,
            list_workspaces,
            save_workspace,
            delete_workspace,
            bulk_import,
            save_export,
            get_target_app,
            ocr_available,
            ocr_clip,
            enrich_clip,
            start_snip,
            get_snip_info,
            finish_snip,
            cancel_snip,
            load_samples,
            unload_samples,
            vault_status,
            vault_setup,
            vault_unlock,
            vault_lock,
            vault_change_passphrase,
            vault_destroy,
            vault_list_items,
            vault_create_item,
            vault_update_item,
            vault_set_pinned,
            vault_trash,
            vault_restore,
            vault_purge,
            vault_empty_trash,
            vault_move_clip,
            vault_paste_item,
            open_vault_in_main,
            get_settings,
            update_settings,
            get_autostart,
            set_autostart,
            show_panel,
            hide_panel,
        ])
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" && !cfg!(debug_assertions) {
                    api.prevent_close();
                    let app = window.app_handle();
                    lock_vault_now(app);
                    destroy_all_windows(app);
                }
            }
            tauri::WindowEvent::Focused(false) => {
                if window.label() == "panel" && window.is_visible().unwrap_or(false) {
                    let app = window.app_handle();
                    let recent = app
                        .state::<AppState>()
                        .panel_shown_at
                        .lock()
                        .unwrap()
                        .map(|t| t.elapsed() < Duration::from_millis(500))
                        .unwrap_or(false);
                    if !recent {
                        hide_panel_window(app);
                    }
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("error while building Stash Desktop");

    // Keep the lightweight tray backend alive when all webview windows are
    // destroyed. Explicit quits (tray -> Quit / app.exit) pass a code and exit.
    app.run(|_app, event| {
        if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
            if code.is_none() && !cfg!(debug_assertions) {
                api.prevent_exit();
            }
        }
    });
}
