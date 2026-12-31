import type { PluginHookContext, PluginServerContext } from "@getpaseo/plugin/server";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { envForAccount, providerOfAgent } from "./shared/env";
import { applyAction } from "./shared/actions";
import { buildDiagnostics, displayAccount, redact } from "./shared/privacy";
import { actRpc, diagnosticsRpc, settings, signInRpc, signInStatusRpc, stateRpc, switchAgentRpc, usageRefreshRpc, usageRpc } from "./shared/rpc";
import { applyOutcome, emptyReading, isDue, manualAllowed, markLimited, type UsageReading } from "./shared/usage";
import { parseSignInStatus, signInCommand, STATUS_COMMAND } from "./shared/signin";
import { execFile } from "node:child_process";
import { fetchClaudeUsage, readClaudeCache } from "./server/claude";
import { fetchAgyUsage } from "./server/antigravity";
import { fetchCodexUsage } from "./server/codex";
import { loadUsage, saveUsage } from "./server/usageStore";
import { fullAccounts, isLimitError, nextForAgent, openSession, resolveForAgent } from "./shared/selection";
import { carryFromAccounts, carrySession, missingSessionId } from "./server/claudeHistory";
import { assignAgent, findAccount } from "./shared/accounts";
import { toView } from "./shared/view";
import { loadState, savePublic, saveState } from "./server/store";
import type { Account, PrivacyMode, SwitchboardState } from "./shared/types";

const VERSION = "0.1.0";
const LABEL_KEY = "switchboard.account";
const ENV_KEY = "SWITCHBOARD_ACCOUNT";
const ALLOWED_KEY = "SWITCHBOARD_ALLOWED";
const ALLOWED_LABEL = "switchboard.allowed";
const CONTINUE_PROMPT_AFTER_RECOVERY = "The conversation was moved to another account and the session was reopened. My last message did not get through; continue where you left off.";
const CONTINUE_PROMPT = "The previous account hit its usage limit, so this session now runs on another account. Continue where you left off.";

export default function contribute(server: PluginServerContext) {
  const home = process.env.PASEO_HOME ?? join(homedir(), ".paseo");
  const dir = join(home, "switchboard");
  const accountsDir = join(dir, "accounts");
  const prefs = server.registerSettings(settings);

  let state: SwitchboardState | null = null;
  let recovered = false;
  let queue: Promise<unknown> = Promise.resolve();

  async function mode(): Promise<PrivacyMode> {
    const s = await prefs.read();
    return s.status === "ready" ? s.values.privacy : "hide";
  }
  async function continueAfterSwitch(): Promise<boolean> {
    const s = await prefs.read();
    return s.status === "ready" ? s.values.continueAfterSwitch : true;
  }
  async function autoSwitchOn(): Promise<boolean> {
    const s = await prefs.read();
    return s.status === "ready" ? s.values.autoSwitch : true;
  }
  async function current(): Promise<SwitchboardState> {
    if (!state) {
      const r = await loadState(dir);
      state = r.state;
      recovered = r.recovered;
      await writePublic(state);
    }
    return state;
  }
  /** The public read file must never break an action; a failure is only logged. */
  async function writePublic(s: SwitchboardState) {
    try {
      await savePublic(dir, s);
    } catch (e) {
      console.log(`[switchboard] ${redact(`public file not written: ${String(e)}`, s, await mode())}`);
    }
  }
  /** Serialises writes so concurrent actions cannot overwrite each other. */
  function update(fn: (s: SwitchboardState) => { ok: boolean; error?: string; value?: SwitchboardState }) {
    const run = queue.then(async () => {
      const s = await current();
      const r = fn(s);
      if (r.ok && r.value) {
        await saveState(dir, r.value);
        state = r.value;
        await writePublic(r.value);
      }
      return r;
    });
    queue = run.catch(() => undefined);
    return run;
  }
  /** Log lines always pass through redact, so no address or token reaches the log. */
  async function log(message: string) {
    console.log(`[switchboard] ${redact(message, await current(), await mode())}`);
  }

  server.handle(stateRpc, async () => toView(await current(), await mode(), recovered));
  server.handle(actRpc, async (action) => {
    const r = await update((s) => applyAction(s, action, { baseDir: accountsDir, now: new Date().toISOString() }));
    const m = await mode();
    return {
      ok: r.ok,
      error: r.ok ? undefined : redact(r.error ?? "Failed.", await current(), m),
      view: toView(await current(), m, recovered),
    };
  });
  // ---- Usage ---------------------------------------------------------------------------------
  // Live reads go one account at a time, at most every `usageInterval` minutes per account, with
  // back-off on failures and the provider's Retry-After respected. A failed read keeps the last
  // numbers, so the screen never blanks out or waits on a slow request.
  let readings: Record<string, UsageReading> | null = null;
  let polling = false;
  async function usagePrefs(): Promise<{ live: boolean; interval: number }> {
    const p = await prefs.read();
    return p.status === "ready" ? { live: p.values.usageLive, interval: Number(p.values.usageInterval) } : { live: true, interval: 10 };
  }
  async function allReadings(): Promise<Record<string, UsageReading>> {
    if (!readings) readings = await loadUsage(dir);
    return readings;
  }
  /** Providers whose usage the plugin can read. */
  const READS_USAGE = new Set(["claude", "antigravity", "codex"]);
  async function readOne(id: string, configDir: string, live: boolean): Promise<void> {
    const all = await allReadings();
    const prev = all[id] ?? emptyReading();
    const now = Date.now();
    const acc = findAccount(await current(), id);
    if (acc && acc.provider !== "claude") {
      const read = !live
        ? { outcome: { kind: "failed", message: "live reading is off" } as const, plan: null }
        : acc.provider === "codex" ? await fetchCodexUsage(acc) : await fetchAgyUsage(acc);
      if ("shape" in read && read.shape) await log(`antigravity usage answer not understood; shape: ${read.shape}`);
      all[id] = { ...applyOutcome(prev, read.outcome, now, null), plan: read.plan ?? prev.plan ?? null };
      if (read.outcome.kind !== "ok") await log(`usage for "${acc.label}": ${read.outcome.kind}`);
      return;
    }
    const read = live ? await fetchClaudeUsage(configDir, now) : { outcome: { kind: "failed", message: "live reading is off" } as const, plan: null };
    const outcome = read.outcome;
    const cache = outcome.kind === "ok" ? null : await readClaudeCache(configDir);
    let next = applyOutcome(prev, outcome, now, cache);
    next = { ...next, plan: read.plan ?? prev.plan ?? null };
    if (!live) next = { ...next, failures: 0, note: next.source ? "Live reading is off; showing Claude Code's last value." : "Live reading is off and there is no cached value yet." };
    all[id] = next;
    if (outcome.kind !== "ok") await log(`usage for "${findAccount(await current(), id)?.label ?? id}": ${outcome.kind}`);
  }
  function usageView(s: SwitchboardState, all: Record<string, UsageReading>) {
    const out: Record<string, UsageReading> = {};
    for (const a of s.accounts) {
      out[a.id] = READS_USAGE.has(a.provider) ? (all[a.id] ?? emptyReading()) : { ...emptyReading(), note: "Usage is not available for this provider yet." };
    }
    return { readings: out };
  }
  async function poll(force?: { id?: string }): Promise<string | null> {
    if (polling) return force ? "A usage read is already running." : null;
    polling = true;
    let message: string | null = null;
    try {
      const { live, interval } = await usagePrefs();
      const s = await current();
      const all = await allReadings();
      let changed = false;
      for (const a of s.accounts) {
        if (!READS_USAGE.has(a.provider)) continue;
        if (force?.id && force.id !== a.id) continue;
        const r = all[a.id] ?? emptyReading();
        const now = Date.now();
        if (force ? !manualAllowed(r, now) : !isDue(r, now, interval)) {
          if (force?.id) message = "Refreshed less than a minute ago, or the provider asked to wait.";
          continue;
        }
        await readOne(a.id, a.configDir, live);
        changed = true;
      }
      if (changed) await saveUsage(dir, all);
    } catch (e) {
      await log(`usage read failed: ${String(e)}`);
    } finally {
      polling = false;
    }
    return message;
  }
  const usageTimer = setInterval(() => void poll(), 60_000);
  const usageKickoff = setTimeout(() => void poll(), 5_000);

  server.handle(usageRpc, async () => usageView(await current(), await allReadings()));
  server.handle(usageRefreshRpc, async ({ id }) => {
    const message = await poll({ id });
    return { ...usageView(await current(), await allReadings()), message };
  });
  server.handle(signInRpc, async ({ id }) => {
    const acc = findAccount(await current(), id);
    if (!acc) return { ok: false, error: "Account not found.", command: "", args: [], shell: "" };
    await mkdir(acc.configDir, { recursive: true, mode: 0o700 });
    return { ok: true, ...signInCommand(acc) };
  });

  server.handle(signInStatusRpc, async ({ id }) => {
    const acc = findAccount(await current(), id);
    if (!acc) return { known: false, loggedIn: false, plan: null };
    const [cmd, ...args] = STATUS_COMMAND[acc.provider];
    await mkdir(acc.configDir, { recursive: true, mode: 0o700 });
    const { code, text } = await new Promise<{ code: number | null; text: string }>((resolve) => {
      execFile(cmd, args, { timeout: 30_000, cwd: acc.configDir, env: { ...process.env, ...envForAccount(acc) } }, (e, stdout, stderr) => {
        const exit = e ? ((e as { code?: unknown }).code as number | undefined) ?? 1 : 0;
        resolve({ code: typeof exit === "number" ? exit : 1, text: `${stdout ?? ""}\n${stderr ?? ""}` });
      });
    });
    const status = parseSignInStatus(acc.provider, code, text);
    if (!status) return { known: false, loggedIn: false, plan: null };
    if (status.loggedIn && READS_USAGE.has(acc.provider)) {
      // Fresh sign-in: read usage right away instead of waiting for the next interval.
      const all = await allReadings();
      all[id] = { ...(all[id] ?? emptyReading()), attemptedAt: null, retryAt: null, failures: 0 };
      void poll({ id });
    }
    return { known: true, ...status };
  });

  server.handle(diagnosticsRpc, async () => ({ text: buildDiagnostics(await current(), await mode(), { pluginVersion: VERSION }) }));

  /** Reads the "switchboard.account" agent label; not visible while an agent is being created. */
  async function labelOf(ctx: PluginHookContext, agentId: string): Promise<string | null> {
    try {
      const snap = await ctx.paseo.agents.ref(agentId).refresh();
      if (snap) return snap.agent.labels?.[LABEL_KEY] ?? null;
      const listed = await ctx.paseo.agents.list({});
      return listed.entries.find((e) => e.agent.id === agentId)?.agent.labels?.[LABEL_KEY] ?? null;
    } catch (e) {
      await log(`agent label not readable: ${String(e)}`);
      return null;
    }
  }

  // Start sessions with the chosen account's isolated config directory.
  const offOpen = server.before("agent.session_open", async ({ request }, ctx) => {
    const provider = providerOfAgent(request.provider);
    if (!provider) return;
    try {
      // Newer Paseo passes labels and metadata with the request; older ones need a lookup.
      const labelRef = request.labels?.[LABEL_KEY] ?? (await labelOf(ctx, request.agentId));
      const metaValue = request.metadata?.[LABEL_KEY];
      const metaRef = typeof metaValue === "string" ? metaValue : null;
      // A creator may also pass SWITCHBOARD_ACCOUNT=<label> in the agent's env (usable at creation).
      const envRef = request.env[ENV_KEY] ?? null;
      // SWITCHBOARD_ALLOWED=<label,label> limits this agent's automatic switch.
      const allowedRef = request.env[ALLOWED_KEY] ?? null;
      // Same as a label, for agents spawned through Paseo's MCP tools (labels, no env).
      const allowedLabelRef = request.labels?.[ALLOWED_LABEL] ?? null;
      const usage = await allReadings();
      let account: Account | null = null;
      let previous: Account | null = null;
      // An account chosen via the env is pinned, so the limit switch knows where the agent runs.
      // The account of each opened session is remembered, to carry history over on a switch.
      await update((s) => {
        const opened = openSession(s, provider, request.agentId, { envRef, metaRef, labelRef, allowedRef, allowedLabelRef, usage, now: Date.now() });
        account = opened.account;
        const prevId = s.sessions?.[request.agentId];
        previous = prevId ? findAccount(s, prevId) ?? null : null;
        let next = opened.state;
        const nowId = opened.account?.id;
        if (nowId && prevId !== nowId) next = { ...next, sessions: { ...(next.sessions ?? {}), [request.agentId]: nowId } };
        return { ok: true, value: next === s ? undefined : next };
      });
      const { [ENV_KEY]: _drop, [ALLOWED_KEY]: _dropAllowed, ...restEnv } = request.env;
      const chosen = account as Account | null;
      if (!chosen) return { ...request, env: restEnv };
      const before = previous as Account | null;
      if (provider === "claude" && request.reason !== "create") {
        // A conversation lives in the folder of the account that wrote it last. Bring this working
        // directory's sessions over from all other accounts (missing or newer files only), so the
        // session resumes no matter which account it ran on before.
        const others = (await current()).accounts.filter((a) => a.provider === "claude" && a.id !== chosen.id).map((a) => a.configDir);
        const copied = await carryFromAccounts(others, chosen.configDir, request.cwd).catch(() => -1);
        if (copied !== 0 || (before && before.id !== chosen.id)) {
          await log(`agent ${request.agentId}: opens on "${chosen.label}"${before && before.id !== chosen.id ? ` (was "${before.label}")` : ""}; history files copied: ${copied}`);
        }
      }
      await log(`agent ${request.agentId} (${provider}) starts with account "${chosen.label}"`);
      return { ...request, env: { ...restEnv, ...envForAccount(chosen) } };
    } catch (e) {
      await log(`account selection failed, using the provider login: ${String(e)}`);
    }
  });

  /** Agents whose last turn failed at a usage limit; a switch then also continues the turn. */
  const stoppedAtLimit = new Set<string>();

  /**
   * Reopens an agent's session on its (newly assigned) account. The session-open hook carries
   * Claude's history over. Continues when the last turn stopped at a limit. A working agent is
   * not interrupted.
   */
  async function reopen(paseo: PluginHookContext["paseo"], agentId: string, name: string): Promise<string> {
    const handle = paseo.agents.ref(agentId);
    const snap = await handle.refresh().catch(() => null);
    const status = snap?.agent?.status ?? handle.current()?.status ?? null;
    if (status === "running" || status === "initializing") {
      await log(`agent ${agentId}: account set to "${name}"; agent is working, switch applies at its next session`);
      return `Account set to ${name}. The agent is working; the new account applies at its next session.`;
    }
    try {
      await handle.reload();
    } catch (e) {
      await log(`agent ${agentId}: account set to "${name}", but reopening the session failed: ${String(e)}`);
      return `Account set to ${name}, but the session could not be reopened (${String(e).slice(0, 80)}). It applies at the next session.`;
    }
    if (stoppedAtLimit.has(agentId) && (await continueAfterSwitch())) {
      stoppedAtLimit.delete(agentId);
      await handle.send(CONTINUE_PROMPT).catch((e) => log(`agent ${agentId}: continue prompt failed: ${String(e)}`));
      await log(`agent ${agentId}: switched to "${name}", session reopened, continued after the limit`);
      return `Switched to ${name} and continued where the limit stopped it.`;
    }
    await log(`agent ${agentId}: switched to "${name}", session reopened`);
    return `Switched to ${name}. Session reopened on the new account.`;
  }

  server.handle(switchAgentRpc, async ({ agentId, accountId }, ctx) => {
    const target = accountId ? findAccount(await current(), accountId) : null;
    const r = await update((st) => {
      const was = target ? resolveForAgent(st, target.provider, agentId) : null;
      const a = assignAgent(st, agentId, accountId);
      // Sessions opened before this version have no record; remember where the history is.
      if (!a.ok || !was || st.sessions?.[agentId]) return a;
      return { ok: true, value: { ...a.value, sessions: { ...(a.value.sessions ?? {}), [agentId]: was.id } } };
    });
    if (!r.ok) return { ok: false, message: redact(r.error ?? "Failed.", await current(), await mode()) };
    const acc = accountId ? findAccount(await current(), accountId) : null;
    const name = acc ? displayAccount(acc, await mode()) : "the default";
    return { ok: true, message: await reopen(ctx.paseo, agentId, name) };
  });

  /** Session ids already recovered once, so a failing recovery cannot loop. */
  const recoveredSessions = new Set<string>();

  // Switch at a limit. Never touches the default; skips "do not use automatically" and full accounts.
  const offTurn = server.on("agent.turn_ended", async ({ agent, outcome }, ctx) => {
    if (outcome.kind !== "failed") return;
    // Claude could not find the conversation in this account's folder: copy it over and retry.
    const lost = providerOfAgent(agent.provider) === "claude" ? missingSessionId(outcome.error.message) : null;
    if (lost && !recoveredSessions.has(lost)) {
      recoveredSessions.add(lost);
      const s = await current();
      const acc = resolveForAgent(s, "claude", agent.id, await labelOf(ctx, agent.id));
      if (!acc) return;
      const others = s.accounts.filter((a) => a.provider === "claude" && a.id !== acc.id).map((a) => a.configDir);
      const found = await carrySession(others, acc.configDir, lost).catch(() => false);
      await log(`agent ${agent.id}: conversation ${lost.slice(0, 8)}… not in "${acc.label}"; ${found ? "copied from another account, reopening" : "not found in any account"}`);
      if (!found) return;
      try {
        const handle = ctx.paseo.agents.ref(agent.id);
        await handle.reload();
        await handle.send(CONTINUE_PROMPT_AFTER_RECOVERY);
      } catch (e) {
        await log(`agent ${agent.id}: reopening after recovery failed: ${String(e)}`);
      }
      return;
    }
    if (!isLimitError(outcome.error)) return;
    const provider = providerOfAgent(agent.provider);
    if (!provider) return;
    stoppedAtLimit.add(agent.id);
    const s = await current();
    const labelRef = await labelOf(ctx, agent.id);
    // The limit belongs to the account the session really runs on, which may differ from the one
    // assigned since (a switch applies when the session reopens).
    const runningId = s.sessions?.[agent.id];
    const was = (runningId ? findAccount(s, runningId) : undefined) ?? resolveForAgent(s, provider, agent.id, labelRef);
    // The account that hit the limit counts as full until its reset, even if the last reading lagged.
    if (was) {
      const all = await allReadings();
      all[was.id] = markLimited(all[was.id], Date.now(), outcome.error.message);
      await saveUsage(dir, all).catch(() => undefined);
    }
    await log(`limit hit on ${agent.id} (account "${was?.label ?? "provider login"}")`);
    if (!(await autoSwitchOn())) return;
    const full = fullAccounts(await allReadings(), Date.now());
    const next = nextForAgent(s, provider, agent.id, labelRef, full);
    if (!next) {
      await log(`limit hit on ${agent.id}; no free account is allowed for the automatic switch. Pick one in the composer menu to continue.`);
      return;
    }
    await update((st) => {
      const r = assignAgent(st, agent.id, next.id);
      // Sessions opened before this version have no record yet; the history to carry is on `was`.
      if (!r.ok || !was || st.sessions?.[agent.id]) return r;
      return { ok: true, value: { ...r.value, sessions: { ...(r.value.sessions ?? {}), [agent.id]: was.id } } };
    });
    const acc = findAccount(await current(), next.id);
    const name = acc ? displayAccount(acc, await mode()) : next.label;
    if (!(await continueAfterSwitch())) {
      await log(`limit hit on ${agent.id}; next session uses "${name}"`);
      return;
    }
    await reopen(ctx.paseo, agent.id, name);
  });

  return () => {
    offOpen();
    offTurn();
    clearInterval(usageTimer);
    clearTimeout(usageKickoff);
  };
}
