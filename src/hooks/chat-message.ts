import type { Hooks } from "@opencode-ai/plugin";

type ChatMessageHook = NonNullable<Hooks["chat.message"]>;

export function createChatMessageHandler(): ChatMessageHook {
  return async () => {
    return undefined;
  };
}
