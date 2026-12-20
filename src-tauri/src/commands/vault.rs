use super::{
    clear_suppress, emit_changed, maybe_auto_paste, remove_blob_if_unreferenced, set_suppress,
};
use crate::db;
use crate::models::{VaultItem, VaultItemPatch, VaultStatus};
use crate::state::AppState;
use crate::vault;
use crate::watcher;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use clipboard_rs::common::RustImage;
use clipboard_rs::{Clipboard, ClipboardContent, ClipboardContext, RustImageData};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager, State};
use zeroize::Zeroize;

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

pub(crate) fn lock_vault_now(app: &AppHandle) {
    let state = app.state::<AppState>();
    let mut session = state.vault.lock().unwrap();
    if session.is_unlocked() {
        session.clear();
        let _ = app.emit("vault-locked", ());
        let _ = app.emit("vault-changed", ());
    }
}

#[tauri::command]
pub fn vault_status(state: State<'_, AppState>) -> VaultStatus {
    vault_status_inner(&state)
}

#[tauri::command]
pub fn vault_setup(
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
pub fn vault_unlock(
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
pub fn vault_lock(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut session = state.vault.lock().unwrap();
        session.clear();
    }
    let _ = app.emit("vault-locked", ());
    emit_vault_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn vault_change_passphrase(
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
pub fn vault_destroy(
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
pub fn vault_list_items(state: State<'_, AppState>) -> Result<Vec<VaultItem>, String> {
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
pub fn vault_create_item(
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
    let (meta_ct, meta_iv) = vault::encrypt_meta_payload(&dek, &payload)?;
    dek.zeroize();
    let now = db::now_ms();
    let item = {
        let conn = state.db.lock().unwrap();
        let id = vault::insert_vault_item(
            &conn,
            &ciphertext,
            &iv,
            Some(&meta_ct),
            Some(&meta_iv),
            false,
            now,
        )?;
        let row = vault::get_vault_item_row(&conn, &id)?
            .ok_or_else(|| "Vault item missing after insert".to_string())?;
        vault::payload_to_item(&row, payload)
    };
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(item)
}

#[tauri::command]
pub fn vault_update_item(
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
    let (meta_ct, meta_iv) = vault::encrypt_meta_payload(&dek, &payload)?;
    dek.zeroize();
    let item = {
        let conn = state.db.lock().unwrap();
        vault::update_vault_item_cipher(
            &conn,
            &id,
            &ciphertext,
            &iv,
            Some(&meta_ct),
            Some(&meta_iv),
        )?;
        let updated_row = vault::get_vault_item_row(&conn, &id)?
            .ok_or_else(|| "Vault item not found".to_string())?;
        vault::payload_to_item(&updated_row, vault::make_meta_payload(&payload))
    };
    touch_vault(&state);
    emit_vault_changed(&app);
    Ok(item)
}

#[tauri::command]
pub fn vault_set_pinned(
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
pub fn vault_trash(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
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
pub fn vault_restore(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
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
pub fn vault_purge(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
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
pub fn vault_empty_trash(app: AppHandle, state: State<'_, AppState>) -> Result<usize, String> {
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
pub fn vault_move_clip(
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
    let (meta_ct, meta_iv) = vault::encrypt_meta_payload(&dek, &payload)?;
    dek.zeroize();
    let (item, blob_path) = {
        let conn = state.db.lock().unwrap();
        let id = vault::insert_vault_item(
            &conn,
            &ciphertext,
            &iv,
            Some(&meta_ct),
            Some(&meta_iv),
            clip.pinned,
            clip.created_at,
        )?;
        let row = vault::get_vault_item_row(&conn, &id)?
            .ok_or_else(|| "Vault item missing after move".to_string())?;
        let blob = db::purge_clip(&conn, &clip_id)?;
        (vault::payload_to_item(&row, vault::make_meta_payload(&payload)), blob)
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
pub fn vault_get_item_image(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<String>, String> {
    let mut dek = current_vault_dek(&state)?;
    let row = {
        let conn = state.db.lock().unwrap();
        vault::get_vault_item_row(&conn, &id)?.ok_or_else(|| "Vault item not found".to_string())?
    };
    let payload = vault::decrypt_payload(&dek, &row.ciphertext, &row.iv)?;
    dek.zeroize();
    touch_vault(&state);
    Ok(payload
        .image_base64
        .map(|b64| format!("data:image/png;base64,{b64}")))
}

#[tauri::command]
pub fn vault_paste_item(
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
            watcher::schedule_sensitive_clear(hash, settings.sensitive_clear_seconds);
        }
    }
    drop(clipboard);
    touch_vault(&state);
    maybe_auto_paste(&app, &state, auto);
    Ok(())
}

#[tauri::command]
pub fn open_vault_in_main(app: AppHandle) {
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
        let res = crate::build_main_window(&app, true);
        app.state::<AppState>()
            .main_building
            .store(false, Ordering::SeqCst);
        if let Err(e) = res {
            eprintln!("[stash] failed to create main window: {e}");
        }
    });
}
