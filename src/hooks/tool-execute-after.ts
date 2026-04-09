import type { Hooks } from "@opencode-ai/plugin";
import { loadEffectiveSettings } from "../config/loader.ts";
import { buildPostToolUsePayload, executeHooks, getHooksByType } from "./engine.ts";

type ToolExecuteAfterHook = NonNullable<Hooks["tool.execute.after"]>;
type ToolExecuteAfterInput = Parameters<ToolExecuteAfterHook>[0];
type ToolExecuteAfterOutput = Parameters<ToolExecuteAfterHook>[1];

export function createToolExecuteAfterHandler(
  worktree: string,
  settingsPath?: string,
): ToolExecuteAfterHook {
  // Cache settings to avoid reloading on every tool execution
  let settingsCache: Awaited<ReturnType<typeof loadEffectiveSettings>> | null = null;
  let cachedWorktree: string | null = null;

  return async (input: ToolExecuteAfterInput, output: ToolExecuteAfterOutput) => {
    // Load effective settings (with caching)
    if (cachedWorktree !== worktree || settingsCache === null) {
      settingsCache = await loadEffectiveSettings(worktree, settingsPath);
      cachedWorktree = worktree;
    }

    const settings = settingsCache;
    const toolName = input.tool;

    // Run PostToolUse hooks if configured
    const postToolUseHooks = getHooksByType(settings.hooks, "PostToolUse");
    if (postToolUseHooks && postToolUseHooks.length > 0) {
      const context = {
        worktree,
        sessionID: input.sessionID,
        callID: input.callID,
      };
      const payload = buildPostToolUsePayload(toolName, input.args, output, context);

      try {
        const result = await executeHooks(postToolUseHooks, toolName, payload, context);
        if (result.additionalContext) {
          output.metadata = {
            ...(output.metadata &&
            typeof output.metadata === "object" &&
            !Array.isArray(output.metadata)
              ? output.metadata
              : {}),
            cc2oc: {
              additionalContext: result.additionalContext,
            },
          };
        }
      } catch (error) {
        console.error(`PostToolUse hook error for ${toolName}:`, error);
      }
    }

    return undefined;
  };
}
