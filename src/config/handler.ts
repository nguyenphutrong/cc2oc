import type { Config } from "@opencode-ai/plugin";

import { loadClaudeCommands, toOpenCodeCommands } from "../loaders/command-loader.ts";
import type { ClaudeCompatConfig } from "../types.ts";

export function createConfigHandler(config: ClaudeCompatConfig, worktree: string) {
  return async (input: Config): Promise<void> => {
    const commands = await loadClaudeCommands({
      worktree,
      commandsPath: config.commandsPath,
    });

    if (commands.length > 0) {
      input.command = {
        ...input.command,
        ...toOpenCodeCommands(commands),
      };
    }
  };
}
