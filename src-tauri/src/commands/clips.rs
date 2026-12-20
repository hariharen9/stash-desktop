use super::{
    clear_suppress, emit_changed, maybe_auto_paste, prune_state, remove_blob_if_unreferenced,
    set_suppress,
};
use crate::db;
use crate::metadata;
use crate::models::{Clip, ClipListQuery, ClipPage, ClipPatch, TargetApp};
use crate::ocr;
use crate::platform;
use crate::state::AppState;
use crate::watcher;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use clipboard_rs::common::RustImage;
use clipboard_rs::{Clipboard, ClipboardContent, ClipboardContext, RustImageData};
use tauri::{AppHandle, State};

#[tauri::command]
pub fn list_clips(
    state: State<'_, AppState>,
    filter: Option<String>,
    tag: Option<String>,
    query: Option<String>,
) -> Result<Vec<Clip>, String> {
    let conn = state.db.lock().unwrap();
    db::list_clips(&conn, filter.as_deref(), tag.as_deref(), query.as_deref())
}

#[tauri::command]
pub fn list_clips_paged(
    state: State<'_, AppState>,
    query: ClipListQuery,
) -> Result<ClipPage, String> {
    let conn = state.db.lock().unwrap();
    db::list_clips_paged(&conn, &query)
}

#[tauri::command]
pub fn get_clip_facets(state: State<'_, AppState>) -> Result<crate::models::ClipFacets, String> {
    let conn = state.db.lock().unwrap();
    db::get_clip_facets(&conn)
}

#[tauri::command]
pub fn get_clip(state: State<'_, AppState>, id: String) -> Result<Option<Clip>, String> {
    let conn = state.db.lock().unwrap();
    db::get_clip(&conn, &id)
}

#[tauri::command]
pub fn create_clip(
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
    let hash_basis = if is_link {
        platform::normalize_url_for_hash(&text)
    } else {
        text.clone()
    };
    let hash = format!("txt:{}", watcher::sha256_hex(hash_basis.as_bytes()));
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
    if settings.enrich_links && is_link && final_clip.title.is_none() {
        metadata::spawn_enrich(app.clone(), final_clip.id.clone(), text);
    }
    prune_state(&state);
    emit_changed(&app);
    Ok(final_clip)
}

#[tauri::command]
pub fn update_clip(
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
pub fn trash_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::trash_clip(&conn, &id)?;
    }
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn restore_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        db::restore_clip(&conn, &id)?;
    }
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn purge_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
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
pub fn empty_trash(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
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
pub fn clear_history(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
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
pub fn get_clip_thumbnail(state: State<'_, AppState>, id: String) -> Option<String> {
    let conn = state.db.lock().unwrap();
    db::get_clip_thumbnail(&conn, &id)
}

#[tauri::command]
pub fn get_clip_image(state: State<'_, AppState>, id: String) -> Result<Option<String>, String> {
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
pub fn paste_clip(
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
            watcher::schedule_sensitive_clear(hash.clone(), settings.sensitive_clear_seconds);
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
pub fn copy_text(state: State<'_, AppState>, text: String) -> Result<(), String> {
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
pub fn paste_text(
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
        watcher::schedule_sensitive_clear(hash, settings.sensitive_clear_seconds);
    }
    maybe_auto_paste(&app, &state, auto);
    Ok(())
}

#[tauri::command]
pub fn get_target_app(state: State<'_, AppState>) -> Option<TargetApp> {
    let guard = state.previous_target.lock().unwrap();
    guard.as_ref().map(|t| TargetApp {
        app: t.app.clone(),
        window: t.window.clone(),
    })
}

#[tauri::command]
pub fn ocr_available() -> bool {
    ocr::available()
}

#[tauri::command]
pub fn ocr_engine() -> String {
    ocr::engine_label().to_string()
}

#[tauri::command]
pub fn ocr_clip(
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
        return Err("No OCR engine available on this system (install Tesseract CLI on Linux)".into());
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
pub fn enrich_clip(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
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
pub fn rename_tag(
    app: AppHandle,
    state: State<'_, AppState>,
    old_tag: String,
    new_tag: String,
) -> Result<usize, String> {
    let updated = {
        let conn = state.db.lock().unwrap();
        db::rename_tag(&conn, &old_tag, &new_tag)?
    };
    emit_changed(&app);
    Ok(updated)
}

#[tauri::command]
pub fn delete_tag(
    app: AppHandle,
    state: State<'_, AppState>,
    tag: String,
) -> Result<usize, String> {
    let updated = {
        let conn = state.db.lock().unwrap();
        db::delete_tag(&conn, &tag)?
    };
    emit_changed(&app);
    Ok(updated)
}
