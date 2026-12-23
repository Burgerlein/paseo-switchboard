import type { UsageWindow } from "./usage";

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function iso(v: unknown): string | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = typeof v === "number" ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function pct(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const m = v.trim().match(/^(\d{1,3}(?:\.\d+)?)\s*%?$/);
    if (m) return Number(m[1]);
  }
  return null;
}

/** "<group>\t<Weekly|Five Hour> Limit Remaining\t<n>%\t<reset>" lines (the CLI's /usage table). */
function fromTable(text: string): UsageWindow[] {
  const out = new Map<string, UsageWindow>();
  for (const line of text.split("\n")) {
    const [group, period, remaining, reset] = line.trim().split("\t");
    const span = /weekly/i.test(period ?? "") ? "Weekly" : /five hour|5[- ]?hour/i.test(period ?? "") ? "5-hour" : null;
    const left = pct(remaining);
    if (!group || !span || left === null || left > 100 || !/remaining/i.test(period ?? "")) continue;
    const id = `agy-${slug(group)}-${slug(span)}`;
    out.set(id, { id, label: `${span} · ${group}`, usedPct: 100 - left, resetsAt: iso(reset) });
  }
  return [...out.values()];
}

const USED = ["usedPercent", "used_percent", "percentUsed", "percent_used", "utilization", "usage_percent"];
const LEFT = ["remainingPercent", "remaining_percent", "percentRemaining", "percent_remaining"];
const FRACTION_LEFT = ["remainingFraction", "remaining_fraction"];
const NAME = ["label", "name", "displayName", "display_name", "model", "group", "bucket"];
const PERIOD = ["window", "period", "interval", "limitType", "limit_type", "type"];
const RESET = ["resetsAt", "resets_at", "resetAt", "reset_at", "resetTime", "reset_time"];

function pick(o: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) if (k in o) return o[k];
  return undefined;
}

/** Any objects in a JSON answer that carry a percentage and look like a quota. */
function fromJson(node: unknown, out: UsageWindow[], path: string[] = []): void {
  if (Array.isArray(node)) { node.forEach((n, i) => fromJson(n, out, [...path, String(i)])); return; }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  let used = pct(pick(o, USED));
  if (used === null) { const l = pct(pick(o, LEFT)); if (l !== null) used = 100 - l; }
  if (used === null) { const f = pick(o, FRACTION_LEFT); if (typeof f === "number") used = 100 - f * 100; }
  if (used !== null && used >= 0 && used <= 1000) {
    const name = [pick(o, NAME), pick(o, PERIOD)].filter((v): v is string => typeof v === "string").join(" · ") || path.filter((p) => !/^\d+$/.test(p)).slice(-2).join(" · ") || "Quota";
    out.push({ id: `agy-${slug(name) || out.length}`, label: name, usedPct: used, resetsAt: iso(pick(o, RESET)) });
    return;
  }
  for (const [k, v] of Object.entries(o)) fromJson(v, out, [...path, k]);
}

/** Windows from `agy usage --json` (or its text form); [] when the answer is not understood. */
export function parseAgyUsage(output: string): UsageWindow[] {
  let body: unknown;
  try { body = JSON.parse(output); } catch { return fromTable(output); }
  if (body && typeof body === "object" && typeof (body as { response?: unknown }).response === "string") {
    const t = fromTable((body as { response: string }).response);
    if (t.length) return t;
  }
  const out: UsageWindow[] = [];
  fromJson(body, out);
  const seen = new Set<string>();
  return out.filter((w) => (seen.has(w.id) ? false : (seen.add(w.id), true)));
}

/** Keys only (no values), to report an unknown answer without leaking anything. */
export function jsonShape(output: string, depth = 3): string {
  const walk = (n: unknown, d: number): unknown => {
    if (Array.isArray(n)) return n.length ? [walk(n[0], d - 1)] : [];
    if (n && typeof n === "object") return d <= 0 ? "{…}" : Object.fromEntries(Object.keys(n).map((k) => [k, walk((n as Record<string, unknown>)[k], d - 1)]));
    return typeof n;
  };
  try { return JSON.stringify(walk(JSON.parse(output), depth)); } catch { return `text, ${output.split("\n").length} lines`; }
}

/** "Google AI Pro" from `Signed in as … (Google AI Pro).` or a plan field. */
export function agyPlan(output: string): string | null {
  const m = output.match(/signed in as [^\s(]+ \(([^)]+)\)/i);
  if (m) return m[1];
  try {
    const j = JSON.parse(output) as Record<string, unknown>;
    for (const k of ["plan", "tier", "subscription", "planName", "plan_name"]) if (typeof j[k] === "string") return j[k] as string;
  } catch { /* not JSON */ }
  return null;
}
