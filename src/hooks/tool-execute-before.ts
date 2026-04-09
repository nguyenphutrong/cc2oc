import type { Hooks } from "@opencode-ai/plugin";
import { isToolAllowed } from "../config/permissions.ts";
import { loadEffectiveSettings } from "../config/loader.ts";
import { buildPreToolUsePayload, executeHooks, getHooksByType, type HookResult } from "./engine.ts";

type ToolExecuteBeforeHook = NonNullable<Hooks["tool.execute.before"]>;
type ToolExecuteBeforeInput = Parameters<ToolExecuteBeforeHook>[0];
type ToolExecuteBeforeOutput = Parameters<ToolExecuteBeforeHook>[1];

export function createToolExecuteBeforeHandler(
  worktree: string,
  settingsPath?: string,
): ToolExecuteBeforeHook {
  // Cache settings to avoid reloading on every tool execution
  let settingsCache: Awaited<ReturnType<typeof loadEffectiveSettings>> | null = null;
  let cachedWorktree: string | null = null;

  return async (input: ToolExecuteBeforeInput, output: ToolExecuteBeforeOutput) => {
    // Load effective settings (with caching)
    if (cachedWorktree !== worktree || settingsCache === null) {
      settingsCache = await loadEffectiveSettings(worktree, settingsPath);
      cachedWorktree = worktree;
    }

    const settings = settingsCache;
    const toolName = input.tool;

    // Check permissions first
    if (!isToolAllowed(toolName, settings.permissions)) {
      throw new Error(
        `Tool "${toolName}" is not permitted by Claude settings. ` +
          `Check your .claude/settings.json permissions configuration.`,
      );
    }

    // Run PreToolUse hooks if configured
    const preToolUseHooks = getHooksByType(settings.hooks, "PreToolUse");
    if (preToolUseHooks && preToolUseHooks.length > 0) {
      const context = {
        worktree,
        sessionID: input.sessionID,
        callID: input.callID,
      };
      const payload = buildPreToolUsePayload(toolName, output.args, context);

      const result: HookResult = await executeHooks(preToolUseHooks, toolName, payload, context);

      // Handle hook results
      if (result.deny) {
        throw new Error(result.error || `Tool "${toolName}" execution blocked by PreToolUse hook`);
      }

      if (result.ask) {
        throw new Error(
          `PreToolUse hook requires confirmation: ${result.message || "Please review before proceeding"}`,
        );
      }

      if (!result.success) {
        throw new Error(result.error || `PreToolUse hook failed for tool "${toolName}"`);
      }

      // Apply updated input if provided
      if (result.updatedInput) {
        output.args = { ...output.args, ...result.updatedInput };
      }
    }

    return undefined;
  };
}
