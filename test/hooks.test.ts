import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  buildNotificationPayload,
  buildPostToolUsePayload,
  buildPreToolUsePayload,
  buildStopPayload,
  executeHooks,
  getHooksByType,
  matchesHookMatcher,
  type HookEvent,
} from "../src/hooks/engine.ts";

describe("matchesHookMatcher", () => {
  it("matches all tools when no matcher specified", () => {
    expect(matchesHookMatcher("fs-read", undefined)).toBe(true);
    expect(matchesHookMatcher("any-tool", undefined)).toBe(true);
  });

  it("matches exact tool names", () => {
    expect(matchesHookMatcher("fs-read", { tool: "fs-read" })).toBe(true);
    expect(matchesHookMatcher("fs-write", { tool: "fs-read" })).toBe(false);
  });

  it("matches wildcard patterns", () => {
    expect(matchesHookMatcher("fs-read", { pattern: "fs-*" })).toBe(true);
    expect(matchesHookMatcher("fs-write", { pattern: "fs-*" })).toBe(true);
    expect(matchesHookMatcher("shell-exec", { pattern: "fs-*" })).toBe(false);
  });

  it("matches suffix patterns", () => {
    expect(matchesHookMatcher("fs-read", { pattern: "*-read" })).toBe(true);
    expect(matchesHookMatcher("db-read", { pattern: "*-read" })).toBe(true);
    expect(matchesHookMatcher("fs-write", { pattern: "*-read" })).toBe(false);
  });

  it("prefers exact tool match over pattern", () => {
    expect(matchesHookMatcher("fs-read", { tool: "fs-read", pattern: "shell-*" })).toBe(true);
    expect(matchesHookMatcher("shell-exec", { tool: "fs-read", pattern: "shell-*" })).toBe(false);
  });

  it("supports Claude matcher strings", () => {
    expect(matchesHookMatcher("fs-read", "fs-*")).toBe(true);
    expect(matchesHookMatcher("shell-exec", "fs-*")).toBe(false);
    expect(matchesHookMatcher("shell-exec", "shell-exec")).toBe(true);
  });
});

describe("payload builders", () => {
  it("builds PreToolUse payload", () => {
    const payload = buildPreToolUsePayload(
      "fs-read",
      { path: "/test" },
      {
        worktree: "/repo",
        sessionID: "session-1",
        callID: "call-1",
      },
    );
    expect(payload.tool_name).toBe("fs-read");
    expect(payload.tool_input).toEqual({ path: "/test" });
    expect(payload.hook_event_name).toBe("PreToolUse");
  });

  it("builds PostToolUse payload", () => {
    const payload = buildPostToolUsePayload(
      "fs-write",
      { path: "/test", content: "data" },
      { title: "Write", output: "success", metadata: { size: 4 } },
      { worktree: "/repo", sessionID: "session-1", callID: "call-1" },
    );
    expect(payload.tool_name).toBe("fs-write");
    expect(payload.tool_input).toEqual({ path: "/test", content: "data" });
    expect(payload.tool_response).toEqual({
      title: "Write",
      output: "success",
      metadata: { size: 4 },
    });
  });

  it("builds Notification payload", () => {
    const payload = buildNotificationPayload("session.idle", "session-123", "/repo");
    expect(payload.event_name).toBe("session.idle");
    expect(payload.session_id).toBe("session-123");
    expect(payload.hook_event_name).toBe("Notification");
  });

  it("builds Stop payload", () => {
    const payload = buildStopPayload("session-456", "/repo", true);
    expect(payload.event_name).toBe("session.idle");
    expect(payload.session_id).toBe("session-456");
    expect(payload.stop_hook_active).toBe(true);
  });
});

describe("getHooksByType", () => {
  it("returns undefined when no config", () => {
    expect(getHooksByType(undefined, "PreToolUse")).toBeUndefined();
  });

  it("returns undefined when no hooks of type", () => {
    const config = { PreToolUse: [] as HookEvent[] };
    expect(getHooksByType(config, "PostToolUse")).toBeUndefined();
  });

  it("returns hooks for valid type", () => {
    const events: HookEvent[] = [{ hooks: [{ type: "command", command: "echo test" }] }];
    const config = { PreToolUse: events };
    expect(getHooksByType(config, "PreToolUse")).toEqual(events);
  });
});

describe("command hooks", () => {
  let tempDir: string;
  const originalHome = process.env.HOME;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `claude-hooks-test-${Date.now()}`);
    await mkdir(tempDir, { recursive: true });
    process.env.HOME = tempDir;
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
    process.env.HOME = originalHome;
  });

  it("executes command hook with exit code 0 (success)", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread -r payload\necho '{"updatedInput": {"modified": true}}'`,
    );
    await chmod(scriptPath, 0o755);

    const events: HookEvent[] = [
      {
        matcher: { tool: "fs-read" },
        hooks: [{ type: "command", command: scriptPath }],
      },
    ];

    const result = await executeHooks(
      events,
      "fs-read",
      buildPreToolUsePayload(
        "fs-read",
        { path: "/test" },
        { worktree: tempDir, sessionID: "test", callID: "call-1" },
      ),
      { worktree: tempDir, sessionID: "test", callID: "call-1" },
    );

    expect(result.success).toBe(true);
    expect(result.updatedInput).toEqual({ modified: true });
  });

  it("executes command hook with exit code 1 (ask/warn)", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread -r payload\necho "Warning: review needed" >&2\nexit 1`,
    );
    await chmod(scriptPath, 0o755);

    const events: HookEvent[] = [
      {
        matcher: { tool: "shell-exec" },
        hooks: [{ type: "command", command: scriptPath }],
      },
    ];

    const result = await executeHooks(
      events,
      "shell-exec",
      buildPreToolUsePayload(
        "shell-exec",
        { command: "ls" },
        { worktree: tempDir, sessionID: "test", callID: "call-1" },
      ),
      { worktree: tempDir, sessionID: "test", callID: "call-1" },
    );

    expect(result.success).toBe(false);
    expect(result.ask).toBe(true);
    expect(result.exitCode).toBe(1);
    expect(result.message).toBe("Warning: review needed");
  });

  it("executes command hook with exit code 2 (block/deny)", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread -r payload\necho '{"error": "Sensitive file access denied"}'\nexit 2`,
    );
    await chmod(scriptPath, 0o755);

    const events: HookEvent[] = [
      {
        matcher: { pattern: "fs-*" },
        hooks: [{ type: "command", command: scriptPath }],
      },
    ];

    const result = await executeHooks(
      events,
      "fs-read",
      buildPreToolUsePayload(
        "fs-read",
        { path: "/etc/passwd" },
        { worktree: tempDir, sessionID: "test", callID: "call-1" },
      ),
      { worktree: tempDir, sessionID: "test", callID: "call-1" },
    );

    expect(result.success).toBe(false);
    expect(result.deny).toBe(true);
    expect(result.exitCode).toBe(2);
    expect(result.error).toBe("Sensitive file access denied");
  });

  it("handles command not found gracefully", async () => {
    const events: HookEvent[] = [
      {
        matcher: { tool: "test" },
        hooks: [{ type: "command", command: "/nonexistent/command" }],
      },
    ];

    const result = await executeHooks(
      events,
      "test",
      buildPreToolUsePayload(
        "test",
        {},
        { worktree: tempDir, sessionID: "test", callID: "call-1" },
      ),
      { worktree: tempDir, sessionID: "test", callID: "call-1" },
    );

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("passes JSON payload on stdin", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread payload\necho "$payload" | grep -q '"tool":"fs-read"' && echo '{"updatedInput":{"checked":true}}'`,
    );
    await chmod(scriptPath, 0o755);

    const events: HookEvent[] = [
      {
        matcher: { tool: "fs-read" },
        hooks: [{ type: "command", command: scriptPath }],
      },
    ];

    const result = await executeHooks(
      events,
      "fs-read",
      buildPreToolUsePayload(
        "fs-read",
        { path: "/test" },
        { worktree: tempDir, sessionID: "test", callID: "call-1" },
      ),
      { worktree: tempDir, sessionID: "test", callID: "call-1" },
    );

    expect(result.success).toBe(true);
    expect(result.updatedInput).toEqual({ checked: true });
  });
});

describe("HTTP hooks", () => {
  it("sends POST request with JSON payload", async () => {
    const events: HookEvent[] = [
      {
        matcher: { tool: "test" },
        hooks: [{ type: "http", url: "http://localhost:99999/test" }],
      },
    ];

    const result = await executeHooks(
      events,
      "test",
      buildPreToolUsePayload("test", {}, { worktree: "/tmp", sessionID: "test", callID: "call-1" }),
      { worktree: "/tmp", sessionID: "test", callID: "call-1" },
    );

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("posts JSON payload and parses JSON response", async () => {
    process.env.TEST_VAR = "test-value";
    let receivedHeaders: Headers | undefined;
    let receivedPayload: Record<string, unknown> | undefined;

    const server = Bun.serve({
      port: 0,
      fetch: async (request) => {
        receivedHeaders = request.headers;
        receivedPayload = (await request.json()) as Record<string, unknown>;
        return Response.json({
          hookSpecificOutput: {
            updatedInput: { reviewed: true },
          },
        });
      },
    });

    try {
      const events: HookEvent[] = [
        {
          matcher: { tool: "test" },
          hooks: [
            {
              type: "http",
              url: `http://127.0.0.1:${server.port}/hook`,
              headers: { Authorization: "Bearer token" },
              allowedEnvVars: ["TEST_VAR"],
              timeout: 5000,
            },
          ],
        },
      ];

      const payload = buildPreToolUsePayload(
        "test",
        { path: "/tmp/demo" },
        {
          worktree: "/tmp",
          sessionID: "test",
          callID: "call-1",
        },
      );

      const result = await executeHooks(events, "test", payload, {
        worktree: "/tmp",
        sessionID: "test",
        callID: "call-1",
      });

      expect(result.success).toBe(true);
      expect(result.updatedInput).toEqual({ reviewed: true });
      expect(receivedHeaders?.get("authorization")).toBe("Bearer token");
      expect(receivedPayload?.tool_name).toBe("test");
      expect(receivedPayload?.allowed_environment).toEqual({ TEST_VAR: "test-value" });
    } finally {
      server.stop(true);
      delete process.env.TEST_VAR;
    }
  });
});

describe("executeHooks", () => {
  it("returns success when no events configured", async () => {
    const result = await executeHooks(
      undefined,
      "test",
      buildPreToolUsePayload("test", {}, { worktree: "/tmp", sessionID: "test" }),
      { worktree: "/tmp", sessionID: "test" },
    );
    expect(result.success).toBe(true);
  });

  it("returns success when no events match", async () => {
    const events: HookEvent[] = [
      {
        matcher: { tool: "other-tool" },
        hooks: [{ type: "command", command: "echo test" }],
      },
    ];

    const result = await executeHooks(
      events,
      "test",
      buildPreToolUsePayload("test", {}, { worktree: "/tmp", sessionID: "test" }),
      { worktree: "/tmp", sessionID: "test" },
    );
    expect(result.success).toBe(true);
  });

  it("stops on first denial for PreToolUse", async () => {
    const scriptPath = join(tmpdir(), `deny-hook-${Date.now()}.sh`);
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 2`);
    await chmod(scriptPath, 0o755);

    const events: HookEvent[] = [
      {
        matcher: { pattern: "*" },
        hooks: [
          { type: "command", command: scriptPath },
          { type: "command", command: "echo should-not-run" },
        ],
      },
    ];

    const result = await executeHooks(
      events,
      "test",
      buildPreToolUsePayload("test", {}, { worktree: "/tmp", sessionID: "test" }),
      { worktree: "/tmp", sessionID: "test" },
    );

    expect(result.success).toBe(false);
    expect(result.deny).toBe(true);
  });

  it("merges updatedInput from multiple hooks", async () => {
    const script1 = join(tmpdir(), `hook1-${Date.now()}.sh`);
    const script2 = join(tmpdir(), `hook2-${Date.now()}.sh`);

    await writeFile(
      script1,
      `#!/bin/bash\nread -r payload\necho '{"updatedInput":{"field1":"value1"}}'`,
    );
    await chmod(script1, 0o755);

    await writeFile(
      script2,
      `#!/bin/bash\nread -r payload\necho '{"updatedInput":{"field2":"value2"}}'`,
    );
    await chmod(script2, 0o755);

    const events: HookEvent[] = [
      {
        matcher: { pattern: "*" },
        hooks: [
          { type: "command", command: script1 },
          { type: "command", command: script2 },
        ],
      },
    ];

    const payload = buildPreToolUsePayload(
      "test",
      { original: true },
      {
        worktree: "/tmp",
        sessionID: "test",
      },
    );
    const result = await executeHooks(events, "test", payload, {
      worktree: "/tmp",
      sessionID: "test",
    });

    expect(result.success).toBe(true);
    // The payload should have been updated with merged input
    const finalInput = payload.tool_input as Record<string, unknown>;
    expect(finalInput.original).toBe(true);
    expect(finalInput.field1).toBe("value1");
    expect(finalInput.field2).toBe("value2");
  });
});
