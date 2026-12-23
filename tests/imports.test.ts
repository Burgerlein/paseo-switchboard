import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Paseo builds the plugin from a plain git checkout without node_modules. Only these packages are
// provided by the host; anything else (even a type-only import) fails the build.
const HOST = /^(@getpaseo\/plugin(\/.*)?|react|react-native|zod|node:.+)$/;
const roots = ["index.client.tsx", "index.server.ts", "client", "server", "shared"];

function files(p: string): string[] {
  try {
    return readdirSync(p, { withFileTypes: true }).flatMap((e) => files(join(p, e.name)));
  } catch {
    return /\.tsx?$/.test(p) ? [p] : [];
  }
}

describe("plugin imports", () => {
  it("only uses packages the Paseo host provides", () => {
    const bad: string[] = [];
    for (const f of roots.flatMap(files)) {
      for (const m of readFileSync(f, "utf8").matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+"([^".][^"]*)"/gms)) {
        if (!HOST.test(m[1])) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
