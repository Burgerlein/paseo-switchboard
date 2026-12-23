import { describe, expect, it } from "vitest";
import { addAccount, emptyState } from "../shared/accounts";
import { buildDiagnostics, displayAccount, maskEmail, redact, redactEmails } from "../shared/privacy";
import type { PrivacyMode, SwitchboardState } from "../shared/types";

const EMAIL = "jane.doe@example.com";
const ORG = "Acme Holdings";
const TOKEN = "sk-ant-abcdef1234567890";

function state(): SwitchboardState {
  const r = addAccount(emptyState(), {
    provider: "claude", label: "work", identity: { email: EMAIL, organization: ORG }, baseDir: "/Users/someone/cfg", now: "x",
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

describe("privacy", () => {
  it("masks addresses", () => expect(maskEmail("t.user@example.com")).toBe("t***@example.com"));
  it("default hide mode shows only the label", () => {
    expect(displayAccount(state().accounts[0], "hide")).toBe("work");
  });
  it("mask mode never shows the full address or organization", () => {
    const t = displayAccount(state().accounts[0], "mask");
    expect(t).toContain("j***@example.com");
    expect(t).not.toContain(EMAIL);
    expect(t).not.toContain(ORG);
  });
  it("full mode shows everything", () => {
    expect(displayAccount(state().accounts[0], "full")).toContain(EMAIL);
  });

  it("hide mode: no address in redacted logs, errors or diagnostics", () => {
    const s = state();
    const raw = `login failed for ${EMAIL} (${ORG}) other@example.org token ${TOKEN} in /Users/someone/cfg`;
    const log = redact(raw, s, "hide");
    const diag = buildDiagnostics(s, "hide", { pluginVersion: "0.1.0", errors: [raw] });
    for (const out of [log, diag, displayAccount(s.accounts[0], "hide")]) {
      expect(out).not.toContain("example.com");
      expect(out).not.toContain("example.org");
      expect(out).not.toContain(ORG);
      expect(out).not.toContain(TOKEN);
      expect(out).not.toContain("someone");
    }
  });
  it.each<PrivacyMode>(["hide", "mask", "full"])("never leaks tokens in %s mode", (mode) => {
    expect(redact(`Authorization: Bearer abcdefgh12345678 ${TOKEN}`, state(), mode)).not.toMatch(/abcdefgh12345678|sk-ant/);
    expect(buildDiagnostics(state(), mode, { pluginVersion: "0.1.0", errors: [TOKEN] })).not.toContain(TOKEN);
  });
  it("mask mode diagnostics hold no unredacted address", () => {
    const d = buildDiagnostics(state(), "mask", { pluginVersion: "0.1.0", errors: [`failed ${EMAIL}`] });
    expect(d).not.toContain(EMAIL);
  });
});

describe("addresses in free text", () => {
  it("hides, masks or keeps them per mode", () => {
    const text = "Signed in as someone@example.com (Plan).";
    expect(redactEmails(text, "hide")).toBe("Signed in as [address hidden] (Plan).");
    expect(redactEmails(text, "mask")).not.toContain("someone@");
    expect(redactEmails(text, "full")).toBe(text);
  });
});
