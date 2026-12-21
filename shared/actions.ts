import * as A from "./accounts";
import type { Action } from "./rpc";
import type { Result, SwitchboardState } from "./types";

/** Applies one UI action to the state. Pure: data in, data out. */
export function applyAction(state: SwitchboardState, action: Action, ctx: { baseDir: string; now: string }): Result<SwitchboardState> {
  switch (action.type) {
    case "add":
      return A.addAccount(state, {
        provider: action.provider,
        label: action.label,
        identity: action.email || action.organization ? { email: action.email?.trim() || undefined, organization: action.organization?.trim() || undefined } : undefined,
        excludeFromAuto: action.excludeFromAuto,
        lockedAsDefault: action.lockedAsDefault,
        ...ctx,
      });
    case "rename": return A.renameAccount(state, action.id, action.label);
    case "remove": return A.removeAccount(state, action.id);
    case "setDefault": return action.id === null ? { ok: true, value: A.clearDefault(state, action.provider) } : A.setDefault(state, action.provider, action.id);
    case "lock": return A.setLockedAsDefault(state, action.id, action.value);
    case "exclude": return A.setExcludeFromAuto(state, action.id, action.value);
    case "order": return A.setAutoOrder(state, action.provider, action.ids);
    case "assign": return A.assignAgent(state, action.agentId, action.accountId);
  }
}
