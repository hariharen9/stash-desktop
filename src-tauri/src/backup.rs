use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use rand::rngs::OsRng;
use rand::RngCore;
use rusqlite::Connection;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use zeroize::Zeroize;

const MAGIC: &[u8; 8] = b"STASHBAK";
const FORMAT_VERSION: u32 = 1;
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const KEY_LEN: usize = 32;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub file_count: usize,
    pub blob_count: usize,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileEntry {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub modified_ms: i64,
}

fn derive_key(passphrase: &str, salt: &[u8]) -> Result<[u8; KEY_LEN], String> {
    if passphrase.len() < 4 {
        return Err("Backup passphrase must be at least 4 characters".into());
    }
    let params = Params::new(65536, 3, 1, Some(KEY_LEN)).map_err(|e| e.to_string())?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; KEY_LEN];
    argon2
        .hash_password_into(passphrase.as_bytes(), salt, &mut key)
        .map_err(|e| e.to_string())?;
    Ok(key)
}

fn pack_entries(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for (rel, data) in entries {
        let rel_bytes = rel.as_bytes();
        out.extend_from_slice(&(rel_bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(rel_bytes);
        out.extend_from_slice(&(data.len() as u64).to_le_bytes());
        out.extend_from_slice(data);
    }
    out
}

fn unpack_entries(buf: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut pos = 0usize;
    if buf.len() < 4 {
        return Err("Corrupt backup payload".into());
    }
    let count = u32::from_le_bytes(buf[pos..pos + 4].try_into().unwrap()) as usize;
    pos += 4;
    if count > 200_000 {
        return Err("Backup file count exceeds safety limit".into());
    }
    let mut entries = Vec::with_capacity(count.min(1024));
    for _ in 0..count {
        if pos + 4 > buf.len() {
            return Err("Truncated backup entry header".into());
        }
        let path_len = u32::from_le_bytes(buf[pos..pos + 4].try_into().unwrap()) as usize;
        pos += 4;
        if pos + path_len + 8 > buf.len() {
            return Err("Truncated backup entry path".into());
        }
        let rel = std::str::from_utf8(&buf[pos..pos + path_len])
            .map_err(|_| "Invalid UTF-8 path in backup".to_string())?
            .to_string();
        pos += path_len;
        let data_len = u64::from_le_bytes(buf[pos..pos + 8].try_into().unwrap()) as usize;
        pos += 8;
        if pos + data_len > buf.len() {
            return Err("Truncated backup entry data".into());
        }
        let data = buf[pos..pos + data_len].to_vec();
        pos += data_len;
        validate_rel_path(&rel)?;
        entries.push((rel, data));
    }
    Ok(entries)
}

fn validate_rel_path(rel: &str) -> Result<(), String> {
    if rel == "stash.db" {
        return Ok(());
    }
    if let Some(name) = rel.strip_prefix("blobs/") {
        if !name.is_empty()
            && !name.contains('/')
            && !name.contains('\\')
            && !name.contains("..")
            && name != "."
        {
            return Ok(());
        }
    }
    Err(format!("Unsafe or unexpected path inside backup: {rel}"))
}

pub fn encrypt_archive(entries: &[(String, Vec<u8>)], passphrase: &str) -> Result<Vec<u8>, String> {
    let mut salt = [0u8; SALT_LEN];
    let mut nonce_bytes = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce_bytes);

    let mut key_bytes = derive_key(passphrase, &salt)?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key_bytes));
    key_bytes.zeroize();

    let mut plaintext = pack_entries(entries);
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce_bytes), plaintext.as_slice())
        .map_err(|_| "Failed to encrypt backup archive".to_string())?;
    plaintext.zeroize();

    let mut out = Vec::with_capacity(MAGIC.len() + 4 + SALT_LEN + NONCE_LEN + ciphertext.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&FORMAT_VERSION.to_le_bytes());
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

pub fn decrypt_archive(raw: &[u8], passphrase: &str) -> Result<Vec<(String, Vec<u8>)>, String> {
    let header_len = MAGIC.len() + 4 + SALT_LEN + NONCE_LEN;
    if raw.len() < header_len + 16 || &raw[..MAGIC.len()] != MAGIC {
        return Err("Not a valid .stash backup file".into());
    }
    let version = u32::from_le_bytes(raw[8..12].try_into().unwrap());
    if version != FORMAT_VERSION {
        return Err(format!("Unsupported backup format version: {version}"));
    }
    let salt = &raw[12..12 + SALT_LEN];
    let nonce_bytes = &raw[12 + SALT_LEN..12 + SALT_LEN + NONCE_LEN];
    let ciphertext = &raw[header_len..];

    let mut key_bytes = derive_key(passphrase, salt)?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key_bytes));
    key_bytes.zeroize();

    let mut plaintext = cipher
        .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
        .map_err(|_| "Wrong passphrase or corrupted backup file".to_string())?;
    let entries = unpack_entries(&plaintext)?;
    plaintext.zeroize();
    Ok(entries)
}

pub fn create_backup(
    conn: &Connection,
    blobs_dir: &Path,
    dest_path: &Path,
    passphrase: &str,
) -> Result<BackupSummary, String> {
    // Checkpoint SQLite into a consistent standalone snapshot via VACUUM INTO.
    let tmp_db = std::env::temp_dir().join(format!("stash-bak-{}.db", uuid::Uuid::new_v4()));
    let tmp_str = tmp_db.to_string_lossy().replace('\'', "''");
    conn.execute_batch(&format!("VACUUM INTO '{tmp_str}';"))
        .map_err(|e| format!("Failed to snapshot database: {e}"))?;
    let db_bytes = fs::read(&tmp_db).map_err(|e| e.to_string());
    let _ = fs::remove_file(&tmp_db);
    let db_bytes = db_bytes?;

    let mut entries: Vec<(String, Vec<u8>)> = vec![("stash.db".to_string(), db_bytes)];
    let mut blob_count = 0usize;

    if blobs_dir.exists() {
        let dir = fs::read_dir(blobs_dir).map_err(|e| e.to_string())?;
        for entry in dir.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    if let Ok(bytes) = fs::read(&p) {
                        entries.push((format!("blobs/{name}"), bytes));
                        blob_count += 1;
                    }
                }
            }
        }
    }

    let archive = encrypt_archive(&entries, passphrase)?;
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(dest_path, &archive).map_err(|e| format!("Failed to write backup: {e}"))?;

    let file_name = dest_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "backup.stash".into());

    Ok(BackupSummary {
        path: dest_path.to_string_lossy().to_string(),
        file_name,
        size_bytes: archive.len() as u64,
        file_count: entries.len(),
        blob_count,
    })
}

pub fn restore_backup(
    archive_path: &Path,
    data_dir: &Path,
    blobs_dir: &Path,
    passphrase: &str,
) -> Result<(Connection, usize), String> {
    if !archive_path.exists() {
        return Err("Backup file not found".into());
    }
    let raw = fs::read(archive_path).map_err(|e| format!("Failed to read backup: {e}"))?;
    let entries = decrypt_archive(&raw, passphrase)?;

    let db_entry = entries
        .iter()
        .find(|(p, _)| p == "stash.db")
        .ok_or_else(|| "Backup does not contain stash.db".to_string())?;

    // Validate restored SQLite database in temp file before overwriting live DB
    let tmp_db = std::env::temp_dir().join(format!("stash-restore-{}.db", uuid::Uuid::new_v4()));
    fs::write(&tmp_db, &db_entry.1).map_err(|e| e.to_string())?;
    {
        let check = Connection::open(&tmp_db).map_err(|e| format!("Invalid SQLite backup: {e}"))?;
        let ok: String = check
            .query_row("PRAGMA integrity_check;", [], |r| r.get(0))
            .map_err(|e| format!("Integrity check failed: {e}"))?;
        if ok.to_lowercase() != "ok" {
            let _ = fs::remove_file(&tmp_db);
            return Err(format!("Backup database failed integrity check: {ok}"));
        }
    }

    fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(blobs_dir).map_err(|e| e.to_string())?;

    // Replace live DB + clean old WAL/SHM sidecars
    let live_db = data_dir.join("stash.db");
    let _ = fs::remove_file(data_dir.join("stash.db-wal"));
    let _ = fs::remove_file(data_dir.join("stash.db-shm"));
    fs::copy(&tmp_db, &live_db).map_err(|e| format!("Failed to replace database: {e}"))?;
    let _ = fs::remove_file(&tmp_db);

    // Restore blobs
    let mut restored_blobs = 0usize;
    for (rel, data) in &entries {
        if let Some(name) = rel.strip_prefix("blobs/") {
            let target = blobs_dir.join(name);
            fs::write(&target, data).map_err(|e| format!("Failed to restore image {name}: {e}"))?;
            restored_blobs += 1;
        }
    }

    let conn = crate::db::open_db(&live_db)?;
    Ok((conn, restored_blobs))
}

pub fn list_backups_in_dir(dir: &Path) -> Vec<BackupFileEntry> {
    let mut out = Vec::new();
    let Ok(rd) = fs::read_dir(dir) else {
        return out;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let is_stash = p
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("stash"))
            .unwrap_or(false);
        if !is_stash {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        out.push(BackupFileEntry {
            path: p.to_string_lossy().to_string(),
            file_name: p
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default(),
            size_bytes: meta.len(),
            modified_ms,
        });
    }
    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    out
}

pub fn default_backup_path(dir: &Path) -> PathBuf {
    let stamp = chrono::Local::now().format("%Y-%m-%d_%H%M%S");
    dir.join(format!("stash-backup-{stamp}.stash"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypt_decrypt_roundtrip_and_wrong_passphrase() {
        let entries = vec![
            ("stash.db".to_string(), b"SQLite format 3\0test".to_vec()),
            ("blobs/abc.png".to_string(), vec![137, 80, 78, 71, 1, 2, 3]),
        ];
        let enc = encrypt_archive(&entries, "hunter2").unwrap();
        assert!(enc.starts_with(MAGIC));
        assert!(decrypt_archive(&enc, "wrong-pass").is_err());

        let dec = decrypt_archive(&enc, "hunter2").unwrap();
        assert_eq!(dec, entries);
    }

    #[test]
    fn rejects_unsafe_paths() {
        assert!(validate_rel_path("stash.db").is_ok());
        assert!(validate_rel_path("blobs/foo.png").is_ok());
        assert!(validate_rel_path("../evil.db").is_err());
        assert!(validate_rel_path("blobs/../evil.db").is_err());
        assert!(validate_rel_path("/etc/passwd").is_err());
        assert!(validate_rel_path("other/file.txt").is_err());
    }
}
