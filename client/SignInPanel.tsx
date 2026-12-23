import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginPaseoApi } from "@getpaseo/plugin/client";

/** Handle of a terminal this plugin created (the client SDK package is not available to plugins). */
type PaseoTerminalHandle = Awaited<ReturnType<PluginPaseoApi["terminals"]["create"]>>;
import { ExternalLink, TextInput } from "@getpaseo/plugin/client/ui";
import { loginFinished, loginUrl, screenTail } from "../shared/signin";

/**
 * The sign-in terminal, mirrored inside the settings: screen text, a link to the login page,
 * keys for the CLI's menus and a field for the code. The settings stay open the whole time.
 */
export function SignInPanel({ terminal, theme, onDone }: { terminal: PaseoTerminalHandle; theme: PluginTheme; onDone(): void }) {
  const c = theme.colors;
  const [lines, setLines] = useState<string[]>([]);
  const [code, setCode] = useState("");
  useEffect(() => {
    let alive = true;
    const read = () => terminal.capture({ stripAnsi: true }).then((r) => { if (alive) setLines(r.lines); }).catch(() => undefined);
    void read();
    const t = setInterval(read, 1_000);
    return () => { alive = false; clearInterval(t); };
  }, [terminal]);
  const url = loginUrl(lines);
  const done = loginFinished(lines);
  const key = (label: string, send: () => void) => (
    <Pressable key={label} onPress={send} style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: c.border }}>
      <Text style={{ color: c.foreground, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 10, gap: 8, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
        {done
          ? "Signed in. Press Done to close."
          : "A browser window opens the login page. Sign in there with this account (a private window avoids picking up another login). If a code is shown, paste it below. Use the keys for any questions the CLI asks first."}
      </Text>
      <View style={{ padding: 8, borderRadius: 6, backgroundColor: c.surface0 }}>
        <Text selectable style={{ color: c.foreground, fontFamily: "Menlo", fontSize: 11 }}>{screenTail(lines).join("\n") || "Starting…"}</Text>
      </View>
      {url && (
        <ExternalLink href={url} accessibilityLabel="Open the login page">
          <Text style={{ color: c.accent, fontSize: 13 }}>Open the login page</Text>
        </ExternalLink>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {key("↑", () => terminal.write("\u001b[A"))}
        {key("↓", () => terminal.write("\u001b[B"))}
        {key("←", () => terminal.write("\u001b[D"))}
        {key("→", () => terminal.write("\u001b[C"))}
        {key("Tab", () => terminal.sendKeys(["Tab"]))}
        {key("Space", () => terminal.sendKeys(["Space"]))}
        {key("Enter", () => terminal.sendKeys(["Enter"]))}
        {key("Cancel login", () => terminal.sendKeys(["C-c"]))}
      </View>
      <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
        <TextInput
          value={code}
          onChangeText={setCode}
          placeholder="Paste the code from the login page"
          autoCapitalize="none"
          autoCorrect={false}
          style={{ flex: 1, color: c.foreground, borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6, fontSize: 12 }}
        />
        {key("Send", () => { if (code.trim()) { terminal.write(code.trim()); terminal.sendKeys(["Enter"]); setCode(""); } })}
      </View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {key(done ? "Done" : "Close", onDone)}
      </View>
    </View>
  );
}
