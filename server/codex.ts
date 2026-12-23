import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { envForAccount } from "../shared/env";
import { parseCodexAccount, parseCodexRateLimits } from "../shared/codexUsage";
import type { Account } from "../shared/types";
import type { LiveOutcome } from "../shared/usage";

/**
 * Codex usage through `codex app-server` (newline-delimited JSON-RPC) in the account's
 * environment. Codex uses its own login; the plugin reads no token. One short session per read,
 * ended after at most 45 s.
 */
export async function fetchCodexUsage(acc: Account): Promise<{ outcome: LiveOutcome; plan: string | null }> {
  await mkdir(acc.configDir, { recursive: true, mode: 0o700 });
  const child = spawn("codex", ["app-server"], { cwd: acc.configDir, env: { ...process.env, ...envForAccount(acc) }, stdio: ["pipe", "pipe", "pipe"] });
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  let buffer = "";
  let nextId = 1;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line) as { id?: number; result?: unknown; error?: { message?: string } };
        const p = typeof msg.id === "number" ? pending.get(msg.id) : undefined;
        if (!p) continue;
        pending.delete(msg.id as number);
        if (msg.error) p.reject(new Error(msg.error.message ?? "error")); else p.resolve(msg.result);
      } catch { /* not a JSON line */ }
    }
  });
  const ended = new Promise<void>((r) => { child.on("close", () => r()); child.on("error", () => r()); });
  const fail = (e: Error) => { for (const p of pending.values()) p.reject(e); pending.clear(); };
  child.on("close", () => fail(new Error("Codex ended")));
  child.on("error", (e) => fail(e));
  const send = (m: object) => { if (child.stdin.writable) child.stdin.write(`${JSON.stringify(m)}\n`); };
  const request = (method: string, params: unknown) => new Promise<unknown>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
  const deadline = setTimeout(() => { fail(new Error("timed out")); child.kill("SIGTERM"); }, 45_000);
  try {
    await request("initialize", { clientInfo: { name: "paseo_switchboard", title: "Paseo Switchboard", version: "0.2.0" }, capabilities: { experimentalApi: false } });
    send({ method: "initialized" });
    const account = parseCodexAccount(await request("account/read", {}));
    if (!account.signedIn) return { outcome: { kind: "signed_out" }, plan: null };
    if (!account.chatgpt) return { outcome: { kind: "failed", message: "signed in with an API key, no plan limits" }, plan: "API key" };
    const windows = parseCodexRateLimits(await request("account/rateLimits/read", {}));
    return { outcome: windows.length ? { kind: "ok", windows } : { kind: "failed", message: "no limits in the answer" }, plan: account.plan };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/429|rate.?limit/i.test(msg)) return { outcome: { kind: "rate_limited", retryAfterSec: null }, plan: null };
    return { outcome: { kind: "failed", message: /ENOENT/.test(msg) ? "codex not found" : msg.slice(0, 80) }, plan: null };
  } finally {
    clearTimeout(deadline);
    child.stdin.end();
    child.kill("SIGTERM");
    await Promise.race([ended, new Promise((r) => setTimeout(r, 3_000))]);
  }
}
