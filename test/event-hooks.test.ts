import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import { mkdir, writeFile, rm, chmod } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createEventHandler } from "../src/hooks/event.ts";
import type { Event } from "@opencode-ai/sdk";

describe("event handler with Notification and Stop hooks", () => {
  let tempDir: string;
  const originalHome = process.env.HOME;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `claude-test-${Date.now()}`);
    await mkdir(join(tempDir, ".claude"), { recursive: true });
    process.env.HOME = tempDir;
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
    process.env.HOME = originalHome;
  });

  it("runs Notification hooks on session.idle event", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\necho '{"notified": true}'\nexit 0`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Notification: [
            {
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createEventHandler(tempDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-123" },
    } as unknown as Event;

    // Should not throw
    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("runs Stop hooks on session.idle event", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\necho '{"stopped": true}'\nexit 0`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Stop: [
            {
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createEventHandler(tempDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-456" },
    } as unknown as Event;

    // Should not throw
    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("handles Notification hook errors gracefully", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 1`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Notification: [
            {
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createEventHandler(tempDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-123" },
    } as unknown as Event;

    // Should not throw even though hook fails
    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("handles Stop hook errors gracefully", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 2`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Stop: [
            {
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createEventHandler(tempDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-456" },
    } as unknown as Event;

    // Should not throw even though hook fails
    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("ignores non-matching events", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 2`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Notification: [
            {
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createEventHandler(tempDir);

    // Some other event type - should not trigger Notification hook
    const event = {
      type: "message.updated",
      messageID: "msg-123",
    } as unknown as Event;

    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("runs multiple Notification hooks", async () => {
    const script1 = join(tempDir, "hook1.sh");
    const script2 = join(tempDir, "hook2.sh");

    await writeFile(script1, `#!/bin/bash\nread -r payload\nexit 0`);
    await chmod(script1, 0o755);

    await writeFile(script2, `#!/bin/bash\nread -r payload\nexit 0`);
    await chmod(script2, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Notification: [
            {
              hooks: [
                { type: "command", command: script1 },
                { type: "command", command: script2 },
              ],
            },
          ],
        },
      }),
    );

    const handler = createEventHandler(tempDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-123" },
    } as unknown as Event;

    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("runs HTTP Notification hooks", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Notification: [
            {
              hooks: [
                {
                  type: "http",
                  url: "http://localhost:99999/notify",
                  timeout: 1000,
                },
              ],
            },
          ],
        },
      }),
    );

    const handler = createEventHandler(tempDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-123" },
    } as unknown as Event;

    // Should not throw even though server doesn't exist
    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("handles no hooks configured", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["*"] } }),
    );

    const handler = createEventHandler(tempDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-123" },
    } as unknown as Event;

    await expect(handler({ event })).resolves.toBeUndefined();
  });

  it("handles missing settings file gracefully", async () => {
    const emptyDir = join(tempDir, "empty");
    await mkdir(emptyDir, { recursive: true });

    const handler = createEventHandler(emptyDir);

    const event = {
      type: "session.idle",
      properties: { sessionID: "session-123" },
    } as unknown as Event;

    await expect(handler({ event })).resolves.toBeUndefined();
  });
});
