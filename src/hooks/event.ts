import type { Hooks } from "@opencode-ai/plugin";

type EventHook = NonNullable<Hooks["event"]>;

export function createEventHandler(): EventHook {
  return async () => {
    return undefined;
  };
}
