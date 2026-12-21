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
export const diagnosticsRpc = defineRpc({ name: "switchboard.diagnostics", input: z.object({}), output: z.object({ text: z.string() }) });
