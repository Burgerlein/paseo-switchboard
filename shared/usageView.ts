import type { UsageReading } from "./usage";

export type Tone = "ok" | "warning" | "danger";

export function toneOf(usedPct: number): Tone {
  return usedPct >= 90 ? "danger" : usedPct >= 70 ? "warning" : "ok";
}

function span(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

export function resetText(resetsAt: string, now: number): string {
  const t = Date.parse(resetsAt);
  return t <= now ? "reset due" : `resets in ${span(t - now)}`;
}

/** One line about freshness and source, plus an optional hint when something needs attention. */
export function describeReading(r: UsageReading, now: number): { status: string; hint: string | null } {
  if (!r.windows.length) return { status: r.note ?? "No usage yet. It appears after the first read.", hint: null };
  const age = r.measuredAt ? `${span(now - Date.parse(r.measuredAt))} ago` : "at an unknown time";
  const from = r.source === "cache" ? "Claude Code's last value" : "live";
  return { status: `Updated ${age} (${from}).`, hint: r.note };
}

export type BadgeTone = "accent" | "muted" | "danger" | "warning" | "success";
export interface Badge { text: string; tone: BadgeTone }

interface BadgeAccount { isDefault: boolean; lockedAsDefault: boolean; excludeFromAuto: boolean }

/** Small labels on an account tile: role, switches and anything that needs attention. */
export function badgesFor(a: BadgeAccount, r: UsageReading | undefined, now: number, signedIn?: boolean | null): Badge[] {
  const out: Badge[] = [];
  if (a.isDefault) out.push({ text: "Default", tone: "accent" });
  if (r?.plan) out.push({ text: r.plan, tone: "muted" });
  if (a.lockedAsDefault) out.push({ text: "Never default", tone: "muted" });
  if (a.excludeFromAuto) out.push({ text: "Manual only", tone: "muted" });
  const full = r?.windows.some((w) => w.usedPct >= 100 && (!w.resetsAt || Date.parse(w.resetsAt) > now));
  if (full) out.push({ text: "Limit reached", tone: "danger" });
  // The CLI's own answer wins; without one, a usage read that found no login says the same.
  if (signedIn === false || (signedIn == null && r?.note && /Not signed in/.test(r.note))) out.push({ text: "Sign-in needed", tone: "warning" });
  else if (signedIn === true) out.push({ text: "Signed in", tone: "success" });
  return out;
}

/** Account id an agent runs on (pinned, else the provider default), for counting agents per tile. */
export function accountOfAgent(
  view: { accounts: { id: string; provider: string; isDefault: boolean }[]; assignments: Record<string, string> },
  provider: string | null,
  agentId: string,
): string | null {
  if (!provider) return null;
  const pinned = view.assignments[agentId];
  if (pinned && view.accounts.some((a) => a.id === pinned && a.provider === provider)) return pinned;
  return view.accounts.find((a) => a.provider === provider && a.isDefault)?.id ?? null;
}
