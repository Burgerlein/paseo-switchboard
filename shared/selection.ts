import type { Account, Provider, SwitchboardState } from "./types";
import { accountsOf, findAccount, findByRef } from "./accounts";

/**
 * Account a new agent starts with. An explicit choice always wins, even for accounts that are
 * excluded from the automatic switch or locked as default. Otherwise the provider default.
 * `null` means: use the provider's own login (no environment override).
 */
export function resolveAccount(
  state: SwitchboardState,
  provider: Provider,
  requestedId?: string | null,
): Account | null {
  if (requestedId) {
    const requested = findAccount(state, requestedId);
    if (requested && requested.provider === provider) return requested;
  }
  const defId = state.defaults[provider];
  const def = defId ? findAccount(state, defId) : undefined;
  return def && def.provider === provider ? def : null;
}

/**
 * Account for an agent's session: its pinned assignment, else an agent label
 * ("switchboard.account": id or label), else the provider default.
 */
export function resolveForAgent(
  state: SwitchboardState,
  provider: Provider,
  agentId: string,
  labelRef?: string | null,
): Account | null {
  const pinned = state.assignments[agentId];
  if (pinned) {
    const a = resolveAccount(state, provider, pinned);
    if (a && a.id === pinned) return a;
  }
  const fromLabel = labelRef ? findByRef(state, provider, labelRef) : undefined;
  return fromLabel ?? resolveAccount(state, provider);
}

export interface SessionRefs {
  /** SWITCHBOARD_ACCOUNT from the agent's environment (id or label). */
  envRef?: string | null;
  /** "switchboard.account" agent label (id or label). */
  labelRef?: string | null;
}

/**
 * Account for a session that is being opened, plus the state to keep. An account chosen via
 * SWITCHBOARD_ACCOUNT is pinned to the agent (unless it already has an assignment), so the limit
 * switch later knows which account the agent really runs on. Labels are read again on every
 * session and are not pinned.
 */
export function openSession(
  state: SwitchboardState,
  provider: Provider,
  agentId: string,
  refs: SessionRefs,
): { account: Account | null; state: SwitchboardState } {
  const account = resolveForAgent(state, provider, agentId, refs.envRef || refs.labelRef);
  const pinned = state.assignments[agentId];
  const hasPin = !!pinned && findAccount(state, pinned)?.provider === provider;
  const fromEnv = refs.envRef ? findByRef(state, provider, refs.envRef) : undefined;
  if (hasPin || !fromEnv || fromEnv.id !== account?.id) return { account, state };
  return { account, state: { ...state, assignments: { ...state.assignments, [agentId]: fromEnv.id } } };
}

/** Next account for an agent whose turn hit a limit, starting from the account it really runs on. */
export function nextForAgent(
  state: SwitchboardState,
  provider: Provider,
  agentId: string,
  labelRef?: string | null,
): Account | null {
  const current = resolveForAgent(state, provider, agentId, labelRef);
  return pickNextAccount(state, provider, current?.id ?? null);
}

/** Accounts in switch order: configured order first, then the rest by creation. */
export function autoCandidates(state: SwitchboardState, provider: Provider): Account[] {
  const all = accountsOf(state, provider);
  const ordered = (state.autoOrder[provider] ?? [])
    .map((id) => all.find((a) => a.id === id))
    .filter((a): a is Account => !!a);
  const rest = all.filter((a) => !ordered.includes(a));
  return [...ordered, ...rest].filter((a) => !a.excludeFromAuto);
}

/**
 * Next account after a limit was hit. Never returns the current or an exhausted account and
 * never an account flagged "do not use automatically". Does not change the default.
 */
export function pickNextAccount(
  state: SwitchboardState,
  provider: Provider,
  currentId: string | null,
  exhaustedIds: readonly string[] = [],
): Account | null {
  const skip = new Set([...exhaustedIds, ...(currentId ? [currentId] : [])]);
  return autoCandidates(state, provider).find((a) => !skip.has(a.id)) ?? null;
}

const LIMIT_PATTERNS: RegExp[] = [
  /\b5[- ]hour limit reached\b/i,
  /\busage limit (?:reached|exceeded)\b/i,
  /\byou(?:'|’)ve hit your (?:usage )?limit\b/i,
  /\b(?:rate|quota) limit (?:reached|exceeded)\b/i,
  /\bquota (?:exceeded|exhausted)\b/i,
  /\blimit reached\b.*\bresets?\b/i,
  /\binsufficient[_ ]quota\b/i,
];

export function isLimitMessage(text: string): boolean {
  return LIMIT_PATTERNS.some((p) => p.test(text));
}
