import type { UsageWindow } from "./usage";

function windowLabel(minutes: number | null): { id: string; label: string } {
  if (minutes === 300) return { id: "five_hour", label: "5-hour" };
  if (minutes === 10_080) return { id: "seven_day", label: "Weekly" };
  if (!minutes) return { id: "codex", label: "Usage" };
  if (minutes % 1_440 === 0) return { id: `codex_${minutes}`, label: `${minutes / 1_440}-day` };
  if (minutes % 60 === 0) return { id: `codex_${minutes}`, label: `${minutes / 60}-hour` };
  return { id: `codex_${minutes}`, label: `${minutes}-minute` };
}

/** Windows from Codex's `account/rateLimits/read` (`rateLimits.primary` / `.secondary`). */
export function parseCodexRateLimits(result: unknown): UsageWindow[] {
  const rl = (result as { rateLimits?: unknown } | null)?.rateLimits;
  if (!rl || typeof rl !== "object") return [];
  const out: UsageWindow[] = [];
  for (const key of ["primary", "secondary"] as const) {
    const w = (rl as Record<string, { usedPercent?: unknown; windowDurationMins?: unknown; resetsAt?: unknown } | null>)[key];
    if (!w || typeof w.usedPercent !== "number") continue;
    const minutes = typeof w.windowDurationMins === "number" ? w.windowDurationMins : null;
    const { id, label } = windowLabel(minutes);
    out.push({ id: out.some((x) => x.id === id) ? `${id}_${key}` : id, label, usedPct: w.usedPercent, resetsAt: typeof w.resetsAt === "number" ? new Date(w.resetsAt * 1000).toISOString() : null });
  }
  return out;
}

/** "Plus", "Pro", "Team", … from `account/read`; null when signed out or on an API key. */
export function parseCodexAccount(result: unknown): { signedIn: boolean; chatgpt: boolean; plan: string | null } {
  const acc = (result as { account?: { type?: unknown; planType?: unknown } | null } | null)?.account;
  if (!acc) return { signedIn: false, chatgpt: false, plan: null };
  const plan = typeof acc.planType === "string" && acc.planType ? acc.planType.charAt(0).toUpperCase() + acc.planType.slice(1) : null;
  return { signedIn: true, chatgpt: acc.type === "chatgpt", plan };
}
