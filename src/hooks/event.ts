import type { Hooks } from "@opencode-ai/plugin";
import type { Event, EventSessionIdle } from "@opencode-ai/sdk";
import { loadEffectiveSettings } from "../config/loader.ts";
import {
  buildNotificationPayload,
  buildStopPayload,
  executeHooks,
  getSessionIDFromIdleEvent,
  getHooksByType,
} from "./engine.ts";

type EventHook = NonNullable<Hooks["event"]>;
type EventInput = Parameters<EventHook>[0];

export function createEventHandler(worktree: string, settingsPath?: string): EventHook {
  let settingsCache: Awaited<ReturnType<typeof loadEffectiveSettings>> | null = null;
  let cachedWorktree: string | null = null;
  const stopHookState = new Map<string, boolean>();

  return async (input: EventInput) => {
    // Load effective settings (with caching)
    if (cachedWorktree !== worktree || settingsCache === null) {
      settingsCache = await loadEffectiveSettings(worktree, settingsPath);
      cachedWorktree = worktree;
    }

    const settings = settingsCache;
    const event = input.event as Event;

    if (event.type === "session.idle") {
      const idleEvent = event as EventSessionIdle;
      const sessionID = getSessionIDFromIdleEvent(idleEvent);
      const notificationHooks = getHooksByType(settings.hooks, "Notification");
      if (notificationHooks && notificationHooks.length > 0) {
        const context = {
          worktree,
          sessionID,
        };
        const payload = buildNotificationPayload("session.idle", sessionID, worktree);

        try {
          await executeHooks(notificationHooks, "session.idle", payload, context);
        } catch (error) {
          console.error("Notification hook error:", error);
        }
      }

      const stopHooks = getHooksByType(settings.hooks, "Stop");
      if (stopHooks && stopHooks.length > 0) {
        const context = {
          worktree,
          sessionID,
        };
        const payload = buildStopPayload(
          sessionID,
          worktree,
          stopHookState.get(sessionID) ?? false,
        );

        try {
          const result = await executeHooks(stopHooks, "session.idle", payload, context);
          if (typeof result.stopHookActive === "boolean") {
            if (result.stopHookActive) {
              stopHookState.set(sessionID, true);
            } else {
              stopHookState.delete(sessionID);
            }
          }
        } catch (error) {
          console.error("Stop hook error:", error);
        }
      }
    }

    return undefined;
  };
}
