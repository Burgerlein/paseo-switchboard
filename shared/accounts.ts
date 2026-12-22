import type { Account, Identity, Provider, Result, SwitchboardState } from "./types";
import { PROVIDERS } from "./types";

export function emptyState(): SwitchboardState {
  return { version: 1, accounts: [], defaults: {}, autoOrder: {}, assignments: {}, allowed: {} };
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function slug(label: string): string {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function findAccount(state: SwitchboardState, id: string): Account | undefined {
  return state.accounts.find((a) => a.id === id);
}

export function accountsOf(state: SwitchboardState, provider: Provider): Account[] {
  return state.accounts.filter((a) => a.provider === provider);
}

export interface AddAccountInput {
  provider: Provider;
  label: string;
  identity?: Identity;
  /** Base directory under which the isolated per-account directory is created. */
  baseDir: string;
  now: string;
  excludeFromAuto?: boolean;
  lockedAsDefault?: boolean;
}

/** Returns the id of an existing account with the same provider and address, if any. */
export function findDuplicate(
  state: SwitchboardState,
  provider: Provider,
  identity: Identity | undefined,
): Account | undefined {
  const email = identity?.email ? normalizeEmail(identity.email) : "";
  if (!email) return undefined;
  return accountsOf(state, provider).find(
    (a) => a.identity?.email && normalizeEmail(a.identity.email) === email,
  );
}

export function addAccount(state: SwitchboardState, input: AddAccountInput): Result<SwitchboardState> {
  if (!PROVIDERS.includes(input.provider)) return fail("Unknown provider.");
  const label = input.label.trim();
  const s = slug(label);
  if (!label || !s) return fail("Give the account a label.");
  const sameProvider = accountsOf(state, input.provider);
  if (sameProvider.some((a) => a.label.toLowerCase() === label.toLowerCase())) {
    return fail(`An account labelled "${label}" already exists for ${input.provider}.`);
  }
  // Message deliberately names only the label, never the address.
  const dup = findDuplicate(state, input.provider, input.identity);
  if (dup) return fail(`This login is already added as "${dup.label}".`);
  let id = `${input.provider}-${s}`;
  while (findAccount(state, id)) id += "-2";
  const account: Account = {
    id,
    provider: input.provider,
    label,
    configDir: `${input.baseDir.replace(/\/+$/, "")}/${id}`,
    identity: input.identity,
    excludeFromAuto: input.excludeFromAuto ?? false,
    lockedAsDefault: input.lockedAsDefault ?? false,
    createdAt: input.now,
  };
  return ok({ ...state, accounts: [...state.accounts, account] });
}

export function renameAccount(state: SwitchboardState, id: string, label: string): Result<SwitchboardState> {
  const acc = findAccount(state, id);
  if (!acc) return fail("Account not found.");
  const next = label.trim();
  if (!next || !slug(next)) return fail("Give the account a label.");
  if (accountsOf(state, acc.provider).some((a) => a.id !== id && a.label.toLowerCase() === next.toLowerCase())) {
    return fail(`An account labelled "${next}" already exists for ${acc.provider}.`);
  }
  return ok({ ...state, accounts: state.accounts.map((a) => (a.id === id ? { ...a, label: next } : a)) });
}

export function removeAccount(state: SwitchboardState, id: string): Result<SwitchboardState> {
  if (!findAccount(state, id)) return fail("Account not found.");
  const defaults = { ...state.defaults };
  for (const p of PROVIDERS) if (defaults[p] === id) delete defaults[p];
  const autoOrder: SwitchboardState["autoOrder"] = {};
  for (const p of PROVIDERS) {
    const list = state.autoOrder[p];
    if (list) autoOrder[p] = list.filter((x) => x !== id);
  }
  const assignments = Object.fromEntries(Object.entries(state.assignments).filter(([, v]) => v !== id));
  const allowed = Object.fromEntries(Object.entries(state.allowed).map(([agent, ids]) => [agent, ids.filter((x) => x !== id)]));
  return ok({ ...state, accounts: state.accounts.filter((a) => a.id !== id), defaults, autoOrder, assignments, allowed });
}

/** Only an explicit user action calls this; nothing else ever changes the default. */
export function setDefault(state: SwitchboardState, provider: Provider, id: string): Result<SwitchboardState> {
  const acc = findAccount(state, id);
  if (!acc || acc.provider !== provider) return fail("Account not found for this provider.");
  if (acc.lockedAsDefault) return fail(`"${acc.label}" is locked and cannot become the default.`);
  return ok({ ...state, defaults: { ...state.defaults, [provider]: id } });
}

export function clearDefault(state: SwitchboardState, provider: Provider): SwitchboardState {
  const defaults = { ...state.defaults };
  delete defaults[provider];
  return { ...state, defaults };
}

export function setLockedAsDefault(state: SwitchboardState, id: string, locked: boolean): Result<SwitchboardState> {
  const acc = findAccount(state, id);
  if (!acc) return fail("Account not found.");
  const defaults = { ...state.defaults };
  // Locking the current default removes it: a locked account cannot stay default.
  if (locked && defaults[acc.provider] === id) delete defaults[acc.provider];
  return ok({
    ...state,
    defaults,
    accounts: state.accounts.map((a) => (a.id === id ? { ...a, lockedAsDefault: locked } : a)),
  });
}

export function setExcludeFromAuto(state: SwitchboardState, id: string, exclude: boolean): Result<SwitchboardState> {
  if (!findAccount(state, id)) return fail("Account not found.");
  return ok({ ...state, accounts: state.accounts.map((a) => (a.id === id ? { ...a, excludeFromAuto: exclude } : a)) });
}

export function setAutoOrder(state: SwitchboardState, provider: Provider, ids: string[]): Result<SwitchboardState> {
  const seen = new Set<string>();
  for (const id of ids) {
    const acc = findAccount(state, id);
    if (!acc || acc.provider !== provider) return fail("Account not found for this provider.");
    if (seen.has(id)) return fail("Duplicate account in order.");
    seen.add(id);
  }
  return ok({ ...state, autoOrder: { ...state.autoOrder, [provider]: ids } });
}

/** Pin an agent to an account (explicit choice, may be excluded/locked), or release it with null. */
export function assignAgent(state: SwitchboardState, agentId: string, accountId: string | null): Result<SwitchboardState> {
  const assignments = { ...state.assignments };
  if (accountId === null) {
    delete assignments[agentId];
    return ok({ ...state, assignments });
  }
  if (!findAccount(state, accountId)) return fail("Account not found.");
  assignments[agentId] = accountId;
  return ok({ ...state, assignments });
}

/** Matches an account of the provider by id or (case-insensitive) label, e.g. from an agent label. */
export function findByRef(state: SwitchboardState, provider: Provider, ref: string): Account | undefined {
  const r = ref.trim().toLowerCase();
  return accountsOf(state, provider).find((a) => a.id.toLowerCase() === r || a.label.toLowerCase() === r);
}
