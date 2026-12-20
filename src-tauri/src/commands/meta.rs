use super::{emit_changed, emit_meta_changed, prune_state};
use crate::db;
use crate::metadata;
use crate::models::{ImportItem, ImportResult, Snippet, Workspace};
use crate::seed;
use crate::state::AppState;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    crate::show_main(&app);
}

#[tauri::command]
pub fn show_panel(app: AppHandle) {
    crate::show_panel_now(&app);
}

#[tauri::command]
pub fn hide_panel(app: AppHandle) {
    crate::hide_panel_window(&app);
}

#[tauri::command]
pub fn list_snippets(state: State<'_, AppState>) -> Result<Vec<Snippet>, String> {
    let conn = state.db.lock().unwrap();
    db::list_snippets(&conn)
}

#[tauri::command]
pub fn save_snippet(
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
pub fn delete_snippet(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::delete_snippet(&conn, &id)?;
    }
    emit_meta_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn list_workspaces(state: State<'_, AppState>) -> Result<Vec<Workspace>, String> {
    let conn = state.db.lock().unwrap();
    db::list_workspaces(&conn)
}

#[tauri::command]
pub fn save_workspace(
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
pub fn delete_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::delete_workspace(&conn, &id)?;
    }
    emit_meta_changed(&app);
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn bulk_import(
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
pub fn save_export(app: AppHandle, filename: String, content: String) -> Result<String, String> {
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
pub fn load_samples(app: AppHandle, state: State<'_, AppState>) -> Result<usize, String> {
    let count = seed::load_samples(&app, &state)?;
    emit_meta_changed(&app);
    emit_changed(&app);
    Ok(count)
}

#[tauri::command]
pub fn unload_samples(app: AppHandle, state: State<'_, AppState>) -> Result<usize, String> {
    let count = seed::unload_samples(&state)?;
    emit_meta_changed(&app);
    emit_changed(&app);
    Ok(count)
}

#[tauri::command]
pub fn open_file_path(app: AppHandle, path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if !p.exists() {
        return Err("File no longer exists at that path".into());
    }
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reveal_file_path(app: AppHandle, path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if !p.exists() {
        return Err("File no longer exists at that path".into());
    }
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| e.to_string())
}
