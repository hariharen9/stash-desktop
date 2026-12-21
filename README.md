# Stash Desktop

**The clipboard that understands everything.**

A native, local-first clipboard manager and information library for Windows, macOS, and Linux — built with Tauri 2, Rust, React, and TypeScript. It shares the neobrutalist soul of the Stash web app, but is a standalone desktop application with its own native clipboard engine, SQLite FTS5 store, and encrypted vault.

> Clipboard history is a **stream**. Your Stash library is a **lake**.
> Everything you copy lands in the stream automatically; one key promotes the keepers into your permanent, organized library.

---

## ⚡ Install / Update

One command downloads the latest GitHub Release and installs or updates Stash Desktop automatically:

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/hariharen9/stash-desktop/main/install.ps1 | iex
```

**macOS & Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/hariharen9/stash-desktop/main/install.sh | bash
```

<details>
<summary>Installer options</summary>

- **Windows (`./install.ps1`):** `-Version v0.4.0` (pin version), `-Portable` (install portable `.exe` to `%LOCALAPPDATA%\Stash Desktop`), `-Interactive` (show installer UI), `-DryRun`.
- **macOS & Linux (`./install.sh`):** `--version v0.4.0`, `--portable` (macOS zip / Linux AppImage), `--appimage` (Linux install to `~/.local/bin` without `sudo`), `--dry-run`.
- On macOS, the script automatically removes the quarantine flag (`xattr -cr`) so ad-hoc signed builds launch cleanly.

</details>

---

## ✨ What it does

### Clipboard capture engine
- **Background watcher** captures **text, rich HTML/RTF, links, code, JSON, colors, spreadsheet tables, files/folders, and images/screenshots** from any app via `clipboard-rs`.
- **Smart deduplication** collapses repeated copies into one clip with a `×N` usage counter and last-used timestamp. Link deduplication strips tracking parameters (`utm_*`, `fbclid`, `gclid`, etc.) and sorts query params so copying the same URL from different sources doesn't create duplicates.
- **Smart Sources** records the source app and window title (Win32 on Windows, `osascript` on macOS, `xdotool` on Linux/X11) and automatically parses meaningful context:
  - **Browsers**: extracts web app/site names from tab titles (e.g., `Claude`, `ChatGPT`, `GitHub`, `YouTube`, `Figma`, `Notion`, `Gmail`, and generic site names) as nested sub-sources.
  - **Code editors**: extracts project/workspace names across VS Code, Cursor, Zed, Windsurf, and JetBrains IDEs.
  - **Normalizes & merges casings**: combines duplicates like `explorer`/`Explorer`, prettifies process names (`brave` → `Brave`, `code` → `VS Code`, `opencode-desktop` → `OpenCode`), and uses category-aware icons and colors.
- **Sensitive firewall** masks detected API keys, JWTs, private keys, and password assignments behind a reveal button; password managers are ignored by default (1Password, Bitwarden, KeePass, LastPass, Dashlane, Proton Pass, Enpass, Keeper, NordPass, Keychain Access). Optional **auto-clear** clears sensitive text from the OS clipboard after 30s and auto-expires unsaved sensitive clips after 60s.
- **Per-app ignore rules** configurable in Settings.
- **Edge-case guards**: empty/whitespace copies ignored, text over 2 MB skipped with a toast, images over ~40 MP skipped, and Stash's own clipboard writes are suppressed so pastes never loop back into history.
- **Rich detection**: 14+ link kinds (YouTube with timestamps, GitHub, X, Reddit, HN, Stack Overflow, npm, PyPI, Spotify, Vimeo, Figma, Wikipedia, PDFs, images), syntax-highlighted code blocks (`highlight.js`), TSV table preview, file-list previews with **Open** / **Reveal in folder**, clickable `- [ ]` checklists, and color swatches with one-click HEX/RGB/HSL conversion.
- **Smart Clips (14 sub-types)**: zero-migration client-side detection with bespoke interactive card previews — **JWT** (decoded payload & expiry), **CLI commands** (terminal card + destructive command warning), **`.env`** (key/value list with secret masking & reveal toggle), **UUID** (v7 embedded timestamp), **Cron** (plain-English schedule), **GPS coordinates** (Google Maps & OpenStreetMap links), **IPv4/IPv6/CIDR** (scope badge), **Unix / ISO-8601 timestamps**, **Email** (`mailto:`), **Phone** (`tel:`), **Regex** (flag pills), **SemVer**, **JSON** (keys/depth/minified stats), and safe React **Markdown** preview.
- **Paste plain vs rich**: `Enter` pastes rich content (text + HTML + RTF, or files) when available; `Shift+Enter` or Smart Paste pastes plain text.
- **Smart Paste**: remembers the previously focused app/window, shows a target-app chip, prefers plain text in terminals/editors/spreadsheets, and reorders transforms for the target app.
- **Zero-setup native OCR**: extracts text from images and screenshots automatically using built-in **Windows Media OCR** on Windows and **macOS Vision** on macOS — with **Tesseract CLI** as the Linux/fallback engine. Engine availability is cached per process and displayed in Settings; OCR text is indexed in SQLite FTS5 for search.
- **FTS5 search & pagination**: queries run against SQLite FTS5 (with LIKE fallback) with `json_each` exact tag matching, **SQL-backed sidebar facet counts** (`get_clip_facets`), and paged loading across thousands of clips.

### Link enrichment, organization & migration
- **Native Rust link enrichment** (5s timeout): YouTube oEmbed, GitHub repo stats, X/fxtwitter, npm, PyPI, Hacker News, Stack Overflow, Spotify, Vimeo, Wikipedia, Reddit, direct images, PDFs, plus generic Open Graph / Twitter / `<title>` / favicon parser with cached regexes and fallbacks.
- **Auto-tagging & optional presets**: built-in kind tags (`video`, `repo`, `pdf`…), user **domain → tag** and **keyword → tag** rules, and one-click optional rule presets in Settings (**Dev & Docs**, **Research**, **Design**, **Shopping**, **Finance**, **Housing portals**).
- **Tag management**: rename or delete any tag across all clips directly from the sidebar (updating FTS5 and deduplicating merged tags), with an **All / Less** toggle.
- **Workspaces**: create/rename/delete workspaces, assign clips, and filter the library by workspace.
- **Snooze & Resurface**: snooze until Tomorrow / This weekend / Next Monday or pick a custom date/time; due items resurface at the top, and a **Resurface** view surfaces older saved clips.
- **Import/export & Encrypted `.stash` backups**: Import auto-detects **Stash JSON**, **browser bookmarks HTML** (Chrome/Firefox/Safari/Edge), **Pocket / Raindrop CSV or HTML**, and **Markdown/text links**, with duplicate skipping and optional link enrichment. Export to **Stash JSON**, **Bookmarks HTML**, **CSV**, or **Markdown**. Create/restore a single-file **`.stash` encrypted backup** (Argon2id + AES-256-GCM) containing your full SQLite database, encrypted Vault table, and all images (`VACUUM INTO` snapshot + integrity check on restore).
- **Sample pack (Settings → Sample pack)**: One-click **Load / Reload / Unload sample pack** flagged with `is_seed` (39 sample clips showcasing every kind and all 14 smart clip types with real general URLs, 3 workspaces, 4 snippets, generated images) without touching your own clips.

### Quick Panel — the hero surface
- Press **`Ctrl/⌘ + Shift + Space`** from anywhere to open a frameless, always-on-top panel positioned near the cursor.
- Type to search via FTS5 across content, titles, annotations, tags, OCR text, source apps, and window titles.
- **`↑` / `↓`** navigate, **`Enter`** pastes into the previous app, **`Shift+Enter`** pastes plain, **`Ctrl/⌘+Enter`** copies without closing, **`Ctrl/⌘+1…9`** instantly pastes any of the top 9 slots.
- **`Tab`** queues the selected clip into the **Paste Stack** — merge multiple clips and paste them together.
- **`Ctrl/⌘+S`** saves to the library, **`Ctrl/⌘+P`** pins, **`Delete`** moves to trash, **`Esc`** clears search / stack / closes.
- Preview pane with Smart Source chips, rich link cards, image previews, syntax-highlighted code blocks, color swatches, inline tag editing, and a **Paste as…** transform panel.
- **Snippets** appear in the panel too; placeholders expand at paste time.

### Library — the information layer
- **History vs Saved**: unsaved history can auto-expire, be capped by **max history items**, or be cleared without touching saved/pinned clips.
- **Left-to-right Masonry Grid & Table view**: cards flow naturally newest-first across rows with zero dead vertical gaps, adaptive column count (1–4 columns), and smooth scrolling — grouped by Pinned / Today / Yesterday / date.
- **By type Collection view**: dedicated persistent toggle (separate from Sort) with a quick-filter pill bar and 7 distinct collapsible shelves — **Clips Board** (masonry + smart clips), **Links Deck**, **Media Bin**, **Palette Strip**, **Code Shelf** (syntax-highlighted), **Data Ledger**, and **File Crate** (with **Open** & **Reveal in folder**).
- **Command Palette (`Ctrl/⌘ + K`)**: jump instantly to any view, workspace, tag, snippet, clip, theme toggle, Quick Panel, `By type` mode, Settings, Import/Export, Vault, or **Check for updates**.
- **In-app GitHub Releases update checker**: silent startup check with a toast **Download** button plus manual **Check for updates** in **Settings → About**.
- **Refined dark mode & QoL**: ground-up dark theme with semantic border/shadow tokens, uniform `38px` header toolbar, floating **Back to top** button, lazy-loaded modals/views with Vite `manualChunks`, and expanded 6-tab **Settings** with an **About** section.
- **Multi-select & bulk actions**: select clips via checkbox (or `Shift+click`) in both card and table views to **tag**, **move to workspace**, **archive/unarchive**, **move to Vault**, or **trash/restore** with undo via a floating action bar.
- **Redesigned Clip Details sheet**:
  - Top action bar with `KindBadge`, Smart Source chip, usage stats, **`Copy`**, **`Plain`**, **`Open`**, Pin, Save, and Archive.
  - Hero preview card with an **`Edit content`** toggle (no duplicate textarea), live stats (`chars · words · lines` / dimensions / rows / files), format badges (`HTML` / `RTF`), one-click **HEX / RGB / HSL** color chips, **Refresh preview**, and **Extract text / Re-run OCR**.
  - Three focused tabs: **Organize** (title, annotation, pill tag editor, one-click status chips, workspace, snooze presets + custom date/time picker), **Transform** (quick suggested chips, dropdown, live preview, copy/paste/apply, rich HTML/RTF inspector), and **Info & Safety** (metadata grid, copyable content hash, OCR text, sensitive mask toggle, Move to Vault, Trash/Restore/Delete forever).
  - Sticky **Unsaved changes** bar (`Ctrl/⌘+S` to save, **Discard** to revert).
- **Capture bar** for saving notes/links/colors straight to the library with inline `#tags`.
- **Snippets**: create reusable text with `{{date}}`, `{{time}}`, `{{datetime}}`, `{{year}}`, `{{uuid}}`, `{{clipboard}}` placeholders.

### Transforms — "Paste as…"
Built-in transforms with content-aware suggestions (HEX colors default to RGB; code clips avoid line-scrambling sorts):
- **Text**: UPPERCASE, lowercase, Title Case, slugify, snake_case, kebab-case, camelCase, trim, collapse spaces, sort lines, dedupe lines, reverse lines, join with commas
- **Data**: JSON pretty-print, JSON minify, TSV → CSV
- **Code**: Base64 encode/decode, shell single-quote
- **Links**: URL encode/decode, strip tracking params (`utm_*`, `fbclid`, …), Markdown link, extract URLs, extract emails
- **Color**: Color → RGB, Color → HEX

### Encrypted Vault (optional, privacy-first)
- **Passphrase-protected private vault** opened from **Privacy → Encrypted Vault** in the sidebar or the lock icon in the Quick Panel.
- **Zero-knowledge crypto in native Rust**: Argon2id-derived KEK (64 MB / 3 iterations), random 256-bit DEK wrapped with AES-256-GCM, encrypted verifier; passphrase never stored.
- **Fast encrypted listing**: metadata and compact 320px thumbnails are encrypted separately (`meta_ciphertext` / `meta_iv`) from full-resolution image payloads, so listing/updating items never decrypts multi-MB images; full images load on demand via `vault_get_item_image`.
- **Auto-lock**: 5 minutes idle, when the main window is hidden/minimized, when the vault panel loses focus, and on Windows screen lock; manual Lock button too.
- **Move to Vault** from any clip's detail sheet, bulk action bar, or the Quick Panel — encrypted into the vault and removed from clipboard history, search, OCR, exports, and workspace views.
- Vault items live in a separate encrypted table and are **never indexed for search/OCR, never exported, and never synced**.

### Privacy & storage
- **100% local-first**: SQLite database + content-addressed PNG blob store in the OS app-data directory. No account, no cloud, no telemetry.
- Tightened Tauri **Content Security Policy (CSP)** blocking arbitrary scripts, objects, plugins, and framing.
- Tray-first lifecycle: lazy webview creation; closing the main window in release builds locks the vault and destroys webviews so the app stays resident as just the lightweight Rust backend.
- Retention controls: auto-expire unsaved history (7/30/90/365 days or never), **enforced max history cap**, and sensitive auto-clear/expiry. Saved/pinned items are protected.

---

## 🧱 Architecture

```text
stash-desktop/
├─ src/                           # React + TypeScript frontend
│  ├─ components/
│  │  ├─ library/
│  │  │  ├─ LibrarySidebar.tsx    # Filters, Tag management, Smart Sources, Workspaces, Vault
│  │  │  ├─ LibraryHeader.tsx     # Search, sort, By type toggle, card/table, Quick Panel
│  │  │  ├─ ClipCard.tsx          # Masonry card with Smart Source & Smart Clip pills
│  │  │  ├─ MasonryGrid.tsx       # Left-to-right responsive multi-column masonry
│  │  │  ├─ TypeCollections.tsx   # By type shelves (Clips Board, Links Deck, Media Bin…)
│  │  │  ├─ LibraryTable.tsx      # Table view with multi-select
│  │  │  └─ BulkActionBar.tsx     # Floating multi-select action bar
│  │  ├─ panel/
│  │  │  ├─ PanelHeader.tsx       # Draggable bar, target-app chip, Vault & open actions
│  │  │  ├─ PanelRows.tsx         # Memoized clip & snippet rows
│  │  │  ├─ PanelPreview.tsx      # Preview, tags, transform box & paste actions
│  │  │  └─ PanelStackBar.tsx     # Paste Stack queue bar
│  │  ├─ LibraryApp.tsx           # Library state & orchestration
│  │  ├─ QuickPanel.tsx           # Quick Panel state & keyboard navigation
│  │  ├─ CommandPalette.tsx       # Ctrl/Cmd+K quick switcher for views, tags, clips & actions
│  │  ├─ DetailSheet.tsx          # Tabbed clip details (Organize / Transform / Info & Safety)
│  │  ├─ ClipPreview.tsx          # Rich renderer per clip kind + Open/Reveal file actions
│  │  ├─ SmartClipCardPreview.tsx # Interactive previews for 14 smart clip sub-types
│  │  ├─ VaultView.tsx / VaultPanel.tsx
│  │  ├─ SnippetsView.tsx
│  │  ├─ SettingsSheet.tsx        # 6-tab settings + About section + native OCR status
│  │  ├─ ImportExportSheet.tsx
│  │  ├─ HelpSheet.tsx
│  │  ├─ icons.tsx                # Kind, status, filter, link & Smart Source icons
│  │  └─ ui.tsx
│  ├─ hooks/
│  │  ├─ useStash.ts              # Data, settings, toasts, useClipPage (FTS5 + pagination)
│  │  ├─ useVault.ts              # Vault session & item state
│  │  └─ useInView.ts
│  ├─ lib/
│  │  ├─ api.ts                   # Typed Tauri IPC bridge + localStorage mock backend
│  │  ├─ sources.ts               # Smart Sources parser, aliases & grouping
│  │  ├─ smartClip.ts             # 14-type Smart Clip detection & parsers
│  │  ├─ search.ts                # Filtering, sorting, synonyms, snooze/resurface
│  │  ├─ smartPaste.ts            # Target-app classification & transform ordering
│  │  ├─ transform.ts             # Transform catalog & content-aware suggestions
│  │  ├─ codeHighlight.ts         # highlight.js integration
│  │  ├─ detect.ts                # Link kinds, language/table detection, inline tags
│  │  ├─ importExport.ts          # JSON/HTML/CSV/Markdown parser + exporter
│  │  ├─ format.ts                # Time, bytes, HEX/RGB/HSL conversions, hotkey/tag colors
│  │  ├─ snooze.ts                # Snooze presets & formatting
│  │  ├─ snippet.ts               # Placeholder expansion
│  │  ├─ thumbnails.ts            # Bounded lazy thumbnail cache
│  │  ├─ types.ts                 # Shared types + defaults
│  │  └─ __tests__/               # Vitest unit tests
│  └─ styles/                     # Neobrutalist design tokens + app CSS
└─ src-tauri/                     # Rust core + Tauri shell
   └─ src/
      ├─ commands/                # Modular Tauri IPC commands
      │  ├─ mod.rs                # Shared helpers (emit, suppress, prune, auto-paste)
      │  ├─ clips.rs              # CRUD, paged FTS5 search, paste, OCR, enrich, tag rename/delete
      │  ├─ vault.rs              # Vault setup/unlock/lock, CRUD, on-demand image fetch, move
      │  ├─ meta.rs               # Snippets, workspaces, import/export, samples, open/reveal file cmds
      │  └─ settings.rs           # Settings, live hotkey validation/rollback, autostart
      ├─ lib.rs                   # Window lifecycle, tray, global shortcut, builder wiring
      ├─ watcher.rs               # Clipboard polling, dedupe, URL normalization, OCR/enrich triggers
      ├─ ocr.rs                   # Native Windows Media OCR / macOS Vision / Tesseract fallback
      ├─ metadata.rs              # Link enrichment fetchers + cached-regex OG/HTML parser
      ├─ backup.rs                # Single-file Argon2id + AES-256-GCM .stash backup & restore
      ├─ vault.rs                 # Argon2id + AES-256-GCM crypto, split meta/full payloads
      ├─ db.rs                    # SQLite WAL schema, migrations, FTS5, json_each tag queries
      ├─ platform.rs              # Kind/sensitive detection, URL hash normalization, auto-tags, paste
      ├─ models.rs                # Serializable structs
      ├─ seed.rs                  # Sample pack generator/unloader
      └─ state.rs                 # Shared AppState
├─ install.ps1                    # One-command Windows installer/updater
└─ install.sh                     # One-command macOS & Linux installer/updater
```

---

## 🚀 Development

### Prerequisites
- Node.js 20+ and npm
- Rust (stable) + Cargo
- Platform toolchain for Tauri 2:
  - **Windows**: MSVC build tools + WebView2 (bundled with Windows 10/11)
  - **macOS**: Xcode Command Line Tools
  - **Linux**: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf` (plus `xdotool` optional for auto-paste and `tesseract-ocr` optional for OCR)

### Run the desktop app
```bash
npm install
npm run desktop:dev
```
The first run compiles the Rust core. Press `Ctrl/⌘ + Shift + Space` (or use the tray) to open the Quick Panel.

### Preview the UI in a browser (no Rust compile)
```bash
npm run dev
# main library: http://127.0.0.1:1420/
# quick panel:  http://127.0.0.1:1420/?window=panel
```
The browser preview seeds realistic demo clips, snippets, and uses a mock clipboard.

### Build & test
```bash
npm run typecheck      # TypeScript
npm test               # Vitest unit tests
npm run build          # Typecheck + production frontend bundle
cargo test --manifest-path src-tauri/Cargo.toml --lib  # Rust unit tests
npm run desktop:build  # Tauri release bundles (MSI/NSIS, DMG, AppImage/deb/rpm)
```

### Installing unsigned macOS builds
Release builds are ad-hoc signed so the bundle itself is valid, but they are **not** Developer ID signed or notarized. On a downloaded build, macOS Gatekeeper may still say it cannot check the app for malicious software. Right-click the app → **Open**, or remove the download quarantine:

```bash
xattr -cr "/Applications/Stash Desktop.app"
```

Signing + notarization requires an Apple Developer ID and is not configured in the public release workflow.

### Releases
Pushing a `v*` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml), which builds and publishes installers and portable bundles for:
- **macOS (Apple Silicon & Intel)**: `.dmg` installer + `-portable.zip` (`.app`)
- **Linux (`x64`)**: `.AppImage` (portable), `.deb`, `.rpm`
- **Windows (`x64`)**: `.msi`, `-setup.exe`, and standalone portable `.exe`

### Data location
Stored in the OS app-data directory for `space.hariharen.stash`:
- `stash.db` — SQLite database
- `blobs/` — content-addressed PNG images

---

## ⌨️ Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ + Shift + Space` (configurable) | Toggle Quick Panel from anywhere |
| `↑` / `↓` | Navigate clips in Quick Panel |
| `Enter` | Paste selected clip into previous app |
| `Shift + Enter` | Paste as plain text |
| `Ctrl/⌘ + Enter` | Copy without closing the panel |
| `Tab` | Add selected clip to the Paste Stack |
| `Ctrl/⌘ + K` | Open Command Palette (library) |
| `Ctrl/⌘ + 1…9` | Instantly paste top 9 slots (Quick Panel) |
| `Ctrl/⌘ + S` | Save to library (Quick Panel) / Save unsaved edits (Detail Sheet) |
| `Ctrl/⌘ + P` | Pin / unpin in Quick Panel |
| `Delete` / `Backspace` | Move to trash (with undo toast) |
| `Esc` | Clear search → clear stack → close panel |

In the library, click any card for the detail sheet, `Shift+click` or use checkboxes for multi-select bulk actions, and click `- [ ]` checkboxes inside notes directly on cards.

---

## 🗺️ Roadmap

**Shipped in v0.5.0**
- **Encrypted `.stash` backup / restore** — single-file Argon2id + AES-256-GCM archive containing SQLite DB (`VACUUM INTO`), Vault table, and all images
- **Command Palette (`Ctrl/⌘+K`)** for views, workspaces, tags, snippets, clips, and actions
- **Quick Panel polish** — single-line scrollable filter strip, sticky action bar, `Ctrl/⌘+1…9` instant paste slots, single-row `PASTE AS`, platform-aware hints
- **SQL-backed sidebar facet counts** (`get_clip_facets`) & **frontend code-splitting** (main chunk `578 kB` → `316 kB`)
- **In-app GitHub Releases update checker** (silent startup toast + Settings → About button)

**Shipped in v0.4.0**
- **Smart Clips (14 sub-types)** with interactive previews (JWT, CLI + danger badges, `.env` secret masking, UUID v7, Cron, GPS, IP, timestamps, email, phone, regex, SemVer, JSON stats, safe Markdown)
- **Left-to-right Masonry Grid** with smooth scrolling and zero dead vertical gaps
- **By type Collection view** with quick-filter pill bar and 7 distinct shelves (**Clips Board**, **Links Deck**, **Media Bin**, **Palette Strip**, **Code Shelf** with syntax highlighting, **Data Ledger**, **File Crate**)
- **Open & Reveal in folder** for copied file clips across cards, Detail Sheet, and File Crate
- Redesigned **dark mode**, expanded **6-tab Settings + About**, uniform header toolbar, **Back to top** button, and updated **39-clip sample pack**
- macOS/Linux focus-restore & screen-lock polish, plus one-command `install.ps1` / `install.sh` installers

**Shipped in v0.2.0**
- Tauri 2 tray-first shell, lazy webview creation, configurable global shortcut, launch at login, cursor-positioned Quick Panel, tightened CSP
- Native clipboard watcher (text, rich HTML/RTF, images, files/folders, tables, colors), normalized URL dedupe, sensitive firewall + auto-clear/expiry, ignore apps, retention & max-history cap
- **Smart Sources** (nested browser web-app & editor project extraction, casing merging, category icons)
- **Zero-setup native OCR** (Windows Media OCR / macOS Vision / Tesseract fallback)
- Native Rust link enrichment with cached regexes, optional auto-tag rule presets, tag management (rename/delete), workspaces, snooze/resurface (with custom date/time picker)
- **SQLite FTS5 + pagination** with `json_each` exact tag filtering
- **Multi-select & bulk actions**, rebuilt tabbed **DetailSheet**, **Encrypted Vault** (Argon2id + AES-256-GCM, split metadata/thumbnail & full-image storage, auto-lock, vault trash + 30-day purge)
- Cross-platform GitHub Actions release workflow (macOS Apple Silicon & Intel, Linux, Windows installers + portables)
- Import/export (Stash JSON, bookmarks HTML, Pocket/Raindrop CSV, Markdown), snippets, paste stack, transforms, browser mock mode, unit tests

**Next**
- Diff / compare two selected clips side-by-side
- Saved / smart sidebar filters (e.g., `Code + #rust`, `Unsaved links`)
- Full `tauri-plugin-updater` signed in-place auto-updater
- Local semantic/image embeddings search

---

## 📄 License

MIT — see [LICENSE](LICENSE).

UI and product DNA inspired by [Stash](https://github.com/hariharen9/stash).
