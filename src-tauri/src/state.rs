use crate::models::Settings;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

pub struct AppState {
    pub db: Mutex<Connection>,
    #[allow(dead_code)]
    pub data_dir: PathBuf,
    pub blobs_dir: PathBuf,
    pub settings: Mutex<Settings>,
    /// Hash of content we just wrote to the clipboard ourselves, plus when it was written.
    pub suppress_hash: Mutex<Option<(String, Instant)>>,
    /// OS window handle that was focused before the Quick Panel was opened (Windows).
    pub previous_window: Mutex<Option<isize>>,
}
