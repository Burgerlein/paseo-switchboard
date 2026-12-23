import { cp, mkdir, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { matchesProject } from "../shared/claudeProjects";

/**
 * Copies one working directory's Claude sessions from the old account's folder to the new one, so
 * a reopened session can resume its conversation after an account switch. Only files that are
 * missing or older at the target are written; nothing is deleted, and logins are not touched.
 * Returns the number of files copied.
 */
export async function carryClaudeHistory(fromDir: string, toDir: string, cwd: string): Promise<number> {
  const fromProjects = join(fromDir, "projects");
  const folder = (await readdir(fromProjects).catch(() => [] as string[])).find((f) => matchesProject(f, cwd));
  if (!folder) return 0;
  const src = join(fromProjects, folder);
  const dst = join(toDir, "projects", folder);
  await mkdir(dst, { recursive: true, mode: 0o700 });
  let copied = 0;
  await cp(src, dst, {
    recursive: true,
    force: true,
    filter: async (from, to) => {
      const [a, b] = await Promise.all([stat(from).catch(() => null), stat(to).catch(() => null)]);
      if (!a) return false;
      if (a.isDirectory()) return true;
      const take = !b || a.mtimeMs > b.mtimeMs;
      if (take) copied += 1;
      return take;
    },
  });
  return copied;
}

/**
 * Brings this working directory's sessions from every other account into `toDir`, so a session
 * resumes whichever account wrote it last. Returns the number of files copied.
 */
export async function carryFromAccounts(fromDirs: readonly string[], toDir: string, cwd: string): Promise<number> {
  let copied = 0;
  for (const from of fromDirs) {
    if (from === toDir) continue;
    copied += await carryClaudeHistory(from, toDir, cwd).catch(() => 0);
  }
  return copied;
}

/** Session id from Claude's "No conversation found with session ID: …" error, if it is one. */
export function missingSessionId(message: string): string | null {
  return message.match(/no conversation found with session id:?\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1] ?? null;
}

/** Copies one session (by id) from whichever account has it into `toDir`; true when copied. */
export async function carrySession(fromDirs: readonly string[], toDir: string, sessionId: string): Promise<boolean> {
  for (const from of fromDirs) {
    if (from === toDir) continue;
    const projects = join(from, "projects");
    for (const folder of await readdir(projects).catch(() => [] as string[])) {
      const file = join(projects, folder, `${sessionId}.jsonl`);
      if (!(await stat(file).catch(() => null))) continue;
      const dst = join(toDir, "projects", folder);
      await mkdir(dst, { recursive: true, mode: 0o700 });
      await cp(file, join(dst, `${sessionId}.jsonl`), { force: true });
      // Subagent and tool files Claude keeps next to the session, if any.
      const side = join(projects, folder, sessionId);
      if (await stat(side).catch(() => null)) await cp(side, join(dst, sessionId), { recursive: true, force: true });
      return true;
    }
  }
  return false;
}
