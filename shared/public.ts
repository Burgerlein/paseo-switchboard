import type { Provider, SwitchboardState } from "./types";

/**
 * Read-only view for other tools (accounts.public.json). Holds only labels and switches:
 * never addresses, organisations, directories or account ids.
 */
export interface PublicAccounts {
  schema: 1;
  accounts: Array<{
    provider: Provider;
    label: string;
    isDefault: boolean;
    excludeFromAuto: boolean;
    lockedAsDefault: boolean;
  }>;
  /** Agent id → label of the account the agent is pinned to. */
  assignments: Record<string, string>;
}

export function toPublic(state: SwitchboardState): PublicAccounts {
  const labelOf = new Map(state.accounts.map((a) => [a.id, a.label]));
  const assignments: Record<string, string> = {};
  for (const [agentId, accountId] of Object.entries(state.assignments)) {
    const label = labelOf.get(accountId);
    if (label) assignments[agentId] = label;
  }
  return {
    schema: 1,
    accounts: state.accounts.map((a) => ({
      provider: a.provider,
      label: a.label,
      isDefault: state.defaults[a.provider] === a.id,
      excludeFromAuto: a.excludeFromAuto,
      lockedAsDefault: a.lockedAsDefault,
    })),
    assignments,
  };
}
