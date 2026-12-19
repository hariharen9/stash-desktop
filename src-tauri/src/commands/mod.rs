pub mod clips;
pub mod meta;
pub mod settings;
pub mod snip;
pub mod vault;

use crate::db;
use crate::platform;
use crate::state::AppState;
use crate::watcher;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub(crate) fn emit_changed(app: &AppHandle) {
    let _ = app.emit("clips-changed", ());
}

pub(crate) fn emit_meta_changed(app: &AppHandle) {
    let _ = app.emit("meta-changed", ());
}

pub(crate) fn set_suppress(state: &AppState, hash: String) {
    *state.suppress_hash.lock().unwrap() = Some((hash, Instant::now()));
}

pub(crate) fn clear_suppress(state: &AppState) {
    *state.suppress_hash.lock().unwrap() = None;
}

pub(crate) fn remove_blob_if_unreferenced(state: &AppState, blob_path: &str) {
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

pub(crate) fn maybe_auto_paste(app: &AppHandle, state: &AppState, auto: bool) {
    if !auto {
        return;
    }
    crate::hide_panel_window(app);
    let previous = { state.previous_target.lock().unwrap().take() };
    if let Some(target) = previous {
        if let Some(hwnd) = target.hwnd {
            platform::focus_window(hwnd);
        }
    }
    std::thread::sleep(Duration::from_millis(150));
    platform::simulate_paste();
}
