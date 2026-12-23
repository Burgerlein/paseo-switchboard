import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { envForAccount } from "../shared/env";
import { agyPlan, jsonShape, parseAgyUsage } from "../shared/agyUsage";
import type { Account } from "../shared/types";
import type { LiveOutcome } from "../shared/usage";

/**
 * Antigravity usage through its own CLI (`agy usage --json`) in the account's environment.
 * The plugin reads no token; the CLI uses the account's login. `shape` is set when the answer was
 * not understood: its keys without values, for the log.
 */
export async function fetchAgyUsage(acc: Account): Promise<{ outcome: LiveOutcome; plan: string | null; shape?: string }> {
  await mkdir(acc.configDir, { recursive: true, mode: 0o700 });
  const { code, out, err, timedOut } = await new Promise<{ code: number; out: string; err: string; timedOut: boolean }>((resolve) => {
    execFile("agy", ["usage", "--json"], { timeout: 30_000, cwd: acc.configDir, env: { ...process.env, ...envForAccount(acc) } }, (e, stdout, stderr) => {
      const c = e ? (typeof (e as { code?: unknown }).code === "number" ? (e as { code: number }).code : 1) : 0;
      resolve({ code: c, out: String(stdout ?? ""), err: String(stderr ?? ""), timedOut: !!(e as { killed?: boolean } | null)?.killed });
    });
  });
  if (timedOut) return { outcome: { kind: "failed", message: "timed out" }, plan: null };
  if (code !== 0 && /sign in|log in|not signed/i.test(`${out}\n${err}`)) return { outcome: { kind: "signed_out" }, plan: null };
  if (/rate.?limit|too many requests|429/i.test(err)) return { outcome: { kind: "rate_limited", retryAfterSec: null }, plan: null };
  const windows = parseAgyUsage(out);
  if (windows.length) return { outcome: { kind: "ok", windows }, plan: agyPlan(out) };
  return { outcome: { kind: "failed", message: code === 0 ? "answer not understood" : `exit ${code}` }, plan: agyPlan(out), shape: jsonShape(out) };
}
