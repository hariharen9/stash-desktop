use crate::db;
use crate::models::{Clip, VaultItem, VaultPayload};
use crate::platform;
use crate::state::AppState;
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use rand::rngs::OsRng;
use rand::RngCore;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;
use zeroize::Zeroize;

pub const VERIFIER_TEXT: &str = "stash-vault-v1";
#[allow(dead_code)]
pub const AUTO_LOCK_SECS: u64 = 5 * 60;
pub const VAULT_TRASH_DAYS: i64 = 30;
const SALT_BYTES: usize = 16;
const DEK_BYTES: usize = 32;
const IV_BYTES: usize = 12;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct KdfParams {
    pub m: u32,
    pub t: u32,
    pub p: u32,
    #[serde(rename = "hashLen")]
    pub hash_len: u32,
}

impl Default for KdfParams {
    fn default() -> Self {
        Self {
            m: 65536,
            t: 3,
            p: 1,
            hash_len: 32,
        }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VaultMaterial {
    pub kdf: String,
    pub kdf_salt: String,
    pub kdf_params: String,
    pub wrapped_dek: String,
    pub wrapped_dek_iv: String,
    pub verifier_ciphertext: String,
    pub verifier_iv: String,
}

pub struct VaultRow {
    #[allow(dead_code)]
    pub kdf: String,
    pub kdf_salt: String,
    pub kdf_params: String,
    pub wrapped_dek: String,
    pub wrapped_dek_iv: String,
    pub verifier_ciphertext: String,
    pub verifier_iv: String,
}

pub struct VaultItemRow {
    pub id: String,
    pub ciphertext: String,
    pub iv: String,
    pub meta_ciphertext: Option<String>,
    pub meta_iv: Option<String>,
    pub pinned: bool,
    pub trashed_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

fn random_bytes(len: usize) -> Vec<u8> {
    let mut buf = vec![0u8; len];
    OsRng.fill_bytes(&mut buf);
    buf
}

fn derive_kek(passphrase: &str, salt: &[u8], params: &KdfParams) -> Result<[u8; 32], String> {
    let argon_params = Params::new(params.m, params.t, params.p, Some(params.hash_len as usize))
        .map_err(|e| format!("Invalid KDF params: {e}"))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, argon_params);
    let mut out = [0u8; 32];
    argon
        .hash_password_into(passphrase.as_bytes(), salt, &mut out)
        .map_err(|e| format!("Key derivation failed: {e}"))?;
    Ok(out)
}

fn encrypt_aes(key: &[u8], plain: &[u8]) -> Result<(Vec<u8>, [u8; IV_BYTES]), String> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let mut iv = [0u8; IV_BYTES];
    OsRng.fill_bytes(&mut iv);
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&iv), plain)
        .map_err(|e| format!("Encryption failed: {e}"))?;
    Ok((ciphertext, iv))
}

fn decrypt_aes(key: &[u8], ciphertext: &[u8], iv: &[u8]) -> Result<Vec<u8>, String> {
    if iv.len() != IV_BYTES {
        return Err("Invalid IV length".into());
    }
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    cipher
        .decrypt(Nonce::from_slice(iv), ciphertext)
        .map_err(|_| "Wrong passphrase or corrupted vault data".to_string())
}

pub fn create_material_with_params(
    passphrase: &str,
    params: KdfParams,
) -> Result<(VaultMaterial, Vec<u8>), String> {
    let salt = random_bytes(SALT_BYTES);
    let params_json = serde_json::to_string(&params).map_err(|e| e.to_string())?;
    let mut kek = derive_kek(passphrase, &salt, &params)?;
    let dek = random_bytes(DEK_BYTES);
    let (wrapped, wrapped_iv) = encrypt_aes(&kek, &dek)?;
    let (verifier, verifier_iv) = encrypt_aes(&kek, VERIFIER_TEXT.as_bytes())?;
    kek.zeroize();
    Ok((
        VaultMaterial {
            kdf: "argon2id".into(),
            kdf_salt: STANDARD.encode(&salt),
            kdf_params: params_json,
            wrapped_dek: STANDARD.encode(&wrapped),
            wrapped_dek_iv: STANDARD.encode(&wrapped_iv),
            verifier_ciphertext: STANDARD.encode(&verifier),
            verifier_iv: STANDARD.encode(&verifier_iv),
        },
        dek,
    ))
}

pub fn create_material(passphrase: &str) -> Result<(VaultMaterial, Vec<u8>), String> {
    create_material_with_params(passphrase, KdfParams::default())
}

pub fn unwrap_dek(passphrase: &str, row: &VaultRow) -> Result<Vec<u8>, String> {
    let params: KdfParams =
        serde_json::from_str(&row.kdf_params).map_err(|e| format!("Invalid KDF params: {e}"))?;
    let salt = STANDARD
        .decode(&row.kdf_salt)
        .map_err(|e| format!("Invalid salt: {e}"))?;
    let mut kek = derive_kek(passphrase, &salt, &params)?;
    let verifier_iv = STANDARD
        .decode(&row.verifier_iv)
        .map_err(|e| e.to_string())?;
    let verifier_ct = STANDARD
        .decode(&row.verifier_ciphertext)
        .map_err(|e| e.to_string())?;
    let verified = decrypt_aes(&kek, &verifier_ct, &verifier_iv);
    let result = match verified {
        Ok(plain) if plain == VERIFIER_TEXT.as_bytes() => {
            let wrapped_iv = STANDARD
                .decode(&row.wrapped_dek_iv)
                .map_err(|e| e.to_string())?;
            let wrapped_ct = STANDARD
                .decode(&row.wrapped_dek)
                .map_err(|e| e.to_string())?;
            decrypt_aes(&kek, &wrapped_ct, &wrapped_iv)
        }
        _ => Err("Wrong passphrase".to_string()),
    };
    kek.zeroize();
    result
}

pub fn rewrap_dek(dek: &[u8], new_passphrase: &str) -> Result<VaultMaterial, String> {
    if dek.len() != DEK_BYTES {
        return Err("Invalid DEK".into());
    }
    let params = KdfParams::default();
    let salt = random_bytes(SALT_BYTES);
    let params_json = serde_json::to_string(&params).map_err(|e| e.to_string())?;
    let mut kek = derive_kek(new_passphrase, &salt, &params)?;
    let (wrapped, wrapped_iv) = encrypt_aes(&kek, dek)?;
    let (verifier, verifier_iv) = encrypt_aes(&kek, VERIFIER_TEXT.as_bytes())?;
    kek.zeroize();
    Ok(VaultMaterial {
        kdf: "argon2id".into(),
        kdf_salt: STANDARD.encode(&salt),
        kdf_params: params_json,
        wrapped_dek: STANDARD.encode(&wrapped),
        wrapped_dek_iv: STANDARD.encode(&wrapped_iv),
        verifier_ciphertext: STANDARD.encode(&verifier),
        verifier_iv: STANDARD.encode(&verifier_iv),
    })
}

pub fn encrypt_payload(dek: &[u8], payload: &VaultPayload) -> Result<(String, String), String> {
    let json = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let (ct, iv) = encrypt_aes(dek, &json)?;
    Ok((STANDARD.encode(ct), STANDARD.encode(iv)))
}

/// Build a lightweight metadata payload suitable for encrypted list views.
/// Full-resolution image bytes are replaced with a compact 320px PNG thumbnail
/// so `vault_list_items` never decrypts or transfers multi-MB image blobs.
pub fn make_meta_payload(payload: &VaultPayload) -> VaultPayload {
    let mut meta = payload.clone();
    if let Some(b64) = &payload.image_base64 {
        let thumb_b64 = STANDARD
            .decode(b64)
            .ok()
            .and_then(|bytes| image::load_from_memory(&bytes).ok())
            .and_then(|img| crate::watcher::thumbnail_data_url(&img.to_rgba8()))
            .and_then(|url| url.strip_prefix("data:image/png;base64,").map(String::from));
        meta.image_base64 = thumb_b64;
    }
    meta
}

pub fn encrypt_meta_payload(
    dek: &[u8],
    payload: &VaultPayload,
) -> Result<(String, String), String> {
    let meta = make_meta_payload(payload);
    encrypt_payload(dek, &meta)
}

pub fn decrypt_payload(dek: &[u8], ciphertext: &str, iv: &str) -> Result<VaultPayload, String> {
    let ct = STANDARD.decode(ciphertext).map_err(|e| e.to_string())?;
    let iv = STANDARD.decode(iv).map_err(|e| e.to_string())?;
    let plain = decrypt_aes(dek, &ct, &iv)?;
    serde_json::from_slice::<VaultPayload>(&plain)
        .map_err(|e| format!("Invalid vault payload: {e}"))
}

pub fn payload_to_item(row: &VaultItemRow, payload: VaultPayload) -> VaultItem {
    let thumb_data = payload
        .image_base64
        .as_ref()
        .map(|b64| format!("data:image/png;base64,{b64}"));
    VaultItem {
        id: row.id.clone(),
        kind: payload.kind,
        text: payload.text,
        title: payload.title,
        description: payload.description,
        site_name: payload.site_name,
        thumbnail_url: payload.thumbnail_url,
        favicon_url: payload.favicon_url,
        html: payload.html,
        rtf: payload.rtf,
        files: payload.files,
        thumb_data,
        image_width: payload.image_width,
        image_height: payload.image_height,
        ocr_text: payload.ocr_text,
        tags: payload.tags,
        note: payload.note,
        status: payload.status,
        sensitive: payload.sensitive,
        source_app: payload.source_app,
        source_window: payload.source_window,
        pinned: row.pinned,
        created_at: row.created_at,
        updated_at: row.updated_at,
        trashed_at: row.trashed_at,
    }
}

pub fn payload_from_clip(clip: &Clip, image_base64: Option<String>) -> VaultPayload {
    VaultPayload {
        v: 1,
        kind: clip.kind.clone(),
        text: clip.text.clone(),
        title: clip.title.clone(),
        description: clip.description.clone(),
        site_name: clip.site_name.clone(),
        thumbnail_url: clip.thumbnail_url.clone(),
        favicon_url: clip.favicon_url.clone(),
        html: clip.html.clone(),
        rtf: clip.rtf.clone(),
        files: clip.files.clone(),
        image_base64,
        image_width: clip.image_width,
        image_height: clip.image_height,
        ocr_text: clip.ocr_text.clone(),
        tags: clip.tags.clone(),
        note: clip.note.clone(),
        status: clip.status.clone(),
        sensitive: clip.sensitive,
        source_app: clip.source_app.clone(),
        source_window: clip.source_window.clone(),
    }
}

pub fn new_text_payload(
    text: String,
    kind: Option<String>,
    title: Option<String>,
    tags: Vec<String>,
    note: Option<String>,
) -> VaultPayload {
    let kind = kind
        .filter(|k| !k.is_empty())
        .unwrap_or_else(|| platform::detect_kind(&text));
    let sensitive = platform::is_sensitive(&text);
    VaultPayload {
        v: 1,
        kind,
        text,
        title: title.filter(|t| !t.trim().is_empty()),
        description: None,
        site_name: None,
        thumbnail_url: None,
        favicon_url: None,
        html: None,
        rtf: None,
        files: Vec::new(),
        image_base64: None,
        image_width: None,
        image_height: None,
        ocr_text: None,
        tags: db::clean_tags(tags),
        note: note.filter(|n| !n.trim().is_empty()),
        status: None,
        sensitive,
        source_app: Some("Vault".into()),
        source_window: None,
    }
}

// ---------- Vault database helpers ----------

pub fn vault_exists(conn: &Connection) -> bool {
    conn.query_row("SELECT COUNT(*) FROM vault", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0)
        > 0
}

pub fn get_vault_row(conn: &Connection) -> Result<Option<VaultRow>, String> {
    conn.query_row(
        "SELECT kdf, kdf_salt, kdf_params, wrapped_dek, wrapped_dek_iv, verifier_ciphertext, verifier_iv FROM vault WHERE id = 1",
        [],
        |r| {
            Ok(VaultRow {
                kdf: r.get(0)?,
                kdf_salt: r.get(1)?,
                kdf_params: r.get(2)?,
                wrapped_dek: r.get(3)?,
                wrapped_dek_iv: r.get(4)?,
                verifier_ciphertext: r.get(5)?,
                verifier_iv: r.get(6)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn insert_vault_row(conn: &Connection, material: &VaultMaterial) -> Result<(), String> {
    let now = db::now_ms();
    conn.execute(
        "INSERT INTO vault (id, kdf, kdf_salt, kdf_params, wrapped_dek, wrapped_dek_iv, verifier_ciphertext, verifier_iv, created_at, updated_at) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![
            material.kdf,
            material.kdf_salt,
            material.kdf_params,
            material.wrapped_dek,
            material.wrapped_dek_iv,
            material.verifier_ciphertext,
            material.verifier_iv,
            now,
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update_vault_material(conn: &Connection, material: &VaultMaterial) -> Result<(), String> {
    conn.execute(
        "UPDATE vault SET kdf = ?1, kdf_salt = ?2, kdf_params = ?3, wrapped_dek = ?4, wrapped_dek_iv = ?5, verifier_ciphertext = ?6, verifier_iv = ?7, updated_at = ?8 WHERE id = 1",
        params![
            material.kdf,
            material.kdf_salt,
            material.kdf_params,
            material.wrapped_dek,
            material.wrapped_dek_iv,
            material.verifier_ciphertext,
            material.verifier_iv,
            db::now_ms(),
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_vault(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM vault_items", [])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM vault WHERE id = 1", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn vault_counts(conn: &Connection) -> (usize, usize) {
    let active: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM vault_items WHERE trashed_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let trashed: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM vault_items WHERE trashed_at IS NOT NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    (active as usize, trashed as usize)
}

pub fn insert_vault_item(
    conn: &Connection,
    ciphertext: &str,
    iv: &str,
    meta_ciphertext: Option<&str>,
    meta_iv: Option<&str>,
    pinned: bool,
    created_at: i64,
) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    let now = db::now_ms();
    conn.execute(
        "INSERT INTO vault_items (id, ciphertext, iv, meta_ciphertext, meta_iv, pinned, trashed_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)",
        params![
            id,
            ciphertext,
            iv,
            meta_ciphertext,
            meta_iv,
            if pinned { 1 } else { 0 },
            created_at,
            now,
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

fn row_to_vault_item_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<VaultItemRow> {
    Ok(VaultItemRow {
        id: r.get(0)?,
        ciphertext: r.get(1)?,
        iv: r.get(2)?,
        meta_ciphertext: r.get(3)?,
        meta_iv: r.get(4)?,
        pinned: r.get::<_, i64>(5)? != 0,
        trashed_at: r.get(6)?,
        created_at: r.get(7)?,
        updated_at: r.get(8)?,
    })
}

pub fn list_vault_rows(conn: &Connection) -> Result<Vec<VaultItemRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, ciphertext, iv, meta_ciphertext, meta_iv, pinned, trashed_at, created_at, updated_at FROM vault_items ORDER BY pinned DESC, updated_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], row_to_vault_item_row)
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_vault_item_row(conn: &Connection, id: &str) -> Result<Option<VaultItemRow>, String> {
    conn.query_row(
        "SELECT id, ciphertext, iv, meta_ciphertext, meta_iv, pinned, trashed_at, created_at, updated_at FROM vault_items WHERE id = ?1",
        params![id],
        row_to_vault_item_row,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn update_vault_item_cipher(
    conn: &Connection,
    id: &str,
    ciphertext: &str,
    iv: &str,
    meta_ciphertext: Option<&str>,
    meta_iv: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "UPDATE vault_items SET ciphertext = ?1, iv = ?2, meta_ciphertext = ?3, meta_iv = ?4, updated_at = ?5 WHERE id = ?6",
        params![ciphertext, iv, meta_ciphertext, meta_iv, db::now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn set_vault_pinned(conn: &Connection, id: &str, pinned: bool) -> Result<(), String> {
    conn.execute(
        "UPDATE vault_items SET pinned = ?1, updated_at = ?2 WHERE id = ?3",
        params![if pinned { 1 } else { 0 }, db::now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn trash_vault_item(conn: &Connection, id: &str) -> Result<(), String> {
    let now = db::now_ms();
    conn.execute(
        "UPDATE vault_items SET trashed_at = ?1, updated_at = ?1 WHERE id = ?2",
        params![now, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn restore_vault_item(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE vault_items SET trashed_at = NULL, updated_at = ?1 WHERE id = ?2",
        params![db::now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn purge_vault_item(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM vault_items WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn empty_vault_trash(conn: &Connection) -> Result<usize, String> {
    let removed = conn
        .execute("DELETE FROM vault_items WHERE trashed_at IS NOT NULL", [])
        .map_err(|e| e.to_string())?;
    Ok(removed)
}

pub fn purge_expired_vault_trash(conn: &Connection) -> Result<usize, String> {
    let cutoff = db::now_ms() - VAULT_TRASH_DAYS * 86_400_000;
    let removed = conn
        .execute(
            "DELETE FROM vault_items WHERE trashed_at IS NOT NULL AND trashed_at < ?1",
            params![cutoff],
        )
        .map_err(|e| e.to_string())?;
    Ok(removed)
}

pub fn decrypt_all_rows(conn: &Connection, dek: &[u8]) -> Result<Vec<VaultItem>, String> {
    let rows = list_vault_rows(conn)?;
    let mut out = Vec::new();
    for row in rows {
        let payload = if let (Some(mct), Some(miv)) = (&row.meta_ciphertext, &row.meta_iv) {
            decrypt_payload(dek, mct, miv)
        } else {
            decrypt_payload(dek, &row.ciphertext, &row.iv).map(|p| make_meta_payload(&p))
        };
        if let Ok(payload) = payload {
            out.push(payload_to_item(&row, payload));
        }
    }
    Ok(out)
}

pub fn spawn_vault_auto_lock(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(15));
        let state = app.state::<AppState>();
        let idle_mins = {
            state
                .settings
                .lock()
                .unwrap()
                .vault_auto_lock_minutes
                .clamp(1, 240) as u64
        };
        let mut session = state.vault.lock().unwrap();
        if session.is_unlocked() {
            let idle = session.last_activity.elapsed() >= Duration::from_secs(idle_mins * 60);
            let screen_locked = platform::is_screen_locked();
            if idle || screen_locked {
                session.clear();
                drop(session);
                let _ = app.emit("vault-locked", ());
                let _ = app.emit("vault-changed", ());
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn fast_params() -> KdfParams {
        KdfParams {
            m: 4096,
            t: 1,
            p: 1,
            hash_len: 32,
        }
    }

    #[test]
    fn crypto_roundtrip_and_wrong_passphrase() {
        let (material, dek) = create_material_with_params("correct horse", fast_params()).unwrap();
        let row = VaultRow {
            kdf: material.kdf.clone(),
            kdf_salt: material.kdf_salt.clone(),
            kdf_params: material.kdf_params.clone(),
            wrapped_dek: material.wrapped_dek.clone(),
            wrapped_dek_iv: material.wrapped_dek_iv.clone(),
            verifier_ciphertext: material.verifier_ciphertext.clone(),
            verifier_iv: material.verifier_iv.clone(),
        };
        let unwrapped = unwrap_dek("correct horse", &row).unwrap();
        assert_eq!(unwrapped, dek);
        assert!(unwrap_dek("wrong passphrase", &row).is_err());

        let payload = VaultPayload {
            v: 1,
            kind: "text".into(),
            text: "top secret".into(),
            tags: vec!["secret".into()],
            ..Default::default()
        };
        let (ct, iv) = encrypt_payload(&dek, &payload).unwrap();
        assert!(!ct.contains("top secret"));
        let decrypted = decrypt_payload(&dek, &ct, &iv).unwrap();
        assert_eq!(decrypted.text, "top secret");
        assert_eq!(decrypted.tags, vec!["secret"]);
    }

    #[test]
    fn rewrap_keeps_same_dek() {
        let (material, dek) = create_material_with_params("old pass", fast_params()).unwrap();
        let row = VaultRow {
            kdf: material.kdf.clone(),
            kdf_salt: material.kdf_salt.clone(),
            kdf_params: material.kdf_params.clone(),
            wrapped_dek: material.wrapped_dek.clone(),
            wrapped_dek_iv: material.wrapped_dek_iv.clone(),
            verifier_ciphertext: material.verifier_ciphertext.clone(),
            verifier_iv: material.verifier_iv.clone(),
        };
        assert_eq!(unwrap_dek("old pass", &row).unwrap(), dek);
        // Rewrap with default (production) params to verify new passphrase works.
        let rewrapped = rewrap_dek(&dek, "new pass").unwrap();
        let new_row = VaultRow {
            kdf: rewrapped.kdf.clone(),
            kdf_salt: rewrapped.kdf_salt.clone(),
            kdf_params: rewrapped.kdf_params.clone(),
            wrapped_dek: rewrapped.wrapped_dek.clone(),
            wrapped_dek_iv: rewrapped.wrapped_dek_iv.clone(),
            verifier_ciphertext: rewrapped.verifier_ciphertext.clone(),
            verifier_iv: rewrapped.verifier_iv.clone(),
        };
        assert!(unwrap_dek("old pass", &new_row).is_err());
        assert_eq!(unwrap_dek("new pass", &new_row).unwrap(), dek);
    }

    #[test]
    fn vault_db_crud_and_trash_purge() {
        let conn = db::open_db(Path::new(":memory:")).unwrap();
        assert!(!vault_exists(&conn));
        let (material, dek) = create_material_with_params("pass1234", fast_params()).unwrap();
        insert_vault_row(&conn, &material).unwrap();
        assert!(vault_exists(&conn));

        let payload = VaultPayload {
            v: 1,
            kind: "text".into(),
            text: "private note".into(),
            ..Default::default()
        };
        let (ct, iv) = encrypt_payload(&dek, &payload).unwrap();
        let id = insert_vault_item(&conn, &ct, &iv, Some(&ct), Some(&iv), false, db::now_ms()).unwrap();
        assert_eq!(vault_counts(&conn), (1, 0));
        let items = decrypt_all_rows(&conn, &dek).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].text, "private note");

        trash_vault_item(&conn, &id).unwrap();
        assert_eq!(vault_counts(&conn), (0, 1));
        // Force old trash timestamp and verify 30-day purge.
        conn.execute(
            "UPDATE vault_items SET trashed_at = ?1 WHERE id = ?2",
            params![db::now_ms() - 40 * 86_400_000, id],
        )
        .unwrap();
        assert_eq!(purge_expired_vault_trash(&conn).unwrap(), 1);
        assert_eq!(vault_counts(&conn), (0, 0));

        delete_vault(&conn).unwrap();
        assert!(!vault_exists(&conn));
    }
}
