export const PROVIDERS = ["claude", "codex", "antigravity"] as const;
export type Provider = (typeof PROVIDERS)[number];

export type PrivacyMode = "hide" | "mask" | "full";

/** Sensitive. Only shown through privacy.ts; the address is only compared for duplicates. */
export interface Identity {
  email?: string;
  organization?: string;
}

export interface Account {
  id: string;
  provider: Provider;
  /** User-chosen label such as "work" or "personal". Always safe to show. */
  label: string;
  /** Isolated configuration directory of this account. */
  configDir: string;
  identity?: Identity;
  /** Never chosen by the automatic switch; only when picked explicitly. */
  excludeFromAuto: boolean;
  /** Can never become the default account. */
  lockedAsDefault: boolean;
  createdAt: string;
}

export interface SwitchboardState {
  version: 1;
  accounts: Account[];
  /** Default account id per provider. Only changed by the user. */
  defaults: Partial<Record<Provider, string>>;
  /** Preferred order for the automatic switch, per provider (account ids). */
  autoOrder: Partial<Record<Provider, string[]>>;
  /** Explicit account per agent id (set by the user or by the automatic switch). */
  assignments: Record<string, string>;
  /** Accounts an agent's automatic switch may use (SWITCHBOARD_ALLOWED), per agent id. */
  allowed: Record<string, string[]>;
  /** Account each agent's last session was opened with, to carry its history over on a switch. */
  sessions?: Record<string, string>;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
