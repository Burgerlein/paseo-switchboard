import { describe, expect, it } from "vitest";
import { addAccount, assignAgent, emptyState, removeAccount, setAutoOrder, setDefault, setExcludeFromAuto } from "../shared/accounts";
import { nextForAgent, openSession, parseAllowed } from "../shared/selection";
import type { SwitchboardState } from "../shared/types";

const now = "2026-01-01T00:00:00Z";
const must = <T,>(r: { ok: boolean; value?: T; error?: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value as T;
};
/** Claude accounts a, b, c; default a. */
function abc(): SwitchboardState {
  let s = emptyState();
  for (const label of ["a", "b", "c"]) s = must(addAccount(s, { provider: "claude", label, baseDir: "/base", now }));
  return must(setDefault(s, "claude", "claude-a"));
}

describe("account chosen via SWITCHBOARD_ACCOUNT", () => {
  it("is remembered per agent and used by the limit switch", () => {
    const opened = openSession(abc(), "claude", "agent-1", { envRef: "b" });
    expect(opened.account?.label).toBe("b");
    expect(opened.state.assignments["agent-1"]).toBe("claude-b");
    // Limit on b with a excluded: the next account is c. Before the fix it was b itself,
    // because the agent counted as being on the default a.
    const s = must(setExcludeFromAuto(opened.state, "claude-a", true));
    expect(nextForAgent(s, "claude", "agent-1")?.label).toBe("c");
  });

  it("keeps an existing assignment (e.g. from an earlier switch) over the env", () => {
    const s = must(assignAgent(abc(), "agent-1", "claude-c"));
    const opened = openSession(s, "claude", "agent-1", { envRef: "b" });
    expect(opened.account?.label).toBe("c");
    expect(opened.state.assignments["agent-1"]).toBe("claude-c");
  });

  it("records nothing without env and ignores unknown labels", () => {
    expect(openSession(abc(), "claude", "agent-1", {}).state.assignments).toEqual({});
    const unknown = openSession(abc(), "claude", "agent-1", { envRef: "nope" });
    expect(unknown.account?.label).toBe("a");
    expect(unknown.state.assignments).toEqual({});
  });

  it("does not pin an account chosen via agent label", () => {
    const opened = openSession(abc(), "claude", "agent-1", { labelRef: "b" });
    expect(opened.account?.label).toBe("b");
    expect(opened.state.assignments).toEqual({});
    // The limit switch reads the label again and starts from b.
    expect(nextForAgent(opened.state, "claude", "agent-1", "b")?.label).toBe("a");
  });
});

describe("SWITCHBOARD_ALLOWED", () => {
  it("parses labels and ids per provider; unknown labels are dropped", () => {
    const s = abc();
    expect(parseAllowed(s, "claude", " c , A,nope")).toEqual(["claude-c", "claude-a"]);
    expect(parseAllowed(s, "claude", "nope")).toEqual([]);
    expect(parseAllowed(s, "claude", "")).toBeNull();
    expect(parseAllowed(s, "claude", undefined)).toBeNull();
  });

  it("is remembered per agent on session open", () => {
    const opened = openSession(abc(), "claude", "agent-1", { allowedRef: "b,c" });
    expect(opened.state.allowed["agent-1"]).toEqual(["claude-b", "claude-c"]);
  });

  it("limits the automatic switch to the listed accounts, in switch order", () => {
    let s = must(setAutoOrder(abc(), "claude", ["claude-c", "claude-b", "claude-a"]));
    s = openSession(s, "claude", "agent-1", { allowedRef: "a,b" }).state;
    // On default a; c comes first in the order but is not allowed.
    expect(nextForAgent(s, "claude", "agent-1")?.label).toBe("b");
  });

  it("still honours 'do not use automatically'", () => {
    let s = must(setExcludeFromAuto(abc(), "claude-b", true));
    s = openSession(s, "claude", "agent-1", { allowedRef: "a,b" }).state;
    expect(nextForAgent(s, "claude", "agent-1")).toBeNull();
  });

  it("does nothing when no listed label is known", () => {
    const s = openSession(abc(), "claude", "agent-1", { allowedRef: "nope" }).state;
    expect(nextForAgent(s, "claude", "agent-1")).toBeNull();
  });

  it("leaves other agents unchanged", () => {
    const s = openSession(abc(), "claude", "agent-1", { allowedRef: "a" }).state;
    expect(nextForAgent(s, "claude", "agent-2")?.label).toBe("b");
  });

  it("is cleaned up when an account is removed", () => {
    const s = openSession(abc(), "claude", "agent-1", { allowedRef: "a,b" }).state;
    expect(must(removeAccount(s, "claude-b")).allowed["agent-1"]).toEqual(["claude-a"]);
  });
});

describe("account chosen in the composer (agent metadata)", () => {
  it("is used and pinned like SWITCHBOARD_ACCOUNT", () => {
    const opened = openSession(abc(), "claude", "agent-1", { metaRef: "c" });
    expect(opened.account?.label).toBe("c");
    expect(opened.state.assignments["agent-1"]).toBe("claude-c");
  });
  it("the environment wins over metadata", () => {
    expect(openSession(abc(), "claude", "agent-1", { envRef: "b", metaRef: "c" }).account?.label).toBe("b");
  });
});
