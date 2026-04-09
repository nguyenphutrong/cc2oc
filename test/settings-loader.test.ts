import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  expandEnvVars,
  expandEnvVarsInObject,
  loadSettingsFile,
  loadEffectiveSettings,
  getSettingsPaths,
} from "../src/config/loader.ts";

describe("env expansion", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("expands ${VAR} syntax", () => {
    process.env.TEST_VAR = "hello";
    expect(expandEnvVars("${TEST_VAR}")).toBe("hello");
    expect(expandEnvVars("prefix-${TEST_VAR}-suffix")).toBe("prefix-hello-suffix");
  });

  it("leaves unknown variables as-is", () => {
    expect(expandEnvVars("${UNKNOWN_VAR}")).toBe("${UNKNOWN_VAR}");
    expect(expandEnvVars("text-${UNKNOWN}-text")).toBe("text-${UNKNOWN}-text");
  });

  it("expands env vars in objects recursively", () => {
    process.env.API_KEY = "secret123";
    process.env.API_URL = "https://api.example.com";

    const input = {
      api: {
        key: "${API_KEY}",
        url: "${API_URL}",
      },
      list: ["${API_KEY}", "static"],
    };

    const result = expandEnvVarsInObject(input);

    expect(result.api.key).toBe("secret123");
    expect(result.api.url).toBe("https://api.example.com");
    expect(result.list[0]).toBe("secret123");
    expect(result.list[1]).toBe("static");
  });

  it("handles nested objects with mixed types", () => {
    process.env.VALUE = "expanded";

    const input = {
      string: "${VALUE}",
      number: 42,
      boolean: true,
      null: null,
      nested: {
        array: ["${VALUE}", 123],
      },
    };

    const result = expandEnvVarsInObject(input);

    expect(result.string).toBe("expanded");
    expect(result.number).toBe(42);
    expect(result.boolean).toBe(true);
    expect(result.null).toBe(null);
    expect(result.nested.array[0]).toBe("expanded");
    expect(result.nested.array[1]).toBe(123);
  });
});

describe("loadSettingsFile", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `claude-test-${Date.now()}`);
    await mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("loads and parses valid settings file", async () => {
    const settingsPath = join(tempDir, "settings.json");
    await writeFile(settingsPath, JSON.stringify({ permissions: { allow: ["fs-read"] } }));

    const result = await loadSettingsFile(settingsPath);

    expect(result).not.toBeNull();
    expect(result?.permissions?.allow).toEqual(["fs-read"]);
  });

  it("returns null for missing file", async () => {
    const result = await loadSettingsFile(join(tempDir, "nonexistent.json"));
    expect(result).toBeNull();
  });

  it("returns null for invalid JSON", async () => {
    const settingsPath = join(tempDir, "settings.json");
    await writeFile(settingsPath, "not valid json");

    const result = await loadSettingsFile(settingsPath);
    expect(result).toBeNull();
  });

  it("returns null for schema-invalid content", async () => {
    const settingsPath = join(tempDir, "settings.json");
    await writeFile(
      settingsPath,
      JSON.stringify({ permissions: { allow: 123 } }), // invalid: should be array
    );

    const result = await loadSettingsFile(settingsPath);
    expect(result).toBeNull();
  });

  it("expands environment variables when loading", async () => {
    process.env.TEST_API_KEY = "my-secret-key";
    const settingsPath = join(tempDir, "settings.json");
    await writeFile(
      settingsPath,
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              hooks: [{ type: "http", url: "${TEST_API_KEY}" }],
            },
          ],
        },
      }),
    );

    const result = await loadSettingsFile(settingsPath);

    expect(result?.hooks?.PreToolUse?.[0]?.hooks?.[0]?.type).toBe("http");

    const firstHook = result?.hooks?.PreToolUse?.[0]?.hooks?.[0];
    expect(firstHook && "url" in firstHook ? firstHook.url : undefined).toBe("my-secret-key");
  });
});

describe("loadEffectiveSettings", () => {
  let tempDir: string;
  const originalHome = process.env.HOME;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `claude-test-${Date.now()}`);
    await mkdir(join(tempDir, ".claude"), { recursive: true });
    // Mock HOME to tempDir for global settings
    process.env.HOME = tempDir;
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
    process.env.HOME = originalHome;
  });

  it("merges settings from all sources", async () => {
    // Global settings
    await mkdir(join(tempDir, ".claude"), { recursive: true });
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["global-tool"] } }),
    );

    // Project settings
    const worktree = join(tempDir, "project");
    await mkdir(join(worktree, ".claude"), { recursive: true });
    await writeFile(
      join(worktree, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["project-tool"] } }),
    );

    const result = await loadEffectiveSettings(worktree);

    // Project settings override global
    expect(result.permissions?.allow).toEqual(["project-tool"]);
  });

  it("local settings override project settings", async () => {
    const worktree = tempDir;

    await writeFile(
      join(worktree, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["project-tool"], deny: ["bad-tool"] } }),
    );
    await writeFile(
      join(worktree, ".claude", "settings.local.json"),
      JSON.stringify({ permissions: { allow: ["local-tool"] } }),
    );

    const result = await loadEffectiveSettings(worktree);

    // Local settings override project settings
    expect(result.permissions?.allow).toEqual(["local-tool"]);
    // Deny list is also overridden (replaced, not merged)
    expect(result.permissions?.deny).toBeUndefined();
  });

  it("loads a custom settings path last for explicit overrides", async () => {
    const worktree = tempDir;

    await writeFile(
      join(worktree, ".claude", "settings.json"),
      JSON.stringify({ permissions: { allow: ["project-tool"] } }),
    );
    await writeFile(
      join(worktree, "custom-settings.json"),
      JSON.stringify({ permissions: { allow: ["custom-tool"] } }),
    );

    const result = await loadEffectiveSettings(worktree, "custom-settings.json");

    expect(result.permissions?.allow).toEqual(["custom-tool"]);
  });

  it("handles missing files gracefully", async () => {
    const worktree = join(tempDir, "empty-project");
    await mkdir(worktree, { recursive: true });

    const result = await loadEffectiveSettings(worktree);

    expect(result).toEqual({});
  });

  it("merges hooks from all sources", async () => {
    // Global hooks
    await writeFile(
      join(tempDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [{ hooks: [{ type: "command", command: "echo global" }] }],
        },
      }),
    );

    // Project hooks
    const worktree = join(tempDir, "project");
    await mkdir(join(worktree, ".claude"), { recursive: true });
    await writeFile(
      join(worktree, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PostToolUse: [{ hooks: [{ type: "command", command: "echo project" }] }],
        },
      }),
    );

    const result = await loadEffectiveSettings(worktree);

    expect(result.hooks?.PreToolUse?.[0]?.hooks?.[0]?.type).toBe("command");
    expect(result.hooks?.PostToolUse?.[0]?.hooks?.[0]?.type).toBe("command");
  });
});

describe("getSettingsPaths", () => {
  it("returns paths in correct order", () => {
    const paths = getSettingsPaths("/worktree");

    expect(paths).toHaveLength(3);
    expect(paths[0]).toInclude(".claude/settings.json");
    expect(paths[0]).toInclude(process.env.HOME || "");
    expect(paths[1]).toBe("/worktree/.claude/settings.json");
    expect(paths[2]).toBe("/worktree/.claude/settings.local.json");
  });

  it("appends a custom settings path", () => {
    const paths = getSettingsPaths("/worktree", "custom-settings.json");

    expect(paths.at(-1)).toBe("/worktree/custom-settings.json");
  });
});
