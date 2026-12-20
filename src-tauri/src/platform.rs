use crate::models::{DomainTagRule, KeywordTagRule};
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

fn looks_like_table(text: &str) -> bool {
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    if lines.len() < 2 {
        return false;
    }
    let counts: Vec<usize> = lines.iter().map(|l| l.matches('\t').count()).collect();
    let first = counts[0];
    first >= 1 && counts.iter().all(|c| *c == first)
}

pub fn hostname_of_url(raw: &str) -> Option<String> {
    let t = raw.trim();
    let with_scheme = if t.starts_with("http://") || t.starts_with("https://") {
        t.to_string()
    } else if !t.contains(char::is_whitespace) && t.contains('.') {
        format!("https://{t}")
    } else {
        return None;
    };
    let after_scheme = with_scheme
        .split("://")
        .nth(1)?
        .split(['/', '?', '#'])
        .next()?
        .split('@')
        .last()?;
    let host = after_scheme
        .split(':')
        .next()?
        .trim_start_matches("www.")
        .to_lowercase();
    if host.is_empty() || !host.contains('.') {
        None
    } else {
        Some(host)
    }
}

/// Normalize a URL strictly for deduplication hashing: strips common tracking
/// query parameters (`utm_*`, `fbclid`, `gclid`, etc.), sorts remaining query
/// parameters, and normalizes scheme/host casing.
pub fn normalize_url_for_hash(raw: &str) -> String {
    const TRACKING_PARAMS: &[&str] = &[
        "fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid", "ref", "ref_src",
        "igshid", "yclid", "_hsenc", "_hsmi", "si", "spm",
    ];
    let trimmed = raw.trim();
    let Ok(mut parsed) = url::Url::parse(trimmed) else {
        return trimmed.to_string();
    };
    let mut kept: Vec<(String, String)> = parsed
        .query_pairs()
        .filter(|(k, _)| {
            let lower = k.to_lowercase();
            !lower.starts_with("utm_") && !TRACKING_PARAMS.contains(&lower.as_str())
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    kept.sort();
    if kept.is_empty() {
        parsed.set_query(None);
    } else {
        let mut ser = parsed.query_pairs_mut();
        ser.clear();
        for (k, v) in kept {
            ser.append_pair(&k, &v);
        }
    }
    parsed.to_string()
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
    if looks_like_table(t) {
        return "table".into();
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

/// Compute automatic tags for a captured clip from link kind, portals, and user rules.
pub fn compute_auto_tags(
    kind: &str,
    text: &str,
    domain_rules: &[DomainTagRule],
    keyword_rules: &[KeywordTagRule],
    enabled: bool,
) -> Vec<String> {
    if !enabled {
        return Vec::new();
    }
    let mut tags: Vec<String> = Vec::new();
    let mut add = |raw: &str| {
        let clean = raw.trim().trim_start_matches('#').to_lowercase();
        if !clean.is_empty() && !tags.contains(&clean) {
            tags.push(clean);
        }
    };

    let host = hostname_of_url(text);
    if kind == "link" {
        if let Some(h) = host.as_deref() {
            let path = text.trim().to_lowercase();
            if h == "youtube.com"
                || h == "youtu.be"
                || h == "youtube-nocookie.com"
                || h == "vimeo.com"
            {
                add("video");
            } else if h == "open.spotify.com" {
                add("music");
            } else if h == "github.com" {
                add("repo");
            } else if h == "npmjs.com" || h == "stackoverflow.com" {
                add("dev");
            } else if h == "pypi.org" {
                add("python");
            } else if h == "news.ycombinator.com" || h.ends_with(".wikipedia.org") {
                add("reading");
            } else if h == "figma.com" {
                add("design");
            } else if h == "x.com" || h == "twitter.com" {
                add("social");
            } else if h == "reddit.com" || h == "old.reddit.com" {
                add("reddit");
            }
            if path.contains(".pdf") {
                add("pdf");
            }
        }
    }

    if let Some(h) = host.as_deref() {
        for rule in domain_rules {
            let domain = rule
                .domain
                .trim()
                .to_lowercase()
                .trim_start_matches("www.")
                .to_string();
            if domain.is_empty() {
                continue;
            }
            if h == domain || h.ends_with(&format!(".{domain}")) {
                add(&rule.tag);
            }
        }
    }

    let haystack = format!("{} {}", text, host.unwrap_or_default()).to_lowercase();
    for rule in keyword_rules {
        let kw = rule.keyword.trim().to_lowercase();
        if !kw.is_empty() && haystack.contains(&kw) {
            add(&rule.tag);
        }
    }

    tags
}

/// Best-effort screen-lock detection:
/// - Windows: checks foreground process for LockApp/LogonUI.
/// - macOS: checks `ioreg -n Root -d1` for `CGSSessionScreenIsLocked`.
/// - Linux/other: relies on hidden-window detection in the UI.
pub fn is_screen_locked() -> bool {
    #[cfg(target_os = "windows")]
    {
        let (app, _) = foreground_info();
        if let Some(name) = app {
            let l = name.to_lowercase();
            return l.contains("lockapp") || l.contains("logonui");
        }
        false
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("ioreg")
            .args(["-n", "Root", "-d1"])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| {
                let text = String::from_utf8_lossy(&o.stdout);
                text.lines().any(|line| {
                    line.contains("CGSSessionScreenIsLocked")
                        && (line.contains("Yes") || line.contains("true"))
                })
            })
            .unwrap_or(false)
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        false
    }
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

#[cfg(all(unix, not(target_os = "macos")))]
pub fn foreground_hwnd() -> Option<isize> {
    std::process::Command::new("xdotool")
        .arg("getactivewindow")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .and_then(|s| s.trim().parse::<isize>().ok())
}

#[cfg(target_os = "macos")]
pub fn foreground_hwnd() -> Option<isize> {
    None
}

/// Restore focus to the previously active target window/app before simulating paste.
/// - Windows: `SetForegroundWindow(hwnd)`
/// - macOS: `osascript` activates `app` safely via `argv`
/// - Linux (X11): `xdotool windowactivate --sync <id>`
pub fn focus_previous_target(hwnd: Option<isize>, app: Option<&str>) -> bool {
    #[cfg(target_os = "windows")]
    {
        let _ = app;
        if let Some(h) = hwnd {
            use windows_sys::Win32::Foundation::HWND;
            use windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow;
            return unsafe { SetForegroundWindow(h as HWND) != 0 };
        }
        false
    }
    #[cfg(target_os = "macos")]
    {
        let _ = hwnd;
        let Some(app_name) = app.map(str::trim).filter(|s| !s.is_empty()) else {
            return false;
        };
        let script = r#"on run argv
  tell application (item 1 of argv) to activate
end run"#;
        std::process::Command::new("osascript")
            .args(["-e", script, app_name])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = app;
        let Some(id) = hwnd else {
            return false;
        };
        std::process::Command::new("xdotool")
            .args(["windowactivate", "--sync", &id.to_string()])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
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
        assert_eq!(detect_kind("a\tb\n1\t2"), "table");
        assert_eq!(detect_kind("just a note"), "text");
    }

    #[test]
    fn computes_auto_tags() {
        let domain_rules = vec![
            DomainTagRule {
                domain: "arxiv.org".into(),
                tag: "research".into(),
            },
            DomainTagRule {
                domain: "99acres.com".into(),
                tag: "housing".into(),
            },
        ];
        let keyword_rules = vec![KeywordTagRule {
            keyword: "3bhk".into(),
            tag: "3bhk".into(),
        }];
        let tags = compute_auto_tags(
            "link",
            "https://www.youtube.com/watch?v=Tn6-PIqc4UM",
            &domain_rules,
            &keyword_rules,
            true,
        );
        assert!(tags.contains(&"video".to_string()));

        let tags = compute_auto_tags(
            "link",
            "https://arxiv.org/abs/1706.03762",
            &domain_rules,
            &keyword_rules,
            true,
        );
        assert!(tags.contains(&"research".to_string()));

        // Domain rules apply when user configures them (no hardcoded housing portals).
        let tags = compute_auto_tags(
            "link",
            "https://99acres.com/3bhk-flat",
            &domain_rules,
            &keyword_rules,
            true,
        );
        assert!(tags.contains(&"housing".to_string()));
        assert!(tags.contains(&"3bhk".to_string()));

        let no_housing = compute_auto_tags(
            "link",
            "https://99acres.com/3bhk-flat",
            &[],
            &[],
            true,
        );
        assert!(!no_housing.contains(&"housing".to_string()));

        let none = compute_auto_tags("link", "https://github.com/a/b", &[], &[], false);
        assert!(none.is_empty());
    }

    #[test]
    fn detects_sensitive_text() {
        assert!(is_sensitive("sk-1234567890abcdefghijklmnop"));
        assert!(is_sensitive("password=supersecret"));
        assert!(is_sensitive("-----BEGIN PRIVATE KEY-----"));
        assert!(!is_sensitive("just a normal note"));
    }

    #[test]
    fn normalizes_urls_for_dedupe_hash() {
        let a = normalize_url_for_hash(
            "https://Example.com/article?utm_source=twitter&utm_medium=social&id=42&fbclid=abc123",
        );
        let b = normalize_url_for_hash("https://example.com/article?id=42&gclid=xyz");
        assert_eq!(a, b);
        assert_eq!(a, "https://example.com/article?id=42");

        let c = normalize_url_for_hash("https://example.com/post?b=2&a=1&utm_campaign=launch");
        let d = normalize_url_for_hash("https://example.com/post?a=1&b=2");
        assert_eq!(c, d);
    }
}
