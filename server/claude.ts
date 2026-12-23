import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { join } from "node:path";
import { claudePlan, parseClaudeCache, parseClaudeUsage, tokenUsable, type ClaudeToken, type LiveOutcome, type UsageWindow } from "../shared/usage";

/**
 * Live usage for one Claude account. The login token is read only for this request, kept in
 * memory, never stored, logged or sent anywhere except Anthropic's usage endpoint.
 */
const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";

/** The OAuth access token from Claude Code's stored login (keychain value or .credentials.json). */
export function parseClaudeCredentials(raw: string): ClaudeToken | null {
  let text = raw.trim();
  // `security -w` prints the value hex-encoded when it is not plain text.
  if (/^[0-9a-f]+$/i.test(text) && text.length % 2 === 0) text = Buffer.from(text, "hex").toString("utf8");
  try {
    const oauth = (JSON.parse(text) as { claudeAiOauth?: { accessToken?: unknown; expiresAt?: unknown; subscriptionType?: unknown; rateLimitTier?: unknown } }).claudeAiOauth;
    if (!oauth || typeof oauth.accessToken !== "string" || !oauth.accessToken) return null;
    return {
      accessToken: oauth.accessToken,
      expiresAt: typeof oauth.expiresAt === "number" ? oauth.expiresAt : null,
      subscriptionType: typeof oauth.subscriptionType === "string" ? oauth.subscriptionType : null,
      rateLimitTier: typeof oauth.rateLimitTier === "string" ? oauth.rateLimitTier : null,
    };
  } catch {
    return null;
  }
}

/** Keychain service name Claude Code uses for a custom config directory (macOS). */
export function claudeKeychainService(configDir: string): string {
  const hash = createHash("sha256").update(configDir.normalize("NFC")).digest("hex").slice(0, 8);
  return `Claude Code-credentials-${hash}`;
}

function keychainAccount(): string {
  let name = process.env.USER ?? "";
  if (!name) {
    try { name = userInfo().username; } catch { name = ""; }
  }
  return /^[a-zA-Z0-9._-]+$/.test(name) ? name : "claude-code-user";
}

function readKeychain(service: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("/usr/bin/security", ["find-generic-password", "-a", keychainAccount(), "-w", "-s", service], { timeout: 10_000 }, (err, stdout) => {
      resolve(err ? null : stdout.replace(/\n$/, ""));
    });
  });
}

async function readToken(configDir: string): Promise<ClaudeToken | null> {
  if (process.platform === "darwin") {
    const raw = await readKeychain(claudeKeychainService(configDir));
    const token = raw ? parseClaudeCredentials(raw) : null;
    if (token) return token;
  }
  const file = await readFile(join(configDir, ".credentials.json"), "utf8").catch(() => null);
  return file ? parseClaudeCredentials(file) : null;
}

export async function readClaudeCache(configDir: string): Promise<{ windows: UsageWindow[]; measuredAt: string | null } | null> {
  const text = await readFile(join(configDir, ".claude.json"), "utf8").catch(() => null);
  return text ? parseClaudeCache(text) : null;
}

/** Live usage plus the plan from the same stored login (the plan is known even when the token expired). */
export async function fetchClaudeUsage(configDir: string, now = Date.now()): Promise<{ outcome: LiveOutcome; plan: string | null }> {
  const token = await readToken(configDir);
  const plan = claudePlan(token);
  return { outcome: await usageWith(token, now), plan };
}

async function usageWith(token: ClaudeToken | null, now: number): Promise<LiveOutcome> {
  if (!tokenUsable(token, now)) return { kind: "signed_out" };
  try {
    const res = await fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${token.accessToken}`, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" },
      // Cast: react-native typings redeclare AbortSignal.
      signal: AbortSignal.timeout(15_000) as unknown as RequestInit["signal"],
    });
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after"));
      return { kind: "rate_limited", retryAfterSec: Number.isFinite(ra) && ra > 0 ? ra : null };
    }
    if (res.status === 401 || res.status === 403) return { kind: "signed_out" };
    if (!res.ok) return { kind: "failed", message: `HTTP ${res.status}` };
    const windows = parseClaudeUsage(await res.json());
    return windows.length ? { kind: "ok", windows } : { kind: "failed", message: "no usage in the answer" };
  } catch (e) {
    const name = (e as { name?: string }).name;
    return { kind: "failed", message: name === "TimeoutError" ? "timed out" : "network error" };
  }
}
