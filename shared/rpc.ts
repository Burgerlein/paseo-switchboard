import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { PROVIDERS } from "./types";

const provider = z.enum(PROVIDERS);

export const settings = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: z.object({
    privacy: z.enum(["hide", "mask", "full"]).default("hide"),
    autoSwitch: z.boolean().default(true),
    /** After a switch at a limit: reopen the session on the new account and continue at once. */
    continueAfterSwitch: z.boolean().default(true),
    /** Read usage live from the provider (Claude). Off: only Claude Code's own cached values. */
    usageLive: z.boolean().default(true),
    /** Minutes between automatic usage reads per account. */
    usageInterval: z.enum(["5", "10", "15", "30", "60"]).default("10"),
  }),
});

/** What the UI may see. Never contains raw addresses; identity text is already privacy-filtered. */
export const accountView = z.object({
  id: z.string(),
  provider,
  label: z.string(),
  identity: z.string(),
  isDefault: z.boolean(),
  excludeFromAuto: z.boolean(),
  lockedAsDefault: z.boolean(),
});
export const viewSchema = z.object({
  accounts: z.array(accountView),
  autoOrder: z.record(z.string(), z.array(z.string())),
  assignments: z.record(z.string(), z.string()),
  privacy: z.enum(["hide", "mask", "full"]),
  recovered: z.boolean(),
});
export type SwitchboardView = z.infer<typeof viewSchema>;

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add"), provider, label: z.string(), email: z.string().optional(), organization: z.string().optional(), excludeFromAuto: z.boolean().optional(), lockedAsDefault: z.boolean().optional() }),
  z.object({ type: z.literal("rename"), id: z.string(), label: z.string() }),
  z.object({ type: z.literal("remove"), id: z.string() }),
  z.object({ type: z.literal("setDefault"), provider, id: z.string().nullable() }),
  z.object({ type: z.literal("lock"), id: z.string(), value: z.boolean() }),
  z.object({ type: z.literal("exclude"), id: z.string(), value: z.boolean() }),
  z.object({ type: z.literal("order"), provider, ids: z.array(z.string()) }),
  z.object({ type: z.literal("assign"), agentId: z.string(), accountId: z.string().nullable() }),
]);
export type Action = z.infer<typeof actionSchema>;

export const stateRpc = defineRpc({ name: "switchboard.state", input: z.object({}), output: viewSchema });
export const actRpc = defineRpc({
  name: "switchboard.act",
  input: actionSchema,
  output: z.object({ ok: z.boolean(), error: z.string().optional(), view: viewSchema }),
});
const usageWindow = z.object({ id: z.string(), label: z.string(), usedPct: z.number(), resetsAt: z.string().nullable() });
export const usageReadingSchema = z.object({
  windows: z.array(usageWindow),
  measuredAt: z.string().nullable(),
  source: z.enum(["live", "cache"]).nullable(),
  note: z.string().nullable(),
  retryAt: z.string().nullable(),
  attemptedAt: z.string().nullable(),
  failures: z.number(),
  plan: z.string().nullable().optional(),
});
export const usageViewSchema = z.object({ readings: z.record(z.string(), usageReadingSchema) });
export type UsageView = z.infer<typeof usageViewSchema>;
export const usageRpc = defineRpc({ name: "switchboard.usage", input: z.object({}), output: usageViewSchema });
export const usageRefreshRpc = defineRpc({
  name: "switchboard.usage-refresh",
  input: z.object({ id: z.string().optional() }),
  output: usageViewSchema.extend({ message: z.string().nullable() }),
});
/** Command that opens the provider CLI with an account's isolated directory, to sign in. */
export const signInRpc = defineRpc({
  name: "switchboard.sign-in",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.boolean(), error: z.string().optional(), command: z.string(), args: z.array(z.string()), shell: z.string() }),
});

/** Whether the account's own login folder holds a sign-in (asks the provider CLI; no token is read). */
export const signInStatusRpc = defineRpc({
  name: "switchboard.sign-in-status",
  input: z.object({ id: z.string() }),
  output: z.object({ known: z.boolean(), loggedIn: z.boolean(), plan: z.string().nullable() }),
});

/** Switch an agent's account now: assign, reopen its session, continue if its last turn hit a limit. */
export const switchAgentRpc = defineRpc({
  name: "switchboard.switch-agent",
  input: z.object({ agentId: z.string(), accountId: z.string().nullable() }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

export const diagnosticsRpc = defineRpc({ name: "switchboard.diagnostics", input: z.object({}), output: z.object({ text: z.string() }) });
