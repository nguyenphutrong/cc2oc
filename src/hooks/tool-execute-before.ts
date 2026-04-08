import type { Hooks } from "@opencode-ai/plugin";
import { isToolAllowed } from "../config/permissions.ts";
import { loadEffectiveSettings } from "../config/loader.ts";

type ToolExecuteBeforeHook = NonNullable<Hooks["tool.execute.before"]>;
type ToolExecuteBeforeInput = Parameters<ToolExecuteBeforeHook>[0];

export function createToolExecuteBeforeHandler(worktree: string): ToolExecuteBeforeHook {
  // Cache settings to avoid reloading on every tool execution
  let settingsCache: Awaited<ReturnType<typeof loadEffectiveSettings>> | null = null;
  let cachedWorktree: string | null = null;

  return async (input: ToolExecuteBeforeInput) => {
    // Load effective settings (with caching)
    if (cachedWorktree !== worktree || settingsCache === null) {
      settingsCache = await loadEffectiveSettings(worktree);
      cachedWorktree = worktree;
    }

    const settings = settingsCache;
    const toolName = input.tool;

    // Check permissions
    if (!isToolAllowed(toolName, settings.permissions)) {
      throw new Error(
        `Tool "${toolName}" is not permitted by Claude settings. ` +
          `Check your .claude/settings.json permissions configuration.`,
      );
    }

    return undefined;
  };
}
