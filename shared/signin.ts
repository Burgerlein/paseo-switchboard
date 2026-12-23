import { envForAccount } from "./env";
import type { Account } from "./types";

const CLI: Record<Account["provider"], string> = { claude: "claude", codex: "codex", antigravity: "agy" };

function quote(v: string): string {
  return /^[A-Za-z0-9_./:@=-]+$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`;
}

/** `/usr/bin/env VAR=… <cli>`: starts the provider CLI with the account's isolated login. */
export function signInCommand(account: Account): { command: string; args: string[]; shell: string } {
  const env = Object.entries(envForAccount(account)).map(([k, v]) => `${k}=${v}`);
  const args = [...env, CLI[account.provider]];
  return { command: "/usr/bin/env", args, shell: ["env", ...args].map(quote).join(" ") };
}

/** Login link the CLI printed (last one wins); the terminal is wide, so links do not wrap. */
export function loginUrl(lines: readonly string[]): string | null {
  const urls = lines.join("\n").match(/https:\/\/[^\s"'<>]+/g);
  return urls ? urls[urls.length - 1] : null;
}

/** Last non-empty screen lines, trimmed on the right, for a small in-settings view. */
export function screenTail(lines: readonly string[], max = 18): string[] {
  const trimmed = lines.map((l) => l.replace(/\s+$/, ""));
  while (trimmed.length && !trimmed[trimmed.length - 1]) trimmed.pop();
  return trimmed.slice(-max);
}
