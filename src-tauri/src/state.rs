use crate::models::Settings;
use image::RgbaImage;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

pub struct PreviousTarget {
    pub hwnd: Option<isize>,
    pub app: Option<String>,
    pub window: Option<String>,
}

pub struct AppState {
    pub db: Mutex<Connection>,
    #[allow(dead_code)]
    pub data_dir: PathBuf,
    pub blobs_dir: PathBuf,
    pub settings: Mutex<Settings>,
    /// Hash of content we just wrote to the clipboard ourselves, plus when it was written.
    pub suppress_hash: Mutex<Option<(String, Instant)>>,
    /// The app/window that was focused before the Quick Panel was opened.
    pub previous_target: Mutex<Option<PreviousTarget>>,
    /// Screenshot waiting for a region selection in the Snip overlay.
    pub snip: Mutex<Option<RgbaImage>>,
}
