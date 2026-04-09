import { z } from "zod";

export const permissionRuleSchema = z.object({
  allow: z.array(z.string()).optional(),
  deny: z.array(z.string()).optional(),
});

// Hook matcher schema - matches events based on tool name or pattern
export const hookMatcherSchema = z.object({
  tool: z.string().optional(),
  pattern: z.string().optional(),
});

export const hookMatcherInputSchema = z.union([z.string(), hookMatcherSchema]);

// Command hook action schema
export const commandHookSchema = z.object({
  type: z.literal("command"),
  command: z.string(),
});

// HTTP hook action schema
export const httpHookSchema = z.object({
  type: z.literal("http"),
  url: z.string(),
  headers: z.record(z.string(), z.string()).optional(),
  allowedEnvVars: z.array(z.string()).optional(),
  timeout: z.number().optional(),
});

// Hook action schema (union)
export const hookActionSchema = z.union([commandHookSchema, httpHookSchema]);

// Hook event configuration schema
export const hookEventSchema = z.object({
  matcher: hookMatcherInputSchema.optional(),
  pattern: z.string().optional(),
  hooks: z.array(hookActionSchema),
});

// Hooks configuration schema
export const hooksConfigSchema = z.object({
  PreToolUse: z.array(hookEventSchema).optional(),
  PostToolUse: z.array(hookEventSchema).optional(),
  Notification: z.array(hookEventSchema).optional(),
  Stop: z.array(hookEventSchema).optional(),
});

export const claudeSettingsSchema = z.object({
  permissions: permissionRuleSchema.optional(),
  hooks: hooksConfigSchema.optional(),
});

export type PermissionRule = z.infer<typeof permissionRuleSchema>;
export type HookMatcher = z.infer<typeof hookMatcherSchema>;
export type HookMatcherInput = z.infer<typeof hookMatcherInputSchema>;
export type CommandHook = z.infer<typeof commandHookSchema>;
export type HttpHook = z.infer<typeof httpHookSchema>;
export type HookAction = z.infer<typeof hookActionSchema>;
export type HookEvent = z.infer<typeof hookEventSchema>;
export type HooksConfig = z.infer<typeof hooksConfigSchema>;
export type ClaudeSettingsInput = z.input<typeof claudeSettingsSchema>;
export type ClaudeSettings = z.infer<typeof claudeSettingsSchema>;
