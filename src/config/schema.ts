import { z } from "zod";

export const claudeCompatConfigSchema = z.object({
  enabled: z.boolean(),
  settingsPath: z.string().optional(),
  commandsPath: z.string().optional(),
  mcpsPath: z.string().optional(),
});

export type ClaudeCompatConfigInput = z.input<typeof claudeCompatConfigSchema>;
