import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import matter from "gray-matter";
import { z } from "zod";

import type { CommandDefinition } from "../types.ts";

const commandFrontmatterSchema = z.object({
  description: z.string().optional(),
  agent: z.string().optional(),
  model: z.string().optional(),
  subtask: z.boolean().optional(),
  "argument-hint": z.string().optional(),
});

export interface CommandLoaderOptions {
  worktree: string;
  commandsPath?: string;
}

export type OpenCodeCommandConfig = {
  template: string;
  description?: string;
  agent?: string;
  model?: string;
  subtask?: boolean;
};

const MAX_COMMAND_FILE_SIZE_BYTES = 1_048_576;

function getHomeDir(): string {
  return process.env.HOME || homedir();
}

async function listMarkdownFiles(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    const nestedPaths = await Promise.all(
      entries.map(async (entry) => {
        const absolutePath = join(directory, entry.name);
        if (entry.isDirectory()) {
          return listMarkdownFiles(absolutePath);
        }

        if (entry.isFile() && entry.name.endsWith(".md")) {
          return [absolutePath];
        }

        return [];
      }),
    );

    return nestedPaths.flat();
  } catch {
    return [];
  }
}

function getCommandName(rootDirectory: string, filePath: string): string {
  const relativePath = relative(rootDirectory, filePath).replace(/\\/g, "/");
  return relativePath.replace(/\.md$/u, "");
}

function toCommandDefinition(
  directory: string,
  filePath: string,
  source: CommandDefinition["source"],
  rawFile: string,
): CommandDefinition | null {
  const parsed = matter(rawFile);
  const frontmatter = commandFrontmatterSchema.safeParse(parsed.data);

  if (!frontmatter.success) {
    return null;
  }

  const template = parsed.content.trim();
  if (!template) {
    return null;
  }

  return {
    name: getCommandName(directory, filePath),
    description: frontmatter.data.description,
    template,
    agent: frontmatter.data.agent,
    model: frontmatter.data.model,
    subtask: frontmatter.data.subtask,
    argumentHint: frontmatter.data["argument-hint"],
    source,
    filePath,
  };
}

async function loadCommandsFromDirectory(
  directory: string,
  source: CommandDefinition["source"],
): Promise<CommandDefinition[]> {
  const files = await listMarkdownFiles(directory);
  const commands = await Promise.all(
    files.map(async (filePath) => {
      try {
        const fileStats = await stat(filePath);
        if (fileStats.size > MAX_COMMAND_FILE_SIZE_BYTES) {
          return null;
        }

        const rawFile = await readFile(filePath, "utf8");
        return toCommandDefinition(directory, filePath, source, rawFile);
      } catch {
        return null;
      }
    }),
  );

  return commands.filter((command): command is CommandDefinition => command !== null);
}

export function getProjectCommandsDirectory(options: CommandLoaderOptions): string {
  return options.commandsPath
    ? resolve(options.worktree, options.commandsPath)
    : join(options.worktree, ".claude", "commands");
}

export function getGlobalCommandsDirectory(): string {
  return join(getHomeDir(), ".claude", "commands");
}

export async function loadClaudeCommands(
  options: CommandLoaderOptions,
): Promise<CommandDefinition[]> {
  const [globalCommands, projectCommands] = await Promise.all([
    loadCommandsFromDirectory(getGlobalCommandsDirectory(), "global"),
    loadCommandsFromDirectory(getProjectCommandsDirectory(options), "project"),
  ]);

  const mergedCommands = new Map<string, CommandDefinition>();

  for (const command of globalCommands) {
    mergedCommands.set(command.name, command);
  }

  for (const command of projectCommands) {
    mergedCommands.set(command.name, command);
  }

  return [...mergedCommands.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export function toOpenCodeCommands(
  commands: CommandDefinition[],
): Record<string, OpenCodeCommandConfig> {
  return Object.fromEntries(
    commands.map((command) => {
      const descriptionParts = [
        command.description,
        command.argumentHint ? `Arguments: ${command.argumentHint}` : undefined,
      ].filter((value): value is string => Boolean(value));

      return [
        command.name,
        {
          template: command.template,
          description: descriptionParts.length > 0 ? descriptionParts.join("\n") : undefined,
          agent: command.agent,
          model: command.model,
          subtask: command.subtask,
        },
      ];
    }),
  );
}
