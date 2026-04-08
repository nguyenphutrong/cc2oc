import type { Plugin } from "@opencode-ai/plugin";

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

  return async () => {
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
      event: createEventHandler(),
      "chat.message": createChatMessageHandler(),
      "tool.execute.before": createToolExecuteBeforeHandler(),
      "tool.execute.after": createToolExecuteAfterHandler(),
    };
  };
}

export type { ClaudeCompatConfig, CommandDefinition, PermissionRule } from "./types.ts";
