import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  useComposer, useComposers, useRpc,
  type PluginComposerItemProps, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, Select, useToast } from "@getpaseo/plugin/client/ui";
import { stateRpc, switchAgentRpc, usageRpc, type SwitchboardView, type UsageView } from "../shared/rpc";
import { providerOfAgent } from "../shared/env";
import { accountChoices, effectiveAccount, modelName, pillLabel, runLine, usageLine, ACCOUNT_KEY } from "../shared/composerView";

/** Accounts and usage, re-read every 30 s. The server decides when to ask the provider. */
export function useSwitchboard(): { view: SwitchboardView | null; usage: UsageView | null; reload(): void } {
  const getState = useRpc(stateRpc);
  const getUsage = useRpc(usageRpc);
  const [view, setView] = useState<SwitchboardView | null>(null);
  const [usage, setUsage] = useState<UsageView | null>(null);
  const reload = useCallback(() => {
    void getState({}).then(setView).catch(() => undefined);
    void getUsage({}).then(setUsage).catch(() => undefined);
  }, [getState, getUsage]);
  useEffect(() => {
    reload();
    const t = setInterval(reload, 30_000);
    return () => clearInterval(t);
  }, [reload]);
  return { view, usage, reload };
}

/** New agent (draft or new workspace): choose the account before it is created. */
export function DraftAccountSelect(_props: PluginComposerItemProps) {
  const composer = useComposer();
  const { view, usage } = useSwitchboard();
  const provider = providerOfAgent(composer.agent.provider ?? "");
  if (composer.context === "agent" || !provider || !view) return null;
  const chosen = composer.agent.metadata[ACCOUNT_KEY];
  const { value, options } = accountChoices(view, usage, provider, typeof chosen === "string" ? chosen : null);
  const shown = options.find((o) => o.value === value);
  if (options.length <= 1) return null;
  return (
    <Select
      title={shown && shown.value !== "default" ? `Account: ${shown.label}` : "Account"}
      icon="CircleUserRound"
      value={value}
      options={options}
      onValueChange={({ value: v }) => composer.setMetadata({ [ACCOUNT_KEY]: v === "default" ? null : v })}
    />
  );
}

/** Running agent: shows its usage; a press opens the account menu. */
export function AgentAccountPill({ agentId, openPopover }: PluginComposerPillItemProps) {
  const [composer] = useComposers({ agentId });
  const { view, usage, reload } = useSwitchboard();
  const provider = providerOfAgent(composer?.agent.provider ?? "");
  if (!provider || !view) return null;
  const model = composer?.agent.model ?? null;
  const effort = composer?.agent.thinking ?? null;
  const accountPart = pillLabel(view, usage, provider, agentId);
  // No Switchboard accounts for this provider: no pill, as before.
  const label = accountPart ? runLine(model, effort, accountPart) : null;
  if (!label) return null;
  const { account } = effectiveAccount(view, provider, agentId);
  return (
    <ComposerPill
      icon="CircleUserRound"
      label={label}
      title={account ? `Account: ${account.label}` : "Account: provider login"}
      onPress={() => openPopover((p) => <AccountMenu {...p} provider={provider} view={view} usage={usage} model={model} effort={effort} onChanged={reload} />)}
    />
  );
}

function AccountMenu({ agentId, theme, close, openScreen, provider, view, usage, model, effort, onChanged }: PluginComposerPillPopoverProps & {
  model: string | null;
  effort: string | null;
  provider: NonNullable<ReturnType<typeof providerOfAgent>>;
  view: SwitchboardView;
  usage: UsageView | null;
  onChanged(): void;
}) {
  const switchAgent = useRpc(switchAgentRpc);
  const toast = useToast();
  const c = theme.colors;
  const now = Date.now();
  const { mine, pinned, account } = effectiveAccount(view, provider, agentId);
  const def = mine.find((a) => a.isDefault) ?? null;
  const assign = async (id: string | null, name: string) => {
    close();
    const r = await switchAgent({ agentId, accountId: id }).catch((e: unknown) => ({ ok: false, message: String(e) }));
    onChanged();
    toast.show(r.message, r.ok ? undefined : { variant: "error" });
  };
  const row = (key: string, icon: string, title: string, sub: string | null, onPress: () => void, muted = false) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="menuitem"
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({ flexDirection: "row", gap: 12, alignItems: "flex-start", paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: pressed || hovered ? c.surface2 : "transparent" })}>
      <View style={{ paddingTop: 1 }}><Icon name={icon} size={18} color={muted ? c.foregroundMuted : c.foreground} /></View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: muted ? c.foregroundMuted : c.foreground, fontSize: 14 }}>{title}</Text>
        {sub ? <Text style={{ color: c.foregroundMuted, fontSize: 12, marginTop: 2 }}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
  return (
    <View style={{ padding: 6, minWidth: 280 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 4 }}>
        {[account?.label ?? "provider login", modelName(model), effort ? `effort ${effort}` : null].filter(Boolean).join(" · ")}
      </Text>
      {mine.map((a) => {
        const current = a.id === account?.id;
        const sub = [usageLine(usage?.readings[a.id], now), a.excludeFromAuto ? "not used automatically" : null].filter(Boolean).join(" · ") || null;
        return row(a.id, current ? "CircleCheck" : "Circle", a.label, sub, () => { if (current) close(); else void assign(a.id, `Account set to ${a.label}`); }, current);
      })}
      <View style={{ height: 1, backgroundColor: c.border, marginVertical: 6, marginHorizontal: 8 }} />
      {pinned && row("default", "Undo2", def ? `Follow default (${def.label})` : "Follow default (provider login)", null, () => void assign(null, "Following the default"))}
      {row("manage", "Users", "Manage accounts…", null, () => { close(); openScreen({ screenId: "accounts" }); })}
    </View>
  );
}
