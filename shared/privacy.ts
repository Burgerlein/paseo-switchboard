import type { Account, Identity, PrivacyMode, SwitchboardState } from "./types";

export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

export function maskOrganization(org: string): string {
  const t = org.trim();
  return t.length <= 2 ? "***" : `${t.slice(0, 2)}***`;
}

/** What may be shown for an account's identity in the given mode. Hide shows nothing. */
export function displayIdentity(identity: Identity | undefined, mode: PrivacyMode): string {
  if (!identity || mode === "hide") return "";
  const parts: string[] = [];
  if (identity.email) parts.push(mode === "full" ? identity.email : maskEmail(identity.email));
  if (identity.organization) {
    parts.push(mode === "full" ? identity.organization : maskOrganization(identity.organization));
  }
  return parts.join(" · ");
}

/** Label plus (mode permitting) identity: the one way accounts are shown anywhere. */
export function displayAccount(account: Account, mode: PrivacyMode): string {
  const id = displayIdentity(account.identity, mode);
  return id ? `${account.label} (${id})` : account.label;
}

const HOME_RE = /(?:\/Users|\/home)\/[^/\s]+|[A-Za-z]:\\Users\\[^\\\s]+/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const TOKEN_RES: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  /\b(?:access|refresh|id)_?token["'\s:=]+[A-Za-z0-9._~+/=-]{8,}/gi,
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Removes tokens always, and addresses/organizations according to the mode. Used for the log,
 * error messages and diagnostics. Known identities are replaced by the account label.
 */
export function redact(text: string, state: SwitchboardState | undefined, mode: PrivacyMode): string {
  let out = text;
  for (const re of TOKEN_RES) out = out.replace(re, "[token]");
  out = out.replace(HOME_RE, "~");
  if (mode === "full") return out;
  for (const acc of state?.accounts ?? []) {
    const { email, organization } = acc.identity ?? {};
    if (email) out = out.replace(new RegExp(escapeRe(email), "gi"), mode === "mask" ? maskEmail(email) : `[${acc.label}]`);
    if (organization) {
      out = out.replace(new RegExp(escapeRe(organization), "gi"), mode === "mask" ? maskOrganization(organization) : `[${acc.label}]`);
    }
  }
  return out.replace(EMAIL_RE, (m) => (mode === "mask" ? maskEmail(m) : "[hidden]"));
}

/** Text for the "Copy diagnostics" button. Contains no tokens and no unredacted identity. */
export function buildDiagnostics(
  state: SwitchboardState,
  mode: PrivacyMode,
  extra: { pluginVersion: string; paseoVersion?: string; errors?: string[] },
): string {
  const lines = [
    `paseo-switchboard ${extra.pluginVersion}`,
    extra.paseoVersion ? `paseo ${extra.paseoVersion}` : "",
    `privacy: ${mode}`,
    `accounts: ${state.accounts.length}`,
  ].filter(Boolean);
  for (const a of state.accounts) {
    const flags = [
      state.defaults[a.provider] === a.id ? "default" : "",
      a.lockedAsDefault ? "locked-as-default" : "",
      a.excludeFromAuto ? "no-auto" : "",
    ].filter(Boolean);
    lines.push(`- ${a.provider}/${displayAccount(a, mode)}${flags.length ? ` [${flags.join(", ")}]` : ""}`);
  }
  for (const p of Object.keys(state.autoOrder) as (keyof SwitchboardState["autoOrder"])[]) {
    const order = (state.autoOrder[p] ?? []).map((id) => state.accounts.find((a) => a.id === id)?.label ?? "?");
    if (order.length) lines.push(`auto-order ${p}: ${order.join(" > ")}`);
  }
  for (const e of extra.errors ?? []) lines.push(`error: ${e}`);
  return redact(lines.join("\n"), state, mode);
}

/** Any address in free text (e.g. CLI output), shown per privacy mode. */
export function redactEmails(text: string, mode: PrivacyMode): string {
  if (mode === "full") return text;
  return text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => (mode === "mask" ? maskEmail(m) : "[address hidden]"));
}
