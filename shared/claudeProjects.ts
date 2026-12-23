/** Claude Code's folder name for a working directory under `<config dir>/projects/` (as in Claude Code 2.1). */
export function claudeProjectSlug(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

/** Long paths are cut at 200 characters plus a hash Claude computes itself; match by that prefix. */
export function matchesProject(folder: string, cwd: string): boolean {
  const slug = claudeProjectSlug(cwd);
  return slug.length <= 200 ? folder === slug : folder.startsWith(`${slug.slice(0, 200)}-`);
}
