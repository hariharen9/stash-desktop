mod db;
mod models;
mod platform;
mod state;
mod watcher;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use models::{Clip, ClipPatch, Settings, Snippet};
use state::AppState;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

fn emit_changed(app: &AppHandle) {
    let _ = app.emit("clips-changed", ());
}

fn remove_blob_if_unreferenced(state: &AppState, blob_path: &str) {
    let conn = state.db.lock().unwrap();
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM clips WHERE blob_path = ?1",
            rusqlite::params![blob_path],
            |r| r.get(0),
        )
        .unwrap_or(0);
    drop(conn);
    if count == 0 {
        let _ = std::fs::remove_file(blob_path);
    }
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
        saved: saved,
        ..Default::default()
    };
    let updated = {
        let conn = state.db.lock().unwrap();
        db::update_clip(&conn, &clip.id, patch)?
    };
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
            *state.suppress_hash.lock().unwrap() = Some(hash);
            clipboard
                .set_image(arboard::ImageData {
                    width: w as usize,
                    height: h as usize,
                    bytes: std::borrow::Cow::Owned(raw),
                })
                .map_err(|e| e.to_string())?;
        }
    } else {
        let text = clip.text.clone();
        let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
        *state.suppress_hash.lock().unwrap() = Some(hash);
        let _ = plain;
        clipboard.set_text(text).map_err(|e| e.to_string())?;
    }
    drop(clipboard);

    {
        let conn = state.db.lock().unwrap();
        let _ = db::mark_used(&conn, &id);
    }
    emit_changed(&app);

    if auto {
        if let Some(panel) = app.get_webview_window("panel") {
            let _ = panel.hide();
        }
        std::thread::sleep(Duration::from_millis(90));
        platform::simulate_paste();
    }
    Ok(())
}

#[tauri::command]
fn copy_text(state: State<'_, AppState>, text: String) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
    *state.suppress_hash.lock().unwrap() = Some(hash);
    clipboard.set_text(text).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn paste_text(
    app: AppHandle,
    state: State<'_, AppState>,
    text: String,
    auto: bool,
) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    let hash = format!("txt:{}", watcher::sha256_hex(text.as_bytes()));
    *state.suppress_hash.lock().unwrap() = Some(hash);
    clipboard.set_text(text).map_err(|e| e.to_string())?;
    drop(clipboard);
    if auto {
        if let Some(panel) = app.get_webview_window("panel") {
            let _ = panel.hide();
        }
        std::thread::sleep(Duration::from_millis(90));
        platform::simulate_paste();
    }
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
fn update_settings(state: State<'_, AppState>, settings: Settings) -> Result<Settings, String> {
    let saved = {
        let conn = state.db.lock().unwrap();
        db::save_settings(&conn, &settings)?
    };
    *state.settings.lock().unwrap() = saved.clone();
    Ok(saved)
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn toggle_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let visible = panel.is_visible().unwrap_or(false);
        if visible {
            let _ = panel.hide();
        } else {
            let _ = panel.center();
            let _ = panel.show();
            let _ = panel.set_focus();
            let _ = panel.emit("panel-shown", ());
        }
    }
}

#[tauri::command]
fn show_panel(app: AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.center();
        let _ = panel.show();
        let _ = panel.set_focus();
        let _ = panel.emit("panel-shown", ());
    }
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

pub fn run() {
    #[cfg(target_os = "macos")]
    let mods = Modifiers::SUPER | Modifiers::SHIFT;
    #[cfg(not(target_os = "macos"))]
    let mods = Modifiers::CONTROL | Modifiers::SHIFT;
    let shortcut = Shortcut::new(Some(mods), Code::Space);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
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

            let old_blobs = db::purge_old_history(&conn, settings.retention_days)?;
            for b in old_blobs {
                let _ = std::fs::remove_file(b);
            }

            app.manage(AppState {
                db: Mutex::new(conn),
                data_dir,
                blobs_dir,
                settings: Mutex::new(settings),
                suppress_hash: Mutex::new(None),
            });

            app.global_shortcut()
                .register(shortcut)
                .map_err(|e| e.to_string())?;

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
