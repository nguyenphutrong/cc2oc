import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createConfigHandler } from "../src/config/handler.ts";

describe("config handler", () => {
  let tempDir: string;
  const originalHome = process.env.HOME;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `cc2oc-config-${Date.now()}`);
    process.env.HOME = tempDir;
    await mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
    process.env.HOME = originalHome;
  });

  it("injects Claude commands into OpenCode config", async () => {
    const worktree = join(tempDir, "workspace");
    const commandsDirectory = join(worktree, ".claude", "commands");
    await mkdir(commandsDirectory, { recursive: true });
    await writeFile(
      join(commandsDirectory, "review.md"),
      `---
description: Review command
argument-hint: <path>
---
Inspect the diff
`,
    );

    const handler = createConfigHandler({ enabled: true }, worktree);
    const config = {
      command: {
        existing: {
          template: "Do something existing",
        },
      },
    } as Parameters<ReturnType<typeof createConfigHandler>>[0];

    await handler(config);

    expect(config.command?.existing?.template).toBe("Do something existing");
    expect(config.command?.review).toEqual({
      template: "Inspect the diff",
      description: "Review command\nArguments: <path>",
      agent: undefined,
      model: undefined,
      subtask: undefined,
    });
  });

  it("leaves config untouched when no Claude commands exist", async () => {
    const worktree = join(tempDir, "workspace");
    await mkdir(worktree, { recursive: true });

    const handler = createConfigHandler({ enabled: true }, worktree);
    const config = {} as Parameters<ReturnType<typeof createConfigHandler>>[0];

    await handler(config);

    expect(config.command).toBeUndefined();
  });

  it("injects MCP servers into OpenCode config", async () => {
    const worktree = join(tempDir, "workspace");
    await mkdir(worktree, { recursive: true });
    await writeFile(
      join(worktree, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          docs: {
            url: "https://example.com/mcp",
          },
        },
      }),
    );

    const handler = createConfigHandler({ enabled: true }, worktree);
    const config = {} as Parameters<ReturnType<typeof createConfigHandler>>[0];

    await handler(config);

    expect(config.mcp?.docs).toEqual({
      type: "remote",
      url: "https://example.com/mcp",
      headers: undefined,
      enabled: undefined,
      timeout: undefined,
      oauth: undefined,
    });
  });
});
