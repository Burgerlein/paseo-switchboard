import { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { SwitchboardView } from "../shared/rpc";
import type { UsageReading } from "../shared/usage";
import { badgesFor, describeReading, resetText, toneOf, type BadgeTone } from "../shared/usageView";

type AccountItem = SwitchboardView["accounts"][number];

export interface TileActions {
  refresh?(): void;
  toggleDefault(): void;
  toggleExclude(): void;
  toggleLock(): void;
  moveUp?(): void;
  signIn(): void;
  remove(): void;
}

/** Icon button with a hover label (long press on touch screens); the SDK has no generic tooltip. */
function IconButton({ icon, title, color, onPress, active, theme }: { icon: string; title: string; color: string; onPress(): void; active?: boolean; theme: PluginTheme }) {
  const [tip, setTip] = useState(false);
  const c = theme.colors;
  return (
    <View style={{ position: "relative", zIndex: tip ? 20 : 0 }}>
      <Pressable onPress={() => { setTip(false); onPress(); }} onLongPress={() => setTip(true)} onPressOut={() => setTip(false)}
        onHoverIn={() => setTip(true)} onHoverOut={() => setTip(false)}
        accessibilityLabel={title} accessibilityRole="button" hitSlop={6}
        style={({ pressed }) => ({ padding: 6, borderRadius: 6, opacity: pressed ? 0.6 : active ? 1 : 0.8, backgroundColor: tip ? c.surface2 : "transparent" })}>
        <Icon name={icon} size={18} color={color} />
      </Pressable>
      {tip && (
        <View pointerEvents="none" style={{ position: "absolute", top: 34, right: 0, width: Math.ceil(title.length * 6.6) + 18, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: "#111214", borderWidth: 1, borderColor: "#3a3b40", shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
          {/* Solid colours: theme surfaces can be translucent ("glass"), which made the label hard to read. */}
          <Text numberOfLines={1} style={{ color: "#f4f4f5", fontSize: 12 }}>{title}</Text>
        </View>
      )}
    </View>
  );
}

/** One account as a card: header with actions, badges, usage bars and a status line. */
export function AccountTile({ account, reading, agents, signedIn, theme, now, actions, children }: {
  account: AccountItem;
  reading: UsageReading | undefined;
  agents: number;
  /** From the provider CLI; undefined while unknown. */
  signedIn?: boolean | null;
  theme: PluginTheme;
  now: number;
  actions: TileActions;
  children?: ReactNode;
}) {
  const c = theme.colors;
  const badgeColor: Record<BadgeTone, string> = { accent: c.accent, muted: c.foregroundMuted, danger: c.statusDanger, warning: c.statusWarning, success: c.statusSuccess };
  const barColor = { ok: c.statusSuccess, warning: c.statusWarning, danger: c.statusDanger };
  const status = reading ? describeReading(reading, now) : null;
  const dim = account.excludeFromAuto ? 0.75 : 1;
  // Removing needs a second press within a few seconds.
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => {
    if (!confirmRemove) return;
    const t = setTimeout(() => setConfirmRemove(false), 4_000);
    return () => clearTimeout(t);
  }, [confirmRemove]);
  return (
    <View style={{ flexGrow: 1, flexBasis: 320, minWidth: 280, padding: 16, gap: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 }}>
          <Text style={{ color: c.foreground, fontSize: 16, fontWeight: "600" }}>{account.label.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, opacity: dim }}>
          <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 16, fontWeight: "600" }}>{account.label}</Text>
          {account.identity ? <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 13 }}>{account.identity}</Text> : null}
        </View>
        <View style={{ flexDirection: "row" }}>
          {actions.refresh && <IconButton theme={theme} icon="RefreshCw" title="Refresh usage now" color={c.foregroundMuted} onPress={actions.refresh} />}
          <IconButton theme={theme} icon="Star" title={account.isDefault ? "Default for new agents (press to unset)" : "Make default for new agents"} color={account.isDefault ? c.accent : c.foregroundMuted} active={account.isDefault} onPress={actions.toggleDefault} />
          <IconButton theme={theme} icon={account.excludeFromAuto ? "CirclePlay" : "CirclePause"} title={account.excludeFromAuto ? "Manual only (press to allow automatic switch)" : "Exclude from automatic switch"} color={c.foregroundMuted} onPress={actions.toggleExclude} />
          <IconButton theme={theme} icon={account.lockedAsDefault ? "Lock" : "LockOpen"} title={account.lockedAsDefault ? "Never default (press to allow)" : "Never make this the default"} color={c.foregroundMuted} onPress={actions.toggleLock} />
          <IconButton theme={theme} icon="LogIn" title="Sign in with this account" color={c.foregroundMuted} onPress={actions.signIn} />
          {actions.moveUp && <IconButton theme={theme} icon="ArrowUp" title="Move earlier in switch order" color={c.foregroundMuted} onPress={actions.moveUp} />}
          <IconButton theme={theme} icon="Trash2" title={confirmRemove ? "Press again to remove" : "Remove account"} color={confirmRemove ? c.statusDanger : c.foregroundMuted}
            onPress={() => { if (confirmRemove) actions.remove(); else setConfirmRemove(true); }} />
        </View>
      </View>

      {(() => {
        const badges = badgesFor(account, reading, now, signedIn);
        return badges.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {badges.map((b) => (
              <View key={b.text} style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: b.tone === "muted" ? c.border : badgeColor[b.tone] }}>
                <Text style={{ color: badgeColor[b.tone], fontSize: 12, fontWeight: "500" }}>{b.text}</Text>
              </View>
            ))}
          </View>
        ) : null;
      })()}

      {reading?.windows.map((w) => (
        <View key={w.id} style={{ gap: 6, opacity: dim }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ color: c.foreground, fontSize: 13 }}>{w.label}</Text>
            <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>
              <Text style={{ color: c.foreground, fontWeight: "600" }}>{`${Math.round(w.usedPct)}%`}</Text>
              {` used${w.resetsAt ? ` · ${resetText(w.resetsAt, now)}` : ""}`}
            </Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: "hidden" }}>
            <View style={{ width: `${Math.max(0, Math.min(100, w.usedPct))}%`, height: 6, borderRadius: 3, backgroundColor: barColor[toneOf(w.usedPct)] }} />
          </View>
        </View>
      ))}

      {children}

      <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 10, gap: 4 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
          {[`${agents} ${agents === 1 ? "agent" : "agents"}`, status?.status].filter(Boolean).join(" · ")}
        </Text>
        {status?.hint ? <Text style={{ color: c.statusWarning, fontSize: 12 }}>{status.hint}</Text> : null}
      </View>
    </View>
  );
}
