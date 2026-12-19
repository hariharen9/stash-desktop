use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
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
    pub loading: bool,
    pub use_count: i64,
    pub created_at: i64,
    pub last_used_at: i64,
    pub trashed_at: Option<i64>,
    pub snoozed_until: Option<i64>,
    pub content_hash: String,
    pub size_bytes: i64,
    pub is_seed: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClipPage {
    pub items: Vec<Clip>,
    pub total: i64,
    pub has_more: bool,
}

#[derive(Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClipListQuery {
    pub filter: Option<String>,
    pub tag: Option<String>,
    pub source: Option<String>,
    pub workspace: Option<String>,
    pub query: Option<String>,
    pub sort: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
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
    pub workspace_id: Option<String>,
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
pub struct Workspace {
    pub id: String,
    pub name: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DomainTagRule {
    pub domain: String,
    pub tag: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeywordTagRule {
    pub keyword: String,
    pub tag: String,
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
    #[serde(default = "default_true")]
    pub auto_tag_enabled: bool,
    #[serde(default)]
    pub domain_tag_rules: Vec<DomainTagRule>,
    #[serde(default)]
    pub keyword_tag_rules: Vec<KeywordTagRule>,
    #[serde(default = "default_true")]
    pub ocr_enabled: bool,
}

fn default_true() -> bool {
    true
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
            auto_tag_enabled: true,
            domain_tag_rules: Vec::new(),
            keyword_tag_rules: Vec::new(),
            ocr_enabled: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportItem {
    #[serde(rename = "type")]
    pub kind: String,
    pub text: String,
    pub url: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub site_name: Option<String>,
    pub tags: Vec<String>,
    pub pinned: Option<bool>,
    pub archived: Option<bool>,
    pub read: Option<bool>,
    pub created_at: Option<i64>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub imported: usize,
    pub skipped: usize,
    pub enriched: usize,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TargetApp {
    pub app: Option<String>,
    pub window: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SnipInfo {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub exists: bool,
    pub unlocked: bool,
    pub item_count: usize,
    pub trash_count: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct VaultPayload {
    pub v: u32,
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
    pub image_base64: Option<String>,
    pub image_width: Option<i64>,
    pub image_height: Option<i64>,
    pub ocr_text: Option<String>,
    pub tags: Vec<String>,
    pub note: Option<String>,
    pub status: Option<String>,
    pub sensitive: bool,
    pub source_app: Option<String>,
    pub source_window: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VaultItem {
    pub id: String,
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
    pub thumb_data: Option<String>,
    pub image_width: Option<i64>,
    pub image_height: Option<i64>,
    pub ocr_text: Option<String>,
    pub tags: Vec<String>,
    pub note: Option<String>,
    pub status: Option<String>,
    pub sensitive: bool,
    pub source_app: Option<String>,
    pub source_window: Option<String>,
    pub pinned: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub trashed_at: Option<i64>,
}

#[derive(Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VaultItemPatch {
    pub title: Option<String>,
    pub text: Option<String>,
    pub tags: Option<Vec<String>>,
    pub note: Option<String>,
    pub status: Option<String>,
    pub sensitive: Option<bool>,
}
