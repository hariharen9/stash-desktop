use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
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
    pub tags: Vec<String>,
    pub note: Option<String>,
    pub status: Option<String>,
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

#[derive(Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClipPatch {
    pub title: Option<String>,
    pub text: Option<String>,
    pub tags: Option<Vec<String>>,
    pub note: Option<String>,
    pub status: Option<String>,
    pub pinned: Option<bool>,
    pub saved: Option<bool>,
    pub archived: Option<bool>,
    pub sensitive: Option<bool>,
    pub snoozed_until: Option<i64>,
    pub clear_snooze: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Snippet {
    pub id: String,
    pub title: String,
    pub body: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub theme: String,
    pub accent: String,
    pub retention_days: i64,
    pub max_history: i64,
    pub ignore_apps: Vec<String>,
    pub ignore_sensitive: bool,
    pub auto_paste: bool,
    pub hotkey: String,
    pub auto_clear_sensitive: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "light".into(),
            accent: "#ffd93d".into(),
            retention_days: 0,
            max_history: 5000,
            ignore_apps: vec![
                "1password".into(),
                "bitwarden".into(),
                "keepass".into(),
                "lastpass".into(),
                "dashlane".into(),
                "proton pass".into(),
                "enpass".into(),
                "keeper".into(),
                "nordpass".into(),
                "keychain access".into(),
            ],
            ignore_sensitive: false,
            auto_paste: true,
            hotkey: "CmdOrCtrl+Shift+Space".into(),
            auto_clear_sensitive: false,
        }
    }
}
