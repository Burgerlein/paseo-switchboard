import { describe, expect, it } from "vitest";
import { accountChoices, pillLabel, usageLine, usageShort } from "../shared/composerView";
import type { SwitchboardView, UsageView } from "../shared/rpc";
import { emptyReading } from "../shared/usage";

const view: SwitchboardView = {
  accounts: [
    { id: "claude-work", provider: "claude", label: "work", identity: "", isDefault: true, excludeFromAuto: false, lockedAsDefault: false },
    { id: "claude-personal", provider: "claude", label: "personal", identity: "", isDefault: false, excludeFromAuto: true, lockedAsDefault: false },
    { id: "codex-work", provider: "codex", label: "work", identity: "", isDefault: false, excludeFromAuto: false, lockedAsDefault: false },
  ],
  autoOrder: {}, assignments: { "agent-2": "claude-personal" }, privacy: "hide", recovered: false,
};
const usage: UsageView = {
  readings: { "claude-work": { ...emptyReading(), windows: [{ id: "five_hour", label: "5-hour", usedPct: 9.4, resetsAt: "2026-01-01T14:15:00Z" }, { id: "seven_day", label: "Weekly", usedPct: 43, resetsAt: "2026-01-06T22:00:00Z" }] } },
};

const NOW = Date.parse("2026-01-01T12:00:00Z");

describe("composer account choice", () => {
  it("offers Default plus the provider's accounts with usage", () => {
    const c = accountChoices(view, usage, "claude", null, NOW);
    expect(c.value).toBe("default");
    expect(c.options).toEqual([
      { value: "default", label: "Default (work)", description: "5h 9% ↻2h15m · 7d 43% ↻5d10h" },
      { value: "work", label: "work", description: "5h 9% ↻2h15m · 7d 43% ↻5d10h" },
      { value: "personal", label: "personal", description: "not used automatically" },
    ]);
  });
  it("matches a chosen label case-insensitively", () => {
    expect(accountChoices(view, usage, "claude", "PERSONAL").value).toBe("personal");
    expect(accountChoices(view, usage, "claude", "gone").value).toBe("default");
  });
  it("labels the pill with the pinned account, else the default", () => {
    expect(pillLabel(view, usage, "claude", "agent-1")).toBe("5h 9 · 7d 43");
    expect(pillLabel(view, usage, "claude", "agent-2")).toBe("personal");
    expect(pillLabel(view, usage, "antigravity", "agent-1")).toBeNull();
    expect(pillLabel(view, usage, "codex", "agent-1")).toBe("provider login");
  });
});

describe("usage formats", () => {
  it("drops past resets and unknown readings", () => {
    const r = { ...emptyReading(), windows: [{ id: "five_hour", label: "5-hour", usedPct: 0, resetsAt: "2026-01-01T11:00:00Z" }] };
    expect(usageLine(r, NOW)).toBe("5h 0%");
    expect(usageLine(undefined, NOW)).toBeNull();
    expect(usageShort(emptyReading())).toBeNull();
  });
});
