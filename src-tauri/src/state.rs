use crate::models::Settings;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct AppState {
    pub db: Mutex<Connection>,
    #[allow(dead_code)]
    pub data_dir: PathBuf,
    pub blobs_dir: PathBuf,
    pub settings: Mutex<Settings>,
    pub suppress_hash: Mutex<Option<String>>,
}
