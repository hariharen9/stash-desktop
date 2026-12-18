use crate::models::Settings;
use image::RgbaImage;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;
use std::time::Instant;

pub struct PreviousTarget {
    pub hwnd: Option<isize>,
    pub app: Option<String>,
    pub window: Option<String>,
}

pub struct VaultSession {
    pub dek: Option<Vec<u8>>,
    pub last_activity: Instant,
}

impl VaultSession {
    pub fn new() -> Self {
        Self {
            dek: None,
            last_activity: Instant::now(),
        }
    }

    pub fn is_unlocked(&self) -> bool {
        self.dek.is_some()
    }

    pub fn touch(&mut self) {
        self.last_activity = Instant::now();
    }

    pub fn clear(&mut self) {
        if let Some(mut dek) = self.dek.take() {
            use zeroize::Zeroize;
            dek.zeroize();
        }
        self.last_activity = Instant::now();
    }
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
    /// Unlocked encrypted vault session (DEK in memory only while unlocked).
    pub vault: Mutex<VaultSession>,
    /// Guards against duplicate lazy window creation.
    pub main_building: AtomicBool,
    pub panel_building: AtomicBool,
    pub snip_building: AtomicBool,
    /// Suppresses spurious focus-loss events right after the panel is shown.
    pub panel_shown_at: Mutex<Option<Instant>>,
}
