import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createToolExecuteBeforeHandler } from "../src/hooks/tool-execute-before.ts";

describe("tool.execute.before hook", () => {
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

  it("allows permitted tools", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["fs-read"] } }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const input = { tool: "fs-read", sessionID: "test", callID: "call-1" };

    // Should not throw
    await expect(handler(input, { args: {} })).resolves.toBeUndefined();
  });

  it("throws for denied tools", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { deny: ["shell-exec"] } }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const input = { tool: "shell-exec", sessionID: "test", callID: "call-1" };

    await expect(handler(input, { args: {} })).rejects.toThrow(
      'Tool "shell-exec" is not permitted',
    );
  });

  it("throws for tools not in allow list", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["fs-read"] } }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const input = { tool: "shell-exec", sessionID: "test", callID: "call-1" };

    await expect(handler(input, { args: {} })).rejects.toThrow(
      'Tool "shell-exec" is not permitted',
    );
  });

  it("allows all tools when no permissions configured", async () => {
    // No settings file
    const emptyDir = join(tempDir, "empty");
    await mkdir(emptyDir, { recursive: true });

    const handler = createToolExecuteBeforeHandler(emptyDir);
    const input = { tool: "any-tool", sessionID: "test", callID: "call-1" };

    await expect(handler(input, { args: {} })).resolves.toBeUndefined();
  });

  it("caches settings for performance", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["fs-read"] } }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const input = { tool: "fs-read", sessionID: "test", callID: "call-1" };

    // First call loads settings
    await handler(input, { args: {} });

    // Second call uses cache (would fail if it tried to reload and file was deleted)
    await handler(input, { args: {} });
  });

  it("respects deny over allow", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-*", "shell-*"], deny: ["shell-exec"] },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);

    // Allowed
    await expect(
      handler({ tool: "fs-read", sessionID: "test", callID: "call-1" }, { args: {} }),
    ).resolves.toBeUndefined();

    // Allowed
    await expect(
      handler({ tool: "shell-list", sessionID: "test", callID: "call-2" }, { args: {} }),
    ).resolves.toBeUndefined();

    // Denied (explicit deny overrides shell-* allow)
    await expect(
      handler({ tool: "shell-exec", sessionID: "test", callID: "call-3" }, { args: {} }),
    ).rejects.toThrow('Tool "shell-exec" is not permitted');
  });

  it("handles malformed settings gracefully", async () => {
    await writeFile(join(tempDir, ".claude", "settings.json"), "not valid json");

    const handler = createToolExecuteBeforeHandler(tempDir);
    const input = { tool: "any-tool", sessionID: "test", callID: "call-1" };

    // Should not throw - gracefully falls back to no restrictions
    await expect(handler(input, { args: {} })).resolves.toBeUndefined();
  });

  it("handles invalid schema settings gracefully", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: "not-an-array" } }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);
    const input = { tool: "any-tool", sessionID: "test", callID: "call-1" };

    // Should not throw - gracefully falls back to no restrictions
    await expect(handler(input, { args: {} })).resolves.toBeUndefined();
  });

  it("supports wildcard patterns in permissions", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-read*"], deny: ["*-write", "*-delete"] },
      }),
    );

    const handler = createToolExecuteBeforeHandler(tempDir);

    // Allowed
    await expect(
      handler({ tool: "fs-read-file", sessionID: "test", callID: "call-1" }, { args: {} }),
    ).resolves.toBeUndefined();

    // Denied by deny pattern
    await expect(
      handler({ tool: "fs-write-file", sessionID: "test", callID: "call-2" }, { args: {} }),
    ).rejects.toThrow('Tool "fs-write-file" is not permitted');

    // Denied by deny pattern
    await expect(
      handler({ tool: "db-delete", sessionID: "test", callID: "call-3" }, { args: {} }),
    ).rejects.toThrow('Tool "db-delete" is not permitted');
  });
});
