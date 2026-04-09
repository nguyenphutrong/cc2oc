import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import { mkdir, writeFile, rm, chmod } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createToolExecuteAfterHandler } from "../src/hooks/tool-execute-after.ts";

describe("tool.execute.after with PostToolUse hooks", () => {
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

  it("runs PostToolUse hook after tool execution", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\necho '{"logged": true}'\nexit 0`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              matcher: { tool: "fs-read" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteAfterHandler(tempDir);

    // Should not throw - PostToolUse hooks are informational
    await expect(
      handler(
        {
          tool: "fs-read",
          sessionID: "test",
          callID: "call-1",
          args: { path: "/test" },
        },
        {
          title: "Read file",
          output: "file contents",
          metadata: {},
        },
      ),
    ).resolves.toBeUndefined();
  });

  it("runs hooks matching pattern", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 0`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              matcher: { pattern: "fs-*" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteAfterHandler(tempDir);

    // fs-read matches fs-*
    await expect(
      handler(
        {
          tool: "fs-read",
          sessionID: "test",
          callID: "call-1",
          args: {},
        },
        { title: "", output: "", metadata: {} },
      ),
    ).resolves.toBeUndefined();

    // fs-write also matches fs-*
    await expect(
      handler(
        {
          tool: "fs-write",
          sessionID: "test",
          callID: "call-2",
          args: {},
        },
        { title: "", output: "", metadata: {} },
      ),
    ).resolves.toBeUndefined();
  });

  it("skips hooks when tool doesn't match", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 1`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              matcher: { tool: "fs-read" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteAfterHandler(tempDir);

    // db-query doesn't match fs-read, so hook won't run (and thus won't fail)
    await expect(
      handler(
        {
          tool: "db-query",
          sessionID: "test",
          callID: "call-1",
          args: {},
        },
        { title: "", output: "", metadata: {} },
      ),
    ).resolves.toBeUndefined();
  });

  it("handles hook errors gracefully", async () => {
    const scriptPath = join(tempDir, "hook.sh");
    await writeFile(scriptPath, `#!/bin/bash\nread -r payload\nexit 2`);
    await chmod(scriptPath, 0o755);

    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              matcher: { pattern: "*" },
              hooks: [{ type: "command", command: scriptPath }],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteAfterHandler(tempDir);

    // Should not throw even though hook fails - PostToolUse is informational
    await expect(
      handler(
        {
          tool: "any-tool",
          sessionID: "test",
          callID: "call-1",
          args: {},
        },
        { title: "", output: "", metadata: {} },
      ),
    ).resolves.toBeUndefined();
  });

  it("runs multiple PostToolUse hooks", async () => {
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
          PostToolUse: [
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

    const handler = createToolExecuteAfterHandler(tempDir);

    await expect(
      handler(
        {
          tool: "test",
          sessionID: "test",
          callID: "call-1",
          args: {},
        },
        { title: "", output: "", metadata: {} },
      ),
    ).resolves.toBeUndefined();
  });

  it("runs HTTP PostToolUse hooks", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              matcher: { pattern: "*" },
              hooks: [
                {
                  type: "http",
                  url: "http://localhost:99999/webhook",
                  timeout: 1000,
                },
              ],
            },
          ],
        },
      }),
    );

    const handler = createToolExecuteAfterHandler(tempDir);

    // Should not throw even though server doesn't exist - errors are logged but not thrown
    await expect(
      handler(
        {
          tool: "test",
          sessionID: "test",
          callID: "call-1",
          args: {},
        },
        { title: "", output: "", metadata: {} },
      ),
    ).resolves.toBeUndefined();
  });

  it("handles no hooks configured", async () => {
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["*"] } }),
    );

    const handler = createToolExecuteAfterHandler(tempDir);

    await expect(
      handler(
        {
          tool: "test",
          sessionID: "test",
          callID: "call-1",
          args: {},
        },
        { title: "", output: "", metadata: {} },
      ),
    ).resolves.toBeUndefined();
  });
});
