import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Text } from "react-native";
import { z } from "zod";
import { stateRpc, switchAgentRpc } from "./shared/rpc";
import { providerOfAgent } from "./shared/env";
import { SettingsScreen } from "./client/SettingsScreen";
import { AgentAccountPill, DraftAccountSelect } from "./client/AccountControl";
import { AccountsSidebarItem } from "./client/SidebarItem";

export default function contribute(client: PluginClientContext) {
  const offSettings = client.addSettingsScreen({ id: "accounts", title: "Accounts", icon: "Users", Component: SettingsScreen });
  // Same screen outside the settings, so the composer menu can open it ("Manage accounts…").
  const offScreen = client.addScreen({ id: "accounts", title: "Accounts", Component: SettingsScreen });
  // Entry in the sidebar header (also on mobile), like ZeroSub's, with the default account's usage.
  const offSidebar = client.addSidebarHeaderItem({ id: "accounts", title: "Accounts", Component: AccountsSidebarItem });

  // /account            -> list accounts of this agent's provider
  // /account <label>    -> use that account for this agent (next session start)
  // /account default    -> release the agent, back to the provider default
  const offSlash = client.addSlashCommand({
    name: "account",
    description: "Show or switch the account of this agent",
    argumentHint: "[label | default]",
    context: "agent",
    async onSubmit({ args, agent, rpc, paseo }) {
      const view = await rpc(stateRpc, {});
      const provider = providerOfAgent(agent.provider);
      const mine = view.accounts.filter((a) => a.provider === provider);
      const arg = args.trim();
      let text: string;
      if (!arg) {
        const cur = view.assignments[agent.id] ?? mine.find((m) => m.isDefault)?.id;
        text = mine.length ? `Accounts: ${mine.map((a) => (a.id === cur ? `[${a.label}]` : a.label)).join(", ")}` : "No accounts for this provider.";
      } else {
        const release = arg.toLowerCase() === "default";
        const target = release ? null : mine.find((a) => a.label.toLowerCase() === arg.toLowerCase());
        if (!release && !target) {
          text = `No account "${arg}" for this provider.`;
        } else {
          const r = await rpc(switchAgentRpc, { agentId: agent.id, accountId: target?.id ?? null });
          text = r.message;
        }
      }
      await paseo.agents.ref(agent.id).timeline.append({ type: "plugin", id: `switchboard-${Date.now()}`, kind: "switchboard-note", version: 1, data: { text } });
    },
  });

  const offNote = client.addTimelineRenderer({
    kind: "switchboard-note",
    version: 1,
    schema: z.object({ text: z.string() }),
    Component: ({ item }) => <Text>{item.data.text}</Text>,
  });

  // Account in the composer: a choice for new agents, a pill with usage for running ones.
  const offDraft = client.addComposerItem({ id: "account", Component: DraftAccountSelect });
  const offPill = client.addComposerPillItem({ id: "account", title: "Account", Component: AgentAccountPill });

  return () => { offSettings(); offScreen(); offSidebar(); offSlash(); offNote(); offDraft(); offPill(); };
}
