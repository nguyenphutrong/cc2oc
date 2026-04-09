import type {
  CommandHook,
  HookAction,
  HookEvent,
  HookMatcher,
  HookMatcherInput,
  HooksConfig,
  HttpHook,
  PermissionRule,
} from "./config/settings.ts";

export interface ClaudeCompatConfig {
  enabled: boolean;
  settingsPath?: string;
  commandsPath?: string;
  mcpsPath?: string;
}

export interface CommandDefinition {
  name: string;
  description?: string;
  template: string;
  agent?: string;
  model?: string;
  subtask?: boolean;
  argumentHint?: string;
  source: "project" | "global";
  filePath: string;
}

export interface ClaudeSettings {
  permissions?: PermissionRule;
  hooks?: HooksConfig;
}

// Re-export hook types
export type {
  CommandHook,
  HookAction,
  HookEvent,
  HookMatcher,
  HookMatcherInput,
  HooksConfig,
  HttpHook,
  PermissionRule,
};
