import { describe, expect, it } from "vitest";
import { applyAction } from "../shared/actions";
import { emptyState } from "../shared/accounts";
import { toView } from "../shared/view";
import { buildDiagnostics, redact } from "../shared/privacy";

const EMAIL = "jane.doe@example.com";
const ORG = "Acme Holdings";

describe("default privacy mode never shows an address", () => {
  const ctx = { baseDir: "/Users/someone/.paseo/switchboard/accounts", now: "t" };
  const a = applyAction(emptyState(), { type: "add", provider: "claude", label: "work", email: EMAIL, organization: ORG }, ctx);
  if (!a.ok) throw new Error(a.error);
  const state = a.value;

  it("UI view, diagnostics, log text and error text contain no address", () => {
    const dup = applyAction(state, { type: "add", provider: "claude", label: "other", email: EMAIL }, ctx);
    const err = dup.ok ? "" : dup.error;
    const outputs = [
      JSON.stringify(toView(state, "hide")),
      buildDiagnostics(state, "hide", { pluginVersion: "0.1.0", errors: [`failed for ${EMAIL} at ${ORG}`] }),
      redact(`login ${EMAIL} ${ORG}`, state, "hide"),
      redact(err, state, "hide"),
      err,
    ];
    for (const o of outputs) {
      expect(o).not.toContain(EMAIL);
      expect(o).not.toContain("example.com");
      expect(o).not.toContain(ORG);
    }
    expect(err).toContain("work");
  });
  it("mask mode view shows a masked address only", () => {
    const v = JSON.stringify(toView(state, "mask"));
    expect(v).toContain("j***@example.com");
    expect(v).not.toContain(EMAIL);
  });
});
