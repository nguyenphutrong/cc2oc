import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  claudeSettingsSchema,
  permissionRuleSchema,
  type ClaudeSettings,
  type PermissionRule,
} from "./settings.ts";

export { permissionRuleSchema, type PermissionRule };

/**
 * Get the home directory, respecting process.env.HOME if set.
 * This allows tests to override the home directory.
 */
function getHomeDir(): string {
  return process.env.HOME || homedir();
}

/**
 * Expand environment variables in a string.
 * Supports ${VAR} syntax. Unknown variables are left as-is.
 */
export function expandEnvVars(str: string): string {
  return str.replace(/\$\{([^}]+)\}/g, (_match, varName) => {
    const value = process.env[varName];
    return value !== undefined ? value : `\${${varName}}`;
  });
}

/**
 * Recursively expand environment variables in an object.
 */
export function expandEnvVarsInObject<T>(obj: T): T {
  if (typeof obj === "string") {
    return expandEnvVars(obj) as unknown as T;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => expandEnvVarsInObject(item)) as unknown as T;
  }

  if (obj !== null && typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = expandEnvVarsInObject(value);
    }
    return result as T;
  }

  return obj;
}

/**
 * Load and parse a settings file.
 * Returns null if file doesn't exist or is invalid.
 */
export async function loadSettingsFile(filePath: string): Promise<ClaudeSettings | null> {
  try {
    const content = await readFile(filePath, "utf-8");
    const parsed = JSON.parse(content);
    const expanded = expandEnvVarsInObject(parsed);
    return claudeSettingsSchema.parse(expanded);
  } catch {
    // Fail gracefully: return null for missing or invalid files
    return null;
  }
}

/**
 * Get the paths to search for settings files.
 * Order: global -> project -> local (local overrides project, project overrides global)
 */
export function getSettingsPaths(worktree: string, customPath?: string): string[] {
  const home = getHomeDir();
  const paths = [
    join(home, ".claude", "settings.json"), // Global
    join(worktree, ".claude", "settings.json"), // Project
    join(worktree, ".claude", "settings.local.json"), // Local (gitignored)
  ];

  if (customPath) {
    paths.push(resolve(worktree, customPath));
  }

  return paths.filter((path, index) => paths.lastIndexOf(path) === index);
}

/**
 * Load effective settings by merging all available settings files.
 * Later files override earlier ones.
 * Fails gracefully on missing or invalid files.
 */
export async function loadEffectiveSettings(
  worktree: string,
  customPath?: string,
): Promise<ClaudeSettings> {
  const paths = getSettingsPaths(worktree, customPath);
  const settings: ClaudeSettings = {};

  for (const path of paths) {
    const fileSettings = await loadSettingsFile(path);
    if (fileSettings) {
      // Merge: fileSettings overrides existing settings
      if (fileSettings.permissions) {
        // Permissions are replaced entirely, not merged
        // This ensures that if a later file sets allow: [...], it completely
        // replaces any previous allow/deny configuration
        settings.permissions = {
          allow: fileSettings.permissions.allow,
          deny: fileSettings.permissions.deny,
        };
      }
      if (fileSettings.hooks) {
        settings.hooks = { ...settings.hooks, ...fileSettings.hooks };
      }
    }
  }

  return settings;
}
