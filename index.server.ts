import type { PluginServerContext } from "@getpaseo/plugin/server";
import { homedir } from "node:os";
import { join } from "node:path";
import { envForAccount, providerOfAgent } from "./shared/env";
import { applyAction } from "./shared/actions";
import { buildDiagnostics, displayAccount, redact } from "./shared/privacy";
import { actRpc, diagnosticsRpc, settings, stateRpc } from "./shared/rpc";
import { isLimitMessage, pickNextAccount, resolveForAgent } from "./shared/selection";
import { assignAgent, findAccount } from "./shared/accounts";
import { toView } from "./shared/view";
import { loadState, saveState } from "./server/store";
import type { PrivacyMode, SwitchboardState } from "./shared/types";

const VERSION = "0.1.0";
const LABEL_KEY = "switchboard.account";
const ENV_KEY = "SWITCHBOARD_ACCOUNT";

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
  async function autoSwitchOn(): Promise<boolean> {
    const s = await prefs.read();
    return s.status === "ready" ? s.values.autoSwitch : true;
  }
  async function current(): Promise<SwitchboardState> {
    if (!state) {
      const r = await loadState(dir);
      state = r.state;
      recovered = r.recovered;
    }
    return state;
  }
  /** Serialises writes so concurrent actions cannot overwrite each other. */
  function update(fn: (s: SwitchboardState) => { ok: boolean; error?: string; value?: SwitchboardState }) {
    const run = queue.then(async () => {
      const s = await current();
      const r = fn(s);
      if (r.ok && r.value) {
        await saveState(dir, r.value);
        state = r.value;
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
  server.handle(diagnosticsRpc, async () => ({ text: buildDiagnostics(await current(), await mode(), { pluginVersion: VERSION }) }));

  // Start sessions with the chosen account's isolated config directory.
  const offOpen = server.before("agent.session_open", async ({ request }, ctx) => {
    const provider = providerOfAgent(request.provider);
    if (!provider) return;
    try {
      const s = await current();
      // Labels are not visible while an agent is being created; they apply to later sessions.
      let labelRef: string | null = null;
      try {
        const snap = await ctx.paseo.agents.ref(request.agentId).refresh();
        labelRef = snap?.agent.labels?.[LABEL_KEY] ?? null;
        if (!snap) {
          const listed = await ctx.paseo.agents.list({});
          const hit = listed.entries.find((e) => e.agent.id === request.agentId);
          labelRef = hit?.agent.labels?.[LABEL_KEY] ?? null;
        }
      } catch (e) {
        await log(`agent label not readable: ${String(e)}`);
      }
      // A creator may also pass SWITCHBOARD_ACCOUNT=<label> in the agent's env (usable at creation).
      const envRef = request.env[ENV_KEY] ?? null;
      const account = resolveForAgent(s, provider, request.agentId, envRef ?? labelRef);
      if (!account) return;
      await log(`agent ${request.agentId} (${provider}) starts with account "${account.label}"`);
      const { [ENV_KEY]: _drop, ...restEnv } = request.env;
      return { ...request, env: { ...restEnv, ...envForAccount(account) } };
    } catch (e) {
      await log(`account selection failed, using the provider login: ${String(e)}`);
    }
  });

  // Automatic switch on limit. Never touches the default; skips "do not use automatically" accounts.
  const offTurn = server.on("agent.turn_ended", async ({ agent, outcome }) => {
    if (outcome.kind !== "failed" || !isLimitMessage(outcome.error.message) || !(await autoSwitchOn())) return;
    const provider = providerOfAgent(agent.provider);
    if (!provider) return;
    const s = await current();
    const cur = resolveForAgent(s, provider, agent.id);
    const next = pickNextAccount(s, provider, cur?.id ?? null);
    if (!next) {
      await log(`limit hit on ${agent.id}; no account is allowed for the automatic switch`);
      return;
    }
    await update((st) => assignAgent(st, agent.id, next.id));
    const st = await current();
    const acc = findAccount(st, next.id);
    await log(`limit hit on ${agent.id}; next session uses "${acc ? displayAccount(acc, await mode()) : next.label}"`);
  });

  return () => {
    offOpen();
    offTurn();
  };
}
