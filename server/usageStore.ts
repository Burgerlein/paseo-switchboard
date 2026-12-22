import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { UsageReading } from "../shared/usage";

const FILE = "usage.json";

/** Last readings per account id. Labels, numbers and times only; no tokens or addresses. */
export async function loadUsage(dir: string): Promise<Record<string, UsageReading>> {
  try {
    const parsed = JSON.parse(await readFile(join(dir, FILE), "utf8")) as { readings?: Record<string, UsageReading> };
    return parsed.readings && typeof parsed.readings === "object" ? parsed.readings : {};
  } catch {
    return {};
  }
}

export async function saveUsage(dir: string, readings: Record<string, UsageReading>): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, FILE);
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify({ version: 1, readings }, null, 2), { mode: 0o600 });
  await rename(tmp, path);
}
