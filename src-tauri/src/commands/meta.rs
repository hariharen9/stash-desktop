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

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let s = v.trim().trim_start_matches(['v', 'V']);
    let core = s.split(['-', '+']).next().unwrap_or(s);
    let mut parts = core.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
pub fn check_for_updates() -> Result<crate::models::UpdateInfo, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let url = "https://api.github.com/repos/hariharen9/stash-desktop/releases/latest";
    let resp = ureq::get(url)
        .set("User-Agent", &format!("stash-desktop/{current}"))
        .set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(6))
        .call()
        .map_err(|e| format!("Could not check for updates: {e}"))?;
    let json: serde_json::Value = resp
        .into_json()
        .map_err(|e| format!("Invalid update response: {e}"))?;
    let tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(&current);
    let latest = tag.trim_start_matches(['v', 'V']).to_string();
    let update_available = parse_semver(&latest) > parse_semver(&current);
    let release_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/hariharen9/stash-desktop/releases/latest")
        .to_string();
    let release_notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let published_at = json
        .get("published_at")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    Ok(crate::models::UpdateInfo {
        current_version: current,
        latest_version: latest,
        update_available,
        release_url,
        release_notes,
        published_at,
    })
}

#[tauri::command]
pub fn create_encrypted_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<crate::backup::BackupSummary, String> {
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    let dest = crate::backup::default_backup_path(&dir);
    let conn = state.db.lock().unwrap();
    crate::backup::create_backup(&conn, &state.blobs_dir, &dest, &passphrase)
}

#[tauri::command]
pub fn restore_encrypted_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    passphrase: String,
) -> Result<usize, String> {
    let archive_path = std::path::Path::new(&path);
    let (new_conn, restored_blobs) = {
        let mut conn = state.db.lock().unwrap();
        let (new_conn, blob_count) = crate::backup::restore_backup(
            archive_path,
            &state.data_dir,
            &state.blobs_dir,
            &passphrase,
        )?;
        *conn = new_conn;
        // Return a placeholder count cleanly by not moving twice
        ((), blob_count)
    };
    let _ = new_conn;
    // Lock vault session after replacing DB so stale keys are wiped
    state.vault.lock().unwrap().clear();
    emit_meta_changed(&app);
    emit_changed(&app);
    Ok(restored_blobs)
}

#[tauri::command]
pub fn list_backup_files(app: AppHandle) -> Result<Vec<crate::backup::BackupFileEntry>, String> {
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    Ok(crate::backup::list_backups_in_dir(&dir))
}
