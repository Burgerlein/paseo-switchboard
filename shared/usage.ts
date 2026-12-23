/** One quota window of an account, e.g. the 5-hour or the weekly limit. */
export interface UsageWindow {
  id: string;
  label: string;
  /** 0–100 (can exceed 100 when the provider reports overuse). */
  usedPct: number;
  resetsAt: string | null;
}

export type UsageSource = "live" | "cache";

/** Last known usage of one account. Never holds tokens, addresses or directories. */
export interface UsageReading {
  windows: UsageWindow[];
  /** When the numbers were measured (for cached values: when Claude Code cached them). */
  measuredAt: string | null;
  source: UsageSource | null;
  /** Short, user-facing reason why no fresh value is shown. */
  note: string | null;
  /** Next time the plugin may ask the provider; null = whenever due. */
  retryAt: string | null;
  /** Last time the plugin tried to read live usage (ISO). */
  attemptedAt: string | null;
  /** Consecutive failures, used for back-off. */
  failures: number;
  /** Subscription, e.g. "Max 20x" or "Pro"; null when unknown. */
  plan?: string | null;
}

export function emptyReading(): UsageReading {
  return { windows: [], measuredAt: null, source: null, note: null, retryAt: null, attemptedAt: null, failures: 0 };
}

const CLAUDE_WINDOWS: Array<[key: string, label: string]> = [
  ["five_hour", "5-hour"],
  ["seven_day", "Weekly"],
  ["seven_day_opus", "Weekly · Opus"],
  ["seven_day_sonnet", "Weekly · Sonnet"],
];

function isoOrNull(v: unknown): string | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Windows from Claude's usage response (or Claude Code's cached copy of it). */
export function parseClaudeUsage(body: unknown): UsageWindow[] {
  if (!body || typeof body !== "object") return [];
  const rec = body as Record<string, unknown>;
  const out: UsageWindow[] = [];
  const add = (id: string, label: string, pct: unknown, reset: unknown) => {
    if (typeof pct === "number" && Number.isFinite(pct) && !out.some((w) => w.id === id || w.label === label)) {
      out.push({ id, label, usedPct: pct, resetsAt: isoOrNull(reset) });
    }
  };
  for (const [key, label] of CLAUDE_WINDOWS) {
    const w = rec[key] as { utilization?: unknown; resets_at?: unknown } | null | undefined;
    if (w) add(key, label, w.utilization, w.resets_at);
  }
  // Other per-model weekly windows (e.g. seven_day_fable), named after their key.
  for (const [key, value] of Object.entries(rec)) {
    if (!key.startsWith("seven_day_") || CLAUDE_WINDOWS.some(([k]) => k === key)) continue;
    const w = value as { utilization?: unknown; resets_at?: unknown } | null;
    const name = key.slice("seven_day_".length).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    if (w) add(key, `Weekly · ${name}`, w.utilization, w.resets_at);
  }
  // Newer answers list model-scoped weekly limits separately.
  if (Array.isArray(rec.limits)) {
    for (const l of rec.limits as Array<Record<string, unknown>>) {
      if (l?.kind !== "weekly_scoped") continue;
      const scope = l.scope as { model?: { display_name?: unknown }; surface?: { display_name?: unknown } } | undefined;
      const name = scope?.model?.display_name ?? scope?.surface?.display_name;
      if (typeof name === "string" && name) add(`weekly_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`, `Weekly · ${name}`, l.percent, l.resets_at);
    }
  }
  return out;
}

/** Claude Code keeps the last usage it saw in `<config dir>/.claude.json` → cachedUsageUtilization. */
export function parseClaudeCache(claudeJson: string): { windows: UsageWindow[]; measuredAt: string | null } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(claudeJson);
  } catch {
    return null;
  }
  const cache = (parsed as { cachedUsageUtilization?: { fetchedAtMs?: unknown; utilization?: unknown } } | null)?.cachedUsageUtilization;
  if (!cache) return null;
  const windows = parseClaudeUsage(cache.utilization);
  if (!windows.length) return null;
  return { windows, measuredAt: isoOrNull(cache.fetchedAtMs) };
}

export interface ClaudeToken {
  accessToken: string;
  /** Epoch ms, or null when unknown. */
  expiresAt: number | null;
  /** From the stored login, e.g. subscriptionType "max" and rateLimitTier "default_claude_max_20x". */
  subscriptionType?: string | null;
  rateLimitTier?: string | null;
}

/** "Max 20x", "Max 5x", "Pro", "Team", … from Claude's stored login; null when unknown. */
export function claudePlan(t: Pick<ClaudeToken, "subscriptionType" | "rateLimitTier"> | null): string | null {
  const type = (t?.subscriptionType ?? "").toLowerCase();
  const tier = (t?.rateLimitTier ?? "").toLowerCase();
  const mult = tier.match(/(\d+)x/)?.[1];
  if (type === "max" || tier.includes("max")) return mult ? `Max ${mult}x` : "Max";
  if (!type) return null;
  return type.charAt(0).toUpperCase() + type.slice(1);
}

export function tokenUsable(token: ClaudeToken | null, now: number): token is ClaudeToken {
  return !!token && (token.expiresAt === null || token.expiresAt > now + 60_000);
}

export const MIN_INTERVAL_MIN = 5;
export const MANUAL_COOLDOWN_MS = 60_000;
const MAX_BACKOFF_MS = 60 * 60_000;

/** Whether an automatic read is due for this account. */
export function isDue(r: UsageReading, now: number, intervalMin: number): boolean {
  if (r.retryAt && Date.parse(r.retryAt) > now) return false;
  if (!r.attemptedAt) return true;
  const interval = Math.max(MIN_INTERVAL_MIN, intervalMin) * 60_000;
  const backoff = r.failures > 0 ? Math.min(MAX_BACKOFF_MS, interval * 2 ** (r.failures - 1)) : interval;
  return now - Date.parse(r.attemptedAt) >= backoff;
}

/** A manual refresh is allowed once a minute and never while the provider asked us to wait. */
export function manualAllowed(r: UsageReading, now: number): boolean {
  if (r.retryAt && Date.parse(r.retryAt) > now) return false;
  return !r.attemptedAt || now - Date.parse(r.attemptedAt) >= MANUAL_COOLDOWN_MS;
}

export type LiveOutcome =
  | { kind: "ok"; windows: UsageWindow[] }
  | { kind: "rate_limited"; retryAfterSec: number | null }
  | { kind: "signed_out" }
  | { kind: "failed"; message: string };

/**
 * Next reading after a live attempt. A failure keeps the last numbers; a cached copy from Claude
 * Code is used when it is newer than what we have.
 */
export function applyOutcome(
  prev: UsageReading,
  outcome: LiveOutcome,
  now: number,
  cache: { windows: UsageWindow[]; measuredAt: string | null } | null,
): UsageReading {
  const at = new Date(now).toISOString();
  if (outcome.kind === "ok") {
    return { windows: outcome.windows, measuredAt: at, source: "live", note: null, retryAt: null, attemptedAt: at, failures: 0, plan: prev.plan ?? null };
  }
  const base: UsageReading = { ...prev, attemptedAt: at, failures: prev.failures + 1, retryAt: null };
  const newerCache = cache && (!prev.measuredAt || (cache.measuredAt ?? "") > prev.measuredAt);
  const withCache: UsageReading = newerCache
    ? { ...base, windows: cache.windows, measuredAt: cache.measuredAt, source: "cache" }
    : base;
  switch (outcome.kind) {
    case "rate_limited": {
      const wait = Math.max(5 * 60, outcome.retryAfterSec ?? 0) * 1000;
      return { ...withCache, retryAt: new Date(now + wait).toISOString(), note: "Provider asked to wait; showing the last value." };
    }
    case "signed_out":
      return { ...withCache, note: "Not signed in, or the login expired. Sign in, or use the account once." };
    case "failed":
      return { ...withCache, note: `Could not read usage (${outcome.message}). Showing the last value.` };
  }
}

/**
 * After a limit notice: the fullest window counts as 100 % until its reset, even when the last
 * reading was lower (readings lag behind). Unknown usage gets one window marked full.
 */
export function markLimited(r: UsageReading | undefined, now: number, message = ""): UsageReading {
  const base = r ?? emptyReading();
  if (!base.windows.length) {
    return { ...base, windows: [{ id: "limit", label: "Limit", usedPct: 100, resetsAt: new Date(now + 5 * 3_600_000).toISOString() }] };
  }
  // The notice names the window ("5-hour limit", "weekly limit"); only without a name, take the fullest.
  const named = /5[- ]?hour|five[- ]hour|session/i.test(message) ? "5-hour" : /weekly|7[- ]?day/i.test(message) ? "Weekly" : null;
  let top = named ? base.windows.findIndex((w) => w.label === named) : -1;
  if (top < 0) {
    top = 0;
    base.windows.forEach((w, i) => { if (w.usedPct > base.windows[top].usedPct) top = i; });
  }
  return { ...base, windows: base.windows.map((w, i) => (i === top ? { ...w, usedPct: Math.max(100, w.usedPct) } : w)) };
}

/** Highest used percentage across windows; null when nothing is known. */
export function peakPct(r: UsageReading | undefined): number | null {
  if (!r || !r.windows.length) return null;
  return Math.max(...r.windows.map((w) => w.usedPct));
}
