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

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct TagCount {
    pub tag: String,
    pub count: i64,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SourceCount {
    pub source_app: Option<String>,
    pub source_window: Option<String>,
    pub count: i64,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceCount {
    pub workspace_id: String,
    pub count: i64,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClipFacets {
    pub all: i64,
    pub saved: i64,
    pub pinned: i64,
    pub unsaved: i64,
    pub snoozed: i64,
    pub resurface: i64,
    pub link: i64,
    pub image: i64,
    pub code: i64,
    pub color: i64,
    pub text: i64,
    pub table: i64,
    pub files: i64,
    pub archived: i64,
    pub trash: i64,
    pub sample_count: i64,
    pub tags: Vec<TagCount>,
    pub sources: Vec<SourceCount>,
    pub workspaces: Vec<WorkspaceCount>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub release_notes: String,
    pub published_at: Option<String>,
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
    #[serde(default = "default_true")]
    pub capture_images: bool,
    #[serde(default = "default_true")]
    pub capture_files: bool,
    #[serde(default = "default_true")]
    pub capture_rich_formats: bool,
    #[serde(default = "default_true")]
    pub enrich_links: bool,
    #[serde(default = "default_max_text_kb")]
    pub max_text_kb: i64,
    #[serde(default = "default_sensitive_clear_seconds")]
    pub sensitive_clear_seconds: i64,
    #[serde(default)]
    pub default_paste_plain: bool,
    #[serde(default)]
    pub panel_close_on_copy: bool,
    #[serde(default = "default_panel_position")]
    pub panel_position: String,
    #[serde(default = "default_vault_auto_lock_minutes")]
    pub vault_auto_lock_minutes: i64,
    #[serde(default = "default_sort")]
    pub default_sort: String,
    #[serde(default = "default_layout")]
    pub default_layout: String,
}

fn default_true() -> bool {
    true
}

fn default_max_text_kb() -> i64 {
    2048
}

fn default_sensitive_clear_seconds() -> i64 {
    30
}

fn default_panel_position() -> String {
    "cursor".into()
}

fn default_vault_auto_lock_minutes() -> i64 {
    5
}

fn default_sort() -> String {
    "recent".into()
}

fn default_layout() -> String {
    "cards".into()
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
            ocr_enabled: false,
            capture_images: true,
            capture_files: true,
            capture_rich_formats: true,
            enrich_links: true,
            max_text_kb: 2048,
            sensitive_clear_seconds: 30,
            default_paste_plain: false,
            panel_close_on_copy: false,
            panel_position: "cursor".into(),
            vault_auto_lock_minutes: 5,
            default_sort: "recent".into(),
            default_layout: "cards".into(),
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
