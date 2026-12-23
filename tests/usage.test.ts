import { describe, expect, it } from "vitest";
import { applyOutcome, claudePlan, emptyReading, isDue, manualAllowed, parseClaudeCache, parseClaudeUsage, peakPct, type UsageReading } from "../shared/usage";
import { claudeKeychainService, parseClaudeCredentials } from "../server/claude";
import { accountOfAgent, badgesFor, describeReading, resetText, toneOf } from "../shared/usageView";
import { loginFinished, loginUrl, parseClaudeStatus, parseSignInStatus, screenTail, signInCommand } from "../shared/signin";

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
    expect(parseClaudeCredentials(json)).toMatchObject({ accessToken: "fake-token", expiresAt: 123 });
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
  it("starts the provider's login command with the account's own login directory and keeps the terminal open", () => {
    const acc = { id: "claude-work", provider: "claude" as const, label: "work", configDir: "/base/my accounts/claude-work", excludeFromAuto: false, lockedAsDefault: false, createdAt: "x" };
    const c = signInCommand(acc);
    expect(c.shell).toBe("env 'CLAUDE_CONFIG_DIR=/base/my accounts/claude-work' 'CLAUDE_SECURESTORAGE_CONFIG_DIR=/base/my accounts/claude-work' claude auth login --claudeai");
    expect(c.command).toBe("/bin/sh");
    expect(c.args).toEqual(["-c", `${c.shell}; echo; echo "[login command finished]"; exec sleep 86400`]);
  });
  it("reads claude auth status", () => {
    expect(parseClaudeStatus(JSON.stringify({ loggedIn: true, subscriptionType: "max" }))).toEqual({ loggedIn: true, plan: "Max" });
    expect(parseClaudeStatus(JSON.stringify({ loggedIn: false, authMethod: "none" }))).toEqual({ loggedIn: false, plan: null });
    expect(parseClaudeStatus("not json")).toBeNull();
  });
});

describe("sign-in panel", () => {
  it("finds the last login link on the screen", () => {
    expect(loginUrl(["Browser didn't open? Use the url below:", "", "https://example.com/oauth/authorize?code=true&state=abc", "Paste code here >"])).toBe("https://example.com/oauth/authorize?code=true&state=abc");
    expect(loginUrl(["no link"])).toBeNull();
    expect(loginUrl(["- Terms of Service: https://example.com/terms", "- Privacy Policy: https://example.com/privacy"])).toBeNull();
    const osc = "\u001b]8;;https://example.com/oauth/authorize?x=1\u0007https://example.com/oauth/authorize?x=1\u001b]8;;\u0007";
    expect(loginUrl(["If the browser didn't open, visit:", osc])).toBe("https://example.com/oauth/authorize?x=1");
  });
  it("notices a finished login", () => {
    expect(loginFinished(["Opening browser to sign in…", "Login successful."])).toBe(true);
    expect(loginFinished(["Paste code here if prompted >"])).toBe(false);
  });
  it("keeps the last non-empty lines", () => {
    expect(screenTail(["a  ", "b", "", "  "], 5)).toEqual(["a", "b"]);
    expect(screenTail(["1", "2", "3"], 2)).toEqual(["2", "3"]);
  });
});

describe("account tiles", () => {
  const acc = { isDefault: true, lockedAsDefault: false, excludeFromAuto: true };
  it("shows role, switches and problems as badges", () => {
    const full = { ...emptyReading(), windows: [{ id: "seven_day", label: "Weekly", usedPct: 100, resetsAt: "2026-01-02T00:00:00Z" }], note: "Not signed in, or the login expired." };
    expect(badgesFor(acc, full, T0).map((b) => b.text)).toEqual(["Default", "Manual only", "Limit reached", "Sign-in needed"]);
    expect(badgesFor({ ...acc, isDefault: false, excludeFromAuto: false }, undefined, T0)).toEqual([]);
  });
  it("counts agents on their pinned account, else on the default", () => {
    const view = { accounts: [{ id: "claude-a", provider: "claude", isDefault: true }, { id: "claude-b", provider: "claude", isDefault: false }], assignments: { x: "claude-b" } };
    expect(accountOfAgent(view, "claude", "x")).toBe("claude-b");
    expect(accountOfAgent(view, "claude", "y")).toBe("claude-a");
    expect(accountOfAgent(view, "codex", "y")).toBeNull();
    expect(accountOfAgent(view, null, "y")).toBeNull();
  });
});

describe("plan", () => {
  it("names the subscription from Claude's stored login", () => {
    expect(claudePlan({ subscriptionType: "max", rateLimitTier: "default_claude_max_20x" })).toBe("Max 20x");
    expect(claudePlan({ subscriptionType: "max", rateLimitTier: "default_claude_max_5x" })).toBe("Max 5x");
    expect(claudePlan({ subscriptionType: "pro", rateLimitTier: "default_claude_ai" })).toBe("Pro");
    expect(claudePlan({ subscriptionType: "team", rateLimitTier: null })).toBe("Team");
    expect(claudePlan({ subscriptionType: null, rateLimitTier: null })).toBeNull();
    expect(claudePlan(null)).toBeNull();
  });
  it("reads plan fields with the token and shows the plan as a badge", () => {
    const json = JSON.stringify({ claudeAiOauth: { accessToken: "fake", expiresAt: 1, subscriptionType: "pro", rateLimitTier: "default_claude_ai" } });
    expect(parseClaudeCredentials(json)).toMatchObject({ subscriptionType: "pro", rateLimitTier: "default_claude_ai" });
    const r = { ...emptyReading(), plan: "Max 20x" };
    expect(badgesFor({ isDefault: true, lockedAsDefault: false, excludeFromAuto: false }, r, T0).map((b) => b.text)).toEqual(["Default", "Max 20x"]);
  });
});

describe("sign-in status per provider", () => {
  it("reads codex and antigravity answers", () => {
    expect(parseSignInStatus("codex", 0, "Not logged in")).toEqual({ loggedIn: false, plan: null });
    expect(parseSignInStatus("codex", 0, "Logged in using ChatGPT")).toEqual({ loggedIn: true, plan: null });
    expect(parseSignInStatus("antigravity", 1, "Error: Please sign in to view available models.")).toEqual({ loggedIn: false, plan: null });
    expect(parseSignInStatus("antigravity", 0, "gemini-x")).toEqual({ loggedIn: true, plan: null });
    expect(parseSignInStatus("antigravity", 1, "network down")).toBeNull();
  });
  it("shows the CLI's answer as a badge", () => {
    const a = { isDefault: false, lockedAsDefault: false, excludeFromAuto: false };
    expect(badgesFor(a, undefined, T0, true).map((b) => b.text)).toEqual(["Signed in"]);
    expect(badgesFor(a, undefined, T0, false).map((b) => b.text)).toEqual(["Sign-in needed"]);
    expect(badgesFor(a, { ...emptyReading(), note: "Not signed in, or the login expired." }, T0, true).map((b) => b.text)).toEqual(["Signed in"]);
  });
});

describe("more weekly windows", () => {
  it("adds per-model weekly windows by key and from the limits list", () => {
    const w = parseClaudeUsage({
      five_hour: { utilization: 14, resets_at: null },
      seven_day: { utilization: 60, resets_at: null },
      seven_day_fable: { utilization: 1, resets_at: null },
      limits: [{ kind: "weekly_scoped", percent: 5, resets_at: null, scope: { model: { display_name: "Opus" } } }, { kind: "other", percent: 50 }],
    });
    expect(w.map((x) => `${x.label} ${x.usedPct}`)).toEqual(["5-hour 14", "Weekly 60", "Weekly · Fable 1", "Weekly · Opus 5"]);
  });
});
