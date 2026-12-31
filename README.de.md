# paseo-switchboard

Ein Konto-Umschalter für [Paseo](https://paseo.sh)-Agenten. Mehrere Konten je Anbieter (Claude, Codex, Antigravity) nebeneinander nutzen, das Konto je Agent wählen und bei einem Limit automatisch zum nächsten Konto wechseln, ohne dabei auf ein Konto zu springen, das du ausnehmen willst.

> Stand: **0.1.0**, früh. Die Logik ist mit erfundenen Konten getestet. Siehe [Bekannte Grenzen](#bekannte-grenzen) und [Geprüft und nicht geprüft](#geprüft-und-nicht-geprüft).

## Funktionen

- **Mehrere Konten je Anbieter.** Hinzufügen, benennen, entfernen. Jedes Konto hat ein eigenes, isoliertes Konfigurationsverzeichnis.
- **Konto je Agent.** Das Konto im Eingabefeld wählen, bevor ein Agent erstellt wird; laufende Agenten zeigen eine Pille mit Konto und Verbrauch (`work · 42 %`), über die man umstellt. Außerdem `/account <label>`, ein Agenten-Label oder `SWITCHBOARD_ACCOUNT`.
- **Standardkonto je Anbieter.** Neue Agenten starten dort. Der Standard ändert sich nie von allein.
- **Automatischer Wechsel bei Limit** („5-hour limit reached“ u. ä.), in einer Reihenfolge, die du festlegst.
- **Konten aus dem Auto-Wechsel nehmen.** Je Konto: *Nicht automatisch verwenden* (wird nie vom Wechsel gewählt, nur wenn du es ausdrücklich wählst) und *Als Standard sperren* (kann nie versehentlich Standard werden). Beispiel: Firmenkonto und privates Konto; ein Limit darf nicht still aufs Firmenkonto springen.
- **Privatsphäre-Schalter.** Adressen sind standardmäßig verborgen, siehe [Datenschutz](#datenschutz).
- **Verbrauch je Konto (Claude).** Balken für das 5-Stunden- und das Wochenlimit mit Reset-Zeit, gelesen ein Konto nach dem anderen, standardmäßig alle 10 Minuten (5–60). Bei Rate-Limits oder Fehlern bleibt der letzte Wert stehen und es wird seltener gefragt. Antigravity über `agy usage`, Codex über `codex app-server`; beide nutzen ihren eigenen Login, das Plugin liest dafür keinen Token.
- **Anmelden aus den Einstellungen.** *Sign in* startet den Login-Befehl des Anbieters (`claude auth login`, `codex login`, `agy login`) mit dem Login-Ordner des Kontos in einem Hintergrund-Terminal und zeigt es direkt in den Einstellungen: Der Browser öffnet die Login-Seite, dazu gibt es einen Link und ein Feld für den Code. Ohne Workspace wird stattdessen der Befehl kopiert.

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
- **Neuer Agent in der App:** Das Eingabefeld zeigt eine Auswahl *Account* (Standard plus deine Konten mit Verbrauch). Sie wird am Agenten gespeichert und beim Erstellen angewendet.
- **Laufender Agent:** Die Konto-Pille über dem Eingabefeld drücken und ein anderes Konto wählen, oder `/account` listet die Konten, `/account <label>` wählt eines, `/account default` hebt die Wahl auf. Die Sitzung eines untätigen Agenten wird sofort auf dem neuen Konto neu geöffnet; ein arbeitender Agent wechselt bei seiner nächsten Sitzung.
- **Label:** Ein Agenten-Label `switchboard.account=<label>` (z. B. `paseo run --label switchboard.account=work`) wird bei jedem Sitzungsstart gelesen, auch beim Erstellen (Paseo 0.22).

## Auto-Wechsel und Ausnahmeliste

Endet ein Zug mit einer Limit-Meldung, bekommt der Agent das nächste Konto der Reihenfolge. Regeln:

- Konten mit *Nicht automatisch verwenden* werden nie gewählt. Bleibt kein Konto übrig, passiert nichts.
- Das gerade erschöpfte Konto und bereits versuchte Konten werden übersprungen.
- Das Standardkonto wird durch einen Wechsel nie geändert.
- Mit *Continue on the new account at once* (Standard) wird die Sitzung sofort auf dem neuen Konto neu geöffnet und der Agent gebeten weiterzumachen; Claudes Gespräch wird mitgenommen, indem die Sitzungsdateien dieses Arbeitsverzeichnisses in den Ordner des neuen Kontos kopiert werden (nur fehlende oder neuere Dateien, nichts wird gelöscht). Aus: Das neue Konto gilt beim nächsten Sitzungsstart.
- Konten, die in einem Zeitfenster bei 100 % stehen, werden übersprungen.

Die Reihenfolge stellst du mit *Move up* ein; Konten ohne Platz folgen in der Reihenfolge des Anlegens. Die Funktion lässt sich im selben Bildschirm abschalten.

## Integration für andere Werkzeuge

Orchestrierer und Runner können Switchboard ohne Oberfläche nutzen. Der Vertrag ist auch im Repository agent-stack beschrieben (`contracts/accounts.md`).

**Umgebung eines neuen Agenten** (gelesen im Hook `agent.session_open`, vor dem Start des Anbieters entfernt):

| Variable | Wirkung |
| --- | --- |
| `SWITCHBOARD_ACCOUNT=<label>` | Der Agent startet auf diesem Konto (Label oder ID, ohne Groß-/Kleinschreibung). Die Wahl wird für den Agenten gemerkt, damit der Auto-Wechsel weiß, wo er läuft. Eine schon bestehende Zuweisung (per `/account` oder durch einen früheren Wechsel) gewinnt bei späteren Sitzungen. Unbekannte Labels fallen auf den Standard zurück. |
| `SWITCHBOARD_ALLOWED=<label,label>` | Der Auto-Wechsel dieses Agenten darf nur diese Konten nutzen, in der eingestellten Reihenfolge. *Nicht automatisch verwenden* gilt weiterhin. Unbekannte Labels werden ignoriert; ist keines bekannt oder keines übrig, wird nicht gewechselt. Ohne die Variable kommen alle erlaubten Konten in Frage. |

Beispiel: `paseo run --env SWITCHBOARD_ACCOUNT=work --env SWITCHBOARD_ALLOWED=work,spare ...`

**Agenten aus einem Agenten starten.** Paseos MCP-Tool `create_agent` nimmt Labels, aber keine Umgebung, also Labels nutzen:

```json
{ "title": "…", "provider": "claude/…", "initialPrompt": "…",
  "labels": { "switchboard.account": "auto", "switchboard.allowed": "work,spare" } }
```

- `switchboard.account`: ein Label wie `work`, oder `auto` für das freieste Konto: für den Auto-Wechsel erlaubt, nicht am Limit, geringster Verbrauch (unbekannter Verbrauch zählt als halb voll). Gewählt wird bei der ersten Sitzung, danach bleibt es.
- `switchboard.allowed`: wie `SWITCHBOARD_ALLOWED`, für den Auto-Wechsel und für `auto`.
- Per CLI: `paseo run --label switchboard.account=auto …` oder `--env SWITCHBOARD_ACCOUNT=auto`.

**Lesedatei.** Bei jeder Änderung schreibt Switchboard `<Paseo-Home>/switchboard/accounts.public.json` atomar:

```json
{
  "schema": 1,
  "accounts": [
    { "provider": "claude", "label": "work", "isDefault": true, "excludeFromAuto": false, "lockedAsDefault": false }
  ],
  "assignments": { "<agent id>": "work" }
}
```

Sie enthält nie Adressen, Organisationen, Verzeichnisse oder Konto-IDs. `assignments` listet Agenten mit fester Zuweisung (per `/account`, `SWITCHBOARD_ACCOUNT` oder Auto-Wechsel); alle anderen nutzen den Standard. Labels sind je Anbieter eindeutig, nicht anbieterübergreifend. `schema` ändert sich nur bei inkompatiblen Änderungen.

**Am Limit:** Endet ein Zug mit einer Limit-Meldung, wird der Agent dem nächsten Konto der Reihenfolge zugewiesen. Übersprungen werden sein aktuelles Konto, Konten mit *Nicht automatisch verwenden* und Konten außerhalb von `SWITCHBOARD_ALLOWED`. Das neue Konto gilt ab der nächsten Sitzung des Agenten; der laufende Prozess wird nicht neu gestartet. Der Standard ändert sich nie. `accounts.public.json` zeigt die neue Zuweisung sofort.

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
- **Verbrauchsabfrage (Claude, standardmäßig an):** Für den Live-Verbrauch liest das Plugin den Claude-Login-Token des Kontos (Schlüsselbund-Eintrag des Kontoordners unter macOS oder dessen `.credentials.json`) und schickt ihn nur an Anthropics Usage-Endpunkt (`api.anthropic.com/api/oauth/usage`). Der Token bleibt nur für diese eine Anfrage im Speicher; er wird nie gespeichert, protokolliert, erneuert oder zurückgeschrieben. Mit *Read usage live* aus zeigt das Plugin nur den von Claude Code selbst zwischengespeicherten Wert aus der `.claude.json` des Kontos.
- Sonst macht das Plugin keine Netzwerkanfragen und ändert dein globales `~/.claude` oder `~/.codex` nicht.
- Es setzt Umgebungsvariablen für neue Sitzungen (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, ...) und schreibt `accounts.public.json` (nur Labels und Schalter, siehe [Integration für andere Werkzeuge](#integration-für-andere-werkzeuge)).

## Bekannte Grenzen

- **Claude / Codex:** Die Trennung nutzt `CLAUDE_CONFIG_DIR` (plus `CLAUDE_SECURESTORAGE_CONFIG_DIR`) und `CODEX_HOME`. Unter macOS kann Claude eine Anmeldung im Schlüsselbund halten; ob die zweite Variable sie vollständig trennt, ist hier nicht geprüft.
- **Antigravity:** Die CLI hält standardmäßig nur eine Google-Anmeldung je Rechner (Eintrag in der Systemschlüsselverwaltung); Verzeichnisse je Konto sind ein offener Feature-Wunsch beim Hersteller. Das Plugin setzt `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` und ein eigenes `HOME`, einen von der Community berichteten Umweg. **Experimentell und ungeprüft;** er trennt die Konten womöglich nicht.
- **Laufenden Agenten umstellen** öffnet seine Sitzung neu, wenn er gerade nicht arbeitet; ein arbeitender Agent wechselt bei seiner nächsten Sitzung. Claudes Verlauf wird für das Arbeitsverzeichnis des Agenten kopiert; Gespräche von Codex und Antigravity werden noch nicht mitgenommen.
- **Limit-Erkennung** beruht auf dem Meldungstext und kann neue Formulierungen verpassen.
- **Verbrauch** gibt es nur für Claude. Ist der Token eines ungenutzten Kontos abgelaufen, erneuert das Plugin ihn nicht; dann steht der letzte Wert von Claude Code da, bis das Konto benutzt oder neu angemeldet wird.

## Geprüft und nicht geprüft

Nur mit erfundenen Konten getestet: alle Regeln zu Konten, Standard, Sperre, Ausnahmen, Reihenfolge und Wechsel (Unit-Tests); Wiederherstellung der Zustandsdatei; Datenschutz-Ausgaben; Laden des Plugins, RPC, Zustandsdatei und Umgebungsvariablen in einem getrennten Paseo-Daemon. Nicht mit echten Anmeldungen getestet: tatsächliche Trennung je Anbieter, echte Limit-Meldungen, Antigravity.

**`paseo run --env` (0.2.0, Paseo 0.13.2, getrenntes Paseo-Home mit eigenem Daemon, erfundene Konten `work` und `personal`, Standard `personal`):** `paseo run --provider claude --env SWITCHBOARD_ACCOUNT=work --env SWITCHBOARD_ALLOWED=work,personal ...` **kommt** beim Erstellen im Hook `agent.session_open` unter `request.env` an. Das Plugin protokollierte den Start auf `work`, wies den Agenten fest `work` zu, speicherte die erlaubte Liste, und `accounts.public.json` zeigte die Zuweisung. Der gestartete Claude-Prozess hatte `CLAUDE_CONFIG_DIR` und `CLAUDE_SECURESTORAGE_CONFIG_DIR` auf das Verzeichnis von `work` gesetzt und keine `SWITCHBOARD_*`-Variablen; er meldete „Not logged in“, wie bei einem leeren Kontoverzeichnis erwartet. Dort nicht geprüft: ein echtes Limit mit anschließendem Wechsel, eine wieder geöffnete Sitzung, Codex und Antigravity. Wird `paseo run` aus einem Paseo-Agenten heraus aufgerufen, vorher dessen `PASEO_*`-Variablen entfernen, sonst versucht es, den Workspace des Aufrufers zu nutzen.

**Wechsel in der Sitzung (Paseo 0.22.1, getrenntes Paseo-Home, erfundene Konten `a` und `b` mit erfundener Verlaufsdatei):** Nach dem Umstellen des Kontos und `reload()` wurde die Sitzung in einer halben Sekunde auf `b` neu geöffnet, und das Plugin kopierte die Sitzungsdateien des Arbeitsverzeichnisses von `a` nach `b`. Nicht geprüft: ein echtes Limit und ob Claude das kopierte Gespräch mit echtem Login tatsächlich fortsetzt.

**Wechsel aus dem Menü (gleicher Aufbau):** Der Wechsel auf dem Server meldete „Switched to a. Session reopened on the new account.“; nach der nächsten Nachricht lief der Claude-Prozess mit dem Ordner von Konto `a`.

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
