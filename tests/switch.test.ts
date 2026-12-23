import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addAccount, emptyState, setDefault } from "../shared/accounts";
import { fullAccounts, isLimitError, nextForAgent } from "../shared/selection";
import { emptyReading, markLimited } from "../shared/usage";
import { claudeProjectSlug, matchesProject } from "../shared/claudeProjects";
import { carryClaudeHistory, carryFromAccounts, carrySession, missingSessionId } from "../server/claudeHistory";
import type { SwitchboardState } from "../shared/types";

const T0 = Date.parse("2026-01-01T12:00:00Z");
const must = <T,>(r: { ok: boolean; value?: T; error?: string }): T => { if (!r.ok) throw new Error(r.error); return r.value as T; };
function abc(): SwitchboardState {
  let s = emptyState();
  for (const label of ["a", "b", "c"]) s = must(addAccount(s, { provider: "claude", label, baseDir: "/base", now: "x" }));
  return must(setDefault(s, "claude", "claude-a"));
}

describe("switch only to a free account", () => {
  it("knows which accounts are at a limit right now", () => {
    const readings = {
      "claude-b": { windows: [{ usedPct: 100, resetsAt: "2026-01-01T15:00:00Z" }] },
      "claude-c": { windows: [{ usedPct: 100, resetsAt: "2026-01-01T11:00:00Z" }, { usedPct: 40, resetsAt: null }] },
    };
    expect(fullAccounts(readings, T0)).toEqual(["claude-b"]);
  });
  it("skips a full account and takes the next free one", () => {
    expect(nextForAgent(abc(), "claude", "agent-1", null, ["claude-b"])?.label).toBe("c");
    expect(nextForAgent(abc(), "claude", "agent-1", null, ["claude-b", "claude-c"])).toBeNull();
  });
});

describe("claude project folder", () => {
  it("follows Claude Code's naming", () => {
    expect(claudeProjectSlug("/Users/dev/my repo.v2")).toBe("-Users-dev-my-repo-v2");
    expect(matchesProject("-Users-dev-app", "/Users/dev/app")).toBe(true);
    expect(matchesProject("-Users-dev-app2", "/Users/dev/app")).toBe(false);
    const long = `/${"x".repeat(250)}`;
    expect(matchesProject(`${claudeProjectSlug(long).slice(0, 200)}-abc123`, long)).toBe(true);
  });
});

describe("carrying history to the new account", () => {
  const dirs: string[] = [];
  afterEach(async () => { for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }); });
  it("copies missing and newer session files of this project only, and never deletes", async () => {
    const root = await mkdtemp(join(tmpdir(), "sb-hist-")); dirs.push(root);
    const from = join(root, "claude-a"); const to = join(root, "claude-b");
    const cwd = "/work/app";
    const slug = claudeProjectSlug(cwd);
    await mkdir(join(from, "projects", slug, "sub"), { recursive: true });
    await mkdir(join(from, "projects", "-other"), { recursive: true });
    await mkdir(join(to, "projects", slug), { recursive: true });
    await writeFile(join(from, "projects", slug, "s1.jsonl"), "old-account s1");
    await writeFile(join(from, "projects", slug, "sub", "x.json"), "nested");
    await writeFile(join(from, "projects", slug, "s2.jsonl"), "old-account s2");
    await writeFile(join(from, "projects", "-other", "o.jsonl"), "other project");
    await writeFile(join(to, "projects", slug, "s2.jsonl"), "new-account s2 (newer)");
    await writeFile(join(to, "projects", slug, "keep.jsonl"), "only here");
    const past = new Date(T0 - 60_000);
    await utimes(join(from, "projects", slug, "s2.jsonl"), past, past);

    expect(await carryClaudeHistory(from, to, cwd)).toBe(2);
    expect(await readFile(join(to, "projects", slug, "s1.jsonl"), "utf8")).toBe("old-account s1");
    expect(await readFile(join(to, "projects", slug, "sub", "x.json"), "utf8")).toBe("nested");
    expect(await readFile(join(to, "projects", slug, "s2.jsonl"), "utf8")).toBe("new-account s2 (newer)");
    expect(await readFile(join(to, "projects", slug, "keep.jsonl"), "utf8")).toBe("only here");
    await expect(readFile(join(to, "projects", "-other", "o.jsonl"), "utf8")).rejects.toThrow();
  });
  it("does nothing when the old account has no history for this folder", async () => {
    const root = await mkdtemp(join(tmpdir(), "sb-hist-")); dirs.push(root);
    expect(await carryClaudeHistory(join(root, "a"), join(root, "b"), "/nowhere")).toBe(0);
  });
});

describe("limit notices", () => {
  it("recognises Claude's 5-hour notice by code and by text", () => {
    const msg = "You've hit your 5-hour limit · resets 6:30pm (Europe/Berlin)";
    expect(isLimitError({ message: msg, code: "rate_limit" })).toBe(true);
    expect(isLimitError({ message: msg })).toBe(true);
    expect(isLimitError({ message: "You've hit your weekly limit" })).toBe(true);
    expect(isLimitError({ message: "Not logged in · Please run /login", code: "authentication_failed" })).toBe(false);
  });
  it("marks the fullest window as full after a notice, even when the reading lagged", () => {
    const r = { ...emptyReading(), windows: [{ id: "five_hour", label: "5-hour", usedPct: 96, resetsAt: "2026-01-01T15:00:00Z" }, { id: "seven_day", label: "Weekly", usedPct: 61, resetsAt: null }] };
    const m = markLimited(r, T0);
    expect(m.windows.map((w) => w.usedPct)).toEqual([100, 61]);
    expect(fullAccounts({ x: m }, T0)).toEqual(["x"]);
    expect(markLimited(undefined, T0).windows[0].usedPct).toBe(100);
  });
});

describe("finding a conversation in another account", () => {
  const dirs: string[] = [];
  afterEach(async () => { for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }); });
  const ID = "932e8108-b806-4fc3-9dd2-2caee0f06f11";
  it("reads the session id from Claude's error", () => {
    expect(missingSessionId(`Claude Code returned an error result: No conversation found with session ID: ${ID} (Claude config dir: /x)`)).toBe(ID);
    expect(missingSessionId("You've hit your 5-hour limit")).toBeNull();
  });
  it("copies that session from whichever account has it", async () => {
    const root = await mkdtemp(join(tmpdir(), "sb-sess-")); dirs.push(root);
    const a = join(root, "a"); const b = join(root, "b"); const c = join(root, "c");
    await mkdir(join(b, "projects", "-work-app", ID), { recursive: true });
    await writeFile(join(b, "projects", "-work-app", `${ID}.jsonl`), "conversation");
    await writeFile(join(b, "projects", "-work-app", ID, "sub.jsonl"), "subagent");
    expect(await carrySession([a, b], c, ID)).toBe(true);
    expect(await readFile(join(c, "projects", "-work-app", `${ID}.jsonl`), "utf8")).toBe("conversation");
    expect(await readFile(join(c, "projects", "-work-app", ID, "sub.jsonl"), "utf8")).toBe("subagent");
    expect(await carrySession([a], c, "00000000-0000-0000-0000-000000000000")).toBe(false);
  });
  it("brings a folder's sessions over from all other accounts", async () => {
    const root = await mkdtemp(join(tmpdir(), "sb-all-")); dirs.push(root);
    const cwd = "/work/app"; const slug = claudeProjectSlug(cwd);
    const a = join(root, "a"); const b = join(root, "b"); const target = join(root, "t");
    await mkdir(join(a, "projects", slug), { recursive: true });
    await mkdir(join(b, "projects", slug), { recursive: true });
    await writeFile(join(a, "projects", slug, "1.jsonl"), "from a");
    await writeFile(join(b, "projects", slug, "2.jsonl"), "from b");
    expect(await carryFromAccounts([a, b, target], target, cwd)).toBe(2);
    expect((await readFile(join(target, "projects", slug, "1.jsonl"), "utf8"))).toBe("from a");
    expect((await readFile(join(target, "projects", slug, "2.jsonl"), "utf8"))).toBe("from b");
    expect(await carryFromAccounts([a, b], target, cwd)).toBe(0);
  });
});

describe("which window a limit notice means", () => {
  const r = { ...emptyReading(), windows: [{ id: "five_hour", label: "5-hour", usedPct: 13, resetsAt: null }, { id: "seven_day", label: "Weekly", usedPct: 60, resetsAt: null }] };
  it("marks the window the notice names, not the fullest one", () => {
    expect(markLimited(r, T0, "You've hit your 5-hour limit · resets 6:30pm").windows.map((w) => w.usedPct)).toEqual([100, 60]);
    expect(markLimited(r, T0, "You've hit your weekly limit").windows.map((w) => w.usedPct)).toEqual([13, 100]);
    expect(markLimited(r, T0, "usage limit reached").windows.map((w) => w.usedPct)).toEqual([13, 100]);
  });
});
