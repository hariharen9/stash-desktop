use crate::db;
use crate::state::AppState;
use std::process::Command;
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};

/// OCR uses the optional `tesseract` CLI if it is installed on the system.
/// Availability is cached for the lifetime of the process to avoid spawning
/// `tesseract --version` on every image capture.
pub fn available() -> bool {
    static AVAILABLE: OnceLock<bool> = OnceLock::new();
    *AVAILABLE.get_or_init(|| {
        Command::new("tesseract")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    })
}

pub fn run_ocr(image_path: &str) -> Option<String> {
    if !available() {
        return None;
    }
    let output = Command::new("tesseract")
        .args([image_path, "stdout", "--psm", "6"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

/// Run OCR in the background and store the extracted text on the clip.
pub fn spawn_ocr(app: AppHandle, item_id: String, blob_path: String) {
    std::thread::spawn(move || {
        let Some(text) = run_ocr(&blob_path) else {
            return;
        };
        let state = app.state::<AppState>();
        let result = {
            let conn = state.db.lock().unwrap();
            db::set_ocr_text(&conn, &item_id, &text)
        };
        if result.is_ok() {
            let _ = app.emit("clips-changed", ());
        }
    });
}
