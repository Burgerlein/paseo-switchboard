import { describe, expect, it } from "vitest";
import { sidebarSummary } from "../shared/composerView";
import type { SwitchboardView, UsageView } from "../shared/rpc";
import { emptyReading } from "../shared/usage";

const acc = (id: string, provider: "claude" | "codex", isDefault: boolean) => ({ id, provider, label: id, identity: "", isDefault, excludeFromAuto: false, lockedAsDefault: false });
const view: SwitchboardView = { accounts: [acc("claude-a", "claude", false), acc("claude-b", "claude", true), acc("codex-a", "codex", true)], autoOrder: {}, assignments: {}, privacy: "hide", recovered: false };
const reading = (...p: number[]) => ({ ...emptyReading(), windows: p.map((usedPct, i) => ({ id: i === 0 ? "five_hour" : "seven_day", label: i === 0 ? "5-hour" : "Weekly", usedPct, resetsAt: "2099-01-01T00:00:00Z" })) });

describe("sidebar summary", () => {
  it("shows the default Claude account's usage", () => {
    const usage: UsageView = { readings: { "claude-a": reading(90, 90), "claude-b": reading(11, 60) } };
    expect(sidebarSummary(view, usage, 0)).toEqual({ text: "5h 11 · 7d 60", full: false });
  });
  it("says Limit when a window of that account is full", () => {
    const usage: UsageView = { readings: { "claude-b": reading(100, 60) } };
    expect(sidebarSummary(view, usage, 0)).toEqual({ text: "Limit", full: true });
  });
  it("falls back to the first Claude account without a default, and shows nothing without usage", () => {
    const noDefault: SwitchboardView = { ...view, accounts: [acc("claude-a", "claude", false)] };
    expect(sidebarSummary(noDefault, { readings: { "claude-a": reading(5, 6) } }, 0)?.text).toBe("5h 5 · 7d 6");
    expect(sidebarSummary(view, { readings: {} }, 0)).toBeNull();
    expect(sidebarSummary(view, null, 0)).toBeNull();
    expect(sidebarSummary({ ...view, accounts: [acc("codex-a", "codex", true)] }, null, 0)).toBeNull();
  });
});
