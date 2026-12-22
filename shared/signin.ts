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
