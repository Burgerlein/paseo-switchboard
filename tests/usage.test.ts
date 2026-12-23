import { describe, expect, it } from "vitest";
import { applyOutcome, emptyReading, isDue, manualAllowed, parseClaudeCache, parseClaudeUsage, peakPct, type UsageReading } from "../shared/usage";
import { claudeKeychainService, parseClaudeCredentials } from "../server/claude";
import { describeReading, resetText, toneOf } from "../shared/usageView";
import { loginUrl, screenTail, signInCommand } from "../shared/signin";

const T0 = Date.parse("2026-01-01T12:00:00Z");
const min = 60_000;
const body = {
  five_hour: { utilization: 42, resets_at: "2026-01-01T15:00:00Z" },
  seven_day: { utilization: 61.5, resets_at: "2026-01-05T00:00:00Z" },
  seven_day_opus: null,
  extra: { utilization: 99 },
};

describe("parsing", () => {
  it("reads Claude's windows and ignores unknown or empty ones", () => {
    expect(parseClaudeUsage(body)).toEqual([
      { id: "five_hour", label: "5-hour", usedPct: 42, resetsAt: "2026-01-01T15:00:00.000Z" },
      { id: "seven_day", label: "Weekly", usedPct: 61.5, resetsAt: "2026-01-05T00:00:00.000Z" },
    ]);
    expect(parseClaudeUsage(null)).toEqual([]);
  });
  it("reads Claude Code's cached copy", () => {
    const cached = parseClaudeCache(JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: T0, utilization: body } }));
    expect(cached?.windows).toHaveLength(2);
    expect(cached?.measuredAt).toBe("2026-01-01T12:00:00.000Z");
    expect(parseClaudeCache("{ broken")).toBeNull();
    expect(parseClaudeCache("{}")).toBeNull();
  });
  it("reads the access token from plain or hex-encoded credentials", () => {
    const json = JSON.stringify({ claudeAiOauth: { accessToken: "fake-token", expiresAt: 123 } });
    expect(parseClaudeCredentials(json)).toEqual({ accessToken: "fake-token", expiresAt: 123 });
    expect(parseClaudeCredentials(Buffer.from(json).toString("hex"))?.accessToken).toBe("fake-token");
    expect(parseClaudeCredentials("{}")).toBeNull();
  });
  it("derives the keychain service name from the directory", () => {
    expect(claudeKeychainService("/base/claude-work")).toMatch(/^Claude Code-credentials-[0-9a-f]{8}$/);
    expect(claudeKeychainService("/base/claude-work")).not.toBe(claudeKeychainService("/base/claude-personal"));
  });
});

describe("schedule", () => {
  const at = (ms: number) => new Date(ms).toISOString();
  it("reads a new account at once, then every interval (min 5 minutes)", () => {
    expect(isDue(emptyReading(), T0, 10)).toBe(true);
    const r: UsageReading = { ...emptyReading(), attemptedAt: at(T0) };
    expect(isDue(r, T0 + 9 * min, 10)).toBe(false);
    expect(isDue(r, T0 + 10 * min, 10)).toBe(true);
    expect(isDue(r, T0 + 4 * min, 1)).toBe(false);
  });
  it("backs off after failures, capped at one hour", () => {
    const r: UsageReading = { ...emptyReading(), attemptedAt: at(T0), failures: 3 };
    expect(isDue(r, T0 + 39 * min, 10)).toBe(false);
    expect(isDue(r, T0 + 40 * min, 10)).toBe(true);
    expect(isDue({ ...r, failures: 10 }, T0 + 60 * min, 10)).toBe(true);
  });
  it("respects retryAt for automatic and manual reads", () => {
    const r: UsageReading = { ...emptyReading(), retryAt: at(T0 + 5 * min) };
    expect(isDue(r, T0, 10)).toBe(false);
    expect(manualAllowed(r, T0)).toBe(false);
    expect(manualAllowed(r, T0 + 5 * min)).toBe(true);
  });
  it("allows a manual refresh once a minute", () => {
    const r: UsageReading = { ...emptyReading(), attemptedAt: at(T0) };
    expect(manualAllowed(r, T0 + 30_000)).toBe(false);
    expect(manualAllowed(r, T0 + min)).toBe(true);
  });
});

describe("outcomes", () => {
  const windows = parseClaudeUsage(body);
  it("stores a live reading and resets failures", () => {
    const r = applyOutcome({ ...emptyReading(), failures: 2 }, { kind: "ok", windows }, T0, null);
    expect(r).toMatchObject({ source: "live", failures: 0, note: null, measuredAt: "2026-01-01T12:00:00.000Z" });
    expect(peakPct(r)).toBe(61.5);
  });
  it("waits at least 5 minutes or as long as asked when rate-limited, keeping the last numbers", () => {
    const prev = applyOutcome(emptyReading(), { kind: "ok", windows }, T0 - 20 * min, null);
    const r = applyOutcome(prev, { kind: "rate_limited", retryAfterSec: 30 }, T0, null);
    expect(r.windows).toEqual(windows);
    expect(r.retryAt).toBe(new Date(T0 + 5 * min).toISOString());
    expect(applyOutcome(prev, { kind: "rate_limited", retryAfterSec: 900 }, T0, null).retryAt).toBe(new Date(T0 + 15 * min).toISOString());
  });
  it("falls back to a newer cached copy when signed out", () => {
    const cache = { windows: [{ id: "five_hour", label: "5-hour", usedPct: 10, resetsAt: null }], measuredAt: "2026-01-01T11:00:00.000Z" };
    const r = applyOutcome(emptyReading(), { kind: "signed_out" }, T0, cache);
    expect(r.source).toBe("cache");
    expect(r.windows[0].usedPct).toBe(10);
    expect(r.note).toMatch(/Sign in/);
  });
  it("keeps the newer live reading over an older cache", () => {
    const prev = applyOutcome(emptyReading(), { kind: "ok", windows }, T0 - min, null);
    const old = { windows: [], measuredAt: "2026-01-01T10:00:00.000Z" };
    expect(applyOutcome(prev, { kind: "failed", message: "timed out" }, T0, old).source).toBe("live");
  });
});

describe("display", () => {
  it("colours by usage and words the reset time", () => {
    expect([toneOf(10), toneOf(70), toneOf(95)]).toEqual(["ok", "warning", "danger"]);
    expect(resetText("2026-01-01T14:30:00Z", T0)).toBe("resets in 2 h 30 min");
    expect(resetText("2026-01-04T12:00:00Z", T0)).toBe("resets in 3 d 0 h");
    expect(resetText("2026-01-01T11:00:00Z", T0)).toBe("reset due");
  });
  it("says how fresh the numbers are and where they come from", () => {
    const live = applyOutcome(emptyReading(), { kind: "ok", windows: parseClaudeUsage(body) }, T0 - 3 * min, null);
    expect(describeReading(live, T0)).toEqual({ status: "Updated 3 min ago (live).", hint: null });
    expect(describeReading(emptyReading(), T0).status).toMatch(/No usage yet/);
  });
});

describe("sign-in command", () => {
  it("starts the provider CLI with the account's own login directory", () => {
    const acc = { id: "claude-work", provider: "claude" as const, label: "work", configDir: "/base/my accounts/claude-work", excludeFromAuto: false, lockedAsDefault: false, createdAt: "x" };
    const c = signInCommand(acc);
    expect(c.command).toBe("/usr/bin/env");
    expect(c.args).toEqual(["CLAUDE_CONFIG_DIR=/base/my accounts/claude-work", "CLAUDE_SECURESTORAGE_CONFIG_DIR=/base/my accounts/claude-work", "claude"]);
    expect(c.shell).toBe("env 'CLAUDE_CONFIG_DIR=/base/my accounts/claude-work' 'CLAUDE_SECURESTORAGE_CONFIG_DIR=/base/my accounts/claude-work' claude");
  });
});

describe("sign-in panel", () => {
  it("finds the last login link on the screen", () => {
    expect(loginUrl(["Browser didn't open? Use the url below:", "", "https://example.com/oauth/authorize?code=true&state=abc", "Paste code here >"])).toBe("https://example.com/oauth/authorize?code=true&state=abc");
    expect(loginUrl(["no link"])).toBeNull();
  });
  it("keeps the last non-empty lines", () => {
    expect(screenTail(["a  ", "b", "", "  "], 5)).toEqual(["a", "b"]);
    expect(screenTail(["1", "2", "3"], 2)).toEqual(["2", "3"]);
  });
});
