import { Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import type { UsageReading } from "../shared/usage";
import { describeReading, resetText, toneOf } from "../shared/usageView";

/** Bars per quota window, with reset time and where the numbers come from. */
export function UsageBlock({ reading, theme, now }: { reading: UsageReading; theme: PluginTheme; now: number }) {
  const c = theme.colors;
  const tone = { ok: c.statusSuccess, warning: c.statusWarning, danger: c.statusDanger };
  const { status, hint } = describeReading(reading, now);
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 8, gap: 6 }}>
      {reading.windows.map((w) => {
        const pct = Math.max(0, Math.min(100, w.usedPct));
        return (
          <View key={w.id} style={{ gap: 3 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ color: c.foreground, fontSize: 13 }}>{w.label}</Text>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                {`${Math.round(w.usedPct)} %${w.resetsAt ? ` · ${resetText(w.resetsAt, now)}` : ""}`}
              </Text>
            </View>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: "hidden" }}>
              <View style={{ width: `${pct}%`, height: 6, borderRadius: 3, backgroundColor: tone[toneOf(w.usedPct)] }} />
            </View>
          </View>
        );
      })}
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{status}</Text>
      {hint && <Text style={{ color: c.statusWarning, fontSize: 12 }}>{hint}</Text>}
    </View>
  );
}
