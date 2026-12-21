import { mkdtemp, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addAccount, emptyState } from "../shared/accounts";
import { loadState, saveState } from "../server/store";

const dirs: string[] = [];
async function tmp() { const d = await mkdtemp(join(tmpdir(), "sb-")); dirs.push(d); return d; }
afterEach(async () => { for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }); });

function withAccount(label: string) {
  const r = addAccount(emptyState(), { provider: "claude", label, baseDir: "/b", now: "x" });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

describe("store", () => {
  it("returns empty state when nothing exists", async () => {
    expect((await loadState(join(await tmp(), "none"))).state.accounts).toEqual([]);
  });
  it("round-trips and leaves no temp files", async () => {
    const d = await tmp();
    await saveState(d, withAccount("a"));
    expect((await loadState(d)).state.accounts[0].label).toBe("a");
    expect((await readdir(d)).some((n) => n.includes(".tmp-"))).toBe(false);
  });
  it("keeps rotating backups (max 5)", async () => {
    const d = await tmp();
    for (let i = 0; i < 9; i++) await saveState(d, withAccount(`a${i}`), 1000 + i);
    expect((await readdir(d)).filter((n) => n.includes(".bak.")).length).toBe(5);
  });
  it("recovers from a corrupt file using the newest backup", async () => {
    const d = await tmp();
    await saveState(d, withAccount("one"), 1);
    await saveState(d, withAccount("two"), 2);
    await writeFile(join(d, "state.json"), "{ broken");
    const r = await loadState(d);
    expect(r.recovered).toBe(true);
    expect(r.state.accounts[0].label).toBe("one");
  });
});
