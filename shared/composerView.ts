import type { SwitchboardView, UsageView } from "./rpc";
import type { Provider } from "./types";
import { peakPct } from "./usage";

/** Agent metadata key the composer writes; same name as the agent label. */
export const ACCOUNT_KEY = "switchboard.account";

function pctOf(usage: UsageView | null, id: string): string | null {
  const p = peakPct(usage?.readings[id]);
  return p === null ? null : `${Math.round(p)} %`;
}

/** Options for an account choice: "Default" first, then the provider's accounts by label. */
export function accountChoices(view: SwitchboardView, usage: UsageView | null, provider: Provider, chosenLabel: string | null) {
  const mine = view.accounts.filter((a) => a.provider === provider);
  const def = mine.find((a) => a.isDefault);
  const options = [
    { value: "default", label: def ? `Default (${def.label})` : "Default (provider login)", description: def ? pctOf(usage, def.id) ?? undefined : undefined },
    ...mine.map((a) => ({ value: a.label, label: a.label, description: [pctOf(usage, a.id), a.excludeFromAuto ? "not used automatically" : null].filter(Boolean).join(" · ") || undefined })),
  ];
  const match = chosenLabel ? mine.find((a) => a.label.toLowerCase() === chosenLabel.toLowerCase()) : undefined;
  return { value: match ? match.label : "default", options };
}

/** "work · 42 %" for a running agent: its pinned account, else the provider default. */
export function pillLabel(view: SwitchboardView, usage: UsageView | null, provider: Provider, agentId: string): string | null {
  const mine = view.accounts.filter((a) => a.provider === provider);
  if (!mine.length) return null;
  const pinned = mine.find((a) => a.id === view.assignments[agentId]);
  const acc = pinned ?? mine.find((a) => a.isDefault);
  if (!acc) return "provider login";
  const pct = pctOf(usage, acc.id);
  return pct ? `${acc.label} · ${pct}` : acc.label;
}
