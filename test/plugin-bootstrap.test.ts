import { describe, expect, it } from "bun:test";

import { createClaudeCompatPlugin } from "../src/index.ts";

describe("createClaudeCompatPlugin", () => {
  it("returns a plugin shell with Claude compatibility hooks", async () => {
    const plugin = createClaudeCompatPlugin({ enabled: true });

    const hooks = await plugin({
      client: {} as never,
      project: {} as never,
      directory: process.cwd(),
      worktree: process.cwd(),
      serverUrl: new URL("https://example.com"),
      $: Bun.$,
    });

    expect(hooks.config).toBeFunction();
    expect(hooks.event).toBeFunction();
    expect(hooks["chat.message"]).toBeFunction();
    expect(hooks["tool.execute.before"]).toBeFunction();
    expect(hooks["tool.execute.after"]).toBeFunction();
  });

  it("collapses to a no-op config hook when disabled", async () => {
    const plugin = createClaudeCompatPlugin({ enabled: false });

    const hooks = await plugin({
      client: {} as never,
      project: {} as never,
      directory: process.cwd(),
      worktree: process.cwd(),
      serverUrl: new URL("https://example.com"),
      $: Bun.$,
    });

    expect(hooks.config).toBeFunction();
    expect(hooks.event).toBeUndefined();
    expect(hooks["tool.execute.before"]).toBeUndefined();
  });
});
