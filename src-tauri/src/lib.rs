mod db;
mod models;
mod platform;
mod state;
mod watcher;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use models::{Clip, ClipPatch, Settings, Snippet};
use state::AppState;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const DEFAULT_HOTKEY: &str = "CmdOrCtrl+Shift+Space";

fn emit_changed(app: &AppHandle) {
    let _ = app.emit("clips-changed", ());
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
    let sensitive = platform::is_sensitive(&text);
    let kind = kind
        .filter(|k| !k.is_empty())
        .unwrap_or_else(|| platform::detect_kind(&text));
    let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
    let new = db::NewClip {
        kind,
        size_bytes: text.len() as i64,
        text,
        title: title.filter(|t| !t.trim().is_empty()),
        html: None,
        blob_path: None,
        thumb_data: None,
        image_width: None,
        image_height: None,
        source_app: Some("Stash".into()),
        source_window: None,
        sensitive,
        content_hash: hash,
    };
    let (clip, _) = {
        let conn = state.db.lock().unwrap();
        db::insert_or_bump_clip(&conn, new)?
    };
    let patch = ClipPatch {
        tags: Some(tags),
        note: note.filter(|n| !n.trim().is_empty()),
        saved,
        ..Default::default()
    };
    let updated = {
        let conn = state.db.lock().unwrap();
        db::update_clip(&conn, &clip.id, patch)?
    };
    prune_state(&state);
    emit_changed(&app);
    Ok(updated.unwrap_or(clip))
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
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.hide();
    }
    let previous = { state.previous_window.lock().unwrap().take() };
    if let Some(hwnd) = previous {
        platform::focus_window(hwnd);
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

    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    if clip.kind == "image" {
        if let Some(path) = &clip.blob_path {
            let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
            let img = image::load_from_memory(&bytes)
                .map_err(|e| e.to_string())?
                .to_rgba8();
            let (w, h) = img.dimensions();
            let raw = img.into_raw();
            let hash = format!("img:{}", watcher::sha256_hex(&raw));
            set_suppress(&state, hash);
            let res = clipboard.set_image(arboard::ImageData {
                width: w as usize,
                height: h as usize,
                bytes: std::borrow::Cow::Owned(raw),
            });
            if let Err(e) = res {
                clear_suppress(&state);
                return Err(e.to_string());
            }
        }
    } else {
        let text = clip.text.clone();
        let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
        set_suppress(&state, hash.clone());
        let _ = plain;
        if let Err(e) = clipboard.set_text(text) {
            clear_suppress(&state);
            return Err(e.to_string());
        }
        if clip.sensitive && settings.auto_clear_sensitive {
            watcher::schedule_sensitive_clear(hash);
        }
    }
    drop(clipboard);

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
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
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
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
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
    emit_changed(&app);
    Ok(res)
}

#[tauri::command]
fn delete_snippet(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::delete_snippet(&conn, &id)?;
    }
    emit_changed(&app);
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

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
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

    // Horizontally centered on the cursor; vertically below it unless that would
    // overflow the monitor, in which case place it above.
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
    if let Some(panel) = app.get_webview_window("panel") {
        let state = app.state::<AppState>();
        *state.previous_window.lock().unwrap() = platform::foreground_hwnd();
        position_panel(&panel);
        let _ = panel.show();
        let _ = panel.set_focus();
        let _ = panel.emit("panel-shown", ());
    }
}

fn toggle_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let visible = panel.is_visible().unwrap_or(false);
        if visible {
            let _ = panel.hide();
        } else {
            show_panel_now(app);
        }
    }
}

#[tauri::command]
fn show_panel(app: AppHandle) {
    show_panel_now(&app);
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
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_panel(app);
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
                previous_window: Mutex::new(None),
            });

            {
                let state = app.state::<AppState>();
                prune_state(&state);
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

            setup_tray(app)?;

            watcher::spawn_clipboard_watcher(app.handle().clone());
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
            paste_clip,
            copy_text,
            paste_text,
            show_main_window,
            list_snippets,
            save_snippet,
            delete_snippet,
            get_settings,
            update_settings,
            get_autostart,
            set_autostart,
            show_panel,
        ])
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" && !cfg!(debug_assertions) {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
            tauri::WindowEvent::Focused(false) => {
                if window.label() == "panel" {
                    let _ = window.hide();
                }
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while running Stash Desktop");
}
