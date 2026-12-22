import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  useComposer, useComposers, useRpc,
  type PluginComposerItemProps, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Select, useToast } from "@getpaseo/plugin/client/ui";
import { actRpc, stateRpc, usageRpc, type SwitchboardView, type UsageView } from "../shared/rpc";
import { providerOfAgent } from "../shared/env";
import { accountChoices, pillLabel, ACCOUNT_KEY } from "../shared/composerView";

/** Accounts and usage, re-read every 30 s. The server decides when to ask the provider. */
function useSwitchboard(): { view: SwitchboardView | null; usage: UsageView | null; reload(): void } {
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
  if (options.length <= 1) return null;
  return (
    <Select
      title="Account"
      icon="UserRound"
      value={value}
      options={options}
      onValueChange={({ value: v }) => composer.setMetadata({ [ACCOUNT_KEY]: v === "default" ? null : v })}
    />
  );
}

/** Running agent: shows its account and usage; a press opens the account list. */
export function AgentAccountPill({ agentId, openPopover }: PluginComposerPillItemProps) {
  const [composer] = useComposers({ agentId });
  const { view, usage, reload } = useSwitchboard();
  const provider = providerOfAgent(composer?.agent.provider ?? "");
  if (!provider || !view) return null;
  const label = pillLabel(view, usage, provider, agentId);
  if (!label) return null;
  return (
    <ComposerPill
      icon="UserRound"
      label={label}
      title="Account of this agent"
      onPress={() => openPopover((p) => <AccountPopover {...p} provider={provider} view={view} usage={usage} onChanged={reload} />)}
    />
  );
}

function AccountPopover({ agentId, theme, close, provider, view, usage, onChanged }: PluginComposerPillPopoverProps & {
  provider: NonNullable<ReturnType<typeof providerOfAgent>>;
  view: SwitchboardView;
  usage: UsageView | null;
  onChanged(): void;
}) {
  const act = useRpc(actRpc);
  const toast = useToast();
  const c = theme.colors;
  const current = view.assignments[agentId] ?? null;
  const { options } = accountChoices(view, usage, provider, null);
  const pick = async (value: string) => {
    const target = value === "default" ? null : view.accounts.find((a) => a.provider === provider && a.label === value) ?? null;
    const r = await act({ type: "assign", agentId, accountId: target?.id ?? null });
    if (!r.ok) toast.show(r.error ?? "Failed.", { variant: "error" });
    else toast.show(`Account set to ${target?.label ?? "default"}. Applies when the session restarts.`);
    onChanged();
    close();
  };
  return (
    <View style={{ padding: 8, minWidth: 220 }}>
      {options.map((o) => {
        const selected = o.value === "default" ? current === null : view.accounts.some((a) => a.id === current && a.label === o.value);
        return (
          <Pressable key={o.value} onPress={() => void pick(o.value)} style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6, backgroundColor: selected ? c.surface2 : "transparent" }}>
            <Text style={{ color: c.foreground, fontSize: 13 }}>{o.label}</Text>
            {o.description ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{o.description}</Text> : null}
          </Pressable>
        );
      })}
      <Text style={{ color: c.foregroundMuted, fontSize: 11, paddingHorizontal: 10, paddingTop: 6 }}>
        A change applies when the agent's session restarts.
      </Text>
    </View>
  );
}
