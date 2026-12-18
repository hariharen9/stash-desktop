import { useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Clipboard,
  Download,
  FileUp,
} from "lucide-react";
import { api } from "../lib/api";
import {
  buildExportFile,
  parseImportContent,
  type ExportFormat,
  type ExportScope,
  type ParsedImport,
} from "../lib/importExport";
import type { Clip } from "../lib/types";
import { Sheet } from "./ui";

export function ImportExportSheet({
  open,
  initialTab,
  clips,
  onToast,
  onClose,
}: {
  open: boolean;
  initialTab: "import" | "export";
  clips: Clip[];
  onToast: (msg: string, actionLabel?: string, onAction?: () => void) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"import" | "export">(initialTab);
  const [importText, setImportText] = useState("");
  const [fileName, setFileName] = useState("");
  const [skipDupes, setSkipDupes] = useState(true);
  const [enrich, setEnrich] = useState(true);
  const [importing, setImporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("json");
  const [exportScope, setExportScope] = useState<ExportScope>("all");
  const fileRef = useRef<HTMLInputElement>(null);

  // Reset tab when the sheet is reopened with a different initial tab.
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setTab(initialTab);
  }

  const parsed: ParsedImport | null = useMemo(() => {
    if (!importText.trim()) return null;
    try {
      return parseImportContent(importText, fileName);
    } catch (err) {
      return {
        formatLabel: err instanceof Error ? `Parse error: ${err.message}` : "Parse error",
        items: [],
      };
    }
  }, [importText, fileName]);

  const exportFile = useMemo(
    () => buildExportFile(clips, exportFormat, exportScope),
    [clips, exportFormat, exportScope],
  );

  const exportCount = useMemo(
    () =>
      clips.filter((clip) => {
        if (exportScope === "active") return !clip.trashedAt && !clip.archived;
        if (exportScope === "all") return !clip.trashedAt;
        return true;
      }).length,
    [clips, exportScope],
  );

  const handleFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setFileName(file.name);
      setImportText(text);
    } catch {
      onToast("Couldn't read that file");
    }
  };

  const runImport = async () => {
    if (!parsed || parsed.items.length === 0) return;
    setImporting(true);
    try {
      const res = await api.bulkImport(parsed.items, skipDupes, enrich);
      onToast(
        `Imported ${res.imported} clip${res.imported === 1 ? "" : "s"}` +
          (res.skipped ? ` · skipped ${res.skipped} duplicate${res.skipped === 1 ? "" : "s"}` : "") +
          (res.enriched ? ` · enriching ${res.enriched} link${res.enriched === 1 ? "" : "s"}` : ""),
      );
      setImportText("");
      setFileName("");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Import failed");
    } finally {
      setImporting(false);
    }
  };

  const downloadExport = async () => {
    try {
      const path = await api.saveExport(exportFile.filename, exportFile.content);
      onToast(`Exported to ${path}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Export failed");
    }
  };

  const copyExport = async () => {
    try {
      await api.copyText(exportFile.content);
      onToast("Export copied to clipboard ⧉");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Copy failed");
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Import & Export" wide>
      <div className="set-wrap">
        <div className="segmented" style={{ width: "fit-content" }}>
          <button
            type="button"
            className={tab === "import" ? "on" : ""}
            onClick={() => setTab("import")}
          >
            <ArrowDownToLine size={14} /> Import
          </button>
          <button
            type="button"
            className={tab === "export" ? "on" : ""}
            onClick={() => setTab("export")}
          >
            <ArrowUpFromLine size={14} /> Export
          </button>
        </div>

        {tab === "import" ? (
          <section className="set-sec">
            <div className="set-sec-ttl">Import from another app</div>
            <p className="mut small" style={{ marginTop: 0 }}>
              Auto-detects <strong>Stash JSON</strong>, <strong>browser bookmarks HTML</strong>{" "}
              (Chrome, Firefox, Safari, Edge), <strong>Pocket / Raindrop CSV or HTML</strong>,
              and <strong>Markdown / text links</strong>.
            </p>
            <div className="row gap-8 wrap" style={{ marginBottom: 8 }}>
              <input
                ref={fileRef}
                type="file"
                accept=".json,.html,.htm,.csv,.md,.txt"
                style={{ display: "none" }}
                onChange={(e) => {
                  void handleFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="btn"
                onClick={() => fileRef.current?.click()}
              >
                <FileUp size={15} /> Choose file
              </button>
              {fileName && <span className="mut small">Loaded {fileName}</span>}
            </div>
            <textarea
              className="fld"
              rows={8}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                if (fileName) setFileName("");
              }}
              placeholder="…or paste exported bookmarks HTML, CSV, JSON, or Markdown links here"
            />
            {parsed && (
              <div className="import-preview">
                <div className="row gap-8 wrap">
                  <span className="pill" style={{ background: "#74c0fc" }}>
                    {parsed.formatLabel}
                  </span>
                  <span className="mut small">
                    {parsed.items.length} item{parsed.items.length === 1 ? "" : "s"} detected
                  </span>
                </div>
                {parsed.items.length > 0 && (
                  <ul className="import-sample">
                    {parsed.items.slice(0, 4).map((item, i) => (
                      <li key={i}>
                        <strong>{item.title || item.url || item.text.slice(0, 60)}</strong>
                        {item.tags.length > 0 && (
                          <span className="mut small"> #{item.tags.slice(0, 4).join(" #")}</span>
                        )}
                      </li>
                    ))}
                    {parsed.items.length > 4 && (
                      <li className="mut small">…and {parsed.items.length - 4} more</li>
                    )}
                  </ul>
                )}
              </div>
            )}
            <div className="row gap-8 wrap" style={{ marginTop: 8 }}>
              <label className="toggle-inline">
                <input
                  type="checkbox"
                  checked={skipDupes}
                  onChange={(e) => setSkipDupes(e.target.checked)}
                />
                Skip duplicate links
              </label>
              <label className="toggle-inline">
                <input
                  type="checkbox"
                  checked={enrich}
                  onChange={(e) => setEnrich(e.target.checked)}
                />
                Enrich links missing titles
              </label>
            </div>
            <div className="row gap-8" style={{ marginTop: 10 }}>
              <span className="sp" />
              <button
                type="button"
                className="btn pri"
                disabled={!parsed || parsed.items.length === 0 || importing}
                onClick={() => void runImport()}
              >
                {importing
                  ? "Importing…"
                  : `Import ${parsed?.items.length ?? 0} item${(parsed?.items.length ?? 0) === 1 ? "" : "s"}`}
              </button>
            </div>
          </section>
        ) : (
          <section className="set-sec">
            <div className="set-sec-ttl">Export your library</div>
            <div className="row gap-8 wrap" style={{ marginBottom: 8 }}>
              {(
                [
                  ["json", "Stash JSON"],
                  ["html", "Bookmarks HTML"],
                  ["csv", "CSV"],
                  ["markdown", "Markdown"],
                ] as Array<[ExportFormat, string]>
              ).map(([fmt, label]) => (
                <button
                  key={fmt}
                  type="button"
                  className={`chip${exportFormat === fmt ? " on" : ""}`}
                  onClick={() => setExportFormat(fmt)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="row gap-8 wrap" style={{ marginBottom: 8 }}>
              <label className="field-label" style={{ minWidth: 220 }}>
                Scope
                <select
                  className="fld"
                  value={exportScope}
                  onChange={(e) => setExportScope(e.target.value as ExportScope)}
                >
                  <option value="active">Active only (no archived / trash)</option>
                  <option value="all">All clips except trash</option>
                  <option value="withTrash">Everything including trash</option>
                </select>
              </label>
              <div className="mut small" style={{ alignSelf: "end", paddingBottom: 8 }}>
                {exportCount} clip{exportCount === 1 ? "" : "s"} · {exportFile.filename}
              </div>
            </div>
            <pre className="export-preview">{exportFile.content.slice(0, 1400)}</pre>
            <div className="row gap-8 wrap" style={{ marginTop: 10 }}>
              <button type="button" className="btn pri" onClick={() => void downloadExport()}>
                <Download size={15} /> Save file
              </button>
              <button type="button" className="btn" onClick={() => void copyExport()}>
                <Clipboard size={15} /> Copy
              </button>
              <span className="sp" />
              <button type="button" className="btn" onClick={onClose}>
                Done
              </button>
            </div>
          </section>
        )}
      </div>
    </Sheet>
  );
}
