import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { z } from "zod";

import { expandEnvVarsInObject } from "../config/loader.ts";

const stdioServerSchema = z
  .object({
    command: z.union([z.string(), z.array(z.string()).min(1)]).optional(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    environment: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean().optional(),
    timeout: z.number().optional(),
    type: z.enum(["stdio", "local"]).optional(),
  })
  .strict();

const remoteServerSchema = z
  .object({
    url: z.string().url(),
    headers: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean().optional(),
    timeout: z.number().optional(),
    oauth: z.union([z.literal(false), z.record(z.string(), z.string())]).optional(),
    type: z.enum(["http", "remote"]).optional(),
  })
  .strict();

const mcpServerSchema = z.union([stdioServerSchema, remoteServerSchema]);

const mcpConfigSchema = z.object({
  mcpServers: z.record(z.string(), mcpServerSchema).optional(),
});

export type ClaudeMcpServer = z.infer<typeof mcpServerSchema>;

export type OpenCodeMcpConfig =
  | {
      type: "local";
      command: string[];
      environment?: Record<string, string>;
      enabled?: boolean;
      timeout?: number;
    }
  | {
      type: "remote";
      url: string;
      headers?: Record<string, string>;
      enabled?: boolean;
      timeout?: number;
      oauth?: false | Record<string, string>;
    };

export function getMcpConfigPath(worktree: string, customPath?: string): string {
  return customPath ? resolve(worktree, customPath) : join(worktree, ".mcp.json");
}

function normalizeLocalServer(server: z.infer<typeof stdioServerSchema>): OpenCodeMcpConfig | null {
  if (!server.command) {
    return null;
  }

  const command = Array.isArray(server.command)
    ? server.command
    : [server.command, ...(server.args ?? [])];

  return {
    type: "local",
    command,
    environment: server.environment ?? server.env,
    enabled: server.enabled,
    timeout: server.timeout,
  };
}

function normalizeRemoteServer(server: z.infer<typeof remoteServerSchema>): OpenCodeMcpConfig {
  return {
    type: "remote",
    url: server.url,
    headers: server.headers,
    enabled: server.enabled,
    timeout: server.timeout,
    oauth: server.oauth,
  };
}

function normalizeMcpServers(
  servers: Record<string, ClaudeMcpServer>,
): Record<string, OpenCodeMcpConfig> {
  return Object.fromEntries(
    Object.entries(servers)
      .map(([name, server]) => {
        if ("url" in server) {
          return [name, normalizeRemoteServer(server)] satisfies [string, OpenCodeMcpConfig];
        }

        const normalized = normalizeLocalServer(server);
        return normalized ? ([name, normalized] satisfies [string, OpenCodeMcpConfig]) : null;
      })
      .filter((entry): entry is [string, OpenCodeMcpConfig] => entry !== null),
  );
}

export async function loadClaudeMcpConfig(
  worktree: string,
  customPath?: string,
): Promise<Record<string, OpenCodeMcpConfig>> {
  try {
    const rawFile = await readFile(getMcpConfigPath(worktree, customPath), "utf8");
    const rawConfig = expandEnvVarsInObject(JSON.parse(rawFile));
    const parsedConfig = mcpConfigSchema.safeParse(rawConfig);
    if (!parsedConfig.success || !parsedConfig.data.mcpServers) {
      return {};
    }

    return normalizeMcpServers(parsedConfig.data.mcpServers);
  } catch {
    return {};
  }
}
