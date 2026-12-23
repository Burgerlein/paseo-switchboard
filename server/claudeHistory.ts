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
