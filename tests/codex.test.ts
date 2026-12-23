import { describe, expect, it } from "vitest";
import { parseCodexAccount, parseCodexRateLimits } from "../shared/codexUsage";

describe("codex usage", () => {
  it("reads the two plan windows", () => {
    const r = { rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1767279600 }, secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: null } } };
    expect(parseCodexRateLimits(r)).toEqual([
      { id: "five_hour", label: "5-hour", usedPct: 12, resetsAt: new Date(1767279600 * 1000).toISOString() },
      { id: "seven_day", label: "Weekly", usedPct: 100, resetsAt: null },
    ]);
    expect(parseCodexRateLimits({})).toEqual([]);
  });
  it("reads sign-in and plan from account/read", () => {
    expect(parseCodexAccount({ account: null })).toEqual({ signedIn: false, chatgpt: false, plan: null });
    expect(parseCodexAccount({ account: { type: "chatgpt", planType: "plus", email: "someone@example.com" } })).toEqual({ signedIn: true, chatgpt: true, plan: "Plus" });
    expect(parseCodexAccount({ account: { type: "apiKey" } }).chatgpt).toBe(false);
  });
});
