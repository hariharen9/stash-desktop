use regex::Regex;
use std::sync::OnceLock;

fn sensitive_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(concat!(
            r"(-----BEGIN [A-Z ]*PRIVATE KEY-----",
            r"|\b(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})\b",
            r"|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
            r"|(?i)(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*\S{6,})"
        ))
        .unwrap()
    })
}

fn color_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)^(#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$")
            .unwrap()
    })
}

pub fn is_sensitive(text: &str) -> bool {
    sensitive_re().is_match(text)
}

pub fn detect_kind(text: &str) -> String {
    let t = text.trim();
    if t.is_empty() {
        return "text".into();
    }
    if (t.starts_with("http://") || t.starts_with("https://"))
        && !t.chars().any(char::is_whitespace)
    {
        return "link".into();
    }
    if color_re().is_match(t) {
        return "color".into();
    }
    let looks_json =
        (t.starts_with('{') && t.ends_with('}')) || (t.starts_with('[') && t.ends_with(']'));
    if looks_json && serde_json::from_str::<serde_json::Value>(t).is_ok() {
        return "code".into();
    }
    if t.contains('\n') || t.len() > 24 {
        let code_tokens = [
            "function ",
            "const ",
            "let ",
            "var ",
            "import ",
            "export ",
            "def ",
            "class ",
            "return ",
            "=>",
            "SELECT ",
            "INSERT INTO",
            "#include",
            "pub fn ",
            "fn ",
            "<?php",
            "console.log(",
            "print(",
            "#!/",
            "{\n",
            "};\n",
        ];
        let hits = code_tokens.iter().filter(|tok| t.contains(**tok)).count();
        if hits >= 1
            && (t.contains('\n')
                || t.ends_with(';')
                || t.ends_with('}')
                || t.contains("=>")
                || t.contains("()"))
        {
            return "code".into();
        }
    }
    "text".into()
}

// ---------------- Windows platform helpers ----------------

#[cfg(target_os = "windows")]
pub fn clipboard_sequence() -> Option<u32> {
    unsafe { Some(windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber()) }
}

#[cfg(not(target_os = "windows"))]
pub fn clipboard_sequence() -> Option<u32> {
    None
}

#[cfg(target_os = "windows")]
pub fn foreground_info() -> (Option<String>, Option<String>) {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::Foundation::{CloseHandle, HWND};
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd: HWND = GetForegroundWindow();
        if hwnd.is_null() {
            return (None, None);
        }
        let mut title_buf = [0u16; 512];
        let title_len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        let window_title = if title_len > 0 {
            Some(String::from_utf16_lossy(&title_buf[..title_len as usize]))
        } else {
            None
        };

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return (None, window_title);
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return (None, window_title);
        }
        let mut path_buf = [0u16; 1024];
        let mut size = path_buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, path_buf.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        let app = if ok != 0 && size > 0 {
            let wide = &path_buf[..size as usize];
            let os = std::ffi::OsString::from_wide(wide);
            let path = std::path::PathBuf::from(os);
            path.file_stem().map(|s| s.to_string_lossy().to_string())
        } else {
            None
        };
        (app, window_title)
    }
}

#[cfg(target_os = "windows")]
pub fn foreground_hwnd() -> Option<isize> {
    unsafe {
        let hwnd = windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow();
        if hwnd.is_null() {
            None
        } else {
            Some(hwnd as isize)
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn foreground_hwnd() -> Option<isize> {
    None
}

#[cfg(target_os = "windows")]
pub fn focus_window(hwnd: isize) -> bool {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow;
    unsafe { SetForegroundWindow(hwnd as HWND) != 0 }
}

#[cfg(not(target_os = "windows"))]
pub fn focus_window(_hwnd: isize) -> bool {
    false
}

#[cfg(target_os = "macos")]
pub fn foreground_info() -> (Option<String>, Option<String>) {
    use std::process::Command;
    let script = r#"tell application "System Events"
  set frontApp to first application process whose frontmost is true
  set appName to name of frontApp
  try
    set winName to name of front window of frontApp
  on error
    set winName to ""
  end try
  return appName & linefeed & winName
end tell"#;
    let output = Command::new("osascript").args(["-e", script]).output();
    if let Ok(out) = output {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut lines = text.lines();
            let app = lines
                .next()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let window = lines
                .next()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            return (app, window);
        }
    }
    (None, None)
}

#[cfg(all(unix, not(target_os = "macos")))]
pub fn foreground_info() -> (Option<String>, Option<String>) {
    use std::process::Command;
    let output = |args: &[&str]| -> Option<String> {
        Command::new("xdotool")
            .args(args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let window_title = output(&["getactivewindow", "getwindowname"]);
    let app = output(&["getactivewindow", "getwindowpid"])
        .and_then(|pid| pid.parse::<u32>().ok())
        .and_then(|pid| std::fs::read_to_string(format!("/proc/{pid}/comm")).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    (app, window_title)
}

#[cfg(target_os = "windows")]
pub fn simulate_paste() -> bool {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    match Enigo::new(&Settings::default()) {
        Ok(mut enigo) => {
            let _ = enigo.key(Key::Control, Direction::Press);
            let res = enigo.key(Key::Unicode('v'), Direction::Click);
            let _ = enigo.key(Key::Control, Direction::Release);
            res.is_ok()
        }
        Err(_) => false,
    }
}

#[cfg(target_os = "macos")]
pub fn simulate_paste() -> bool {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    match Enigo::new(&Settings::default()) {
        Ok(mut enigo) => {
            let _ = enigo.key(Key::Meta, Direction::Press);
            let res = enigo.key(Key::Unicode('v'), Direction::Click);
            let _ = enigo.key(Key::Meta, Direction::Release);
            res.is_ok()
        }
        Err(_) => false,
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
pub fn simulate_paste() -> bool {
    std::process::Command::new("xdotool")
        .args(["key", "--clearmodifiers", "ctrl+v"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_kinds() {
        assert_eq!(detect_kind("https://example.com/path"), "link");
        assert_eq!(detect_kind("#ffd93d"), "color");
        assert_eq!(detect_kind("rgb(255, 0, 0)"), "color");
        assert_eq!(detect_kind("{\"a\": 1}"), "code");
        assert_eq!(detect_kind("just a note"), "text");
    }

    #[test]
    fn detects_sensitive_text() {
        assert!(is_sensitive("sk-1234567890abcdefghijklmnop"));
        assert!(is_sensitive("password=supersecret"));
        assert!(is_sensitive("-----BEGIN PRIVATE KEY-----"));
        assert!(!is_sensitive("just a normal note"));
    }
}
