import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createClaudeCompatPlugin } from "../src/index.ts";

describe("Claude compatibility plugin integration", () => {
  let tempDir: string;
  let worktree: string;
  const originalHome = process.env.HOME;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `cc2oc-integration-${Date.now()}`);
    worktree = join(tempDir, "workspace");
    process.env.HOME = tempDir;
    await mkdir(join(worktree, ".claude", "commands"), { recursive: true });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
    process.env.HOME = originalHome;
  });

  it("wires settings, hooks, commands, and MCP config together", async () => {
    const preHookPath = join(worktree, "pre-hook.sh");
    const postHookPath = join(worktree, "post-hook.sh");
    const eventHookPath = join(worktree, "event-hook.sh");
    const eventLogPath = join(worktree, "event.log");

    await writeFile(
      preHookPath,
      `#!/bin/bash
read -r payload
echo '{"hookSpecificOutput":{"updatedInput":{"reviewed":true}}}'
`,
    );
    await writeFile(
      postHookPath,
      `#!/bin/bash
read -r payload
echo '{"hookSpecificOutput":{"additionalContext":"post-tool-context"}}'
`,
    );
    await writeFile(
      eventHookPath,
      `#!/bin/bash
read -r payload
printf '%s\n' "$payload" >> "${eventLogPath}"
`,
    );
    await chmod(preHookPath, 0o755);
    await chmod(postHookPath, 0o755);
    await chmod(eventHookPath, 0o755);

    await writeFile(
      join(worktree, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["fs-read"] },
        hooks: {
          PreToolUse: [
            { matcher: { tool: "fs-read" }, hooks: [{ type: "command", command: preHookPath }] },
          ],
          PostToolUse: [
            { matcher: { tool: "fs-read" }, hooks: [{ type: "command", command: postHookPath }] },
          ],
          Notification: [{ hooks: [{ type: "command", command: eventHookPath }] }],
          Stop: [{ hooks: [{ type: "command", command: eventHookPath }] }],
        },
      }),
    );

    await writeFile(
      join(worktree, ".claude", "commands", "review.md"),
      `---
description: Review current changes
argument-hint: <path>
---
Inspect the diff for $ARGUMENTS.
`,
    );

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

    const plugin = createClaudeCompatPlugin({ enabled: true });
    const hooks = await plugin({
      client: {} as never,
      project: {} as never,
      directory: worktree,
      worktree,
      serverUrl: new URL("https://example.com"),
      $: Bun.$,
    });

    const config = {} as NonNullable<Awaited<ReturnType<typeof plugin>>["config"]> extends (
      input: infer Input,
    ) => Promise<void>
      ? Input
      : never;
    await hooks.config?.(config);

    const beforeOutput = { args: { path: "/tmp/demo.txt" } };
    await hooks["tool.execute.before"]?.(
      { tool: "fs-read", sessionID: "session-1", callID: "call-1" },
      beforeOutput,
    );

    const afterOutput = { title: "Read", output: "demo", metadata: {} };
    await hooks["tool.execute.after"]?.(
      {
        tool: "fs-read",
        sessionID: "session-1",
        callID: "call-1",
        args: beforeOutput.args,
      },
      afterOutput,
    );

    await hooks.event?.({
      event: {
        type: "session.idle",
        properties: { sessionID: "session-1" },
      } as never,
    });

    expect(beforeOutput.args).toMatchObject({ reviewed: true, path: "/tmp/demo.txt" });
    expect(config.command?.review).toEqual({
      template: "Inspect the diff for $ARGUMENTS.",
      description: "Review current changes\nArguments: <path>",
      agent: undefined,
      model: undefined,
      subtask: undefined,
    });
    expect(config.mcp?.docs).toEqual({
      type: "remote",
      url: "https://example.com/mcp",
      headers: undefined,
      enabled: undefined,
      timeout: undefined,
      oauth: undefined,
    });
    expect(afterOutput.metadata).toEqual({
      cc2oc: {
        additionalContext: "post-tool-context",
      },
    });

    const eventLog = await readFile(eventLogPath, "utf8");
    expect(eventLog).toContain('"hook_event_name":"Notification"');
    expect(eventLog).toContain('"hook_event_name":"Stop"');
  });
});
