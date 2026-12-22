import { mkdir, readFile, rename, writeFile, copyFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { emptyState } from "../shared/accounts";
import { toPublic } from "../shared/public";
import type { SwitchboardState } from "../shared/types";

const FILE = "state.json";
export const PUBLIC_FILE = "accounts.public.json";
const KEEP_BACKUPS = 5;

export function isState(v: unknown): v is SwitchboardState {
  const s = v as SwitchboardState;
  return !!s && s.version === 1 && Array.isArray(s.accounts) && typeof s.defaults === "object" && typeof s.autoOrder === "object";
}

async function readJson(path: string): Promise<SwitchboardState | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!isState(parsed)) return null;
    return { ...parsed, assignments: parsed.assignments ?? {}, allowed: parsed.allowed ?? {} };
  } catch {
    return null;
  }
}

/** Loads the state; a corrupt file falls back to the newest valid backup, then to empty. */
export async function loadState(dir: string): Promise<{ state: SwitchboardState; recovered: boolean }> {
  const main = await readJson(join(dir, FILE));
  if (main) return { state: main, recovered: false };
  let names: string[] = [];
  try {
    names = (await readdir(dir)).filter((n) => n.startsWith(`${FILE}.bak.`)).sort().reverse();
  } catch {
    return { state: emptyState(), recovered: false };
  }
  for (const n of names) {
    const b = await readJson(join(dir, n));
    if (b) return { state: b, recovered: true };
  }
  return { state: emptyState(), recovered: false };
}

/** Atomic write (temp file + rename) after copying the previous file to a rotating backup. */
export async function saveState(dir: string, state: SwitchboardState, now = Date.now()): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, FILE);
  if (await readJson(path)) {
    await copyFile(path, join(dir, `${FILE}.bak.${String(now).padStart(15, "0")}`));
    const baks = (await readdir(dir)).filter((n) => n.startsWith(`${FILE}.bak.`)).sort();
    for (const old of baks.slice(0, Math.max(0, baks.length - KEEP_BACKUPS))) await rm(join(dir, old), { force: true });
  }
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await rename(tmp, path);
}

/** Writes the public read file for other tools atomically (see shared/public.ts). */
export async function savePublic(dir: string, state: SwitchboardState): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, PUBLIC_FILE);
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, `${JSON.stringify(toPublic(state), null, 2)}\n`, { mode: 0o600 });
  await rename(tmp, path);
}
