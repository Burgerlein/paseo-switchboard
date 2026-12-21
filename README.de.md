# paseo-switchboard

Ein Konto-Umschalter für [Paseo](https://paseo.sh)-Agenten. Mehrere Konten je Anbieter (Claude, Codex, Antigravity) nebeneinander nutzen, das Konto je Agent wählen und bei einem Limit automatisch zum nächsten Konto wechseln, ohne dabei auf ein Konto zu springen, das du ausnehmen willst.

> Stand: **0.1.0**, früh. Die Logik ist mit erfundenen Konten getestet. Siehe [Bekannte Grenzen](#bekannte-grenzen) und [Geprüft und nicht geprüft](#geprüft-und-nicht-geprüft).

## Funktionen

- **Mehrere Konten je Anbieter.** Hinzufügen, benennen, entfernen. Jedes Konto hat ein eigenes, isoliertes Konfigurationsverzeichnis.
- **Konto je Agent.** Agent mit gewähltem Konto starten oder per `/account <label>` umstellen.
- **Standardkonto je Anbieter.** Neue Agenten starten dort. Der Standard ändert sich nie von allein.
- **Automatischer Wechsel bei Limit** („5-hour limit reached“ u. ä.), in einer Reihenfolge, die du festlegst.
- **Konten aus dem Auto-Wechsel nehmen.** Je Konto: *Nicht automatisch verwenden* (wird nie vom Wechsel gewählt, nur wenn du es ausdrücklich wählst) und *Als Standard sperren* (kann nie versehentlich Standard werden). Beispiel: Firmenkonto und privates Konto; ein Limit darf nicht still aufs Firmenkonto springen.
- **Privatsphäre-Schalter.** Adressen sind standardmäßig verborgen, siehe [Datenschutz](#datenschutz).
- *Noch nicht:* Auslastungsanzeige je Konto (geplant).

## Installation

In Paseo unter **Settings → Plugins** diese Quelle eintragen:

```
git:https://github.com/Burgerlein/paseo-switchboard.git
```

oder im Terminal: `paseo plugin install git:https://github.com/Burgerlein/paseo-switchboard.git`. Plugins laufen ohne Sandbox auf dem Daemon-Rechner; lies im Zweifel zuerst den Code.

## Konto hinzufügen

1. **Settings → Accounts** öffnen, Abschnitt **Add account**.
2. Anbieter wählen und ein Label vergeben, z. B. `work` oder `personal`. Die Adresse ist optional und dient nur dazu, doppelt angelegte Logins zu erkennen.
3. Einmal mit dem eigenen Verzeichnis des Kontos anmelden: `<Paseo-Home>/switchboard/accounts/<anbieter>-<label>`. Für Claude zum Beispiel:
   ```
   CLAUDE_CONFIG_DIR="<Paseo-Home>/switchboard/accounts/claude-work" claude
   ```
   dann `/login`. Codex nutzt `CODEX_HOME` genauso.

Das Plugin kopiert oder liest diese Logins nie; das macht die Anbieter-CLI.

## Standard setzen

Unter **Accounts** bei einem Konto *Make default* drücken. Ohne Standard nutzen Agenten die eigene Anmeldung des Anbieters, als wäre das Plugin nicht installiert. *Lock as default* verhindert, dass ein Konto Standard wird.

## Konto für einen Agenten wählen

- **Neuer Agent:** `SWITCHBOARD_ACCOUNT=<label>` in der Umgebung des Agenten setzen, z. B. `paseo run --env SWITCHBOARD_ACCOUNT=work ...`. Ohne Angabe gilt der Standard. Eine ausdrückliche Wahl gilt auch für Konten mit *Nicht automatisch verwenden*.
- **Laufender Agent:** `/account` listet die Konten, `/account <label>` wählt eines, `/account default` hebt die Wahl auf. Die Änderung gilt beim nächsten Start der Sitzung.
- **Label:** Ein Agenten-Label `switchboard.account=<label>` wird gelesen, wenn eine Sitzung erneut geöffnet wird. Beim ersten Erstellen ist es nicht sichtbar, deshalb gibt es die Umgebungsvariable.

## Auto-Wechsel und Ausnahmeliste

Endet ein Zug mit einer Limit-Meldung, bekommt der Agent das nächste Konto der Reihenfolge. Regeln:

- Konten mit *Nicht automatisch verwenden* werden nie gewählt. Bleibt kein Konto übrig, passiert nichts.
- Das gerade erschöpfte Konto und bereits versuchte Konten werden übersprungen.
- Das Standardkonto wird durch einen Wechsel nie geändert.
- Das neue Konto gilt beim nächsten Start der Sitzung; eine laufende Sitzung behält ihren Prozess.

Die Reihenfolge stellst du mit *Move up* ein; Konten ohne Platz folgen in der Reihenfolge des Anlegens. Die Funktion lässt sich im selben Bildschirm abschalten.

## Datenschutz

Adressen, Organisationen und Kennungen sind sensibel, besonders auf Bildschirmfotos und in geteilten Fehlerberichten. Unter **Settings → Accounts → Privacy** wählt jede Nutzerin und jeder Nutzer selbst:

| Modus | Anzeige |
| --- | --- |
| **Hide** (Standard) | Nur dein Label, z. B. `work`. |
| **Mask** | `t***@example.com`, Organisation gekürzt. |
| **Show in full** | Alles. |

Die Einstellung gilt für Oberfläche, Protokoll, Fehlermeldungen und den Knopf **Copy diagnostics**. Die Diagnose enthält nie Tokens und nur im Modus *full* ungeschwärzte Adressen. Adressen dienen nur zum Erkennen doppelter Konten und werden nie ins Protokoll geschrieben. Tests mit erfundenen Adressen prüfen, dass im Standardmodus keine Adresse in Oberflächendaten, Protokolltext, Fehlern oder Diagnose auftaucht.

## Sicherheit

- Der Zustand ist eine JSON-Datei unter `<Paseo-Home>/switchboard/state.json` (Modus 0600), atomar geschrieben, mit bis zu fünf rotierenden Sicherungen. Sie enthält Labels, Verzeichnisse, Schalter und, falls eingegeben, Adressen. **Keine Tokens oder Passwörter.**
- Anmeldungen bleiben im eigenen Verzeichnis je Konto, verwaltet von der Anbieter-CLI.
- Das Plugin liest keine Zugangsdaten, macht keine Netzwerkanfragen und ändert dein globales `~/.claude` oder `~/.codex` nicht.
- Es setzt nur Umgebungsvariablen für neue Sitzungen (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, ...).

## Bekannte Grenzen

- **Claude / Codex:** Die Trennung nutzt `CLAUDE_CONFIG_DIR` (plus `CLAUDE_SECURESTORAGE_CONFIG_DIR`) und `CODEX_HOME`. Unter macOS kann Claude eine Anmeldung im Schlüsselbund halten; ob die zweite Variable sie vollständig trennt, ist hier nicht geprüft.
- **Antigravity:** Die CLI hält standardmäßig nur eine Google-Anmeldung je Rechner (Eintrag in der Systemschlüsselverwaltung); Verzeichnisse je Konto sind ein offener Feature-Wunsch beim Hersteller. Das Plugin setzt `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` und ein eigenes `HOME`, einen von der Community berichteten Umweg. **Experimentell und ungeprüft;** er trennt die Konten womöglich nicht.
- **Konto beim Erstellen:** Agenten-Labels sind beim Erstellen nicht lesbar; nutze `SWITCHBOARD_ACCOUNT` oder den Standard.
- **Laufende Sitzungen** lassen sich nicht umstellen; Änderungen gelten beim nächsten Sitzungsstart.
- **Limit-Erkennung** beruht auf dem Meldungstext und kann neue Formulierungen verpassen.
- **Auslastungsanzeige** gibt es in 0.1.0 noch nicht.

## Geprüft und nicht geprüft

Nur mit erfundenen Konten getestet: alle Regeln zu Konten, Standard, Sperre, Ausnahmen, Reihenfolge und Wechsel (Unit-Tests); Wiederherstellung der Zustandsdatei; Datenschutz-Ausgaben; Laden des Plugins, RPC, Zustandsdatei und Umgebungsvariablen in einem getrennten Paseo-Daemon. Nicht mit echten Anmeldungen getestet: tatsächliche Trennung je Anbieter, echte Limit-Meldungen, Antigravity.

## Fehlersuche

- `paseo plugin logs paseo-switchboard` zeigt das (bereits geschwärzte) Protokoll.
- Agent nutzt das falsche Konto: Standard unter **Accounts** prüfen und ob der Agent eine `/account`-Zuweisung hat.
- Eine beschädigte Zustandsdatei wird automatisch durch die neueste Sicherung ersetzt.
- In Fehlerberichten **Copy diagnostics** verwenden; die Ausgabe ist geschwärzt.

## Entwicklung

```
npm install
npm run typecheck
npm test
```

Siehe [CONTRIBUTING.md](CONTRIBUTING.md). Teste gegen ein getrenntes Paseo-Home, nie gegen dein echtes.

## Dank

[ZeroSub](https://github.com/kapybara-org/zerosub) (MIT) löst ein ähnliches Problem und wurde als Anschauung gelesen. Dieses Plugin ist eigener Code.

## Lizenz

[MIT](LICENSE). Englische Fassung: [README.md](README.md).
