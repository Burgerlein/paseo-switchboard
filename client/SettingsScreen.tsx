import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import {
  ScrollView, SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch,
  copyText, useToast,
} from "@getpaseo/plugin/client/ui";
import type { Action, SwitchboardView } from "../shared/rpc";
import { actRpc, diagnosticsRpc, settings, stateRpc } from "../shared/rpc";
import { PROVIDERS, type Provider } from "../shared/types";

const PROVIDER_NAMES: Record<Provider, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity" };

export function SettingsScreen() {
  const toast = useToast();
  const getState = useRpc(stateRpc);
  const act = useRpc(actRpc);
  const getDiag = useRpc(diagnosticsRpc);
  const prefs = useSettings(settings);
  const [view, setView] = useState<SwitchboardView | null>(null);
  const [provider, setProvider] = useState<Provider>("claude");
  const label = useRef("");
  const email = useRef("");

  useEffect(() => { void getState({}).then(setView); }, [getState, prefs.status]);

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

      {PROVIDERS.map((p) => {
        const list = view.accounts.filter((a) => a.provider === p);
        return (
          <SettingsSection key={p} title={PROVIDER_NAMES[p]}>
            <SettingsCard>
              {list.length === 0 && <SettingsRow label="No accounts" hint="Agents use the provider's own login." />}
              {list.map((a) => (
                <View key={a.id}>
                  <SettingsRow label={a.isDefault ? `${a.label} (default)` : a.label} hint={a.identity || undefined} />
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
          <SettingsRow label="Next step" hint="After adding, log in once with that account's folder (see README)." />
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
