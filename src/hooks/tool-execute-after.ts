import type { Hooks } from "@opencode-ai/plugin";

type ToolExecuteAfterHook = NonNullable<Hooks["tool.execute.after"]>;

export function createToolExecuteAfterHandler(): ToolExecuteAfterHook {
  return async () => {
    return undefined;
  };
}
