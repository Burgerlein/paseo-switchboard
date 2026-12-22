import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addAccount, assignAgent, emptyState, setDefault, setExcludeFromAuto } from "../shared/accounts";
import { toPublic } from "../shared/public";
import { PUBLIC_FILE, savePublic } from "../server/store";
import type { SwitchboardState } from "../shared/types";

const dirs: string[] = [];
afterEach(async () => { for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }); });
const must = <T,>(r: { ok: boolean; value?: T; error?: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value as T;
};

function sample(): SwitchboardState {
  let s = emptyState();
  s = must(addAccount(s, { provider: "claude", label: "work", identity: { email: "dev@example.com", organization: "Example Corp" }, baseDir: "/secret-base", now: "x" }));
  s = must(addAccount(s, { provider: "claude", label: "personal", identity: { email: "me@example.org" }, baseDir: "/secret-base", now: "x" }));
  s = must(addAccount(s, { provider: "codex", label: "work", identity: { email: "ops@example.net" }, baseDir: "/secret-base", now: "x" }));
  s = must(setDefault(s, "claude", "claude-work"));
  s = must(setExcludeFromAuto(s, "claude-personal", true));
  return must(assignAgent(s, "agent-1", "claude-personal"));
}

describe("accounts.public.json", () => {
  it("holds labels, switches and assignments by label", () => {
    expect(toPublic(sample())).toEqual({
      schema: 1,
      accounts: [
        { provider: "claude", label: "work", isDefault: true, excludeFromAuto: false, lockedAsDefault: false },
        { provider: "claude", label: "personal", isDefault: false, excludeFromAuto: true, lockedAsDefault: false },
        { provider: "codex", label: "work", isDefault: false, excludeFromAuto: false, lockedAsDefault: false },
      ],
      assignments: { "agent-1": "personal" },
    });
  });

  it("never contains addresses, organisations, directories or account ids", async () => {
    const d = await mkdtemp(join(tmpdir(), "sb-pub-"));
    dirs.push(d);
    await savePublic(d, sample());
    const text = await readFile(join(d, PUBLIC_FILE), "utf8");
    for (const secret of ["example.com", "example.org", "example.net", "@", "Example Corp", "secret-base", "claude-work", "claude-personal", "codex-work", "configDir", "identity"]) {
      expect(text).not.toContain(secret);
    }
    expect((await readdir(d)).some((n) => n.includes(".tmp-"))).toBe(false);
  });
});
