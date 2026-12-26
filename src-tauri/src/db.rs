use crate::models::{Clip, ClipListQuery, ClipPage, ClipPatch, ImportItem, Settings, Snippet, Workspace};
use chrono::Utc;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row};
use std::path::Path;
use uuid::Uuid;

const CLIP_COLS: &str = "id, kind, text, title, description, site_name, thumbnail_url, favicon_url, html, rtf, files_json, blob_path, thumb_data, image_width, image_height, ocr_text, source_app, source_window, tags, note, status, workspace_id, pinned, saved, archived, sensitive, loading, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes, is_seed";

/// Same as CLIP_COLS but omits thumbnail payloads. List queries stay lightweight;
/// thumbnails are lazy-loaded per visible image via `get_clip_thumbnail`.
const CLIP_LIST_COLS: &str = "id, kind, text, title, description, site_name, thumbnail_url, favicon_url, html, rtf, files_json, blob_path, NULL as thumb_data, image_width, image_height, ocr_text, source_app, source_window, tags, note, status, workspace_id, pinned, saved, archived, sensitive, loading, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes, is_seed";

pub fn now_ms() -> i64 {
    Utc::now().timestamp_millis()
}

fn column_exists(conn: &Connection, table: &str, column: &str) -> bool {
    let Ok(mut stmt) = conn.prepare(&format!("PRAGMA table_info({table})")) else {
        return false;
    };
    let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) else {
        return false;
    };
    for r in rows.flatten() {
        if r == column {
            return true;
        }
    }
    false
}

fn ensure_column(conn: &Connection, table: &str, column: &str, decl: &str) {
    if !column_exists(conn, table, column) {
        let _ = conn.execute(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {decl}"),
            [],
        );
    }
}

fn fts_table_exists(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='clips_fts'",
        [],
        |r| r.get::<_, i64>(0),
    )
    .unwrap_or(0)
        > 0
}

fn rebuild_fts(conn: &Connection) {
    let mut rows_data: Vec<(
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        String,
    )> = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, text, COALESCE(title,''), tags, COALESCE(note,''), COALESCE(source_app,''), COALESCE(source_window,''), COALESCE(ocr_text,''), COALESCE(description,''), COALESCE(site_name,'') FROM clips",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, String>(9)?,
            ))
        }) {
            for r in rows.flatten() {
                rows_data.push(r);
            }
        }
    }
    for row in rows_data {
        let _ = conn.execute(
            "INSERT INTO clips_fts(id, text, title, tags, note, source_app, source_window, ocr_text, description, site_name) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![row.0, row.1, row.2, row.3, row.4, row.5, row.6, row.7, row.8, row.9],
        );
    }
}

fn ensure_fts(conn: &Connection) {
    let existed = fts_table_exists(conn);
    let needs_rebuild = if existed {
        !column_exists(conn, "clips_fts", "ocr_text")
            || !column_exists(conn, "clips_fts", "description")
            || !column_exists(conn, "clips_fts", "site_name")
    } else {
        true
    };
    if !needs_rebuild {
        return;
    }
    if existed {
        let _ = conn.execute("DROP TABLE IF EXISTS clips_fts", []);
    }
    if conn
        .execute_batch(
            "CREATE VIRTUAL TABLE clips_fts USING fts5(id UNINDEXED, text, title, tags, note, source_app, source_window, ocr_text, description, site_name);",
        )
        .is_ok()
    {
        rebuild_fts(conn);
    }
}

pub fn open_db(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("open db: {e}"))?;
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA cache_size = -16000;
        PRAGMA mmap_size = 67108864;
        PRAGMA temp_store = MEMORY;
        CREATE TABLE IF NOT EXISTS clips (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL DEFAULT 'text',
            text TEXT NOT NULL DEFAULT '',
            title TEXT,
            description TEXT,
            site_name TEXT,
            thumbnail_url TEXT,
            favicon_url TEXT,
            html TEXT,
            rtf TEXT,
            files_json TEXT,
            blob_path TEXT,
            thumb_data TEXT,
            image_width INTEGER,
            image_height INTEGER,
            ocr_text TEXT,
            source_app TEXT,
            source_window TEXT,
            tags TEXT NOT NULL DEFAULT '[]',
            note TEXT,
            status TEXT,
            workspace_id TEXT,
            pinned INTEGER NOT NULL DEFAULT 0,
            saved INTEGER NOT NULL DEFAULT 0,
            archived INTEGER NOT NULL DEFAULT 0,
            sensitive INTEGER NOT NULL DEFAULT 0,
            loading INTEGER NOT NULL DEFAULT 0,
            use_count INTEGER NOT NULL DEFAULT 1,
            created_at INTEGER NOT NULL,
            last_used_at INTEGER NOT NULL,
            trashed_at INTEGER,
            snoozed_until INTEGER,
            content_hash TEXT NOT NULL,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            is_seed INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_clips_hash ON clips(content_hash);
        CREATE INDEX IF NOT EXISTS idx_clips_created ON clips(created_at);
        CREATE INDEX IF NOT EXISTS idx_clips_last_used ON clips(last_used_at);
        CREATE INDEX IF NOT EXISTS idx_clips_list ON clips(trashed_at, archived, pinned DESC, last_used_at DESC);
        CREATE INDEX IF NOT EXISTS idx_clips_kind ON clips(kind);
        CREATE INDEX IF NOT EXISTS idx_clips_workspace ON clips(workspace_id);
        CREATE INDEX IF NOT EXISTS idx_clips_source_app ON clips(source_app);
        CREATE TABLE IF NOT EXISTS snippets (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            is_seed INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS workspaces (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            is_seed INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS vault (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            kdf TEXT NOT NULL,
            kdf_salt TEXT NOT NULL,
            kdf_params TEXT NOT NULL,
            wrapped_dek TEXT NOT NULL,
            wrapped_dek_iv TEXT NOT NULL,
            verifier_ciphertext TEXT NOT NULL,
            verifier_iv TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS vault_items (
            id TEXT PRIMARY KEY,
            ciphertext TEXT NOT NULL,
            iv TEXT NOT NULL,
            pinned INTEGER NOT NULL DEFAULT 0,
            trashed_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_vault_items_created ON vault_items(created_at);
        CREATE INDEX IF NOT EXISTS idx_vault_items_trashed ON vault_items(trashed_at);
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("init schema: {e}"))?;

    // Migrations for databases created by earlier versions.
    ensure_column(&conn, "clips", "description", "TEXT");
    ensure_column(&conn, "clips", "site_name", "TEXT");
    ensure_column(&conn, "clips", "thumbnail_url", "TEXT");
    ensure_column(&conn, "clips", "favicon_url", "TEXT");
    ensure_column(&conn, "clips", "rtf", "TEXT");
    ensure_column(&conn, "clips", "files_json", "TEXT");
    ensure_column(&conn, "clips", "ocr_text", "TEXT");
    ensure_column(&conn, "clips", "workspace_id", "TEXT");
    ensure_column(&conn, "clips", "loading", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "clips", "is_seed", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "snippets", "is_seed", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "workspaces", "is_seed", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "vault_items", "meta_ciphertext", "TEXT");
    ensure_column(&conn, "vault_items", "meta_iv", "TEXT");

    // One-time idempotent migration for renamed legacy statuses.
    let _ = conn.execute_batch(
        r#"
        UPDATE clips SET status = 'follow_up' WHERE status = 'contacted';
        UPDATE clips SET status = 'done' WHERE status = 'visited';
        UPDATE clips SET status = 'passed' WHERE status = 'ruled_out';
        "#,
    );

    // FTS5 is available in bundled SQLite; if not, search falls back to LIKE.
    ensure_fts(&conn);
    Ok(conn)
}

fn row_to_clip(row: &Row<'_>) -> rusqlite::Result<Clip> {
    let tags_json: String = row.get(18)?;
    let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
    let files_json: Option<String> = row.get(10)?;
    let files: Vec<String> = files_json
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    Ok(Clip {
        id: row.get(0)?,
        kind: row.get(1)?,
        text: row.get(2)?,
        title: row.get(3)?,
        description: row.get(4)?,
        site_name: row.get(5)?,
        thumbnail_url: row.get(6)?,
        favicon_url: row.get(7)?,
        html: row.get(8)?,
        rtf: row.get(9)?,
        files,
        blob_path: row.get(11)?,
        thumb_data: row.get(12)?,
        image_width: row.get(13)?,
        image_height: row.get(14)?,
        ocr_text: row.get(15)?,
        source_app: row.get(16)?,
        source_window: row.get(17)?,
        tags,
        note: row.get(19)?,
        status: row.get(20)?,
        workspace_id: row.get(21)?,
        pinned: row.get::<_, i64>(22)? != 0,
        saved: row.get::<_, i64>(23)? != 0,
        archived: row.get::<_, i64>(24)? != 0,
        sensitive: row.get::<_, i64>(25)? != 0,
        loading: row.get::<_, i64>(26)? != 0,
        use_count: row.get(27)?,
        created_at: row.get(28)?,
        last_used_at: row.get(29)?,
        trashed_at: row.get(30)?,
        snoozed_until: row.get(31)?,
        content_hash: row.get(32)?,
        size_bytes: row.get(33)?,
        is_seed: row.get::<_, i64>(34)? != 0,
    })
}

fn fts_delete(conn: &Connection, id: &str) {
    let _ = conn.execute("DELETE FROM clips_fts WHERE id = ?1", params![id]);
}

fn fts_upsert(conn: &Connection, clip: &Clip) {
    let _ = conn.execute("DELETE FROM clips_fts WHERE id = ?1", params![clip.id]);
    let _ = conn.execute(
        "INSERT INTO clips_fts(id, text, title, tags, note, source_app, source_window, ocr_text, description, site_name) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            clip.id,
            clip.text,
            clip.title.clone().unwrap_or_default(),
            clip.tags.join(" "),
            clip.note.clone().unwrap_or_default(),
            clip.source_app.clone().unwrap_or_default(),
            clip.source_window.clone().unwrap_or_default(),
            clip.ocr_text.clone().unwrap_or_default(),
            clip.description.clone().unwrap_or_default(),
            clip.site_name.clone().unwrap_or_default(),
        ],
    );
}

pub struct NewClip {
    pub kind: String,
    pub text: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub site_name: Option<String>,
    pub thumbnail_url: Option<String>,
    pub favicon_url: Option<String>,
    pub html: Option<String>,
    pub rtf: Option<String>,
    pub files: Vec<String>,
    pub blob_path: Option<String>,
    pub thumb_data: Option<String>,
    pub image_width: Option<i64>,
    pub image_height: Option<i64>,
    pub source_app: Option<String>,
    pub source_window: Option<String>,
    pub tags: Vec<String>,
    pub sensitive: bool,
    pub loading: bool,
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
        if clip.html.is_none() && new.html.is_some() {
            clip.html = new.html;
        }
        if clip.rtf.is_none() && new.rtf.is_some() {
            clip.rtf = new.rtf;
        }
        if clip.files.is_empty() && !new.files.is_empty() {
            clip.files = new.files;
        }
        if clip.title.is_none() && new.title.is_some() {
            clip.title = new.title;
        }
        write_clip_row(conn, &clip)?;
        fts_upsert(conn, &clip);
        return Ok((clip, true));
    }

    let id = Uuid::new_v4().to_string();
    let tags = clean_tags(new.tags);
    let files_json = if new.files.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&new.files).unwrap_or_else(|_| "[]".into()))
    };
    conn.execute(
        "INSERT INTO clips (id, kind, text, title, description, site_name, thumbnail_url, favicon_url, html, rtf, files_json, blob_path, thumb_data, image_width, image_height, ocr_text, source_app, source_window, tags, note, status, workspace_id, pinned, saved, archived, sensitive, loading, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, NULL, ?16, ?17, ?18, NULL, NULL, NULL, 0, 0, 0, ?19, ?20, 1, ?21, ?21, NULL, NULL, ?22, ?23)",
        params![
            id,
            new.kind,
            new.text,
            new.title,
            new.description,
            new.site_name,
            new.thumbnail_url,
            new.favicon_url,
            new.html,
            new.rtf,
            files_json,
            new.blob_path,
            new.thumb_data,
            new.image_width,
            new.image_height,
            new.source_app,
            new.source_window,
            serde_json::to_string(&tags).unwrap_or_else(|_| "[]".into()),
            if new.sensitive { 1 } else { 0 },
            if new.loading { 1 } else { 0 },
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

pub fn get_clip_thumbnail(conn: &Connection, id: &str) -> Option<String> {
    conn.query_row(
        "SELECT thumb_data FROM clips WHERE id = ?1",
        params![id],
        |r| r.get::<_, Option<String>>(0),
    )
    .optional()
    .ok()
    .flatten()
    .flatten()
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

fn build_clip_filter_sql(
    filter: Option<&str>,
    tag: Option<&str>,
    source: Option<&str>,
    workspace: Option<&str>,
    now: i64,
) -> (Vec<String>, Vec<SqlValue>) {
    let mut conds: Vec<String> = Vec::new();
    let mut vals: Vec<SqlValue> = Vec::new();

    // No filter means "everything" (including archived and trashed clips) so the
    // UI can show Trash/Archived views from the full local dataset.
    if let Some(filter) = filter {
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
                    "resurface" => {
                        let two_days_ago = now - 2 * 86_400_000;
                        conds.push("saved = 1".into());
                        conds.push("pinned = 0".into());
                        conds.push(
                            "((snoozed_until IS NOT NULL AND snoozed_until <= ?) OR last_used_at <= ?)"
                                .into(),
                        );
                        vals.push(SqlValue::Integer(now));
                        vals.push(SqlValue::Integer(two_days_ago));
                    }
                    "link" | "image" | "code" | "color" | "text" | "table" | "files" => {
                        conds.push("kind = ?".into());
                        vals.push(SqlValue::Text(filter.to_string()));
                    }
                    _ => {}
                }
            }
        }
    }

    if let Some(t) = tag.filter(|t| !t.is_empty()) {
        // Exact JSON array element match instead of substring LIKE.
        conds.push("EXISTS (SELECT 1 FROM json_each(clips.tags) WHERE json_each.value = ?)".into());
        vals.push(SqlValue::Text(t.to_string()));
    }

    if let Some(src) = source.filter(|s| !s.is_empty()) {
        conds.push("LOWER(COALESCE(source_app, '')) = LOWER(?)".into());
        vals.push(SqlValue::Text(src.to_string()));
    }

    if let Some(ws) = workspace.filter(|w| !w.is_empty()) {
        conds.push("workspace_id = ?".into());
        vals.push(SqlValue::Text(ws.to_string()));
    }

    (conds, vals)
}

fn clip_order_sql(sort: Option<&str>) -> &'static str {
    match sort.unwrap_or("recent") {
        "oldest" => "ORDER BY pinned DESC, created_at ASC",
        "used" => "ORDER BY pinned DESC, use_count DESC, last_used_at DESC",
        "az" => "ORDER BY pinned DESC, LOWER(COALESCE(NULLIF(title, ''), text)) ASC",
        _ => "ORDER BY pinned DESC, last_used_at DESC",
    }
}

pub fn get_clip_facets(conn: &Connection) -> Result<crate::models::ClipFacets, String> {
    use crate::models::{ClipFacets, SourceCount, TagCount, WorkspaceCount};
    let now = now_ms();
    let resurface_cutoff = now - 3 * 86_400_000i64;
    let mut f = ClipFacets::default();

    conn.query_row(
        "SELECT
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND saved = 1 THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND pinned = 1 THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND saved = 0 THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND snoozed_until IS NOT NULL AND snoozed_until > ?1 THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND saved = 1 AND (snoozed_until IS NULL OR snoozed_until <= ?1) AND last_used_at < ?2 THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND kind = 'link' THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND kind = 'image' THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND kind = 'code' THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND kind = 'color' THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND kind = 'text' THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND kind = 'table' THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 0 AND kind = 'files' THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NULL AND archived = 1 THEN 1 ELSE 0 END),
            SUM(CASE WHEN trashed_at IS NOT NULL THEN 1 ELSE 0 END),
            SUM(CASE WHEN is_seed = 1 THEN 1 ELSE 0 END)
         FROM clips",
        rusqlite::params![now, resurface_cutoff],
        |r| {
            f.all = r.get::<_, Option<i64>>(0)?.unwrap_or(0);
            f.saved = r.get::<_, Option<i64>>(1)?.unwrap_or(0);
            f.pinned = r.get::<_, Option<i64>>(2)?.unwrap_or(0);
            f.unsaved = r.get::<_, Option<i64>>(3)?.unwrap_or(0);
            f.snoozed = r.get::<_, Option<i64>>(4)?.unwrap_or(0);
            f.resurface = r.get::<_, Option<i64>>(5)?.unwrap_or(0);
            f.link = r.get::<_, Option<i64>>(6)?.unwrap_or(0);
            f.image = r.get::<_, Option<i64>>(7)?.unwrap_or(0);
            f.code = r.get::<_, Option<i64>>(8)?.unwrap_or(0);
            f.color = r.get::<_, Option<i64>>(9)?.unwrap_or(0);
            f.text = r.get::<_, Option<i64>>(10)?.unwrap_or(0);
            f.table = r.get::<_, Option<i64>>(11)?.unwrap_or(0);
            f.files = r.get::<_, Option<i64>>(12)?.unwrap_or(0);
            f.archived = r.get::<_, Option<i64>>(13)?.unwrap_or(0);
            f.trash = r.get::<_, Option<i64>>(14)?.unwrap_or(0);
            f.sample_count = r.get::<_, Option<i64>>(15)?.unwrap_or(0);
            Ok(())
        },
    )
    .map_err(|e| e.to_string())?;

    // Exact tag counts via json_each
    let mut tag_stmt = conn
        .prepare(
            "SELECT je.value, COUNT(*) AS cnt
             FROM clips, json_each(clips.tags) AS je
             WHERE clips.trashed_at IS NULL AND clips.archived = 0
               AND je.value IS NOT NULL AND TRIM(je.value) != ''
             GROUP BY je.value
             ORDER BY cnt DESC, je.value ASC",
        )
        .map_err(|e| e.to_string())?;
    let tags = tag_stmt
        .query_map([], |r| {
            Ok(TagCount {
                tag: r.get(0)?,
                count: r.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;
    for row in tags {
        f.tags.push(row.map_err(|e| e.to_string())?);
    }

    // Source app + window counts (for Smart Sources hierarchy)
    let mut src_stmt = conn
        .prepare(
            "SELECT source_app, source_window, COUNT(*) AS cnt
             FROM clips
             WHERE trashed_at IS NULL AND archived = 0
               AND source_app IS NOT NULL AND TRIM(source_app) != ''
             GROUP BY source_app, source_window
             ORDER BY cnt DESC",
        )
        .map_err(|e| e.to_string())?;
    let sources = src_stmt
        .query_map([], |r| {
            Ok(SourceCount {
                source_app: r.get(0)?,
                source_window: r.get(1)?,
                count: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    for row in sources {
        f.sources.push(row.map_err(|e| e.to_string())?);
    }

    // Workspace counts
    let mut ws_stmt = conn
        .prepare(
            "SELECT workspace_id, COUNT(*) AS cnt
             FROM clips
             WHERE trashed_at IS NULL AND archived = 0
               AND workspace_id IS NOT NULL AND TRIM(workspace_id) != ''
             GROUP BY workspace_id",
        )
        .map_err(|e| e.to_string())?;
    let wss = ws_stmt
        .query_map([], |r| {
            Ok(WorkspaceCount {
                workspace_id: r.get(0)?,
                count: r.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;
    for row in wss {
        f.workspaces.push(row.map_err(|e| e.to_string())?);
    }

    Ok(f)
}

pub fn list_clips_paged(conn: &Connection, req: &ClipListQuery) -> Result<ClipPage, String> {
    let now = now_ms();
    let (mut conds, mut vals) = build_clip_filter_sql(
        req.filter.as_deref(),
        req.tag.as_deref(),
        req.source.as_deref(),
        req.workspace.as_deref(),
        now,
    );
    let q = req.query.as_deref().unwrap_or("").trim();
    let order = clip_order_sql(req.sort.as_deref());
    let limit = req.limit.unwrap_or(200).clamp(1, 5000);
    let offset = req.offset.unwrap_or(0).max(0);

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
        let where_clause = format!("WHERE {}", fts_conds.join(" AND "));
        let count_sql = format!("SELECT COUNT(*) FROM clips {where_clause}");
        if let Ok(total) = conn.query_row(&count_sql, params_from_iter(fts_vals.iter()), |r| {
            r.get::<_, i64>(0)
        }) {
            let mut page_vals = fts_vals;
            page_vals.push(SqlValue::Integer(limit));
            page_vals.push(SqlValue::Integer(offset));
            let sql = format!(
                "SELECT {CLIP_LIST_COLS} FROM clips {where_clause} {order} LIMIT ? OFFSET ?"
            );
            if let Ok(mut stmt) = conn.prepare(&sql) {
                if let Ok(rows) = stmt.query_map(params_from_iter(page_vals.iter()), row_to_clip) {
                    let mut items = Vec::new();
                    let mut failed = false;
                    for r in rows {
                        match r {
                            Ok(c) => items.push(c),
                            Err(_) => {
                                failed = true;
                                break;
                            }
                        }
                    }
                    if !failed {
                        let has_more = offset + (items.len() as i64) < total;
                        return Ok(ClipPage {
                            items,
                            total,
                            has_more,
                        });
                    }
                }
            }
        }
        // Fallback: LIKE search
        for term in q.split_whitespace() {
            conds.push("(text || ' ' || COALESCE(title,'') || ' ' || tags || ' ' || COALESCE(note,'') || ' ' || COALESCE(source_app,'') || ' ' || COALESCE(source_window,'') || ' ' || COALESCE(ocr_text,'') || ' ' || COALESCE(description,'') || ' ' || COALESCE(site_name,'')) LIKE ?".into());
            vals.push(SqlValue::Text(format!("%{}%", term)));
        }
    }

    let where_clause = if conds.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", conds.join(" AND "))
    };
    let count_sql = format!("SELECT COUNT(*) FROM clips {where_clause}");
    let total: i64 = conn
        .query_row(&count_sql, params_from_iter(vals.iter()), |r| r.get(0))
        .map_err(|e| e.to_string())?;
    vals.push(SqlValue::Integer(limit));
    vals.push(SqlValue::Integer(offset));
    let sql = format!("SELECT {CLIP_LIST_COLS} FROM clips {where_clause} {order} LIMIT ? OFFSET ?");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params_from_iter(vals.iter()), row_to_clip)
        .map_err(|e| e.to_string())?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r.map_err(|e| e.to_string())?);
    }
    let has_more = offset + (items.len() as i64) < total;
    Ok(ClipPage {
        items,
        total,
        has_more,
    })
}

pub fn list_clips(
    conn: &Connection,
    filter: Option<&str>,
    tag: Option<&str>,
    query: Option<&str>,
) -> Result<Vec<Clip>, String> {
    let page = list_clips_paged(
        conn,
        &ClipListQuery {
            filter: filter.map(String::from),
            tag: tag.map(String::from),
            query: query.map(String::from),
            limit: Some(5000),
            offset: Some(0),
            ..Default::default()
        },
    )?;
    Ok(page.items)
}

pub fn clean_tags(tags: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for t in tags {
        let c = t.trim().trim_start_matches('#').to_lowercase();
        if !c.is_empty() && !out.contains(&c) {
            out.push(c);
        }
    }
    out
}

/// Rename a tag across all clips (deduplicating when the target tag already exists on a clip)
/// and refresh the FTS5 index for affected rows.
pub fn rename_tag(conn: &Connection, old_tag: &str, new_tag: &str) -> Result<usize, String> {
    let old_clean = old_tag.trim().trim_start_matches('#').to_lowercase();
    let new_clean = new_tag.trim().trim_start_matches('#').to_lowercase();
    if old_clean.is_empty() || new_clean.is_empty() {
        return Err("Tag name cannot be empty".into());
    }
    if old_clean == new_clean {
        return Ok(0);
    }
    let ids: Vec<String> = {
        let mut stmt = conn
            .prepare(
                "SELECT id FROM clips WHERE EXISTS (SELECT 1 FROM json_each(clips.tags) WHERE json_each.value = ?1)",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![old_clean], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };
    let mut updated = 0usize;
    for id in ids {
        if let Some(mut clip) = get_clip(conn, &id)? {
            let renamed: Vec<String> = clip
                .tags
                .into_iter()
                .map(|t| if t == old_clean { new_clean.clone() } else { t })
                .collect();
            clip.tags = clean_tags(renamed);
            write_clip_row(conn, &clip)?;
            fts_upsert(conn, &clip);
            updated += 1;
        }
    }
    Ok(updated)
}

/// Remove a tag from every clip that has it and refresh the FTS5 index for affected rows.
pub fn delete_tag(conn: &Connection, tag: &str) -> Result<usize, String> {
    let clean = tag.trim().trim_start_matches('#').to_lowercase();
    if clean.is_empty() {
        return Ok(0);
    }
    let ids: Vec<String> = {
        let mut stmt = conn
            .prepare(
                "SELECT id FROM clips WHERE EXISTS (SELECT 1 FROM json_each(clips.tags) WHERE json_each.value = ?1)",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![clean], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };
    let mut updated = 0usize;
    for id in ids {
        if let Some(mut clip) = get_clip(conn, &id)? {
            clip.tags.retain(|t| t != &clean);
            write_clip_row(conn, &clip)?;
            fts_upsert(conn, &clip);
            updated += 1;
        }
    }
    Ok(updated)
}

fn write_clip_row(conn: &Connection, clip: &Clip) -> Result<(), String> {
    let files_json = if clip.files.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&clip.files).unwrap_or_else(|_| "[]".into()))
    };
    conn.execute(
        "UPDATE clips SET kind = ?1, text = ?2, title = ?3, description = ?4, site_name = ?5, thumbnail_url = ?6, favicon_url = ?7, html = ?8, rtf = ?9, files_json = ?10, blob_path = ?11, thumb_data = ?12, image_width = ?13, image_height = ?14, ocr_text = ?15, source_app = ?16, source_window = ?17, tags = ?18, note = ?19, status = ?20, workspace_id = ?21, pinned = ?22, saved = ?23, archived = ?24, sensitive = ?25, loading = ?26, use_count = ?27, created_at = ?28, last_used_at = ?29, trashed_at = ?30, snoozed_until = ?31, content_hash = ?32, size_bytes = ?33 WHERE id = ?34",
        params![
            clip.kind,
            clip.text,
            clip.title,
            clip.description,
            clip.site_name,
            clip.thumbnail_url,
            clip.favicon_url,
            clip.html,
            clip.rtf,
            files_json,
            clip.blob_path,
            clip.thumb_data,
            clip.image_width,
            clip.image_height,
            clip.ocr_text,
            clip.source_app,
            clip.source_window,
            serde_json::to_string(&clip.tags).unwrap_or_else(|_| "[]".into()),
            clip.note,
            clip.status,
            clip.workspace_id,
            if clip.pinned { 1 } else { 0 },
            if clip.saved { 1 } else { 0 },
            if clip.archived { 1 } else { 0 },
            if clip.sensitive { 1 } else { 0 },
            if clip.loading { 1 } else { 0 },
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
    Ok(())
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
    if let Some(ws) = patch.workspace_id {
        clip.workspace_id = if ws.trim().is_empty() { None } else { Some(ws) };
    }

    write_clip_row(conn, &clip)?;
    fts_upsert(conn, &clip);
    Ok(Some(clip))
}

pub fn apply_metadata(
    conn: &Connection,
    id: &str,
    title: Option<String>,
    description: Option<String>,
    site_name: Option<String>,
    thumbnail_url: Option<String>,
    favicon_url: Option<String>,
) -> Result<Option<Clip>, String> {
    let Some(mut clip) = get_clip(conn, id)? else {
        return Ok(None);
    };
    if let Some(t) = title {
        if !t.trim().is_empty() {
            clip.title = Some(t);
        }
    }
    if description.is_some() {
        clip.description = description;
    }
    if site_name.is_some() {
        clip.site_name = site_name;
    }
    if thumbnail_url.is_some() {
        clip.thumbnail_url = thumbnail_url;
    }
    if favicon_url.is_some() {
        clip.favicon_url = favicon_url;
    }
    clip.loading = false;
    write_clip_row(conn, &clip)?;
    fts_upsert(conn, &clip);
    Ok(Some(clip))
}

pub fn set_ocr_text(conn: &Connection, id: &str, text: &str) -> Result<Option<Clip>, String> {
    let Some(mut clip) = get_clip(conn, id)? else {
        return Ok(None);
    };
    clip.ocr_text = if text.trim().is_empty() {
        None
    } else {
        Some(text.trim().to_string())
    };
    write_clip_row(conn, &clip)?;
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

// ---------- Bulk import ----------

pub struct BulkImportOutcome {
    pub imported: usize,
    pub skipped: usize,
    pub scheduled: Vec<(String, String)>,
}

pub fn bulk_import(
    conn: &Connection,
    items: &[ImportItem],
    skip_duplicates: bool,
    enrich_missing_metadata: bool,
) -> Result<BulkImportOutcome, String> {
    let existing_docs: Vec<(String, Option<String>)> = {
        let mut stmt = conn
            .prepare("SELECT id, text FROM clips WHERE kind = 'link'")
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in mapped {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };
    let _ = existing_docs;
    let existing_urls: Vec<String> = {
        let mut stmt = conn
            .prepare("SELECT text FROM clips WHERE kind = 'link'")
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in mapped {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };
    let mut seen_urls: std::collections::HashSet<String> = existing_urls.into_iter().collect();
    let now = now_ms();
    let mut imported = 0usize;
    let mut skipped = 0usize;
    let mut scheduled: Vec<(String, String)> = Vec::new();

    for entry in items {
        let raw_url = entry
            .url
            .as_deref()
            .map(|u| u.trim())
            .filter(|u| !u.is_empty());
        let is_link = entry.kind == "link" || raw_url.is_some();
        if is_link {
            let Some(url) = raw_url else {
                skipped += 1;
                continue;
            };
            if seen_urls.contains(url) {
                if skip_duplicates {
                    skipped += 1;
                    continue;
                }
            } else {
                seen_urls.insert(url.to_string());
            }
            let clean_tags = clean_tags(entry.tags.clone());
            let note = {
                let t = entry.text.trim();
                if t.is_empty() || t == url {
                    None
                } else {
                    Some(t.to_string())
                }
            };
            let title = entry.title.clone().filter(|t| !t.trim().is_empty());
            let needs_meta = enrich_missing_metadata && title.is_none();
            let search_text = make_search_text(
                url,
                title.as_deref(),
                entry.description.as_deref(),
                entry.site_name.as_deref(),
                &clean_tags,
            );
            let id = Uuid::new_v4().to_string();
            let created_at = entry.created_at.unwrap_or(now);
            conn.execute(
                "INSERT INTO clips (id, kind, text, title, description, site_name, thumbnail_url, favicon_url, html, rtf, files_json, blob_path, thumb_data, image_width, image_height, ocr_text, source_app, source_window, tags, note, status, workspace_id, pinned, saved, archived, sensitive, loading, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes)
                 VALUES (?1, 'link', ?2, ?3, ?4, ?5, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Import', NULL, ?6, ?7, NULL, NULL, ?8, 0, ?9, 0, ?10, 1, ?11, ?11, NULL, NULL, ?12, ?13)",
                params![
                    id,
                    url,
                    title,
                    entry.description,
                    entry.site_name,
                    serde_json::to_string(&clean_tags).unwrap_or_else(|_| "[]".into()),
                    note,
                    if entry.pinned.unwrap_or(false) { 1 } else { 0 },
                    if entry.archived.unwrap_or(false) { 1 } else { 0 },
                    if needs_meta { 1 } else { 0 },
                    created_at,
                    format!("txt:{}", crate::watcher::sha256_hex(url.as_bytes())),
                    url.len() as i64,
                ],
            )
            .map_err(|e| e.to_string())?;
            // Keep searchText column populated.
            conn.execute("UPDATE clips SET text = ?1 WHERE id = ?2", params![url, id])
                .map_err(|e| e.to_string())?;
            let _ = search_text;
            if let Some(clip) = get_clip(conn, &id)? {
                fts_upsert(conn, &clip);
            }
            if needs_meta {
                scheduled.push((id, url.to_string()));
            }
            imported += 1;
        } else {
            let text = entry.text.clone();
            if text.trim().is_empty() {
                skipped += 1;
                continue;
            }
            let clean_tags = clean_tags(entry.tags.clone());
            let title = entry.title.clone().filter(|t| !t.trim().is_empty());
            let id = Uuid::new_v4().to_string();
            let created_at = entry.created_at.unwrap_or(now);
            let search_text = make_search_text(
                &text,
                title.as_deref(),
                entry.description.as_deref(),
                None,
                &clean_tags,
            );
            conn.execute(
                "INSERT INTO clips (id, kind, text, title, description, site_name, thumbnail_url, favicon_url, html, rtf, files_json, blob_path, thumb_data, image_width, image_height, ocr_text, source_app, source_window, tags, note, status, workspace_id, pinned, saved, archived, sensitive, loading, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes)
                 VALUES (?1, 'text', ?2, ?3, ?4, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Import', NULL, ?5, NULL, NULL, NULL, ?6, 0, ?7, 0, 0, 1, ?8, ?8, NULL, NULL, ?9, ?10)",
                params![
                    id,
                    text,
                    title,
                    entry.description,
                    serde_json::to_string(&clean_tags).unwrap_or_else(|_| "[]".into()),
                    if entry.pinned.unwrap_or(false) { 1 } else { 0 },
                    if entry.archived.unwrap_or(false) { 1 } else { 0 },
                    created_at,
                    format!("txt:{}", crate::watcher::sha256_hex(text.as_bytes())),
                    text.len() as i64,
                ],
            )
            .map_err(|e| e.to_string())?;
            let _ = search_text;
            if let Some(clip) = get_clip(conn, &id)? {
                fts_upsert(conn, &clip);
            }
            imported += 1;
        }
    }

    Ok(BulkImportOutcome {
        imported,
        skipped,
        scheduled,
    })
}

fn make_search_text(
    text: &str,
    title: Option<&str>,
    description: Option<&str>,
    site_name: Option<&str>,
    tags: &[String],
) -> String {
    [
        text,
        title.unwrap_or(""),
        description.unwrap_or(""),
        site_name.unwrap_or(""),
        &tags.join(" "),
    ]
    .join(" ")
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

// ---------- Workspaces ----------

pub fn list_workspaces(conn: &Connection) -> Result<Vec<Workspace>, String> {
    let mut stmt = conn
        .prepare("SELECT id, name, created_at, updated_at FROM workspaces ORDER BY created_at ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Workspace {
                id: r.get(0)?,
                name: r.get(1)?,
                created_at: r.get(2)?,
                updated_at: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn save_workspace(
    conn: &Connection,
    id: Option<String>,
    name: String,
) -> Result<Workspace, String> {
    let clean = name.trim().to_string();
    if clean.is_empty() {
        return Err("Workspace name is required".into());
    }
    let now = now_ms();
    if let Some(existing_id) = id {
        conn.execute(
            "UPDATE workspaces SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![clean, now, existing_id],
        )
        .map_err(|e| e.to_string())?;
        return conn
            .query_row(
                "SELECT id, name, created_at, updated_at FROM workspaces WHERE id = ?1",
                params![existing_id],
                |r| {
                    Ok(Workspace {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        created_at: r.get(2)?,
                        updated_at: r.get(3)?,
                    })
                },
            )
            .map_err(|e| e.to_string());
    }
    let new_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO workspaces (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
        params![new_id, clean, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(Workspace {
        id: new_id,
        name: clean,
        created_at: now,
        updated_at: now,
    })
}

pub fn delete_workspace(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE clips SET workspace_id = NULL WHERE workspace_id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM workspaces WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ---------- Sample pack / seed data ----------

pub struct SeedClip {
    pub kind: String,
    pub text: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub site_name: Option<String>,
    pub thumbnail_url: Option<String>,
    pub favicon_url: Option<String>,
    pub html: Option<String>,
    pub rtf: Option<String>,
    pub files: Vec<String>,
    pub blob_path: Option<String>,
    pub thumb_data: Option<String>,
    pub image_width: Option<i64>,
    pub image_height: Option<i64>,
    pub ocr_text: Option<String>,
    pub source_app: Option<String>,
    pub source_window: Option<String>,
    pub tags: Vec<String>,
    pub note: Option<String>,
    pub status: Option<String>,
    pub workspace_id: Option<String>,
    pub pinned: bool,
    pub saved: bool,
    pub archived: bool,
    pub sensitive: bool,
    pub use_count: i64,
    pub created_at: i64,
    pub last_used_at: i64,
    pub trashed_at: Option<i64>,
    pub snoozed_until: Option<i64>,
    pub content_hash: String,
    pub size_bytes: i64,
}

pub fn insert_seed_clip(conn: &Connection, clip: SeedClip) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    let tags = clean_tags(clip.tags);
    let files_json = if clip.files.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&clip.files).unwrap_or_else(|_| "[]".into()))
    };
    conn.execute(
        "INSERT INTO clips (id, kind, text, title, description, site_name, thumbnail_url, favicon_url, html, rtf, files_json, blob_path, thumb_data, image_width, image_height, ocr_text, source_app, source_window, tags, note, status, workspace_id, pinned, saved, archived, sensitive, loading, use_count, created_at, last_used_at, trashed_at, snoozed_until, content_hash, size_bytes, is_seed)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, 0, ?27, ?28, ?29, ?30, ?31, ?32, ?33, 1)",
        params![
            id,
            clip.kind,
            clip.text,
            clip.title,
            clip.description,
            clip.site_name,
            clip.thumbnail_url,
            clip.favicon_url,
            clip.html,
            clip.rtf,
            files_json,
            clip.blob_path,
            clip.thumb_data,
            clip.image_width,
            clip.image_height,
            clip.ocr_text,
            clip.source_app,
            clip.source_window,
            serde_json::to_string(&tags).unwrap_or_else(|_| "[]".into()),
            clip.note,
            clip.status,
            clip.workspace_id,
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
        ],
    )
    .map_err(|e| e.to_string())?;
    if let Some(c) = get_clip(conn, &id)? {
        fts_upsert(conn, &c);
    }
    Ok(id)
}

pub fn insert_seed_snippet(conn: &Connection, title: &str, body: &str) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    let now = now_ms();
    conn.execute(
        "INSERT INTO snippets (id, title, body, created_at, updated_at, is_seed) VALUES (?1, ?2, ?3, ?4, ?4, 1)",
        params![id, title, body, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

pub fn insert_seed_workspace(conn: &Connection, name: &str) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    let now = now_ms();
    conn.execute(
        "INSERT INTO workspaces (id, name, created_at, updated_at, is_seed) VALUES (?1, ?2, ?3, ?3, 1)",
        params![id, name, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

/// Remove all sample clips, snippets, and workspaces. Returns blob paths to delete.
pub fn unload_seed_data(conn: &Connection) -> Result<Vec<String>, String> {
    let rows: Vec<(String, Option<String>)> = {
        let mut stmt = conn
            .prepare("SELECT id, blob_path FROM clips WHERE is_seed = 1")
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map([], |r| {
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
        fts_delete(conn, &id);
        if let Some(b) = blob {
            blobs.push(b);
        }
    }
    conn.execute("DELETE FROM clips WHERE is_seed = 1", [])
        .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE clips SET workspace_id = NULL WHERE workspace_id IN (SELECT id FROM workspaces WHERE is_seed = 1)",
        [],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM workspaces WHERE is_seed = 1", [])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM snippets WHERE is_seed = 1", [])
        .map_err(|e| e.to_string())?;
    Ok(blobs)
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
            source_app: Some("TestApp".into()),
            source_window: Some("Test Window".into()),
            tags: Vec::new(),
            sensitive: false,
            loading: false,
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
    fn list_payload_omits_thumbnails_and_lazy_thumbnail_returns_them() {
        let conn = memory_db();
        let mut img = sample("", "image", "img:thumbtest");
        img.thumb_data = Some("data:image/png;base64,AAAA".into());
        let (clip, _) = insert_or_bump_clip(&conn, img).unwrap();
        let listed = list_clips(&conn, None, None, None).unwrap();
        assert!(listed.iter().all(|c| c.thumb_data.is_none()));
        assert_eq!(
            get_clip_thumbnail(&conn, &clip.id).as_deref(),
            Some("data:image/png;base64,AAAA")
        );
        assert_eq!(
            get_clip(&conn, &clip.id)
                .unwrap()
                .unwrap()
                .thumb_data
                .as_deref(),
            Some("data:image/png;base64,AAAA")
        );
    }

    #[test]
    fn unfiltered_list_includes_trashed_and_archived_clips() {
        let conn = memory_db();
        let (active, _) =
            insert_or_bump_clip(&conn, sample("active clip", "text", "txt:active")).unwrap();
        let (archived, _) =
            insert_or_bump_clip(&conn, sample("archived clip", "text", "txt:arch")).unwrap();
        let (trashed, _) =
            insert_or_bump_clip(&conn, sample("trashed clip", "text", "txt:trash")).unwrap();
        update_clip(
            &conn,
            &archived.id,
            ClipPatch {
                archived: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        trash_clip(&conn, &trashed.id).unwrap();

        // Full dataset (what the frontend loads) includes every state.
        let all = list_clips(&conn, None, None, None).unwrap();
        let ids: Vec<String> = all.into_iter().map(|c| c.id).collect();
        assert_eq!(ids.len(), 3);
        assert!(ids.contains(&active.id));
        assert!(ids.contains(&archived.id));
        assert!(ids.contains(&trashed.id));

        // "all" filter excludes archived/trash, while dedicated filters still work.
        let visible = list_clips(&conn, Some("all"), None, None).unwrap();
        assert_eq!(visible.len(), 1);
        assert_eq!(visible[0].id, active.id);
        assert_eq!(
            list_clips(&conn, Some("trash"), None, None).unwrap()[0].id,
            trashed.id
        );
        assert_eq!(
            list_clips(&conn, Some("archived"), None, None).unwrap()[0].id,
            archived.id
        );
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

    #[test]
    fn metadata_ocr_and_workspaces() {
        let conn = memory_db();
        let (clip, _) = insert_or_bump_clip(
            &conn,
            sample("https://example.com/article", "link", "txt:link"),
        )
        .unwrap();
        let updated = apply_metadata(
            &conn,
            &clip.id,
            Some("Example title".into()),
            Some("Example description".into()),
            Some("example.com".into()),
            Some("https://example.com/thumb.png".into()),
            Some("https://example.com/favicon.ico".into()),
        )
        .unwrap()
        .unwrap();
        assert_eq!(updated.title.as_deref(), Some("Example title"));
        assert_eq!(updated.description.as_deref(), Some("Example description"));
        assert_eq!(updated.site_name.as_deref(), Some("example.com"));
        assert!(!updated.loading);
        let hits = list_clips(&conn, Some("all"), None, Some("description")).unwrap();
        assert_eq!(hits.len(), 1);

        set_ocr_text(&conn, &clip.id, "Invoice total 42 dollars").unwrap();
        let hits = list_clips(&conn, Some("all"), None, Some("invoice")).unwrap();
        assert_eq!(hits.len(), 1);

        let ws = save_workspace(&conn, None, "Client A".into()).unwrap();
        let list = list_workspaces(&conn).unwrap();
        assert_eq!(list.len(), 1);
        update_clip(
            &conn,
            &clip.id,
            ClipPatch {
                workspace_id: Some(ws.id.clone()),
                ..Default::default()
            },
        )
        .unwrap();
        let c = get_clip(&conn, &clip.id).unwrap().unwrap();
        assert_eq!(c.workspace_id.as_deref(), Some(ws.id.as_str()));
        delete_workspace(&conn, &ws.id).unwrap();
        let c = get_clip(&conn, &clip.id).unwrap().unwrap();
        assert!(c.workspace_id.is_none());
    }

    #[test]
    fn seed_data_loads_and_unloads_without_touching_user_clips() {
        let conn = memory_db();
        let (user_clip, _) =
            insert_or_bump_clip(&conn, sample("user note", "text", "txt:user")).unwrap();
        let ws = insert_seed_workspace(&conn, "Sample Workspace").unwrap();
        insert_seed_snippet(&conn, "Sample snippet", "Hello {{date}}").unwrap();
        let seed_id = insert_seed_clip(
            &conn,
            SeedClip {
                kind: "text".into(),
                text: "sample note".into(),
                title: Some("Sample".into()),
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
                ocr_text: None,
                source_app: Some("Sample".into()),
                source_window: None,
                tags: vec!["demo".into()],
                note: None,
                status: None,
                workspace_id: Some(ws.clone()),
                pinned: false,
                saved: true,
                archived: false,
                sensitive: false,
                use_count: 1,
                created_at: now_ms(),
                last_used_at: now_ms(),
                trashed_at: None,
                snoozed_until: None,
                content_hash: "seed:test".into(),
                size_bytes: 11,
            },
        )
        .unwrap();
        assert_eq!(list_clips(&conn, Some("all"), None, None).unwrap().len(), 2);
        assert_eq!(list_workspaces(&conn).unwrap().len(), 1);
        assert_eq!(list_snippets(&conn).unwrap().len(), 1);
        assert!(get_clip(&conn, &seed_id).unwrap().unwrap().is_seed);

        let blobs = unload_seed_data(&conn).unwrap();
        assert!(blobs.is_empty());
        let clips = list_clips(&conn, Some("all"), None, None).unwrap();
        assert_eq!(clips.len(), 1);
        assert_eq!(clips[0].id, user_clip.id);
        assert!(list_workspaces(&conn).unwrap().is_empty());
        assert!(list_snippets(&conn).unwrap().is_empty());
    }

    #[test]
    fn bulk_import_skips_duplicate_urls_and_imports_notes() {
        let conn = memory_db();
        let items = vec![
            ImportItem {
                kind: "link".into(),
                text: "my note".into(),
                url: Some("https://example.com/a".into()),
                title: Some("Example A".into()),
                description: Some("Desc".into()),
                site_name: Some("example.com".into()),
                tags: vec!["#Dev".into(), "Reading".into()],
                pinned: Some(true),
                archived: None,
                read: None,
                created_at: Some(1000),
            },
            ImportItem {
                kind: "text".into(),
                text: "Just a note".into(),
                url: None,
                title: None,
                description: None,
                site_name: None,
                tags: vec!["ideas".into()],
                pinned: None,
                archived: None,
                read: None,
                created_at: Some(2000),
            },
        ];
        let out = bulk_import(&conn, &items, true, false).unwrap();
        assert_eq!(out.imported, 2);
        assert_eq!(out.skipped, 0);
        let clips = list_clips(&conn, Some("all"), None, None).unwrap();
        assert_eq!(clips.len(), 2);
        let link = clips.iter().find(|c| c.kind == "link").unwrap();
        assert_eq!(link.text, "https://example.com/a");
        assert_eq!(link.note.as_deref(), Some("my note"));
        assert_eq!(link.tags, vec!["dev", "reading"]);
        assert!(link.pinned);

        let out2 = bulk_import(&conn, &items, true, false).unwrap();
        assert_eq!(out2.imported, 1);
        assert_eq!(out2.skipped, 1);
    }

    #[test]
    fn paged_fts5_and_exact_json_tag_matching() {
        let conn = memory_db();
        for i in 0..5 {
            let mut c = sample(&format!("alpha item {i}"), "text", &format!("h-alpha-{i}"));
            c.tags = vec![if i == 0 { "dev".into() } else { "development".into() }];
            insert_or_bump_clip(&conn, c).unwrap();
        }
        // json_each must match exact tag "dev", not substring "development".
        let page = list_clips_paged(
            &conn,
            &ClipListQuery {
                filter: Some("all".into()),
                tag: Some("dev".into()),
                limit: Some(10),
                offset: Some(0),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items.len(), 1);
        assert!(!page.has_more);

        // Pagination + total count across FTS5 query.
        let p1 = list_clips_paged(
            &conn,
            &ClipListQuery {
                filter: Some("all".into()),
                query: Some("alpha".into()),
                limit: Some(2),
                offset: Some(0),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(p1.total, 5);
        assert_eq!(p1.items.len(), 2);
        assert!(p1.has_more);

        let p2 = list_clips_paged(
            &conn,
            &ClipListQuery {
                filter: Some("all".into()),
                query: Some("alpha".into()),
                limit: Some(2),
                offset: Some(4),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(p2.total, 5);
        assert_eq!(p2.items.len(), 1);
        assert!(!p2.has_more);
    }
}
