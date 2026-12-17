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
            <li>Plain text, notes, checklists, URLs, colors, code, JSON, tables</li>
            <li>Images and screenshots (with previews)</li>
            <li>Source app + window title for context</li>
            <li>Duplicates collapse into one clip with a usage counter</li>
            <li>Passwords / API keys are masked and password managers ignored</li>
          </ul>
        </section>
        <section>
          <div className="set-sec-ttl">Library</div>
          <ul className="help-bullets">
            <li>
              <strong>History</strong> is the automatic stream; <strong>Saved</strong> is
              your permanent lake.
            </li>
            <li>Promote any clip with ★ Save — history cleanup never touches it.</li>
            <li>Add tags, notes, statuses, and transforms to turn clips into knowledge.</li>
            <li>Snippets expand placeholders like {"{{date}}"} and {"{{uuid}}"} at paste time.</li>
          </ul>
        </section>
      </div>
    </Sheet>
  );
}
