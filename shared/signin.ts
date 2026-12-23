import { envForAccount } from "./env";
import type { Account } from "./types";

/** The provider's own login command: plain text output, no full-screen UI. */
const CLI: Record<Account["provider"], string[]> = {
  claude: ["claude", "auth", "login", "--claudeai"],
  codex: ["codex", "login"],
  antigravity: ["agy", "login"],
};

function quote(v: string): string {
  return /^[A-Za-z0-9_./:@=-]+$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`;
}

/** `/usr/bin/env VAR=… <cli>`: starts the provider CLI with the account's isolated login. */
export function signInCommand(account: Account): { command: string; args: string[]; shell: string } {
  const env = Object.entries(envForAccount(account)).map(([k, v]) => `${k}=${v}`);
  const args = [...env, ...CLI[account.provider]];
  const shell = ["env", ...args].map(quote).join(" ");
  // Keep the terminal open after the CLI ends, so its last words stay readable in the settings.
  const wrapped = `${shell}; echo; echo "[login command finished]"; exec sleep 86400`;
  return { command: "/bin/sh", args: ["-c", wrapped], shell };
}

/** Login link the CLI printed (last one wins); the terminal is wide, so links do not wrap. */
export function loginUrl(lines: readonly string[]): string | null {
  // Stops at control characters, so a link wrapped in an OSC 8 hyperlink sequence still works.
  const urls = lines.join("\n").match(/https:\/\/[^\s"'<>\u0000-\u001f\u007f]+/g) ?? [];
  // Only links that look like a sign-in page, not terms or privacy links shown on the same screen.
  const login = urls.filter((u) => /oauth|authorize|signin|sign-in|login|accounts\.google\.com|device/i.test(u));
  return login.length ? login[login.length - 1] : null;
}

/** `claude auth status --json` → signed in and plan; null when the output is not understood. */
export function parseClaudeStatus(text: string): { loggedIn: boolean; plan: string | null } | null {
  try {
    const j = JSON.parse(text) as { loggedIn?: unknown; subscriptionType?: unknown };
    if (typeof j.loggedIn !== "boolean") return null;
    const sub = typeof j.subscriptionType === "string" ? j.subscriptionType : null;
    return { loggedIn: j.loggedIn, plan: sub ? sub.charAt(0).toUpperCase() + sub.slice(1) : null };
  } catch {
    return null;
  }
}

/** Command that tells whether an account's folder holds a sign-in, per provider. */
export const STATUS_COMMAND: Record<Account["provider"], string[]> = {
  claude: ["claude", "auth", "status", "--json"],
  codex: ["codex", "login", "status"],
  // No status command; listing models only works when signed in.
  antigravity: ["agy", "models"],
};

/** Signed in, signed out, or null when the output says neither. Never returns the address. */
export function parseSignInStatus(provider: Account["provider"], exitCode: number | null, text: string): { loggedIn: boolean; plan: string | null } | null {
  if (provider === "claude") return parseClaudeStatus(text);
  if (provider === "codex") {
    if (/not logged in/i.test(text)) return { loggedIn: false, plan: null };
    if (/logged in/i.test(text)) return { loggedIn: true, plan: null };
    return null;
  }
  if (exitCode === 0) return { loggedIn: true, plan: null };
  if (/sign in|log in|signed out|not signed/i.test(text)) return { loggedIn: false, plan: null };
  return null;
}

/** Whether the CLI reported a finished login. */
export function loginFinished(lines: readonly string[]): boolean {
  return /login successful|logged in as|successfully logged in|signed in as/i.test(lines.join("\n"));
}

/** Last non-empty screen lines, trimmed on the right, for a small in-settings view. */
export function screenTail(lines: readonly string[], max = 18): string[] {
  const trimmed = lines.map((l) => l.replace(/\s+$/, ""));
  while (trimmed.length && !trimmed[trimmed.length - 1]) trimmed.pop();
  return trimmed.slice(-max);
}
