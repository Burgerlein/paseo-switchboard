import type { SwitchboardView, UsageView } from "./rpc";
import type { Provider } from "./types";
import type { UsageReading } from "./usage";

/** Agent metadata key the composer writes; same name as the agent label. */
export const ACCOUNT_KEY = "switchboard.account";

const SHORT: Record<string, string> = { five_hour: "5h", seven_day: "7d", seven_day_opus: "7d Opus", seven_day_sonnet: "7d Sonnet" };

function shortSpan(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h${m % 60 ? `${m % 60}m` : ""}` : `${Math.floor(h / 24)}d${h % 24 ? `${h % 24}h` : ""}`;
}

/** "5h 9% ↻2h15m · 7d 43% ↻5d10h": each window with its reset, for menus. */
export function usageLine(r: UsageReading | undefined, now: number): string | null {
  if (!r?.windows.length) return null;
  return r.windows.map((w) => {
    const reset = w.resetsAt && Date.parse(w.resetsAt) > now ? ` ↻${shortSpan(Date.parse(w.resetsAt) - now)}` : "";
    return `${SHORT[w.id] ?? w.label} ${Math.round(w.usedPct)}%${reset}`;
  }).join(" · ");
}

/** "5h 9 · 7d 43": the compact form for the composer pill. */
export function usageShort(r: UsageReading | undefined): string | null {
  if (!r?.windows.length) return null;
  return r.windows.filter((w) => w.id === "five_hour" || w.id === "seven_day").map((w) => `${SHORT[w.id]} ${Math.round(w.usedPct)}`).join(" · ") || null;
}


/** Options for an account choice: "Default" first, then the provider's accounts by label. */
export function accountChoices(view: SwitchboardView, usage: UsageView | null, provider: Provider, chosenLabel: string | null, now = Date.now()) {
  const mine = view.accounts.filter((a) => a.provider === provider);
  const def = mine.find((a) => a.isDefault);
  const options = [
    { value: "default", label: def ? `Default (${def.label})` : "Default (provider login)", description: def ? usageLine(usage?.readings[def.id], now) ?? undefined : undefined },
    ...mine.map((a) => ({ value: a.label, label: a.label, description: [usageLine(usage?.readings[a.id], now), a.excludeFromAuto ? "not used automatically" : null].filter(Boolean).join(" · ") || undefined })),
  ];
  const match = chosenLabel ? mine.find((a) => a.label.toLowerCase() === chosenLabel.toLowerCase()) : undefined;
  return { value: match ? match.label : "default", options };
}

/** Account a running agent is on: its pinned one, else the provider default (null: provider login). */
export function effectiveAccount(view: SwitchboardView, provider: Provider, agentId: string) {
  const mine = view.accounts.filter((a) => a.provider === provider);
  const pinned = mine.find((a) => a.id === view.assignments[agentId]) ?? null;
  return { mine, pinned, account: pinned ?? mine.find((a) => a.isDefault) ?? null };
}

/** Pill text for a running agent: its usage ("5h 9 · 7d 43"), else the account label. */
export function pillLabel(view: SwitchboardView, usage: UsageView | null, provider: Provider, agentId: string): string | null {
  const { mine, account } = effectiveAccount(view, provider, agentId);
  if (!mine.length) return null;
  if (!account) return "provider login";
  return usageShort(usage?.readings[account.id]) ?? account.label;
}

/** "claude-opus-5-5" → "Opus 5.5"; other ids stay as they are. */
export function modelName(id: string | null | undefined): string | null {
  if (!id) return null;
  const m = id.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/i);
  if (!m) return id;
  return `${m[1].charAt(0).toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}`;
}

/** "Opus 5.5 · high · 5h 8 · 7d 60" for the pill; missing parts are left out. */
export function runLine(model: string | null | undefined, effort: string | null | undefined, usage: string | null): string | null {
  const parts = [modelName(model), effort || null, usage].filter((p): p is string => !!p);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Text for the sidebar entry: the default Claude account's usage ("5h 11 · 7d 60"), or "Limit"
 * when one of its windows is full. Falls back to the first Claude account; null when nothing is known.
 */
export function sidebarSummary(view: SwitchboardView, usage: UsageView | null, now: number): { text: string; full: boolean } | null {
  const claude = view.accounts.filter((a) => a.provider === "claude");
  const acc = claude.find((a) => a.isDefault) ?? claude[0];
  const r = acc ? usage?.readings[acc.id] : undefined;
  if (!r?.windows.length) return null;
  if (r.windows.some((w) => w.usedPct >= 100 && (!w.resetsAt || Date.parse(w.resetsAt) > now))) return { text: "Limit", full: true };
  const text = usageShort(r);
  return text ? { text, full: false } : null;
}
