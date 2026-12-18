import { Sheet, Kbd } from "./ui";

export function HelpSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Shortcuts & tips" wide>
      <div className="help-grid">
        <section>
          <div className="set-sec-ttl">Global</div>
          <ul className="help-list">
            <li>
              <Kbd>Ctrl/⌘</Kbd> <Kbd>Shift</Kbd> <Kbd>Space</Kbd>
              <span>Open the Quick Panel from anywhere</span>
            </li>
            <li>
              <Kbd>Ctrl/⌘</Kbd> <Kbd>Shift</Kbd> <Kbd>Alt</Kbd> <Kbd>S</Kbd>
              <span>Snip & Stash — drag a screen region into clipboard + library</span>
            </li>
            <li>
              <Kbd>Ctrl/⌘</Kbd> <Kbd>V</Kbd>
              <span>Copy anything — Stash records it automatically</span>
            </li>
          </ul>
        </section>
        <section>
          <div className="set-sec-ttl">Quick Panel</div>
          <ul className="help-list">
            <li>
              <Kbd>↑</Kbd> <Kbd>↓</Kbd>
              <span>Navigate clips</span>
            </li>
            <li>
              <Kbd>Enter</Kbd>
              <span>Paste selected clip into previous app</span>
            </li>
            <li>
              <Kbd>Shift</Kbd> + <Kbd>Enter</Kbd>
              <span>Paste as plain text</span>
            </li>
            <li>
              <Kbd>Ctrl/⌘</Kbd> + <Kbd>Enter</Kbd>
              <span>Copy without closing the panel</span>
            </li>
            <li>
              <Kbd>Tab</Kbd>
              <span>Add to paste stack (merge multiple clips)</span>
            </li>
            <li>
              <Kbd>Ctrl/⌘</Kbd> + <Kbd>S</Kbd>
              <span>Save to library</span>
            </li>
            <li>
              <Kbd>Ctrl/⌘</Kbd> + <Kbd>P</Kbd>
              <span>Pin / unpin</span>
            </li>
            <li>
              <Kbd>Delete</Kbd>
              <span>Move selected clip to trash</span>
            </li>
            <li>
              <Kbd>Esc</Kbd>
              <span>Clear search, then close panel</span>
            </li>
          </ul>
        </section>
        <section>
          <div className="set-sec-ttl">What Stash captures</div>
          <ul className="help-bullets">
            <li>Text, checklists, links, colors, code, JSON, spreadsheets/tables, files &amp; folders</li>
            <li>Rich HTML/RTF formatting for rich paste; Shift+Enter pastes plain</li>
            <li>Images and screenshots — OCR text is indexed for search when Tesseract is installed</li>
            <li>Smart Paste adapts to the target app (plain text for terminals/editors/sheets)</li>
            <li>Links enrich automatically with OG/YouTube/GitHub/npm/PyPI/HN/Wikipedia previews</li>
            <li>Source app + window title for context; duplicates collapse with a usage counter</li>
            <li>Passwords / API keys are masked and password managers ignored</li>
          </ul>
        </section>
        <section>
          <div className="set-sec-ttl">Organization &amp; library</div>
          <ul className="help-bullets">
            <li>
              <strong>Unsaved</strong> clips are your automatic stream;{" "}
              <strong>Saved</strong> clips are your permanent library.
            </li>
            <li>Keep any clip with ★ Save — clearing unsaved history never touches it.</li>
            <li>Organize with tags, annotations, statuses, workspaces, snooze/resurface, and transforms.</li>
            <li>Auto-tag rules (domain / keyword), import/export, and Snippets with placeholders.</li>
            <li>
              <strong>Encrypted Vault</strong> (sidebar or lock button in Quick Panel): passphrase-protected, AES-256-GCM encrypted, auto-locks after 5 min idle / hidden / screen lock. Move any clip to Vault from its detail sheet or the panel.
            </li>
          </ul>
        </section>
      </div>
    </Sheet>
  );
}
