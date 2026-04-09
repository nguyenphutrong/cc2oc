import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import { mkdir, writeFile, rm, chmod } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createToolExecuteBeforeHandler } from "../src/hooks/tool-execute-before.ts";

describe("tool.execute.before with PreToolUse hooks", () => {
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

  it("allows tool when PreToolUse hook returns success", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread -r payload\necho '{"updatedInput": {"checked": true}}'\nexit 0`,
    );
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-read"] },
        hooks: {
          PreToolUse: [
            {
              matcher: { tool: "fs-read" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const output = { args: { path: "/test" } };

    await handler({ tool: "fs-read", sessionID: "test", callID: "call-1" }, output);

    // Hook should have updated the input
    const args = output.args as Record<string, unknown>;
    expect(args.checked).toBe(true);
    expect(args.path).toBe("/test");
  });

  it("denies tool when PreToolUse hook exits with code 2", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread -r payload\necho '{"error": "Access denied by policy"}'\nexit 2`,
    );
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-read"] },
        hooks: {
          PreToolUse: [
            {
              matcher: { pattern: "fs-*" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const output = { args: { path: "/etc/passwd" } };

    await expect(
      handler({ tool: "fs-read", sessionID: "test", callID: "call-1" }, output),
    ).rejects.toThrow("Access denied by policy");
  });

  it("throws for ask/warn when PreToolUse hook exits with code 1", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread -r payload\necho "Please review this operation" >&2\nexit 1`,
    );
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["shell-exec"] },
        hooks: {
          PreToolUse: [
            {
              matcher: { tool: "shell-exec" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const output = { args: { command: "rm -rf /" } };

    await expect(
      handler({ tool: "shell-exec", sessionID: "test", callID: "call-1" }, output),
    ).rejects.toThrow("PreToolUse hook requires confirmation");
  });

  it("skips hooks when tool doesn't match matcher", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 2`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-read", "db-query"] },
        hooks: {
          PreToolUse: [
            {
              matcher: { tool: "fs-read" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);

    // fs-read would be denied by hook, but db-query should pass
    await expect(
      handler({ tool: "fs-read", sessionID: "test", callID: "call-1" }, { args: {} }),
    ).rejects.toThrow();

    await expect(
      handler({ tool: "db-query", sessionID: "test", callID: "call-2" }, { args: {} }),
    ).resolves.toBeUndefined();
  });

  it("handles malformed hook gracefully", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-read"] },
        hooks: {
          PreToolUse: [
            {
              matcher: { tool: "fs-read" },
              hooks: [{ type: "http", url: "invalid-url" }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);

    // Should fail gracefully (not crash)
    await expect(
      handler({ tool: "fs-read", sessionID: "test", callID: "call-1" }, { args: {} }),
    ).rejects.toThrow();
  });

  it("applies multiple updatedInput from chained hooks", async () => {
    const script1 = join(tempDir, "hook1.sh");
    const script2 = join(tempDir, "hook2.sh");

    await writeFile(
      script1,
      `#!/bin/bash\nread -r payload\necho '{"updatedInput":{"addedBy":"hook1"}}'`,
    );
    await chmod(script1, 0o755);

    await writeFile(
      script2,
      `#!/bin/bash\nread -r payload\necho '{"updatedInput":{"alsoAddedBy":"hook2"}}'`,
    );
    await chmod(script2, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-read"] },
        hooks: {
          PreToolUse: [
            {
              matcher: { pattern: "*" },
              hooks: [
                { type: "command", command: script1 },
                { type: "command", command: script2 },
              ],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const output = { args: { original: true } };

    await handler({ tool: "fs-read", sessionID: "test", callID: "call-1" }, output);

    const finalArgs = output.args as Record<string, unknown>;
    expect(finalArgs.original).toBe(true);
    expect(finalArgs.addedBy).toBe("hook1");
    expect(finalArgs.alsoAddedBy).toBe("hook2");
  });

  it("checks permissions before running hooks", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(
      scriptPath,
      `#!/bin/bash\nread -r payload\necho '{"updatedInput": {"shouldNotRun": true}}'`,
    );
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { deny: ["shell-exec"] },
        hooks: {
          PreToolUse: [
            {
              matcher: { pattern: "*" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const output = { args: {} };

    // Should fail on permissions, never run hook
    await expect(
      handler({ tool: "shell-exec", sessionID: "test", callID: "call-1" }, output),
    ).rejects.toThrow('Tool "shell-exec" is not permitted');

    // Hook should not have run
    const deniedArgs = output.args as Record<string, unknown>;
    expect(deniedArgs.shouldNotRun).toBeUndefined();
  });
});
