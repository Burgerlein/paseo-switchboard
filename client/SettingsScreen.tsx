import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { usePaseo, useRpc, useSettings, useWorkspaces, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  ScrollView, SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch,
  copyText, useToast,
} from "@getpaseo/plugin/client/ui";
import type { Action, SwitchboardView, UsageView } from "../shared/rpc";
import { actRpc, diagnosticsRpc, settings, signInRpc, stateRpc, usageRefreshRpc, usageRpc } from "../shared/rpc";
import { UsageBlock } from "./Usage";
import { SignInPanel } from "./SignInPanel";
import type { PluginPaseoApi } from "@getpaseo/plugin/client";

/** Handle of a terminal this plugin created (the client SDK package is not available to plugins). */
type PaseoTerminalHandle = Awaited<ReturnType<PluginPaseoApi["terminals"]["create"]>>;
import { PROVIDERS, type Provider } from "../shared/types";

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
  const [provider, setProvider] = useState<Provider>("claude");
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
        const terminal = await paseo.terminals.create({ workspaceId: ws.id, name: "Switchboard sign-in", command: r.command, args: r.args, size: { rows: 40, cols: 400 } });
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

  const finishSignIn = useCallback(async () => {
    if (!signing) return;
    const id = signing.id;
    await signing.terminal.kill().catch(() => undefined);
    setSigning(null);
    await refresh(id);
  }, [signing, refresh]);

  const run = useCallback(async (action: Action) => {
    const r = await act(action);
    setView(r.view);
    if (!r.ok) toast.show(r.error ?? "Failed.", { variant: "error" });
    return r.ok;
  }, [act, toast]);

  if (!view) return <Text>Loading…</Text>;
  const ready = prefs.status === "ready";

  return (
    <ScrollView>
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

      {PROVIDERS.map((p) => {
        const list = view.accounts.filter((a) => a.provider === p);
        return (
          <SettingsSection key={p} title={PROVIDER_NAMES[p]}>
            <SettingsCard>
              {list.length === 0 && <SettingsRow label="No accounts" hint="Agents use the provider's own login." />}
              {list.map((a) => (
                <View key={a.id}>
                  <SettingsRow label={a.isDefault ? `${a.label} (default)` : a.label} hint={a.identity || undefined} />
                  {usage?.readings[a.id] && <UsageBlock reading={usage.readings[a.id]} theme={theme} now={now} />}
                  {p === "claude" && <SettingsAction label="Usage" actionLabel="Refresh" onPress={() => void refresh(a.id)} />}
                  <SettingsAction label="Sign in" hint="Runs the CLI with this account's own login folder, right here." actionLabel={signing?.id === a.id ? "Restart" : "Sign in"}
                    onPress={() => void startSignIn(a.id)} />
                  {signing?.id === a.id && <SignInPanel terminal={signing.terminal} theme={theme} onDone={() => void finishSignIn()} />}
                  <SettingsAction label="Default" actionLabel={a.isDefault ? "Unset default" : "Make default"} disabled={a.lockedAsDefault && !a.isDefault}
                    onPress={() => void run({ type: "setDefault", provider: p, id: a.isDefault ? null : a.id })} />
                  <SettingsSwitch label="Do not use automatically" hint="Only used when you pick it for an agent."
                    value={a.excludeFromAuto} onValueChange={(value) => void run({ type: "exclude", id: a.id, value })} />
                  <SettingsSwitch label="Lock as default" hint="Cannot become the default by accident."
                    value={a.lockedAsDefault} onValueChange={(value) => void run({ type: "lock", id: a.id, value })} />
                  <SettingsAction label="Switch order" actionLabel="Move up"
                    onPress={() => {
                      const ids = list.map((x) => x.id);
                      const i = ids.indexOf(a.id);
                      if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; void run({ type: "order", provider: p, ids }); }
                    }} />
                  <SettingsAction label="Remove" actionLabel="Remove" onPress={() => void run({ type: "remove", id: a.id })} />
                </View>
              ))}
            </SettingsCard>
          </SettingsSection>
        );
      })}

      <SettingsSection title="Add account">
        <SettingsCard>
          <SettingsSelect<Provider> label="Provider" value={provider} options={PROVIDERS.map((p) => ({ label: PROVIDER_NAMES[p], value: p }))} onValueChange={setProvider} />
          <SettingsInput label="Label" hint="For example work or personal." placeholder="work" onChangeText={(t) => { label.current = t; }} />
          <SettingsInput label="Address (optional)" hint="Only used to spot duplicate accounts and, if you allow it, to display. Never logged." placeholder="user@example.com" onChangeText={(t) => { email.current = t; }} />
          <SettingsAction label="Add" actionLabel="Add account"
            onPress={() => void run({ type: "add", provider, label: label.current, email: email.current || undefined })} />
          <SettingsRow label="Next step" hint="After adding, press Sign in at the account and log in with that account." />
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
