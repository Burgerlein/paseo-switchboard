import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginPaseoApi } from "@getpaseo/plugin/client";

/** Handle of a terminal this plugin created (the client SDK package is not available to plugins). */
type PaseoTerminalHandle = Awaited<ReturnType<PluginPaseoApi["terminals"]["create"]>>;
import { ExternalLink, TextInput } from "@getpaseo/plugin/client/ui";
import { loginFinished, loginUrl, screenTail } from "../shared/signin";
import { useRpc } from "@getpaseo/plugin/client";
import { signInStatusRpc } from "../shared/rpc";
import { redactEmails } from "../shared/privacy";
import type { PrivacyMode } from "../shared/types";

/**
 * The sign-in terminal, mirrored inside the settings: screen text, a link to the login page,
 * keys for the CLI's menus and a field for the code. The settings stay open the whole time.
 */
export function SignInPanel({ accountId, provider, privacy, terminal, theme, onDone, onSignedIn }: { accountId: string; provider: string; privacy: PrivacyMode; terminal: PaseoTerminalHandle; theme: PluginTheme; onDone(): void; onSignedIn(): void }) {
  const c = theme.colors;
  const [lines, setLines] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [ended, setEnded] = useState(false);
  const [startedAt] = useState(Date.now());
  const [, setTick] = useState(0);
  const [signedIn, setSignedIn] = useState<{ plan: string | null } | null>(null);
  const status = useRpc(signInStatusRpc);
  // Kept in a ref: the parent passes a new function on every render.
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  useEffect(() => {
    let alive = true;
    let failures = 0;
    const read = () => terminal.capture({ stripAnsi: true })
      .then((r) => { if (alive) { failures = 0; setLines(r.lines); setTick((n) => n + 1); } })
      .catch(() => { failures += 1; if (alive && failures >= 3) setEnded(true); });
    void read();
    const t = setInterval(read, 1_000);
    return () => { alive = false; clearInterval(t); };
  }, [terminal]);
  // Ask the CLI itself whether the folder holds a sign-in; independent of what the screen shows.
  useEffect(() => {
    let alive = true;
    const check = () => status({ id: accountId }).then((r) => { if (alive && r.known && r.loggedIn) { setSignedIn({ plan: r.plan }); onSignedInRef.current(); } }).catch(() => undefined);
    const t = setInterval(check, 4_000);
    return () => { alive = false; clearInterval(t); };
  }, [status, accountId]);
  const url = loginUrl(lines);
  const done = !!signedIn || loginFinished(lines);
  const key = (label: string, send: () => void) => (
    <Pressable key={label} onPress={send} style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: c.border }}>
      <Text style={{ color: c.foreground, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 10, gap: 8, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
        {done
          ? `Signed in${signedIn?.plan ? ` (${signedIn.plan})` : ""}.${provider !== "codex" ? " Usage is being read." : ""} Press Done to close.`
          : ended ? "The login command has ended. If you signed in, this updates within a few seconds; otherwise press Close and try again."
          : "A browser window opens the login page. Sign in there with this account (a private window avoids picking up another login). If a code is shown, paste it below. Use the keys for any questions the CLI asks first."}
      </Text>
      <View style={{ padding: 8, borderRadius: 6, backgroundColor: c.surface0 }}>
        <Text selectable style={{ color: c.foreground, fontFamily: "Menlo", fontSize: 11 }}>{redactEmails(screenTail(lines).join("\n"), privacy) || (ended ? "(terminal closed)" : Date.now() - startedAt > 10_000
          ? "No output yet. If this stays empty, the CLI ended without a word or is not installed where Paseo's daemon runs. Close and try again after updating the plugin."
          : "Starting…")}</Text>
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
