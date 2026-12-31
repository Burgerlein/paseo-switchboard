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
  /** "switchboard.account" agent metadata, set by the composer's account control before creation. */
  metaRef?: string | null;
  /** "switchboard.account" agent label (id or label). */
  labelRef?: string | null;
  /** SWITCHBOARD_ALLOWED from the agent's environment: comma-separated labels or ids. */
  allowedRef?: string | null;
  /** "switchboard.allowed" agent label, same format; used when the environment has none. */
  allowedLabelRef?: string | null;
  /** Last usage per account id, for the value "auto". */
  usage?: Record<string, { windows: { usedPct: number; resetsAt: string | null }[] }>;
  now?: number;
}

/** The account value that asks Switchboard to pick the freest allowed account. */
export const AUTO = "auto";

/**
 * Freest account for a new agent: allowed for the automatic switch, not at a limit, within
 * `allowedIds` if given, with the lowest peak usage. Unknown usage counts as half full, so a
 * measured free account wins over an unknown one. Ties follow the switch order.
 */
export function pickAuto(
  state: SwitchboardState,
  provider: Provider,
  usage: Record<string, { windows: { usedPct: number; resetsAt: string | null }[] }>,
  now: number,
  allowedIds?: readonly string[] | null,
): Account | null {
  const full = new Set(fullAccounts(usage, now));
  const score = (id: string) => {
    const w = usage[id]?.windows ?? [];
    return w.length ? Math.max(...w.map((x) => x.usedPct)) : 50;
  };
  const candidates = autoCandidates(state, provider).filter((a) => !full.has(a.id) && (!allowedIds || allowedIds.includes(a.id)));
  let best: Account | null = null;
  for (const a of candidates) if (!best || score(a.id) < score(best.id)) best = a;
  return best;
}

/**
 * Account ids named in SWITCHBOARD_ALLOWED for this provider, in the given order. Unknown labels
 * are dropped. `null` when the variable is not set (no limit); `[]` when nothing listed is known.
 */
export function parseAllowed(state: SwitchboardState, provider: Provider, raw: string | null | undefined): string[] | null {
  if (!raw || !raw.trim()) return null;
  const ids: string[] = [];
  for (const ref of raw.split(",")) {
    const a = ref.trim() ? findByRef(state, provider, ref) : undefined;
    if (a && !ids.includes(a.id)) ids.push(a.id);
  }
  return ids;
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
  const allowed = parseAllowed(state, provider, refs.allowedRef || refs.allowedLabelRef);
  const isAuto = (v: string | null | undefined) => !!v && v.trim().toLowerCase() === AUTO;
  const pinned = state.assignments[agentId];
  const hasPin = !!pinned && findAccount(state, pinned)?.provider === provider;
  // "auto" (from env, metadata or label) picks once and is pinned, so later sessions do not hop.
  const wantsAuto = isAuto(refs.envRef) || isAuto(refs.metaRef) || (!refs.envRef && !refs.metaRef && isAuto(refs.labelRef));
  if (wantsAuto && !hasPin) {
    const picked = pickAuto(state, provider, refs.usage ?? {}, refs.now ?? Date.now(), allowed ?? state.allowed[agentId]);
    let next = state;
    if (allowed && !sameList(state.allowed[agentId], allowed)) next = { ...next, allowed: { ...next.allowed, [agentId]: allowed } };
    if (!picked) return { account: resolveAccount(state, provider), state: next };
    return { account: picked, state: { ...next, assignments: { ...next.assignments, [agentId]: picked.id } } };
  }
  const explicit = (isAuto(refs.envRef) ? null : refs.envRef) || (isAuto(refs.metaRef) ? null : refs.metaRef) || null;
  const account = resolveForAgent(state, provider, agentId, explicit || (isAuto(refs.labelRef) ? null : refs.labelRef));
  let next = state;
  if (allowed && !sameList(state.allowed[agentId], allowed)) {
    next = { ...next, allowed: { ...next.allowed, [agentId]: allowed } };
  }
  const fromEnv = explicit ? findByRef(state, provider, explicit) : undefined;
  if (!hasPin && fromEnv && fromEnv.id === account?.id) {
    next = { ...next, assignments: { ...next.assignments, [agentId]: fromEnv.id } };
  }
  return { account, state: next };
}

function sameList(a: readonly string[] | undefined, b: readonly string[]): boolean {
  return !!a && a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Next account for an agent whose turn hit a limit, starting from the account it really runs on. */
export function nextForAgent(
  state: SwitchboardState,
  provider: Provider,
  agentId: string,
  labelRef?: string | null,
  /** Accounts known to be at a limit right now (see `fullAccounts`); never chosen. */
  fullIds: readonly string[] = [],
): Account | null {
  const current = resolveForAgent(state, provider, agentId, labelRef);
  return pickNextAccount(state, provider, current?.id ?? null, fullIds, state.allowed[agentId]);
}

/** Accounts with a window at 100 % that has not reset yet. Unknown usage counts as free. */
export function fullAccounts(
  readings: Record<string, { windows: { usedPct: number; resetsAt: string | null }[] }>,
  now: number,
): string[] {
  return Object.entries(readings)
    .filter(([, r]) => r.windows.some((w) => w.usedPct >= 100 && (!w.resetsAt || Date.parse(w.resetsAt) > now)))
    .map(([id]) => id);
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
 * never an account flagged "do not use automatically". With `allowedIds` (SWITCHBOARD_ALLOWED),
 * only those accounts qualify. Does not change the default.
 */
export function pickNextAccount(
  state: SwitchboardState,
  provider: Provider,
  currentId: string | null,
  exhaustedIds: readonly string[] = [],
  allowedIds?: readonly string[],
): Account | null {
  const skip = new Set([...exhaustedIds, ...(currentId ? [currentId] : [])]);
  return autoCandidates(state, provider).find((a) => !skip.has(a.id) && (!allowedIds || allowedIds.includes(a.id))) ?? null;
}

const LIMIT_PATTERNS: RegExp[] = [
  /\b5[- ]hour limit reached\b/i,
  /\busage limit (?:reached|exceeded)\b/i,
  /\byou(?:'|’)ve hit your (?:usage )?limit\b/i,
  /\b(?:rate|quota) limit (?:reached|exceeded)\b/i,
  /\bquota (?:exceeded|exhausted)\b/i,
  /\blimit reached\b.*\bresets?\b/i,
  /\binsufficient[_ ]quota\b/i,
  // "You've hit your 5-hour limit · resets 6:30pm", "hit your weekly limit"
  /\bhit your\b.{0,40}\blimit\b/i,
  /\blimit\b.{0,10}·\s*resets?\b/i,
];

/** A turn that failed at a usage limit: Paseo's error code first, the message text as a fallback. */
export function isLimitError(error: { message: string; code?: string }): boolean {
  return error.code === "rate_limit" || isLimitMessage(error.message);
}

export function isLimitMessage(text: string): boolean {
  return LIMIT_PATTERNS.some((p) => p.test(text));
}
