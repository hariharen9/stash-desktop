use crate::models::{Clip, ClipPatch, Settings, Snippet};
use chrono::Utc;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row};
use std::path::Path;
use uuid::Uuid;

const CLIP_COLS: &str = "id, kind, text, title, html, blob_path, thumb_data, image_width, image_height, source_app, source_window, tags, note, status, pinned, saved, archived, sensitive, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes";

pub fn now_ms() -> i64 {
    Utc::now().timestamp_millis()
}

pub fn open_db(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("open db: {e}"))?;
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS clips (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL DEFAULT 'text',
            text TEXT NOT NULL DEFAULT '',
            title TEXT,
            html TEXT,
            blob_path TEXT,
            thumb_data TEXT,
            image_width INTEGER,
            image_height INTEGER,
            source_app TEXT,
            source_window TEXT,
            tags TEXT NOT NULL DEFAULT '[]',
            note TEXT,
            status TEXT,
            pinned INTEGER NOT NULL DEFAULT 0,
            saved INTEGER NOT NULL DEFAULT 0,
            archived INTEGER NOT NULL DEFAULT 0,
            sensitive INTEGER NOT NULL DEFAULT 0,
            use_count INTEGER NOT NULL DEFAULT 1,
            created_at INTEGER NOT NULL,
            last_used_at INTEGER NOT NULL,
            trashed_at INTEGER,
            snoozed_until INTEGER,
            content_hash TEXT NOT NULL,
            size_bytes INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_clips_hash ON clips(content_hash);
        CREATE INDEX IF NOT EXISTS idx_clips_created ON clips(created_at);
        CREATE INDEX IF NOT EXISTS idx_clips_last_used ON clips(last_used_at);
        CREATE TABLE IF NOT EXISTS snippets (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("init schema: {e}"))?;

    // FTS5 is available in bundled SQLite; if not, search falls back to LIKE.
    let _ = conn.execute_batch(
        "CREATE VIRTUAL TABLE IF NOT EXISTS clips_fts USING fts5(id UNINDEXED, text, title, tags, note, source_app, source_window);",
    );
    Ok(conn)
}

fn row_to_clip(row: &Row<'_>) -> rusqlite::Result<Clip> {
    let tags_json: String = row.get(11)?;
    let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
    Ok(Clip {
        id: row.get(0)?,
        kind: row.get(1)?,
        text: row.get(2)?,
        title: row.get(3)?,
        html: row.get(4)?,
        blob_path: row.get(5)?,
        thumb_data: row.get(6)?,
        image_width: row.get(7)?,
        image_height: row.get(8)?,
        source_app: row.get(9)?,
        source_window: row.get(10)?,
        tags,
        note: row.get(12)?,
        status: row.get(13)?,
        pinned: row.get::<_, i64>(14)? != 0,
        saved: row.get::<_, i64>(15)? != 0,
        archived: row.get::<_, i64>(16)? != 0,
        sensitive: row.get::<_, i64>(17)? != 0,
        use_count: row.get(18)?,
        created_at: row.get(19)?,
        last_used_at: row.get(20)?,
        trashed_at: row.get(21)?,
        snoozed_until: row.get(22)?,
        content_hash: row.get(23)?,
        size_bytes: row.get(24)?,
    })
}

fn fts_delete(conn: &Connection, id: &str) {
    let _ = conn.execute("DELETE FROM clips_fts WHERE id = ?1", params![id]);
}

fn fts_upsert(conn: &Connection, clip: &Clip) {
    let _ = conn.execute("DELETE FROM clips_fts WHERE id = ?1", params![clip.id]);
    let _ = conn.execute(
        "INSERT INTO clips_fts(id, text, title, tags, note, source_app, source_window) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            clip.id,
            clip.text,
            clip.title.clone().unwrap_or_default(),
            clip.tags.join(" "),
            clip.note.clone().unwrap_or_default(),
            clip.source_app.clone().unwrap_or_default(),
            clip.source_window.clone().unwrap_or_default(),
        ],
    );
}

pub struct NewClip {
    pub kind: String,
    pub text: String,
    pub title: Option<String>,
    pub html: Option<String>,
    pub blob_path: Option<String>,
    pub thumb_data: Option<String>,
    pub image_width: Option<i64>,
    pub image_height: Option<i64>,
    pub source_app: Option<String>,
    pub source_window: Option<String>,
    pub sensitive: bool,
    pub content_hash: String,
    pub size_bytes: i64,
}

pub fn insert_or_bump_clip(conn: &Connection, new: NewClip) -> Result<(Clip, bool), String> {
    let now = now_ms();
    let existing: Option<Clip> = conn
        .query_row(
            &format!("SELECT {CLIP_COLS} FROM clips WHERE content_hash = ?1 AND trashed_at IS NULL LIMIT 1"),
            params![new.content_hash],
            row_to_clip,
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if let Some(mut clip) = existing {
        clip.use_count += 1;
        clip.last_used_at = now;
        if new.source_app.is_some() {
            clip.source_app = new.source_app;
        }
        if new.source_window.is_some() {
            clip.source_window = new.source_window;
        }
        conn.execute(
            "UPDATE clips SET use_count = ?1, last_used_at = ?2, source_app = ?3, source_window = ?4 WHERE id = ?5",
            params![clip.use_count, clip.last_used_at, clip.source_app, clip.source_window, clip.id],
        )
        .map_err(|e| e.to_string())?;
        fts_upsert(conn, &clip);
        return Ok((clip, true));
    }

    let id = Uuid::new_v4().to_string();
    let tags = Vec::<String>::new();
    conn.execute(
        "INSERT INTO clips (id, kind, text, title, html, blob_path, thumb_data, image_width, image_height, source_app, source_window, tags, note, status, pinned, saved, archived, sensitive, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL, NULL, 0, 0, 0, ?13, 1, ?14, ?14, NULL, NULL, ?15, ?16)",
        params![
            id,
            new.kind,
            new.text,
            new.title,
            new.html,
            new.blob_path,
            new.thumb_data,
            new.image_width,
            new.image_height,
            new.source_app,
            new.source_window,
            serde_json::to_string(&tags).unwrap_or_else(|_| "[]".into()),
            if new.sensitive { 1 } else { 0 },
            now,
            new.content_hash,
            new.size_bytes,
        ],
    )
    .map_err(|e| e.to_string())?;

    let clip = get_clip(conn, &id)?.ok_or_else(|| "clip missing after insert".to_string())?;
    fts_upsert(conn, &clip);
    Ok((clip, false))
}

pub fn get_clip(conn: &Connection, id: &str) -> Result<Option<Clip>, String> {
    conn.query_row(
        &format!("SELECT {CLIP_COLS} FROM clips WHERE id = ?1"),
        params![id],
        row_to_clip,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn list_clips(
    conn: &Connection,
    filter: Option<&str>,
    tag: Option<&str>,
    query: Option<&str>,
) -> Result<Vec<Clip>, String> {
    let filter = filter.unwrap_or("all");
    let mut conds: Vec<String> = Vec::new();
    let mut vals: Vec<SqlValue> = Vec::new();
    let now = now_ms();

    match filter {
        "trash" => conds.push("trashed_at IS NOT NULL".into()),
        "archived" => {
            conds.push("trashed_at IS NULL".into());
            conds.push("archived = 1".into());
        }
        _ => {
            conds.push("trashed_at IS NULL".into());
            conds.push("archived = 0".into());
            match filter {
                "saved" => conds.push("saved = 1".into()),
                "history" => conds.push("saved = 0".into()),
                "pinned" => conds.push("pinned = 1".into()),
                "untagged" => conds.push("(tags = '[]' OR tags = '')".into()),
                "snoozed" => {
                    conds.push("snoozed_until IS NOT NULL".into());
                    conds.push("snoozed_until > ?".into());
                    vals.push(SqlValue::Integer(now));
                }
                "link" | "image" | "code" | "color" | "text" => {
                    conds.push("kind = ?".into());
                    vals.push(SqlValue::Text(filter.to_string()));
                }
                _ => {}
            }
        }
    }

    if let Some(t) = tag.filter(|t| !t.is_empty()) {
        conds.push("tags LIKE ?".into());
        vals.push(SqlValue::Text(format!("%\"{}\"%", t.replace('"', ""))));
    }

    let q = query.unwrap_or("").trim();
    let order = "ORDER BY pinned DESC, last_used_at DESC LIMIT 1000";

    if !q.is_empty() {
        let fts_query = q
            .split_whitespace()
            .map(|t| format!("\"{}\"*", t.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(" AND ");
        let mut fts_conds = conds.clone();
        fts_conds.push("id IN (SELECT id FROM clips_fts WHERE clips_fts MATCH ?)".into());
        let mut fts_vals = vals.clone();
        fts_vals.push(SqlValue::Text(fts_query));
        let sql = format!(
            "SELECT {CLIP_COLS} FROM clips WHERE {} {}",
            fts_conds.join(" AND "),
            order
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = stmt.query_map(params_from_iter(fts_vals.iter()), row_to_clip);
        if let Ok(iter) = rows {
            let mut out = Vec::new();
            let mut failed = false;
            for r in iter {
                match r {
                    Ok(c) => out.push(c),
                    Err(_) => {
                        failed = true;
                        break;
                    }
                }
            }
            if !failed {
                return Ok(out);
            }
        }
        // Fallback: LIKE search
        for term in q.split_whitespace() {
            conds.push("(text || ' ' || COALESCE(title,'') || ' ' || tags || ' ' || COALESCE(note,'') || ' ' || COALESCE(source_app,'') || ' ' || COALESCE(source_window,'')) LIKE ?".into());
            vals.push(SqlValue::Text(format!("%{}%", term)));
        }
    }

    let sql = format!(
        "SELECT {CLIP_COLS} FROM clips WHERE {} {}",
        conds.join(" AND "),
        order
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params_from_iter(vals.iter()), row_to_clip)
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

fn clean_tags(tags: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for t in tags {
        let c = t.trim().trim_start_matches('#').to_lowercase();
        if !c.is_empty() && !out.contains(&c) {
            out.push(c);
        }
    }
    out
}

pub fn update_clip(conn: &Connection, id: &str, patch: ClipPatch) -> Result<Option<Clip>, String> {
    let Some(mut clip) = get_clip(conn, id)? else {
        return Ok(None);
    };

    if let Some(title) = patch.title {
        clip.title = if title.trim().is_empty() {
            None
        } else {
            Some(title.trim().to_string())
        };
    }
    if let Some(text) = patch.text {
        clip.text = text;
    }
    if let Some(tags) = patch.tags {
        clip.tags = clean_tags(tags);
    }
    if let Some(note) = patch.note {
        clip.note = if note.trim().is_empty() {
            None
        } else {
            Some(note)
        };
    }
    if let Some(status) = patch.status {
        clip.status = if status.trim().is_empty() {
            None
        } else {
            Some(status)
        };
    }
    if let Some(v) = patch.pinned {
        clip.pinned = v;
    }
    if let Some(v) = patch.saved {
        clip.saved = v;
    }
    if let Some(v) = patch.archived {
        clip.archived = v;
    }
    if let Some(v) = patch.sensitive {
        clip.sensitive = v;
    }
    if let Some(ts) = patch.snoozed_until {
        clip.snoozed_until = Some(ts);
    }
    if patch.clear_snooze.unwrap_or(false) {
        clip.snoozed_until = None;
    }

    conn.execute(
        "UPDATE clips SET kind = ?1, text = ?2, title = ?3, html = ?4, blob_path = ?5, thumb_data = ?6, image_width = ?7, image_height = ?8, source_app = ?9, source_window = ?10, tags = ?11, note = ?12, status = ?13, pinned = ?14, saved = ?15, archived = ?16, sensitive = ?17, use_count = ?18, created_at = ?19, last_used_at = ?20, trashed_at = ?21, snoozed_until = ?22, content_hash = ?23, size_bytes = ?24 WHERE id = ?25",
        params![
            clip.kind,
            clip.text,
            clip.title,
            clip.html,
            clip.blob_path,
            clip.thumb_data,
            clip.image_width,
            clip.image_height,
            clip.source_app,
            clip.source_window,
            serde_json::to_string(&clip.tags).unwrap_or_else(|_| "[]".into()),
            clip.note,
            clip.status,
            if clip.pinned { 1 } else { 0 },
            if clip.saved { 1 } else { 0 },
            if clip.archived { 1 } else { 0 },
            if clip.sensitive { 1 } else { 0 },
            clip.use_count,
            clip.created_at,
            clip.last_used_at,
            clip.trashed_at,
            clip.snoozed_until,
            clip.content_hash,
            clip.size_bytes,
            clip.id,
        ],
    )
    .map_err(|e| e.to_string())?;
    fts_upsert(conn, &clip);
    Ok(Some(clip))
}

pub fn mark_used(conn: &Connection, id: &str) -> Result<Option<Clip>, String> {
    let now = now_ms();
    conn.execute(
        "UPDATE clips SET use_count = use_count + 1, last_used_at = ?1 WHERE id = ?2",
        params![now, id],
    )
    .map_err(|e| e.to_string())?;
    get_clip(conn, id)
}

pub fn trash_clip(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE clips SET trashed_at = ?1 WHERE id = ?2",
        params![now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn restore_clip(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE clips SET trashed_at = NULL WHERE id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn purge_clip(conn: &Connection, id: &str) -> Result<Option<String>, String> {
    let blob: Option<String> = get_clip(conn, id)?.and_then(|c| c.blob_path);
    conn.execute("DELETE FROM clips WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    fts_delete(conn, id);
    Ok(blob)
}

pub fn empty_trash(conn: &Connection) -> Result<Vec<String>, String> {
    let mut blobs = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, blob_path FROM clips WHERE trashed_at IS NOT NULL")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (id, blob) = r.map_err(|e| e.to_string())?;
            if let Some(b) = blob {
                blobs.push(b);
            }
            fts_delete(conn, &id);
        }
    }
    conn.execute("DELETE FROM clips WHERE trashed_at IS NOT NULL", [])
        .map_err(|e| e.to_string())?;
    Ok(blobs)
}

pub fn clear_history(conn: &Connection) -> Result<Vec<String>, String> {
    let mut blobs = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, blob_path FROM clips WHERE saved = 0 AND pinned = 0")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (id, blob) = r.map_err(|e| e.to_string())?;
            if let Some(b) = blob {
                blobs.push(b);
            }
            fts_delete(conn, &id);
        }
    }
    conn.execute("DELETE FROM clips WHERE saved = 0 AND pinned = 0", [])
        .map_err(|e| e.to_string())?;
    Ok(blobs)
}

pub fn purge_old_history(conn: &Connection, retention_days: i64) -> Result<Vec<String>, String> {
    if retention_days <= 0 {
        return Ok(Vec::new());
    }
    let cutoff = now_ms() - retention_days * 86_400_000;
    let mut blobs = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, blob_path FROM clips WHERE saved = 0 AND pinned = 0 AND trashed_at IS NULL AND last_used_at < ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![cutoff], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (id, blob) = r.map_err(|e| e.to_string())?;
            if let Some(b) = blob {
                blobs.push(b);
            }
            fts_delete(conn, &id);
        }
    }
    conn.execute(
        "DELETE FROM clips WHERE saved = 0 AND pinned = 0 AND trashed_at IS NULL AND last_used_at < ?1",
        params![cutoff],
    )
    .map_err(|e| e.to_string())?;
    Ok(blobs)
}

/// Keep only the newest `max_history` unsaved, unpinned, non-trashed clips.
/// Saved, pinned, and trashed clips are never removed by the history cap.
pub fn enforce_history_limit(conn: &Connection, max_history: i64) -> Result<Vec<String>, String> {
    if max_history <= 0 {
        return Ok(Vec::new());
    }
    let rows: Vec<(String, Option<String>)> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, blob_path FROM clips WHERE saved = 0 AND pinned = 0 AND trashed_at IS NULL ORDER BY last_used_at DESC, created_at DESC LIMIT -1 OFFSET ?1",
            )
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params![max_history], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in mapped {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };

    let mut blobs = Vec::new();
    for (id, blob) in rows {
        conn.execute("DELETE FROM clips WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        fts_delete(conn, &id);
        if let Some(b) = blob {
            blobs.push(b);
        }
    }
    Ok(blobs)
}

/// Auto-expire unsaved, unpinned sensitive clips older than `ttl_ms` since last use.
pub fn purge_expired_sensitive(conn: &Connection, ttl_ms: i64) -> Result<Vec<String>, String> {
    if ttl_ms <= 0 {
        return Ok(Vec::new());
    }
    let cutoff = now_ms() - ttl_ms;
    let rows: Vec<(String, Option<String>)> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, blob_path FROM clips WHERE sensitive = 1 AND saved = 0 AND pinned = 0 AND trashed_at IS NULL AND last_used_at < ?1",
            )
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params![cutoff], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in mapped {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };

    let mut blobs = Vec::new();
    for (id, blob) in rows {
        conn.execute("DELETE FROM clips WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        fts_delete(conn, &id);
        if let Some(b) = blob {
            blobs.push(b);
        }
    }
    Ok(blobs)
}

/// Count how many clips still reference a blob path (used before deleting blob files).
pub fn blob_ref_count(conn: &Connection, blob_path: &str) -> i64 {
    conn.query_row(
        "SELECT COUNT(*) FROM clips WHERE blob_path = ?1",
        params![blob_path],
        |r| r.get(0),
    )
    .unwrap_or(0)
}

// ---------- Snippets ----------

pub fn list_snippets(conn: &Connection) -> Result<Vec<Snippet>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, title, body, created_at, updated_at FROM snippets ORDER BY updated_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Snippet {
                id: r.get(0)?,
                title: r.get(1)?,
                body: r.get(2)?,
                created_at: r.get(3)?,
                updated_at: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn save_snippet(
    conn: &Connection,
    id: Option<String>,
    title: String,
    body: String,
) -> Result<Snippet, String> {
    let now = now_ms();
    if let Some(existing_id) = id {
        conn.execute(
            "UPDATE snippets SET title = ?1, body = ?2, updated_at = ?3 WHERE id = ?4",
            params![title, body, now, existing_id],
        )
        .map_err(|e| e.to_string())?;
        return conn
            .query_row(
                "SELECT id, title, body, created_at, updated_at FROM snippets WHERE id = ?1",
                params![existing_id],
                |r| {
                    Ok(Snippet {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        body: r.get(2)?,
                        created_at: r.get(3)?,
                        updated_at: r.get(4)?,
                    })
                },
            )
            .map_err(|e| e.to_string());
    }
    let new_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO snippets (id, title, body, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![new_id, title, body, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(Snippet {
        id: new_id,
        title,
        body,
        created_at: now,
        updated_at: now,
    })
}

pub fn delete_snippet(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM snippets WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ---------- Settings ----------

pub fn get_settings(conn: &Connection) -> Settings {
    let raw: Option<String> = conn
        .query_row("SELECT value FROM settings WHERE key = 'app'", [], |r| {
            r.get(0)
        })
        .optional()
        .ok()
        .flatten();
    raw.and_then(|s| serde_json::from_str::<Settings>(&s).ok())
        .unwrap_or_default()
}

pub fn save_settings(conn: &Connection, settings: &Settings) -> Result<Settings, String> {
    let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('app', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![json],
    )
    .map_err(|e| e.to_string())?;
    Ok(settings.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn memory_db() -> Connection {
        open_db(Path::new(":memory:")).unwrap()
    }

    fn sample(text: &str, kind: &str, hash: &str) -> NewClip {
        NewClip {
            kind: kind.into(),
            text: text.into(),
            title: None,
            html: None,
            blob_path: None,
            thumb_data: None,
            image_width: None,
            image_height: None,
            source_app: Some("TestApp".into()),
            source_window: Some("Test Window".into()),
            sensitive: false,
            content_hash: hash.into(),
            size_bytes: text.len() as i64,
        }
    }

    #[test]
    fn insert_dedupes_and_bumps() {
        let conn = memory_db();
        let (first, dup) =
            insert_or_bump_clip(&conn, sample("hello world", "text", "txt:1")).unwrap();
        assert!(!dup);
        assert_eq!(first.use_count, 1);
        let (second, dup2) =
            insert_or_bump_clip(&conn, sample("hello world", "text", "txt:1")).unwrap();
        assert!(dup2);
        assert_eq!(second.id, first.id);
        assert_eq!(second.use_count, 2);
        assert_eq!(list_clips(&conn, None, None, None).unwrap().len(), 1);
    }

    #[test]
    fn search_and_filters_work() {
        let conn = memory_db();
        insert_or_bump_clip(&conn, sample("Rust clipboard manager", "text", "txt:a")).unwrap();
        insert_or_bump_clip(
            &conn,
            sample("https://github.com/vercel/next.js", "link", "txt:b"),
        )
        .unwrap();
        insert_or_bump_clip(&conn, sample("#ffd93d", "color", "txt:c")).unwrap();

        let all = list_clips(&conn, Some("all"), None, None).unwrap();
        assert_eq!(all.len(), 3);

        let links = list_clips(&conn, Some("link"), None, None).unwrap();
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].kind, "link");

        let hits = list_clips(&conn, Some("all"), None, Some("clipboard")).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(hits[0].text.contains("clipboard"));

        let filtered_hits = list_clips(&conn, Some("link"), None, Some("github")).unwrap();
        assert_eq!(filtered_hits.len(), 1);
    }

    #[test]
    fn update_tags_trash_and_settings() {
        let conn = memory_db();
        let (clip, _) =
            insert_or_bump_clip(&conn, sample("note to keep", "text", "txt:x")).unwrap();
        let updated = update_clip(
            &conn,
            &clip.id,
            ClipPatch {
                title: Some("My title".into()),
                tags: Some(vec!["#Dev".into(), "dev".into(), "Reading".into()]),
                note: Some("remember this".into()),
                pinned: Some(true),
                saved: Some(true),
                ..Default::default()
            },
        )
        .unwrap()
        .unwrap();
        assert_eq!(updated.title.as_deref(), Some("My title"));
        assert_eq!(updated.tags, vec!["dev", "reading"]);
        assert!(updated.pinned && updated.saved);
        assert_eq!(
            list_clips(&conn, Some("saved"), None, None).unwrap().len(),
            1
        );
        assert_eq!(
            list_clips(&conn, Some("all"), Some("reading"), None)
                .unwrap()
                .len(),
            1
        );

        trash_clip(&conn, &clip.id).unwrap();
        assert_eq!(list_clips(&conn, Some("all"), None, None).unwrap().len(), 0);
        assert_eq!(
            list_clips(&conn, Some("trash"), None, None).unwrap().len(),
            1
        );
        restore_clip(&conn, &clip.id).unwrap();
        assert_eq!(list_clips(&conn, Some("all"), None, None).unwrap().len(), 1);

        let snip = save_snippet(&conn, None, "Hi".into(), "Hello {{date}}".into()).unwrap();
        assert_eq!(list_snippets(&conn).unwrap().len(), 1);
        save_snippet(&conn, Some(snip.id.clone()), "Hi2".into(), "Body".into()).unwrap();
        assert_eq!(list_snippets(&conn).unwrap()[0].title, "Hi2");
        delete_snippet(&conn, &snip.id).unwrap();
        assert!(list_snippets(&conn).unwrap().is_empty());

        let mut settings = get_settings(&conn);
        assert_eq!(settings.hotkey, "CmdOrCtrl+Shift+Space");
        settings.theme = "dark".into();
        settings.retention_days = 30;
        save_settings(&conn, &settings).unwrap();
        let loaded = get_settings(&conn);
        assert_eq!(loaded.theme, "dark");
        assert_eq!(loaded.retention_days, 30);
    }

    #[test]
    fn enforces_max_history_but_keeps_saved_and_pinned() {
        let conn = memory_db();
        let (old, _) = insert_or_bump_clip(&conn, sample("old", "text", "txt:old")).unwrap();
        let (saved, _) = insert_or_bump_clip(&conn, sample("saved", "text", "txt:saved")).unwrap();
        let (pinned, _) =
            insert_or_bump_clip(&conn, sample("pinned", "text", "txt:pinned")).unwrap();
        let (new, _) = insert_or_bump_clip(&conn, sample("new", "text", "txt:new")).unwrap();
        update_clip(
            &conn,
            &saved.id,
            ClipPatch {
                saved: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        update_clip(
            &conn,
            &pinned.id,
            ClipPatch {
                pinned: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        conn.execute(
            "UPDATE clips SET last_used_at = ?1 WHERE id = ?2",
            params![1000, old.id],
        )
        .unwrap();
        conn.execute(
            "UPDATE clips SET last_used_at = ?1 WHERE id = ?2",
            params![2000, saved.id],
        )
        .unwrap();
        conn.execute(
            "UPDATE clips SET last_used_at = ?1 WHERE id = ?2",
            params![3000, pinned.id],
        )
        .unwrap();
        conn.execute(
            "UPDATE clips SET last_used_at = ?1 WHERE id = ?2",
            params![4000, new.id],
        )
        .unwrap();

        // Limit 2 applies only to unsaved, unpinned clips: "old" and "new" are the
        // only candidates, so nothing is deleted until limit drops to 1.
        let _ = enforce_history_limit(&conn, 2).unwrap();
        let ids_after_two: Vec<String> = list_clips(&conn, Some("all"), None, None)
            .unwrap()
            .into_iter()
            .map(|c| c.id)
            .collect();
        assert!(ids_after_two.contains(&old.id));
        let _ = enforce_history_limit(&conn, 1).unwrap();
        let ids: Vec<String> = list_clips(&conn, Some("all"), None, None)
            .unwrap()
            .into_iter()
            .map(|c| c.id)
            .collect();
        assert!(!ids.contains(&old.id));
        assert!(ids.contains(&new.id));
        assert!(ids.contains(&saved.id));
        assert!(ids.contains(&pinned.id));
    }

    #[test]
    fn expires_unsaved_sensitive_clips_only() {
        let conn = memory_db();
        let mut sensitive_new = sample("sk-1234567890abcdefghijklmnop", "text", "txt:s1");
        sensitive_new.sensitive = true;
        let (new_clip, _) = insert_or_bump_clip(&conn, sensitive_new).unwrap();
        let mut sensitive_old = sample("password=supersecretvalue", "text", "txt:s2");
        sensitive_old.sensitive = true;
        let (old_clip, _) = insert_or_bump_clip(&conn, sensitive_old).unwrap();
        let mut sensitive_saved = sample("password=savedsecretvalue", "text", "txt:s3");
        sensitive_saved.sensitive = true;
        let (saved_clip, _) = insert_or_bump_clip(&conn, sensitive_saved).unwrap();
        update_clip(
            &conn,
            &saved_clip.id,
            ClipPatch {
                saved: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        conn.execute(
            "UPDATE clips SET last_used_at = ?1 WHERE id = ?2",
            params![now_ms() - 120_000, old_clip.id],
        )
        .unwrap();
        conn.execute(
            "UPDATE clips SET last_used_at = ?1 WHERE id = ?2",
            params![now_ms() - 120_000, saved_clip.id],
        )
        .unwrap();

        let _ = purge_expired_sensitive(&conn, 60_000).unwrap();
        let ids: Vec<String> = list_clips(&conn, Some("all"), None, None)
            .unwrap()
            .into_iter()
            .map(|c| c.id)
            .collect();
        assert!(ids.contains(&new_clip.id));
        assert!(!ids.contains(&old_clip.id));
        assert!(ids.contains(&saved_clip.id));
    }
}
