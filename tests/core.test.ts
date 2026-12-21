import { describe, expect, it } from "vitest";
import {
  addAccount, emptyState, removeAccount, setAutoOrder, setDefault, setExcludeFromAuto, setLockedAsDefault, renameAccount,
} from "../shared/accounts";
import { isLimitMessage, pickNextAccount, resolveAccount } from "../shared/selection";
import type { Provider, SwitchboardState } from "../shared/types";

const now = "2026-01-01T00:00:00Z";
function add(s: SwitchboardState, provider: Provider, label: string, extra: object = {}): SwitchboardState {
  const r = addAccount(s, { provider, label, baseDir: "/base", now, ...extra });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const must = <T,>(r: { ok: boolean; value?: T; error?: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value as T;
};

describe("accounts", () => {
  it("gives each account its own directory and id", () => {
    const s = add(add(emptyState(), "claude", "work"), "claude", "personal");
    expect(s.accounts.map((a) => a.configDir)).toEqual(["/base/claude-work", "/base/claude-personal"]);
  });
  it("rejects duplicate labels per provider but allows them across providers", () => {
    const s = add(emptyState(), "claude", "work");
    expect(addAccount(s, { provider: "claude", label: "Work", baseDir: "/b", now }).ok).toBe(false);
    expect(addAccount(s, { provider: "codex", label: "work", baseDir: "/b", now }).ok).toBe(true);
  });
  it("detects duplicate logins without echoing the address", () => {
    const s = add(emptyState(), "claude", "a", { identity: { email: "user@example.com" } });
    const r = addAccount(s, { provider: "claude", label: "b", identity: { email: " User@Example.com" }, baseDir: "/b", now });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("example.com");
  });
  it("removing an account clears default and order", () => {
    let s = add(add(emptyState(), "claude", "a"), "claude", "b");
    s = must(setDefault(s, "claude", "claude-a"));
    s = must(setAutoOrder(s, "claude", ["claude-a", "claude-b"]));
    s = must(removeAccount(s, "claude-a"));
    expect(s.defaults.claude).toBeUndefined();
    expect(s.autoOrder.claude).toEqual(["claude-b"]);
  });
  it("renames with the same uniqueness rule", () => {
    const s = add(add(emptyState(), "claude", "a"), "claude", "b");
    expect(renameAccount(s, "claude-a", "B").ok).toBe(false);
    expect(must(renameAccount(s, "claude-a", "main")).accounts[0].label).toBe("main");
  });
});

describe("default and lock", () => {
  it("refuses a locked account as default", () => {
    const s = add(emptyState(), "claude", "work", { lockedAsDefault: true });
    expect(setDefault(s, "claude", "claude-work").ok).toBe(false);
  });
  it("locking the current default unsets it", () => {
    let s = add(emptyState(), "claude", "work");
    s = must(setDefault(s, "claude", "claude-work"));
    s = must(setLockedAsDefault(s, "claude-work", true));
    expect(s.defaults.claude).toBeUndefined();
  });
  it("refuses a default of another provider", () => {
    const s = add(emptyState(), "codex", "x");
    expect(setDefault(s, "claude", "codex-x").ok).toBe(false);
  });
});

describe("resolveAccount", () => {
  let s = add(add(emptyState(), "claude", "personal"), "claude", "work", { excludeFromAuto: true, lockedAsDefault: true });
  s = must(setDefault(s, "claude", "claude-personal"));
  it("uses the default for new agents", () => expect(resolveAccount(s, "claude")?.label).toBe("personal"));
  it("honours an explicit choice even if excluded and locked", () =>
    expect(resolveAccount(s, "claude", "claude-work")?.label).toBe("work"));
  it("ignores a requested account of another provider", () =>
    expect(resolveAccount(s, "codex", "claude-work")).toBeNull());
  it("returns null without default (provider's own login)", () =>
    expect(resolveAccount(emptyState(), "claude")).toBeNull());
  it("never changes the default by itself", () => {
    const before = JSON.stringify(s);
    resolveAccount(s, "claude", "claude-work");
    pickNextAccount(s, "claude", "claude-personal");
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe("auto switch", () => {
  const base = () => add(add(add(emptyState(), "claude", "a"), "claude", "b"), "claude", "c");
  it("follows the configured order and skips the current account", () => {
    const s = must(setAutoOrder(base(), "claude", ["claude-c", "claude-a", "claude-b"]));
    expect(pickNextAccount(s, "claude", "claude-c")?.id).toBe("claude-a");
  });
  it("skips exhausted accounts", () => {
    expect(pickNextAccount(base(), "claude", "claude-a", ["claude-b"])?.id).toBe("claude-c");
  });
  it("never picks an excluded account, even as the only candidate", () => {
    let s = must(setExcludeFromAuto(base(), "claude-b", true));
    expect(pickNextAccount(s, "claude", "claude-a", ["claude-c"])).toBeNull();
    s = must(setAutoOrder(s, "claude", ["claude-b", "claude-c"]));
    expect(pickNextAccount(s, "claude", "claude-a")?.id).toBe("claude-c");
  });
  it("returns null when everything is exhausted", () => {
    expect(pickNextAccount(base(), "claude", "claude-a", ["claude-b", "claude-c"])).toBeNull();
  });
  it("only considers the same provider", () => {
    const s = add(base(), "codex", "x");
    expect(pickNextAccount(s, "claude", "claude-a", ["claude-b", "claude-c"])).toBeNull();
  });
});

describe("limit detection", () => {
  it.each(["5-hour limit reached ∙ resets 3pm", "You've hit your usage limit", "Usage limit reached", "quota exceeded"])(
    "detects %s", (t) => expect(isLimitMessage(t)).toBe(true));
  it.each(["Compiled successfully", "limit the scope of this change"])("ignores %s", (t) =>
    expect(isLimitMessage(t)).toBe(false));
});

import { assignAgent } from "../shared/accounts";
import { resolveForAgent } from "../shared/selection";

describe("per-agent choice", () => {
  let s = add(add(emptyState(), "claude", "personal"), "claude", "work", { excludeFromAuto: true });
  s = must(setDefault(s, "claude", "claude-personal"));
  it("pinned assignment wins over label and default", () => {
    const p = must(assignAgent(s, "agent-1", "claude-work"));
    expect(resolveForAgent(p, "claude", "agent-1", "personal")?.label).toBe("work");
  });
  it("label (by name or id) is used when not pinned", () => {
    expect(resolveForAgent(s, "claude", "a", "WORK")?.id).toBe("claude-work");
    expect(resolveForAgent(s, "claude", "a", "claude-work")?.id).toBe("claude-work");
  });
  it("falls back to default, then to the provider login", () => {
    expect(resolveForAgent(s, "claude", "a", "nope")?.label).toBe("personal");
    expect(resolveForAgent(emptyState(), "claude", "a")).toBeNull();
  });
  it("releases an agent and drops assignments of removed accounts", () => {
    let p = must(assignAgent(s, "agent-1", "claude-work"));
    p = must(removeAccount(p, "claude-work"));
    expect(p.assignments).toEqual({});
    expect(must(assignAgent(must(assignAgent(s, "x", "claude-work")), "x", null)).assignments).toEqual({});
  });
});
