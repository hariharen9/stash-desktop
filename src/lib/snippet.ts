export const SNIPPET_PLACEHOLDERS = [
  { token: "{{date}}", desc: "Today's date (YYYY-MM-DD)" },
  { token: "{{time}}", desc: "Current time (HH:mm)" },
  { token: "{{datetime}}", desc: "Date and time" },
  { token: "{{year}}", desc: "Current year" },
  { token: "{{uuid}}", desc: "Random UUID v4" },
  { token: "{{clipboard}}", desc: "Current clipboard text (when provided)" },
];

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function expandSnippet(
  body: string,
  ctx?: { clipboard?: string; now?: Date },
): string {
  const now = ctx?.now ?? new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return body.replace(/\{\{\s*(\w+)\s*\}\}/gi, (match, rawName: string) => {
    switch (rawName.toLowerCase()) {
      case "date":
        return date;
      case "time":
        return time;
      case "datetime":
        return `${date} ${time}`;
      case "year":
        return String(now.getFullYear());
      case "month":
        return pad(now.getMonth() + 1);
      case "day":
        return pad(now.getDate());
      case "uuid":
        return uuid();
      case "clipboard":
        return ctx?.clipboard ?? match;
      default:
        return match;
    }
  });
}

export function snippetPreview(body: string): string {
  return body.replace(/\n+/g, " · ").slice(0, 140);
}
