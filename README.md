# Stash Desktop

**The clipboard that understands everything.**

A native, local-first clipboard manager and information library for Windows, macOS, and Linux — built with Tauri 2, Rust, React, and TypeScript. It shares the neobrutalist soul of the Stash web app, but is a completely standalone desktop application with its own native clipboard engine and SQLite store.

> Clipboard history is a **stream**. Your Stash library is a **lake**.
> Everything you copy lands in the stream automatically; one key promotes the keepers into your permanent, organized library.

---

## ✨ What it does

### Clipboard capture engine
- **Background watcher** captures text, links, code, JSON, colors, and images/screenshots from any app.
- **Deduplication** collapses repeated copies into one clip with a `×N` usage counter and last-used timestamp.
- **Context** records the source app and window title (Windows foreground detection built in; extensible per-platform).
- **Sensitive firewall** masks detected API keys, JWTs, private keys, and password assignments behind a reveal button; password managers are ignored by default (1Password, Bitwarden, KeePass, LastPass, Dashlane, Proton Pass, Enpass, Keeper, NordPass, Keychain Access). Optional **auto-clear** clears sensitive text from the OS clipboard after 30s and auto-expires unsaved sensitive clips after 60s.
- **Per-app ignore rules** configurable in Settings.
- **Edge-case guards**: empty/whitespace copies ignored, text over 2 MB skipped with a toast, images over ~40 MP skipped, duplicate content collapsed with `×N` usage counts, and Stash's own clipboard writes are suppressed so pastes never loop back into history.
- **Rich detection**: 14+ link kinds (YouTube with timestamps, GitHub, X, Reddit, HN, Stack Overflow, npm, PyPI, Spotify, Vimeo, Figma, Wikipedia, PDFs, images), code language detection, checklist rendering with clickable `- [ ]` items, color swatches with HEX/RGB/HSL conversion.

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
│  │  ├─ DetailSheet.tsx        # Edit, metadata, transforms, actions
│  │  ├─ SnippetsView.tsx       # Snippet manager with placeholder insertion
│  │  ├─ SettingsSheet.tsx      # Appearance, capture, retention, ignore rules
│  │  ├─ HelpSheet.tsx          # Shortcuts reference
│  │  └─ ui.tsx                 # Badges, tags, toast, sheet, empty states
│  ├─ hooks/useStash.ts         # Data loading, settings sync, toasts
│  ├─ lib/
│  │  ├─ api.ts                 # Typed bridge to Tauri commands + browser mock backend
│  │  ├─ detect.ts              # Link kinds, language detection, inline tags
│  │  ├─ transform.ts           # Transform catalog + suggestions
│  │  ├─ snippet.ts             # Placeholder expansion
│  │  ├─ search.ts              # Filtering, sorting, tag/source collection
│  │  ├─ format.ts              # Time, bytes, color conversions, tag colors
│  │  └─ types.ts               # Shared types + defaults
│  └─ styles/                   # Neobrutalist tokens + app CSS (from Stash web DNA)
└─ src-tauri/                   # Rust core + Tauri shell
   └─ src/
      ├─ lib.rs                 # Commands, tray, global shortcut, window lifecycle
      ├─ watcher.rs             # Clipboard polling thread, dedupe, image pipeline
      ├─ db.rs                  # SQLite schema, FTS5 search, CRUD, snippets, settings
      ├─ platform.rs            # Kind/sensitive detection, foreground app, auto-paste
      ├─ models.rs              # Serializable models
      └─ state.rs               # Shared app state
```

### Native engine details
- **Clipboard watcher**: Windows uses `GetClipboardSequenceNumber` for cheap change detection; other platforms poll at ~320 ms. Text and images are read via `arboard`; images are encoded to PNG, hashed with SHA-256, stored in `blobs/`, and given a resized thumbnail data URL. Source app/window is read via Win32 on Windows, `osascript`/System Events on macOS, and `xdotool` on X11/Linux.
- **Paste-back**: writes the chosen clip back to the clipboard with a time-limited suppression hash so Stash doesn't re-record its own paste, hides the panel, restores focus to the previous OS window (Windows), then sends Ctrl+V (Cmd+V on macOS) via `enigo`; Linux falls back to `xdotool` when available.
- **Quick Panel positioning**: appears near the cursor, clamped to the active monitor (falls back to centered if cursor info is unavailable).
- **Shortcut & startup**: global shortcut is configurable from Settings (record a new combo; validated and re-registered live with rollback on failure) and launch-at-login is supported through `tauri-plugin-autostart`.
- **Database**: SQLite (bundled) with WAL mode, a `clips` table, `clips_fts` FTS5 index with LIKE fallback, `snippets`, and `settings`.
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

### Data location
Stored in the OS app-data directory for `space.hariharen.stash`:
- `stash.db` — SQLite database
- `blobs/` — content-addressed PNG images

---

## ⌨️ Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ + Shift + Space` (configurable) | Toggle Quick Panel from anywhere |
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
- Tauri 2 shell, tray, configurable global shortcut, launch at login, cursor-positioned frameless Quick Panel, Library window
- Native clipboard watcher (text + images), dedupe, source app/window on Windows/macOS/Linux, sensitive detection + auto-clear/expiry, ignore apps, retention, enforced max-history cap, size/edge-case guards
- SQLite + FTS5, snippets, settings, paste stack, transforms, rich previews, tags, notes, statuses, trash/undo, table view, browser mock mode, unit tests

**Next**
- Encrypted Vault (Argon2id + AES-GCM-256, auto-lock)
- OCR for screenshots and local semantic/image search
- Rich clipboard formats: HTML, RTF, files, tables, colors from design tools
- Link metadata enrichment (port Stash's OG/API fetchers to Rust)
- Import/export (Bookmarks HTML, Pocket/Raindrop CSV, Stash JSON, Markdown)
- Workspaces/collections, snooze/resurface, smart paste by target app
- CLI, browser extension, optional E2EE sync / LAN pairing
- Signed release builds + auto-updater + winget/Homebrew packages

---

## 📄 License

MIT — see [LICENSE](LICENSE).

UI and product DNA inspired by [Stash](https://github.com/hariharen9/stash).
