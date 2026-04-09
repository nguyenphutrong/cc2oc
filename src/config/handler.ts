import type { Config } from "@opencode-ai/plugin";

import { loadClaudeCommands, toOpenCodeCommands } from "../loaders/command-loader.ts";
import { loadClaudeMcpConfig } from "../loaders/mcp-loader.ts";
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

    const mcps = await loadClaudeMcpConfig(worktree, config.mcpsPath);
    if (Object.keys(mcps).length > 0) {
      input.mcp = {
        ...input.mcp,
        ...mcps,
      };
    }
  };
}
