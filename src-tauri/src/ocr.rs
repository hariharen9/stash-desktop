use crate::db;
use crate::state::AppState;
use std::process::Command;
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};

/// Which OCR backend is active on this system.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[allow(dead_code)]
pub enum OcrEngine {
    WindowsMedia,
    MacosVision,
    Tesseract,
    None,
}

impl OcrEngine {
    pub fn label(self) -> &'static str {
        match self {
            OcrEngine::WindowsMedia => "Windows Media OCR (built-in)",
            OcrEngine::MacosVision => "macOS Vision (built-in)",
            OcrEngine::Tesseract => "Tesseract CLI",
            OcrEngine::None => "Unavailable",
        }
    }
}

fn tesseract_available() -> bool {
    static AVAILABLE: OnceLock<bool> = OnceLock::new();
    *AVAILABLE.get_or_init(|| {
        Command::new("tesseract")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    })
}

#[cfg(target_os = "windows")]
fn windows_ocr_available() -> bool {
    static AVAILABLE: OnceLock<bool> = OnceLock::new();
    *AVAILABLE.get_or_init(|| {
        // Windows 10/11 ships Windows.Media.Ocr via WinRT; verify it is loadable once.
        let script = r#"
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  if ($null -ne [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()) {
    Write-Output "OK"
  }
} catch {}
"#;
        Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ])
            .output()
            .map(|o| o.status.success() && String::from_utf8_lossy(&o.stdout).contains("OK"))
            .unwrap_or(false)
    })
}

#[cfg(target_os = "macos")]
fn macos_vision_available() -> bool {
    static AVAILABLE: OnceLock<bool> = OnceLock::new();
    *AVAILABLE.get_or_init(|| {
        Command::new("swift")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    })
}

/// Detect the best available OCR engine once per process.
pub fn engine() -> OcrEngine {
    static ENGINE: OnceLock<OcrEngine> = OnceLock::new();
    *ENGINE.get_or_init(|| {
        #[cfg(target_os = "windows")]
        {
            if windows_ocr_available() {
                return OcrEngine::WindowsMedia;
            }
        }
        #[cfg(target_os = "macos")]
        {
            if macos_vision_available() {
                return OcrEngine::MacosVision;
            }
        }
        if tesseract_available() {
            OcrEngine::Tesseract
        } else {
            OcrEngine::None
        }
    })
}

pub fn engine_label() -> &'static str {
    engine().label()
}

pub fn available() -> bool {
    engine() != OcrEngine::None
}

#[cfg(target_os = "windows")]
fn run_windows_ocr(image_path: &str) -> Option<String> {
    // Pass path via environment variable to avoid any PowerShell quoting/injection issues.
    let script = r#"
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$path = $env:STASH_OCR_PATH
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) { exit 1 }
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output $result.Text
"#;
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .env("STASH_OCR_PATH", image_path)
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

#[cfg(target_os = "macos")]
fn run_macos_vision_ocr(image_path: &str) -> Option<String> {
    let script = r#"
import Foundation
import Vision
import AppKit

guard let path = ProcessInfo.processInfo.environment["STASH_OCR_PATH"],
      let img = NSImage(contentsOfFile: path),
      let tiff = img.tiffRepresentation,
      let rep = NSBitmapImageRep(data: tiff),
      let cgImage = rep.cgImage else {
  exit(1)
}
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.usesLanguageCorrection = true
let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
try handler.perform([req])
let lines = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }
print(lines.joined(separator: "\n"))
"#;
    let output = Command::new("swift")
        .args(["-e", script])
        .env("STASH_OCR_PATH", image_path)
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

fn run_tesseract(image_path: &str) -> Option<String> {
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

pub fn run_ocr(image_path: &str) -> Option<String> {
    match engine() {
        OcrEngine::WindowsMedia => {
            #[cfg(target_os = "windows")]
            {
                run_windows_ocr(image_path).or_else(|| {
                    if tesseract_available() {
                        run_tesseract(image_path)
                    } else {
                        None
                    }
                })
            }
            #[cfg(not(target_os = "windows"))]
            {
                None
            }
        }
        OcrEngine::MacosVision => {
            #[cfg(target_os = "macos")]
            {
                run_macos_vision_ocr(image_path).or_else(|| {
                    if tesseract_available() {
                        run_tesseract(image_path)
                    } else {
                        None
                    }
                })
            }
            #[cfg(not(target_os = "macos"))]
            {
                None
            }
        }
        OcrEngine::Tesseract => run_tesseract(image_path),
        OcrEngine::None => None,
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
