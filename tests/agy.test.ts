import { describe, expect, it } from "vitest";
import { agyPlan, jsonShape, parseAgyUsage } from "../shared/agyUsage";

describe("antigravity usage", () => {
  it("reads the /usage table inside a JSON response", () => {
    const response = ["Gemini Pro\tWeekly Limit Remaining\t87%\t2026-01-05T00:00:00Z", "Gemini Pro\tFive Hour Limit Remaining\t40%\t2026-01-01T15:00:00Z", "noise line"].join("\n");
    expect(parseAgyUsage(JSON.stringify({ response }))).toEqual([
      { id: "agy-gemini-pro-weekly", label: "Weekly · Gemini Pro", usedPct: 13, resetsAt: "2026-01-05T00:00:00.000Z" },
      { id: "agy-gemini-pro-5-hour", label: "5-hour · Gemini Pro", usedPct: 60, resetsAt: "2026-01-01T15:00:00.000Z" },
    ]);
  });
  it("reads the same table as plain text", () => {
    expect(parseAgyUsage("Flash\tWeekly Limit Remaining\t100%\t")).toEqual([{ id: "agy-flash-weekly", label: "Weekly · Flash", usedPct: 0, resetsAt: null }]);
  });
  it("finds quotas in other JSON shapes", () => {
    const body = { quotas: [{ model: "gemini-pro", window: "weekly", remainingFraction: 0.25, resetTime: "2026-01-05T00:00:00Z" }, { name: "5-hour", usedPercent: 12 }] };
    expect(parseAgyUsage(JSON.stringify(body))).toEqual([
      { id: "agy-gemini-pro-weekly", label: "gemini-pro · weekly", usedPct: 75, resetsAt: "2026-01-05T00:00:00.000Z" },
      { id: "agy-5-hour", label: "5-hour", usedPct: 12, resetsAt: null },
    ]);
  });
  it("returns nothing for answers it does not understand, and reports only their shape", () => {
    expect(parseAgyUsage(JSON.stringify({ hello: "world" }))).toEqual([]);
    expect(jsonShape(JSON.stringify({ user: { email: "someone@example.com" }, items: [{ a: 1 }] }))).toBe('{"user":{"email":"string"},"items":[{"a":"number"}]}');
  });
  it("finds the plan", () => {
    expect(agyPlan("Signed in as someone@example.com (Google AI Pro).")).toBe("Google AI Pro");
    expect(agyPlan(JSON.stringify({ plan: "Google AI Ultra" }))).toBe("Google AI Ultra");
    expect(agyPlan("nothing")).toBeNull();
  });
});
