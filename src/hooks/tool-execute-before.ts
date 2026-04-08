import type { Hooks } from "@opencode-ai/plugin";

type ToolExecuteBeforeHook = NonNullable<Hooks["tool.execute.before"]>;

export function createToolExecuteBeforeHandler(): ToolExecuteBeforeHook {
  return async () => {
    return undefined;
  };
}
