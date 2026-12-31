import { Text } from "react-native";
import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { sidebarSummary } from "../shared/composerView";
import { useSwitchboard } from "./AccountControl";

/** Entry at the top of the sidebar (desktop and mobile): opens the accounts screen, shows usage. */
export function AccountsSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const { view, usage } = useSwitchboard();
  const summary = view ? sidebarSummary(view, usage, Date.now()) : null;
  const c = theme.colors;
  return (
    <SidebarRow
      icon="Users"
      label="Accounts"
      active={currentScreen?.screenId === "accounts"}
      onPress={() => openScreen({ screenId: "accounts" })}
      trailing={summary ? <Text numberOfLines={1} style={{ color: summary.full ? c.statusDanger : c.foregroundMuted, fontSize: 12 }}>{summary.text}</Text> : undefined}
    />
  );
}
