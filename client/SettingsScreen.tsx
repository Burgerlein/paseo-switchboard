import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useAgents, usePaseo, useRpc, useSettings, useWorkspaces, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  ScrollView, SettingsAction, SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch,
  copyText, useToast,
} from "@getpaseo/plugin/client/ui";
import type { Action, SwitchboardView, UsageView } from "../shared/rpc";
import { actRpc, diagnosticsRpc, settings, signInRpc, signInStatusRpc, stateRpc, usageRefreshRpc, usageRpc } from "../shared/rpc";
import { AccountTile } from "./AccountTile";
import { accountOfAgent } from "../shared/usageView";
import { providerOfAgent } from "../shared/env";
import { SignInPanel } from "./SignInPanel";
import type { PluginPaseoApi } from "@getpaseo/plugin/client";

/** Handle of a terminal this plugin created (the client SDK package is not available to plugins). */
type PaseoTerminalHandle = Awaited<ReturnType<PluginPaseoApi["terminals"]["create"]>>;
import { PROVIDERS, type Provider } from "../shared/types";
import { Pressable } from "react-native";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";

const PROVIDER_NAMES: Record<Provider, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity" };

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const toast = useToast();
  const paseo = usePaseo();
  const recent = useWorkspaces({ orderBy: ["lastPromptAt", "desc"] });
  const getUsage = useRpc(usageRpc);
  const refreshUsage = useRpc(usageRefreshRpc);
  const signIn = useRpc(signInRpc);
  const [usage, setUsage] = useState<UsageView | null>(null);
  const [now, setNow] = useState(Date.now());
  const [signing, setSigning] = useState<{ id: string; terminal: PaseoTerminalHandle } | null>(null);
  const getState = useRpc(stateRpc);
  const act = useRpc(actRpc);
  const getDiag = useRpc(diagnosticsRpc);
  const prefs = useSettings(settings);
  const [view, setView] = useState<SwitchboardView | null>(null);
  const signInStatus = useRpc(signInStatusRpc);
  const [signedIn, setSignedIn] = useState<Record<string, boolean | null>>({});
  /** Asks the provider CLI; returns null when its answer is not understood. */
  const checkSignIn = useCallback(async (id: string) => {
    const r = await signInStatus({ id }).catch(() => null);
    const value = r?.known ? r.loggedIn : null;
    setSignedIn((m) => ({ ...m, [id]: value }));
    return value;
  }, [signInStatus]);
  // Once per opening: one account after the other.
  const checkedFor = useRef("");
  useEffect(() => {
    const ids = view?.accounts.map((a) => a.id) ?? [];
    const key = ids.join(",");
    if (!ids.length || checkedFor.current === key) return;
    checkedFor.current = key;
    void (async () => { for (const id of ids) await checkSignIn(id); })();
  }, [view, checkSignIn]);
  const [adding, setAdding] = useState<Provider | null>(null);
  const label = useRef("");
  const email = useRef("");

  useEffect(() => { void getState({}).then(setView); }, [getState, prefs.status]);
  // The server decides when to ask the provider; this only re-reads its last values.
  useEffect(() => {
    const tick = () => { setNow(Date.now()); void getUsage({}).then(setUsage).catch(() => undefined); };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [getUsage]);

  const refresh = useCallback(async (id?: string) => {
    const r = await refreshUsage({ id });
    setUsage(r);
    setNow(Date.now());
    if (r.message) toast.show(r.message);
  }, [refreshUsage, toast]);

  /**
   * Starts the CLI with the account's own login directory in a background terminal and mirrors it
   * here, so the settings can stay open. Without a workspace, the command is copied instead.
   */
  const startSignIn = useCallback(async (id: string) => {
    const r = await signIn({ id });
    if (!r.ok) { toast.show(r.error ?? "Failed.", { variant: "error" }); return; }
    const ws = recent[0];
    if (ws) {
      try {
        if (signing) await signing.terminal.kill().catch(() => undefined);
        // Wide, so the login link is printed on one line.
        const terminal = await paseo.terminals.create({ workspaceId: ws.id, name: "Switchboard sign-in", command: r.command, args: r.args, size: { rows: 30, cols: 500 } });
        setSigning({ id, terminal });
        return;
      } catch {
        // fall through to copying
      }
    }
    await copyText(r.shell);
    toast.show("Sign-in command copied. Paste it into a terminal, then press Refresh.");
  }, [signIn, recent, paseo, signing, toast]);

  // Closing the settings ends a sign-in that is still running; nothing is left behind.
  const signingRef = useRef(signing);
  signingRef.current = signing;
  useEffect(() => () => { void signingRef.current?.terminal.kill().catch(() => undefined); }, []);

  // Close first, then end the terminal in the background: a kill that never answers must not
  // keep the panel open.
  const finishSignIn = useCallback(() => {
    if (!signing) return;
    const { id, terminal } = signing;
    setSigning(null);
    void terminal.kill().catch(() => undefined);
    void refresh(id).catch(() => undefined);
    const name = view?.accounts.find((a) => a.id === id)?.label ?? "Account";
    void checkSignIn(id).then((ok) => {
      if (ok === true) toast.show(`${name} is signed in.`);
      else if (ok === false) toast.show(`${name} is not signed in. Try Sign in again.`, { variant: "error" });
    });
  }, [signing, refresh, checkSignIn, view, toast]);

  const run = useCallback(async (action: Action) => {
    const r = await act(action);
    setView(r.view);
    if (!r.ok) toast.show(r.error ?? "Failed.", { variant: "error" });
    return r.ok;
  }, [act, toast]);

  // Agents per account: pinned ones, the rest count for the provider default.
  const agentGroups = useAgents({
    where: (a) => !a.background && a.status !== "closed",
    groupBy: (a) => (view ? accountOfAgent(view, providerOfAgent(a.provider), a.id) ?? "none" : "none"),
  });
  const agentCount = (id: string) => agentGroups.find((g) => g.key === id)?.items.length ?? 0;

  if (!view) return <Text>Loading…</Text>;
  const c = theme.colors;
  const ready = prefs.status === "ready";

  return (
    <ScrollView>
      {PROVIDERS.map((p) => {
        const list = view.accounts.filter((a) => a.provider === p);
        return (
          <View key={p} style={{ paddingHorizontal: 16, paddingTop: 20, gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: c.foreground, fontSize: 18, fontWeight: "600" }}>{PROVIDER_NAMES[p]}</Text>
              <Pressable onPress={() => setAdding(adding === p ? null : p)} accessibilityRole="button"
                style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
                <Icon name={adding === p ? "X" : "Plus"} size={16} color={c.foreground} />
                <Text style={{ color: c.foreground, fontSize: 13 }}>{adding === p ? "Cancel" : "Add account"}</Text>
              </Pressable>
            </View>
            {adding === p && (
              <View style={{ gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
                <TextInput placeholder="Label, e.g. work or personal" onChangeText={(t) => { label.current = t; }} autoCapitalize="none"
                  style={{ color: c.foreground, borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8 }} />
                <TextInput placeholder="Address (optional, only to spot duplicates)" onChangeText={(t) => { email.current = t; }} autoCapitalize="none"
                  style={{ color: c.foreground, borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8 }} />
                <Pressable accessibilityRole="button" onPress={() => void run({ type: "add", provider: p, label: label.current, email: email.current || undefined }).then((ok) => { if (ok) { setAdding(null); label.current = ""; email.current = ""; } })}
                  style={{ alignSelf: "flex-start", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: c.accent }}>
                  <Text style={{ color: c.accentForeground, fontSize: 13, fontWeight: "600" }}>Add, then press the sign-in icon</Text>
                </Pressable>
              </View>
            )}
            {list.length === 0 && !adding && (
              <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>No accounts. Agents use the provider's own login.</Text>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {list.map((a, i) => (
                <AccountTile key={a.id} account={a} reading={usage?.readings[a.id]} agents={agentCount(a.id)} signedIn={signedIn[a.id]} theme={theme} now={now}
                  actions={{
                    refresh: () => void refresh(a.id),
                    toggleDefault: () => void run({ type: "setDefault", provider: p, id: a.isDefault ? null : a.id }),
                    toggleExclude: () => void run({ type: "exclude", id: a.id, value: !a.excludeFromAuto }),
                    toggleLock: () => void run({ type: "lock", id: a.id, value: !a.lockedAsDefault }),
                    moveUp: i > 0 ? () => {
                      const ids = list.map((x) => x.id);
                      [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
                      void run({ type: "order", provider: p, ids });
                    } : undefined,
                    signIn: () => void startSignIn(a.id),
                    remove: () => void run({ type: "remove", id: a.id }),
                  }}>
                  {signing?.id === a.id && <SignInPanel accountId={a.id} provider={p} privacy={view.privacy} onSignedIn={() => setSignedIn((m) => ({ ...m, [a.id]: true }))} terminal={signing.terminal} theme={theme} onDone={finishSignIn} />}
                </AccountTile>
              ))}
            </View>
          </View>
        );
      })}

      <View style={{ height: 12 }} />
      <SettingsSection title="Privacy">
        <SettingsCard>
          <SettingsSelect
            label="Show account identities"
            hint="Applies to the screen, usage, log, errors and diagnostics. Default: hide."
            value={ready ? prefs.values.privacy : "hide"}
            options={[
              { label: "Hide (label only)", value: "hide" },
              { label: "Mask (t***@example.com)", value: "mask" },
              { label: "Show in full", value: "full" },
            ]}
            disabled={!ready}
            onValueChange={(v) => ready && void prefs.save({ ...prefs.values, privacy: v }, prefs.revision)}
          />
          <SettingsSwitch
            label="Switch automatically at a limit"
            hint="Moves an agent to the next allowed account. Accounts marked “Do not use automatically” are never chosen."
            value={ready ? prefs.values.autoSwitch : true}
            disabled={!ready}
            onValueChange={(v) => ready && void prefs.save({ ...prefs.values, autoSwitch: v }, prefs.revision)}
          />
          <SettingsSwitch
            label="Continue on the new account at once"
            hint="After a switch at a limit, reopen the agent's session on the new account, carry the conversation over (Claude) and let it continue. Off: the new account applies at the next session."
            value={ready ? prefs.values.continueAfterSwitch : true}
            disabled={!ready}
            onValueChange={(v) => ready && void prefs.save({ ...prefs.values, continueAfterSwitch: v }, prefs.revision)}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Usage">
        <SettingsCard>
          <SettingsSwitch
            label="Read usage live"
            hint="Asks Anthropic for each Claude account's usage with that account's login. Off: only Claude Code's own last value."
            value={ready ? prefs.values.usageLive : true}
            disabled={!ready}
            onValueChange={(v) => ready && void prefs.save({ ...prefs.values, usageLive: v }, prefs.revision)}
          />
          <SettingsSelect<"5" | "10" | "15" | "30" | "60">
            label="Read every"
            hint="Per account, one at a time. Slower when the provider asks to wait or reads fail."
            value={ready ? prefs.values.usageInterval : "10"}
            options={[
              { label: "5 minutes", value: "5" },
              { label: "10 minutes", value: "10" },
              { label: "15 minutes", value: "15" },
              { label: "30 minutes", value: "30" },
              { label: "60 minutes", value: "60" },
            ]}
            disabled={!ready}
            onValueChange={(v) => ready && void prefs.save({ ...prefs.values, usageInterval: v }, prefs.revision)}
          />
          <SettingsAction label="All accounts" actionLabel="Refresh now" onPress={() => void refresh()} />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Support">
        <SettingsCard>
          <SettingsAction label="Diagnostics" hint="Contains no tokens and no unredacted addresses." actionLabel="Copy diagnostics"
            onPress={() => void getDiag({}).then(async (d) => { await copyText(d.text); toast.show("Copied."); })} />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
