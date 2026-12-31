import { describe, expect, it } from "vitest";
import { addAccount, assignAgent, emptyState, setDefault, setExcludeFromAuto } from "../shared/accounts";
import { openSession, pickAuto } from "../shared/selection";
import { emptyReading, type UsageReading } from "../shared/usage";
import type { SwitchboardState } from "../shared/types";

const T0 = Date.parse("2026-01-01T12:00:00Z");
const must = <T,>(r: { ok: boolean; value?: T; error?: string }): T => { if (!r.ok) throw new Error(r.error); return r.value as T; };
function abc(): SwitchboardState {
  let s = emptyState();
  for (const label of ["a", "b", "c"]) s = must(addAccount(s, { provider: "claude", label, baseDir: "/base", now: "x" }));
  return must(setDefault(s, "claude", "claude-a"));
}
const at = (pct: number): UsageReading => ({ ...emptyReading(), windows: [{ id: "five_hour", label: "5-hour", usedPct: pct, resetsAt: "2026-01-01T15:00:00Z" }] });

describe("account \"auto\"", () => {
  it("picks the allowed account with the lowest usage", () => {
    const usage = { "claude-a": at(80), "claude-b": at(20), "claude-c": at(40) };
    expect(pickAuto(abc(), "claude", usage, T0)?.label).toBe("b");
  });
  it("skips manual-only and full accounts, and counts unknown usage as half full", () => {
    const s = must(setExcludeFromAuto(abc(), "claude-b", true));
    expect(pickAuto(s, "claude", { "claude-a": at(100), "claude-b": at(0) }, T0)?.label).toBe("c");
    expect(pickAuto(abc(), "claude", { "claude-a": at(60), "claude-b": at(55) }, T0)?.label).toBe("c");
  });
  it("respects an allowed list and returns null when nothing is left", () => {
    expect(pickAuto(abc(), "claude", { "claude-c": at(0) }, T0, ["claude-a", "claude-b"])?.label).toBe("a");
    expect(pickAuto(abc(), "claude", { "claude-a": at(100) }, T0, ["claude-a"])).toBeNull();
  });
  it("is pinned at the first session, from env, metadata or label", () => {
    const usage = { "claude-a": at(80), "claude-b": at(10), "claude-c": at(50) };
    for (const refs of [{ envRef: "auto" }, { metaRef: "auto" }, { labelRef: "AUTO" }]) {
      const o = openSession(abc(), "claude", "agent-1", { ...refs, usage, now: T0 });
      expect(o.account?.label).toBe("b");
      expect(o.state.assignments["agent-1"]).toBe("claude-b");
    }
  });
  it("does not hop on later sessions", () => {
    const s = must(assignAgent(abc(), "agent-1", "claude-c"));
    expect(openSession(s, "claude", "agent-1", { labelRef: "auto", usage: { "claude-b": at(0) }, now: T0 }).account?.label).toBe("c");
  });
  it("falls back to the default when no account qualifies", () => {
    const usage = { "claude-a": at(100), "claude-b": at(100), "claude-c": at(100) };
    const o = openSession(abc(), "claude", "agent-1", { envRef: "auto", usage, now: T0 });
    expect(o.account?.label).toBe("a");
    expect(o.state.assignments).toEqual({});
  });
  it("takes the allowed list from a label too", () => {
    const o = openSession(abc(), "claude", "agent-1", { allowedLabelRef: "b, c", labelRef: "auto", usage: { "claude-b": at(30), "claude-c": at(5) }, now: T0 });
    expect(o.state.allowed["agent-1"]).toEqual(["claude-b", "claude-c"]);
    expect(o.account?.label).toBe("c");
  });
});
