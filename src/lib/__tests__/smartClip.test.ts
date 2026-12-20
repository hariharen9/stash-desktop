import { describe, expect, it } from "vitest";
import { analyzeSmartClip } from "../smartClip";

function analyze(text: string, kind: "text" | "code" = "text") {
  return analyzeSmartClip({ kind, text, sensitive: false });
}

describe("smartClip detection", () => {
  it("detects and decodes JWT tokens", () => {
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })).replace(/=+$/, "");
    const payload = btoa(JSON.stringify({ sub: "user_42", iss: "stash", exp: 4102444800 })).replace(/=+$/, "");
    const res = analyze(`${header}.${payload}.signaturePartHere`);
    expect(res?.type).toBe("jwt");
    if (res?.type === "jwt") {
      expect(res.data.alg).toBe("HS256");
      expect(res.data.sub).toBe("user_42");
      expect(res.data.expired).toBe(false);
    }
  });

  it("detects JSON objects/arrays and computes stats", () => {
    const res = analyze('{"app":"stash","meta":{"v":2}}', "code");
    expect(res?.type).toBe("json");
    if (res?.type === "json") {
      expect(res.data.rootType).toBe("object");
      expect(res.data.count).toBe(2);
      expect(res.data.depth).toBe(2);
      expect(res.data.minified).toBe(true);
    }
  });

  it("detects CLI commands and flags destructive commands", () => {
    const safe = analyze("git status -s");
    expect(safe?.type).toBe("command");
    if (safe?.type === "command") {
      expect(safe.data.tool).toBe("git");
      expect(safe.data.dangerous).toBeNull();
    }

    const risky = analyze("rm -rf ./dist");
    expect(risky?.type).toBe("command");
    if (risky?.type === "command") {
      expect(risky.data.dangerous).toContain("Recursive");
    }

    const forcePush = analyze("git push origin main --force");
    expect(forcePush?.type).toBe("command");
    if (forcePush?.type === "command") {
      expect(forcePush.data.dangerous).toContain("Force push");
    }
  });

  it("detects .env blocks and flags secret keys", () => {
    const res = analyze("PORT=8080\nOPENAI_API_KEY=sk-test123\n# comment\nNODE_ENV=production");
    expect(res?.type).toBe("env");
    if (res?.type === "env") {
      expect(res.data.length).toBe(3);
      expect(res.data[0].secret).toBe(false);
      expect(res.data[1].secret).toBe(true);
    }
  });

  it("detects Unix timestamps and ISO dates", () => {
    const unix = analyze("1700000000");
    expect(unix?.type).toBe("datetime");
    const iso = analyze("2026-12-20T12:30:00Z");
    expect(iso?.type).toBe("datetime");
    // Out-of-range random small number should not match
    expect(analyze("12345")).toBeNull();
  });

  it("detects coordinates and rejects plain integer pairs", () => {
    const gps = analyze("12.9716, 77.5946");
    expect(gps?.type).toBe("coords");
    if (gps?.type === "coords") {
      expect(gps.data.mapsUrl).toContain("12.9716,77.5946");
    }
    expect(analyze("12, 34")).toBeNull();
    expect(analyze("95.123, 77.5946")).toBeNull();
  });

  it("detects emails, phones, IPs, UUIDs, cron, regex, semver, markdown", () => {
    expect(analyze("hello@hariharen.space")?.type).toBe("email");
    expect(analyze("+91 98765 43210")?.type).toBe("phone");
    const ip = analyze("192.168.1.1");
    expect(ip?.type).toBe("ip");
    if (ip?.type === "ip") expect(ip.data.scope).toBe("private");
    expect(analyze("999.1.1.1")).toBeNull();

    const uuid = analyze("550e8400-e29b-41d4-a716-446655440000");
    expect(uuid?.type).toBe("uuid");
    if (uuid?.type === "uuid") expect(uuid.data.version).toBe(4);

    const cron = analyze("0 9 * * 1-5");
    expect(cron?.type).toBe("cron");
    if (cron?.type === "cron") expect(cron.data.description).toContain("Weekdays");

    const rx = analyze("/^[a-z]+$/gi");
    expect(rx?.type).toBe("regex");
    if (rx?.type === "regex") expect(rx.data.flagLabels).toContain("global");

    expect(analyze("v1.2.3-beta.1")?.type).toBe("semver");
    expect(analyze("## Heading\n\nSome **bold** text and - item")?.type).toBe("markdown");
  });
});
