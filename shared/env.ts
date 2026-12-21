import type { Account, Provider } from "./types";

/**
 * Environment that points a provider CLI at an account's isolated directory.
 * Antigravity: see README "Known limits"; it has no documented per-account directory switch.
 */
export function envForAccount(account: Account): Record<string, string> {
  switch (account.provider) {
    case "claude":
      return { CLAUDE_CONFIG_DIR: account.configDir, CLAUDE_SECURESTORAGE_CONFIG_DIR: account.configDir };
    case "codex":
      return { CODEX_HOME: account.configDir };
    case "antigravity":
      // Community-reported (unverified): file token storage plus a private HOME keeps logins apart.
      return { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1", HOME: account.configDir };
  }
}

export function providerOfAgent(provider: string): Provider | null {
  const p = provider.toLowerCase();
  if (p.startsWith("claude")) return "claude";
  if (p.startsWith("codex")) return "codex";
  if (p.startsWith("antigravity") || p === "agy") return "antigravity";
  return null;
}
