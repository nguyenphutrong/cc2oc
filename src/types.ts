export interface ClaudeCompatConfig {
  enabled: boolean;
  settingsPath?: string;
  commandsPath?: string;
  mcpsPath?: string;
}

export interface PermissionRule {
  allow?: string[];
  deny?: string[];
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
  hooks?: Record<string, unknown>;
}
