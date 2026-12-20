# Stash Desktop

**The clipboard that understands everything.**

A native, local-first clipboard manager and information library for Windows, macOS, and Linux — built with Tauri 2, Rust, React, and TypeScript. It shares the neobrutalist soul of the Stash web app, but is a completely standalone desktop application with its own native clipboard engine and SQLite store.

> Clipboard history is a **stream**. Your Stash library is a **lake**.
> Everything you copy lands in the stream automatically; one key promotes the keepers into your permanent, organized library.

---

## ✨ What it does

### Clipboard capture engine
- **Background watcher** captures **text, rich HTML/RTF, links, code, JSON, colors, spreadsheet tables, files/folders, and images/screenshots** from any app via `clipboard-rs`.
- **Deduplication** collapses repeated copies into one clip with a `×N` usage counter and last-used timestamp.
- **Context** records the source app and window title (Win32 on Windows, `osascript` on macOS, `xdotool` on Linux/X11).
- **Sensitive firewall** masks detected API keys, JWTs, private keys, and password assignments behind a reveal button; password managers are ignored by default (1Password, Bitwarden, KeePass, LastPass, Dashlane, Proton Pass, Enpass, Keeper, NordPass, Keychain Access). Optional **auto-clear** clears sensitive text from the OS clipboard after 30s and auto-expires unsaved sensitive clips after 60s.
- **Per-app ignore rules** configurable in Settings.
- **Edge-case guards**: empty/whitespace copies ignored, text over 2 MB skipped with a toast, images over ~40 MP skipped, duplicate content collapsed with `×N` usage counts, and Stash's own clipboard writes are suppressed so pastes never loop back into history.
- **Rich detection**: 14+ link kinds (YouTube with timestamps, GitHub, X, Reddit, HN, Stack Overflow, npm, PyPI, Spotify, Vimeo, Figma, Wikipedia, PDFs, images), code language detection, TSV table detection + rendered table preview, file-list previews, checklist rendering with clickable `- [ ]` items, color swatches with HEX/RGB/HSL conversion.
- **Paste plain vs rich**: `Enter` pastes rich content (text + HTML + RTF, or files) when available; `Shift+Enter` or Smart Paste pastes plain text.
- **Smart Paste**: remembers the previously focused app/window, shows a target-app chip, prefers plain text in terminals/editors/spreadsheets, and reorders transforms for the target app.
- **Snip & Stash**: `Ctrl/⌘ + Shift + Alt + S` (or the scissors button) opens a full-screen region selection overlay — drag a rectangle to save it to the library and clipboard instantly.
- **OCR**: optional Tesseract CLI integration extracts text from images/screenshots (auto on capture when available, or manual “Extract text (OCR)” in the detail sheet); OCR text is searchable and shown under image previews.
- **Smart search**: searches OCR text, descriptions, site names, file paths, and synonyms (`screenshot` → image, `repo` → GitHub, `spreadsheet` → table), with snooze/resurface awareness.

### Sample pack (Settings → Sample pack)
- One-click **Load / Reload / Unload sample pack** that showcases the full product without touching your own clips.
- Includes 25 sample clips: enriched link cards (GitHub, YouTube, article OG, PDF, Hacker News, 99acres, MagicBricks), spreadsheet table, copied files, generated moodboard/error-screenshot/floorplan images (one with OCR text), colors, TypeScript/JSON code, checklist & recipe notes, rich HTML/RTF memo, masked sensitive key, snoozed clip, resurfacing old save, archived and trashed clips — plus 3 workspaces and 4 snippets.
- Sample data is flagged with `is_seed`; unloading removes only sample clips, snippets, workspaces, and generated image blobs.

### Link enrichment, organization & migration
- **Native Rust link enrichment** (5s timeout): YouTube oEmbed, GitHub repo stats, X/fxtwitter, npm, PyPI, Hacker News, Stack Overflow, Spotify, Vimeo, Wikipedia, Reddit, direct images, PDFs, plus generic Open Graph / Twitter / `<title>` / favicon parser with fallbacks. Enriched title, description, site name, thumbnail, and favicon render as rich link cards; links can be re-fetched from the detail sheet.
- **Auto-tagging**: built-in kind tags (video, repo, pdf…), housing portal tags, plus user **domain → tag** and **keyword → tag** rules configured in Settings.
- **Workspaces**: create/rename/delete workspaces and assign clips; filter the library by workspace.
- **Snooze & Resurface**: snooze until Tomorrow / Weekend / Next Monday, view Snoozed, due items resurface at the top, and a **Resurface** view surfaces older saved clips.
- **Import/export**: Import auto-detects **Stash JSON**, **browser bookmarks HTML** (Chrome/Firefox/Safari/Edge), **Pocket / Raindrop CSV or HTML**, and **Markdown/text links**, with duplicate skipping and optional link enrichment. Export to **Stash JSON**, **Bookmarks HTML**, **CSV**, or **Markdown** (save to Downloads or copy to clipboard).

### Quick Panel — the hero surface
- Press **`Ctrl/⌘ + Shift + Space`** from anywhere to open a frameless, always-on-top panel.
- Type to search across content, titles, notes, tags, source apps, and window titles.
- **`↑` / `↓`** navigate, **`Enter`** pastes into the previous app, **`Shift+Enter`** pastes plain, **`Ctrl/⌘+Enter`** copies without closing.
- **`Tab`** queues the selected clip into the **Paste Stack** — merge multiple clips and paste them together.
- **`Ctrl/⌘+S`** saves to the library, **`Ctrl/⌘+P`** pins, **`Delete`** moves to trash, **`Esc`** clears search or closes.
- Preview pane with rich link cards, image previews, code blocks, color swatches, notes, inline tag editing, and a **Paste as…** transform panel.
- **Snippets** appear in the panel too; placeholders expand at paste time.

### Library — the information layer
- **History vs Saved**: unsaved history can auto-expire, be capped by **max history items**, or be cleared without touching saved/pinned clips.
- **Timeline** grouped by Pinned / Today / Yesterday / date, plus a **table view**.
- **Tags** (with deterministic pastel colors), **notes**, **workflow statuses** (Shortlisted / Follow up / Done / Passed), **pin**, **save**, **archive**, **trash** with undo, and **permanent delete**.
- **Capture bar** for saving notes/links/colors straight to the library with inline `#tags`.
- **Sidebar filters** for All, Saved, Pinned, History, Links, Images, Code, Colors, Notes, Archived, Trash, Snippets, plus Tags and Sources.
- **Detail sheet** with full editing, metadata, transforms, and actions.
- **Snippets**: create reusable text with `{{date}}`, `{{time}}`, `{{datetime}}`, `{{year}}`, `{{uuid}}`, `{{clipboard}}` placeholders.

### Transforms — "Paste as…"
Built-in chainable transforms with content-aware suggestions:
- Text: UPPERCASE, lowercase, Title Case, slugify, snake_case, kebab-case, camelCase, trim, collapse spaces, sort lines, dedupe lines, reverse lines, join with commas
- Data: JSON pretty-print, JSON minify, TSV → CSV
- Code: Base64 encode/decode, shell single-quote
- Links: URL encode/decode, strip tracking params (`utm_*`, `fbclid`, …), Markdown link, extract URLs, extract emails
- Color: Color → RGB, Color → HEX

### Encrypted Vault (optional, privacy-first)
- **Passphrase-protected private vault** opened from the subtle **Privacy → Encrypted Vault** sidebar entry or the lock icon in the Quick Panel.
- **Zero-knowledge crypto in native Rust**: Argon2id-derived KEK (64 MB / 3 iterations), random 256-bit DEK wrapped with AES-256-GCM, encrypted verifier; passphrase never stored.
- **Auto-lock**: 5 minutes idle, when the main window is hidden/minimized, when the vault panel loses focus, and on Windows screen lock; manual Lock button too.
- **Full vault view**: create/unlock/lock, add private text/links/colors/code/tables, search, tags, pin, edit, copy/paste (plain or rich), trash with restore/delete forever/empty trash, 30-day trash auto-purge, change passphrase, destroy vault.
- **Move to Vault** from any clip’s detail sheet or the Quick Panel — the clip is encrypted into the vault and removed from clipboard history, search, OCR, exports, and workspace views.
- Vault items live in a separate encrypted table and are **never indexed for search/OCR, never exported, and never synced**. Images are stored inside the encrypted payload.

### Privacy & storage
- **100% local-first**: SQLite database + content-addressed PNG blob store in the OS app-data directory. No account, no cloud, no telemetry.
- Password-manager-aware and sensitive-content-aware by default.
- Retention controls: auto-expire unsaved history (7/30/90/365 days or never), **enforced max history cap** (oldest unsaved/unpinned clips trimmed), and sensitive auto-clear/expiry.
- Saved/pinned items are protected from history cleanup and the history cap.

---

## 🧱 Architecture

```text
stash-desktop/
├─ src/                         # React + TypeScript frontend
│  ├─ components/
│  │  ├─ QuickPanel.tsx         # Hotkey panel: search, preview, transforms, paste stack
│  │  ├─ LibraryApp.tsx         # Main library window: sidebar, timeline, table, capture bar
│  │  ├─ ClipPreview.tsx        # Rich renderer per clip kind
│  │  ├─ DetailSheet.tsx        # Edit, metadata, transforms, workspaces, snooze, OCR, actions
│  │  ├─ SnippetsView.tsx       # Snippet manager with placeholder insertion
│  │  ├─ SettingsSheet.tsx      # Appearance, capture, retention, ignore/auto-tag rules, OCR
│  │  ├─ ImportExportSheet.tsx  # Auto-detecting importer + 4-format exporter
│  │  ├─ SnipOverlay.tsx        # Full-screen region selection overlay for Snip & Stash
│  │  ├─ HelpSheet.tsx          # Shortcuts reference
│  │  └─ ui.tsx                 # Badges, tags, toast, sheet, empty states
│  ├─ hooks/useStash.ts         # Data loading (clips/snippets/workspaces), settings, toasts
│  ├─ lib/
│  │  ├─ api.ts                 # Typed bridge to Tauri commands + browser mock backend
│  │  ├─ detect.ts              # Link kinds, language/table detection, inline tags
│  │  ├─ importExport.ts        # JSON/HTML/CSV/Markdown parser + exporter
│  │  ├─ smartPaste.ts          # Target-app classification, plain-first logic, transform ordering
│  │  ├─ snooze.ts              # Snooze presets + formatting
│  │  ├─ transform.ts           # Transform catalog + suggestions
│  │  ├─ snippet.ts             # Placeholder expansion
│  │  ├─ search.ts              # Filtering, sorting, synonyms, snooze/resurface, workspaces
│  │  ├─ format.ts              # Time, bytes, color conversions, hotkey/tag formatting
│  │  └─ types.ts               # Shared types + defaults
│  └─ styles/                   # Neobrutalist tokens + app CSS (from Stash web DNA)
└─ src-tauri/                   # Rust core + Tauri shell
   └─ src/
      ├─ lib.rs                 # Commands, tray, global shortcuts, windows, Snip, enrichment scheduling
      ├─ watcher.rs             # Clipboard polling thread (rich formats/files/images), dedupe, OCR/enrich triggers
      ├─ metadata.rs            # Link enrichment fetchers + OG/HTML parser
      ├─ ocr.rs                 # Optional Tesseract OCR runner
      ├─ vault.rs               # Argon2id + AES-256-GCM vault crypto, vault DB, auto-lock
      ├─ db.rs                  # SQLite schema/migrations, FTS5, CRUD, import, workspaces, settings
      ├─ platform.rs            # Kind/sensitive detection, auto-tag rules, foreground app, auto-paste
      ├─ models.rs              # Serializable models
      └─ state.rs               # Shared app state (settings, suppression, target app, snip buffer)
```

### Native engine details
- **Clipboard watcher**: Windows uses `GetClipboardSequenceNumber` for cheap change detection; other platforms poll at ~320 ms. Text, HTML/RTF, files, and images are read via `clipboard-rs`; images are encoded to PNG, hashed with SHA-256, stored in `blobs/`, and given a resized thumbnail data URL. Source app/window is read via Win32 on Windows, `osascript`/System Events on macOS, and `xdotool` on X11/Linux.
- **Paste-back**: writes the chosen clip back to the clipboard (rich text/HTML/RTF/files when not plain) with a time-limited suppression hash so Stash doesn't re-record its own paste, hides the panel, restores focus to the previous OS window (Windows), then sends Ctrl+V (Cmd+V on macOS) via `enigo`; Linux falls back to `xdotool` when available.
- **Link enrichment**: background Rust threads fetch metadata with a 5s timeout and apply it to the clip; results are pushed live to all windows via `clips-changed`.
- **Snip & Stash**: `xcap` captures the primary monitor, the full-screen `snip` overlay reports a selected rectangle, Rust crops it, stores it as an image clip, copies it to the clipboard, and notifies the library.
- **Quick Panel positioning**: appears near the cursor, clamped to the active monitor (falls back to centered if cursor info is unavailable).
- **Shortcut & startup**: main global shortcut is configurable from Settings (record a new combo; validated and re-registered live with rollback on failure); `Ctrl/⌘ + Shift + Alt + S` triggers Snip & Stash; launch-at-login is supported through `tauri-plugin-autostart`.
- **Database**: SQLite (bundled) with WAL mode, a `clips` table (rich metadata, OCR, workspaces, snooze), `clips_fts` FTS5 index with LIKE fallback, `snippets`, `workspaces`, and `settings`; migrations add new columns to existing databases.
- **Tray + global shortcut**: `Ctrl/⌘ + Shift + Space` toggles the Quick Panel; tray menu opens the Library, Quick Panel, or quits. Closing the main window hides it to tray in release builds.
- **Frontend browser mode**: `src/lib/api.ts` includes a fully functional localStorage-backed mock backend, so the UI can be developed and previewed in a normal browser without Rust.

---

## 🚀 Development

### Prerequisites
- Node.js 18+ and npm
- Rust (stable) + Cargo
- Platform toolchain for Tauri 2:
  - **Windows**: MSVC build tools + WebView2 (bundled with Windows 10/11)
  - **macOS**: Xcode Command Line Tools
  - **Linux**: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf` (plus `xdotool` optional for auto-paste)

### Run the desktop app
```bash
npm install
npm run desktop:dev
```
The first run compiles the Rust core. The main window opens; press `Ctrl/⌘ + Shift + Space` (or use the tray) to open the Quick Panel.

### Preview the UI in a browser (no Rust compile)
```bash
npm run dev
# main library: http://127.0.0.1:1420/
# quick panel:  http://127.0.0.1:1420/?window=panel
```
The browser preview seeds realistic demo clips, snippets, and uses a mock clipboard.

### Build & test
```bash
npm run typecheck   # TypeScript
npm test            # Vitest unit tests
npm run build       # Typecheck + production frontend bundle
npm run desktop:build  # Tauri release bundles (MSI/NSIS, DMG, AppImage/deb/rpm)
```

### Installing unsigned macOS builds
Release builds are ad-hoc signed so the bundle itself is valid, but they are **not** Developer ID signed or notarized. On a downloaded build, macOS Gatekeeper may still say it cannot check the app for malicious software. Right-click the app → **Open**, or remove the download quarantine:

```bash
xattr -cr "/Applications/Stash Desktop.app"
```

Signing + notarization requires an Apple Developer ID and is not configured in the public release workflow.

### Data location
Stored in the OS app-data directory for `space.hariharen.stash`:
- `stash.db` — SQLite database
- `blobs/` — content-addressed PNG images

---

## ⌨️ Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ + Shift + Space` (configurable) | Toggle Quick Panel from anywhere |
| `Ctrl/⌘ + Shift + Alt + S` | Snip & Stash — drag a screen region into library + clipboard |
| `↑` / `↓` | Navigate clips |
| `Enter` | Paste selected clip into previous app |
| `Shift + Enter` | Paste as plain text |
| `Ctrl/⌘ + Enter` | Copy without closing the panel |
| `Tab` | Add selected clip to the Paste Stack |
| `Ctrl/⌘ + S` | Save to library / remove from Saved |
| `Ctrl/⌘ + P` | Pin / unpin |
| `Delete` / `Backspace` | Move to trash (with undo toast) |
| `Esc` | Clear search → clear stack → close panel |

In the library, click any card for the detail sheet; checkboxes inside notes are clickable directly on cards.

---

## 🗺️ Roadmap

**Shipped in this build**
- Tauri 2 shell, tray, configurable global shortcut, launch at login, cursor-positioned frameless Quick Panel, Library window, Snip overlay
- Native clipboard watcher (text, rich HTML/RTF, images, files/folders, tables, colors), dedupe, source app/window on Windows/macOS/Linux, sensitive detection + auto-clear/expiry, ignore apps, retention, enforced max-history cap, size/edge-case guards
- Native Rust link enrichment (YouTube, GitHub, X, npm, PyPI, HN, Stack Overflow, Spotify, Vimeo, Wikipedia, Reddit, images, PDFs, OG/Twitter fallback)
- Auto-tag rules (domain/keyword), workspaces, snooze/resurface, smart search, optional Tesseract OCR, smart paste by target app, Snip & Stash region screenshots
- Encrypted Vault (Argon2id + AES-256-GCM, auto-lock, move-to-vault, vault trash + 30-day purge, change passphrase/destroy)
- Import/export (Stash JSON, bookmarks HTML, Pocket/Raindrop CSV, Markdown; JSON/HTML/CSV/Markdown export)
- SQLite + FTS5, snippets, settings, paste stack, transforms, rich previews, tags, notes, statuses, trash/undo, table view, browser mock mode, unit tests

**Next**
- Local semantic/image embeddings search (beyond OCR + synonym search)
- Bundled cross-platform OCR engine (out-of-box OCR without Tesseract CLI)
- CLI, browser extension, optional E2EE sync / LAN pairing
- Signed release builds + auto-updater + winget/Homebrew packages

---

## 📄 License

MIT — see [LICENSE](LICENSE).

UI and product DNA inspired by [Stash](https://github.com/hariharen9/stash).
