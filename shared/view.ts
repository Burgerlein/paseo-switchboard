import { displayIdentity } from "./privacy";
import type { PrivacyMode, SwitchboardState } from "./types";
import type { SwitchboardView } from "./rpc";

export function toView(state: SwitchboardState, mode: PrivacyMode, recovered = false): SwitchboardView {
  return {
    accounts: state.accounts.map((a) => ({
      id: a.id,
      provider: a.provider,
      label: a.label,
      identity: displayIdentity(a.identity, mode),
      isDefault: state.defaults[a.provider] === a.id,
      excludeFromAuto: a.excludeFromAuto,
      lockedAsDefault: a.lockedAsDefault,
    })),
    autoOrder: Object.fromEntries(Object.entries(state.autoOrder).map(([k, v]) => [k, v ?? []])),
    assignments: state.assignments,
    privacy: mode,
    recovered,
  };
}
