import { z } from "zod";

export const permissionRuleSchema = z.object({
  allow: z.array(z.string()).optional(),
  deny: z.array(z.string()).optional(),
});

export const claudeSettingsSchema = z.object({
  permissions: permissionRuleSchema.optional(),
  hooks: z.record(z.string(), z.unknown()).optional(),
});

export type PermissionRule = z.infer<typeof permissionRuleSchema>;
export type ClaudeSettingsInput = z.input<typeof claudeSettingsSchema>;
export type ClaudeSettings = z.infer<typeof claudeSettingsSchema>;
