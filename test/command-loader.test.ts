import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  getGlobalCommandsDirectory,
  getProjectCommandsDirectory,
  loadClaudeCommands,
  toOpenCodeCommands,
} from "../src/loaders/command-loader.ts";

describe("command loader", () => {
  let tempDir: string;
  const originalHome = process.env.HOME;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `cc2oc-commands-${Date.now()}`);
    process.env.HOME = tempDir;
    await mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
    process.env.HOME = originalHome;
  });

  it("loads project commands from .claude/commands", async () => {
    const worktree = join(tempDir, "workspace");
    const commandsDirectory = join(worktree, ".claude", "commands");
    await mkdir(commandsDirectory, { recursive: true });
    await writeFile(
      join(commandsDirectory, "review.md"),
      `---
description: Review the change
agent: build
model: anthropic/claude-sonnet-4
subtask: true
argument-hint: <path>
---
Inspect the diff for $ARGUMENTS.
`,
    );

    const commands = await loadClaudeCommands({ worktree });

    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({
      name: "review",
      description: "Review the change",
      agent: "build",
      model: "anthropic/claude-sonnet-4",
      subtask: true,
      argumentHint: "<path>",
      source: "project",
    });
  });

  it("merges global and project commands with project precedence", async () => {
    const worktree = join(tempDir, "workspace");
    const projectDirectory = join(worktree, ".claude", "commands");
    const globalDirectory = getGlobalCommandsDirectory();

    await mkdir(projectDirectory, { recursive: true });
    await mkdir(globalDirectory, { recursive: true });

    await writeFile(
      join(globalDirectory, "ship.md"),
      `---
description: Global ship
---
Global template
`,
    );
    await writeFile(
      join(projectDirectory, "ship.md"),
      `---
description: Project ship
---
Project template
`,
    );
    await writeFile(
      join(globalDirectory, "lint.md"),
      `---
description: Global lint
---
Run lint
`,
    );

    const commands = await loadClaudeCommands({ worktree });

    expect(commands.map((command) => command.name)).toEqual(["lint", "ship"]);
    expect(commands.find((command) => command.name === "ship")).toMatchObject({
      description: "Project ship",
      template: "Project template",
      source: "project",
    });
  });

  it("skips invalid or empty command files gracefully", async () => {
    const worktree = join(tempDir, "workspace");
    const commandsDirectory = join(worktree, ".claude", "commands");
    await mkdir(commandsDirectory, { recursive: true });

    await writeFile(
      join(commandsDirectory, "broken.md"),
      `---
description:
  nested: object
---
Broken
`,
    );
    await writeFile(
      join(commandsDirectory, "empty.md"),
      `---
description: Empty
---
   
`,
    );
    await writeFile(
      join(commandsDirectory, "good.md"),
      `---
description: Good command
---
Do the thing
`,
    );

    const commands = await loadClaudeCommands({ worktree });

    expect(commands).toHaveLength(1);
    expect(commands[0]?.name).toBe("good");
  });

  it("supports nested command paths", async () => {
    const worktree = join(tempDir, "workspace");
    const commandsDirectory = join(worktree, ".claude", "commands", "release");
    await mkdir(commandsDirectory, { recursive: true });
    await writeFile(
      join(commandsDirectory, "patch.md"),
      `---
description: Release patch
---
Ship a patch release
`,
    );

    const commands = await loadClaudeCommands({ worktree });

    expect(commands[0]?.name).toBe("release/patch");
  });

  it("maps command definitions into OpenCode config shape", () => {
    const mapped = toOpenCodeCommands([
      {
        name: "review",
        description: "Review the change",
        template: "Inspect the diff",
        agent: "build",
        model: "anthropic/claude-sonnet-4",
        subtask: true,
        argumentHint: "<path>",
        source: "project",
        filePath: "/tmp/review.md",
      },
    ]);

    expect(mapped.review).toEqual({
      template: "Inspect the diff",
      description: "Review the change\nArguments: <path>",
      agent: "build",
      model: "anthropic/claude-sonnet-4",
      subtask: true,
    });
  });

  it("respects a custom project commands path", async () => {
    const worktree = join(tempDir, "workspace");
    const commandsDirectory = join(worktree, "custom-commands");
    await mkdir(commandsDirectory, { recursive: true });
    await writeFile(
      join(commandsDirectory, "custom.md"),
      `---
description: Custom command
---
Run custom flow
`,
    );

    const commands = await loadClaudeCommands({
      worktree,
      commandsPath: "custom-commands",
    });

    expect(getProjectCommandsDirectory({ worktree, commandsPath: "custom-commands" })).toBe(
      join(worktree, "custom-commands"),
    );
    expect(commands[0]?.name).toBe("custom");
  });
});
