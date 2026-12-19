use super::{emit_changed, prune_state};
use crate::db;
use crate::models::Settings;
use crate::state::AppState;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub(crate) const DEFAULT_HOTKEY: &str = "CmdOrCtrl+Shift+Space";

pub(crate) fn validate_hotkey(hotkey: &str) -> Result<String, String> {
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
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
pub fn update_settings(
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
pub fn get_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())?;
    } else {
        manager.disable().map_err(|e| e.to_string())?;
    }
    manager.is_enabled().map_err(|e| e.to_string())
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
