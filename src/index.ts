import type { Plugin, PluginInput } from "@opencode-ai/plugin";

import { claudeCompatConfigSchema } from "./config/schema.ts";
import {
  createChatMessageHandler,
  createEventHandler,
  createToolExecuteAfterHandler,
  createToolExecuteBeforeHandler,
} from "./hooks/index.ts";
import type { ClaudeCompatConfig } from "./types.ts";

export function createClaudeCompatPlugin(config: ClaudeCompatConfig): Plugin {
  const resolvedConfig = claudeCompatConfigSchema.parse(config);

  return async (input: PluginInput) => {
    if (!resolvedConfig.enabled) {
      return {
        config: async () => {
          return undefined;
        },
      };
    }

    return {
      config: async () => {
        return undefined;
      },
      event: createEventHandler(input.worktree),
      "chat.message": createChatMessageHandler(),
      "tool.execute.before": createToolExecuteBeforeHandler(input.worktree),
      "tool.execute.after": createToolExecuteAfterHandler(input.worktree),
    };
  };
}

export type { ClaudeCompatConfig, CommandDefinition, PermissionRule } from "./types.ts";
