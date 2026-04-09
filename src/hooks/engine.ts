import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import type { EventSessionIdle } from "@opencode-ai/sdk";

import type {
  CommandHook,
  HookAction,
  HookEvent as HookEventConfig,
  HookMatcher,
  HookMatcherInput,
  HooksConfig,
  HttpHook,
} from "../config/settings.ts";

export type HookEvent = HookEventConfig;

export interface HookContext {
  worktree: string;
  sessionID: string;
  callID?: string;
}

export interface HookResult {
  success: boolean;
  error?: string;
  exitCode?: number;
  updatedInput?: Record<string, unknown>;
  deny?: boolean;
  ask?: boolean;
  message?: string;
  additionalContext?: string;
  stopHookActive?: boolean;
}

export interface HookEnvelope {
  session_id: string;
  sessionID: string;
  cwd: string;
  hook_event_name: "PreToolUse" | "PostToolUse" | "Notification" | "Stop";
  hook_source: "cc2oc";
  tool_name?: string;
  tool?: string;
  tool_input?: Record<string, unknown>;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  tool_response?: {
    title: string;
    output: string;
    metadata: unknown;
  };
  output?: {
    title: string;
    output: string;
    metadata: unknown;
  };
  event_name?: string;
  event?: string;
  reason?: string;
  stop_hook_active?: boolean;
}

function globToRegExp(pattern: string): RegExp {
  let regex = "^";

  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]!;
    const nextChar = pattern[index + 1];

    if (char === "*" && nextChar === "*") {
      regex += ".*";
      index += 1;
      continue;
    }

    if (char === "*") {
      regex += "[^/]*";
      continue;
    }

    regex += char.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
  }

  return new RegExp(`${regex}$`);
}

function normalizeMatcher(
  matcher: HookMatcherInput | undefined,
  legacyPattern?: string,
): HookMatcher | undefined {
  if (typeof matcher === "string") {
    if (matcher.includes("*")) {
      return { pattern: matcher };
    }

    return { tool: matcher };
  }

  if (legacyPattern) {
    return { pattern: legacyPattern };
  }

  return matcher;
}

export function matchesHookMatcher(
  toolName: string,
  matcherInput?: HookMatcherInput,
  legacyPattern?: string,
): boolean {
  const matcher = normalizeMatcher(matcherInput, legacyPattern);

  if (!matcher) {
    return true;
  }

  if (matcher.tool) {
    return toolName === matcher.tool;
  }

  if (matcher.pattern) {
    return globToRegExp(matcher.pattern).test(toolName);
  }

  return true;
}

function readProcessOutput(stream: Readable | null): Promise<string> {
  if (!stream) {
    return Promise.resolve("");
  }

  return new Promise((resolve, reject) => {
    let output = "";

    stream.setEncoding("utf8");
    stream.on("data", (chunk: string) => {
      output += chunk;
    });
    stream.once("end", () => resolve(output));
    stream.once("error", reject);
  });
}

function parseJsonObject(input: string): Record<string, unknown> | undefined {
  if (!input.trim()) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(input);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function normalizeHookResult(
  exitCode: number,
  stdoutObject: Record<string, unknown> | undefined,
  stderrText: string,
): HookResult {
  const hookSpecificOutput = stdoutObject?.hookSpecificOutput;
  const normalizedSpecificOutput =
    hookSpecificOutput &&
    typeof hookSpecificOutput === "object" &&
    !Array.isArray(hookSpecificOutput)
      ? (hookSpecificOutput as Record<string, unknown>)
      : undefined;

  const updatedInput = normalizedSpecificOutput?.updatedInput;
  const normalizedUpdatedInput =
    updatedInput && typeof updatedInput === "object" && !Array.isArray(updatedInput)
      ? (updatedInput as Record<string, unknown>)
      : undefined;

  const permissionDecision = normalizedSpecificOutput?.permissionDecision;
  const topLevelDecision = stdoutObject?.decision;
  const additionalContext = normalizedSpecificOutput?.additionalContext;
  const normalizedAdditionalContext =
    typeof additionalContext === "string" ? additionalContext : undefined;
  const result: HookResult = {
    success: exitCode === 0,
    exitCode,
    updatedInput:
      normalizedUpdatedInput ??
      (stdoutObject?.updatedInput &&
      typeof stdoutObject.updatedInput === "object" &&
      !Array.isArray(stdoutObject.updatedInput)
        ? (stdoutObject.updatedInput as Record<string, unknown>)
        : undefined),
    additionalContext: normalizedAdditionalContext,
    stopHookActive:
      typeof stdoutObject?.stop_hook_active === "boolean"
        ? stdoutObject.stop_hook_active
        : undefined,
  };

  const message =
    stderrText ||
    (typeof stdoutObject?.error === "string" ? stdoutObject.error : undefined) ||
    (typeof stdoutObject?.message === "string" ? stdoutObject.message : undefined) ||
    (typeof normalizedSpecificOutput?.permissionDecisionReason === "string"
      ? normalizedSpecificOutput.permissionDecisionReason
      : undefined);

  if (
    permissionDecision === "deny" ||
    topLevelDecision === "deny" ||
    topLevelDecision === "block"
  ) {
    result.success = false;
    result.deny = true;
    result.error = message || "Hook denied execution";
    return result;
  }

  if (permissionDecision === "ask" || topLevelDecision === "ask" || exitCode === 1) {
    result.success = false;
    result.ask = true;
    result.message = message || "Hook requested confirmation";
    return result;
  }

  if (exitCode === 2) {
    result.success = false;
    result.deny = true;
    result.error = message || "Hook denied execution";
    return result;
  }

  if (exitCode !== 0) {
    result.success = false;
    result.error = message || `Hook exited with code ${exitCode}`;
  }

  return result;
}

async function executeCommandHook(action: CommandHook, payload: HookEnvelope): Promise<HookResult> {
  const child = spawn(action.command, { shell: true, stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.end(JSON.stringify(payload));

  const [stdoutText, stderrText, exitCode] = await Promise.all([
    readProcessOutput(child.stdout),
    readProcessOutput(child.stderr),
    new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code) => resolve(code ?? 0));
    }),
  ]);

  return normalizeHookResult(exitCode, parseJsonObject(stdoutText), stderrText.trim());
}

async function executeHttpHook(action: HttpHook, payload: HookEnvelope): Promise<HookResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), action.timeout ?? 30_000);

  const allowedEnvironment = Object.fromEntries(
    (action.allowedEnvVars ?? [])
      .map((key) => [key, process.env[key]])
      .filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );

  try {
    const response = await fetch(action.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...action.headers,
      },
      body: JSON.stringify({
        ...payload,
        allowed_environment: allowedEnvironment,
      }),
      signal: controller.signal,
    });

    const bodyText = await response.text();
    const bodyObject = parseJsonObject(bodyText);

    if (!response.ok) {
      return {
        success: false,
        error:
          (typeof bodyObject?.error === "string" ? bodyObject.error : undefined) ||
          `HTTP ${response.status}: ${response.statusText}`,
      };
    }

    return normalizeHookResult(0, bodyObject, "");
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function executeHookAction(action: HookAction, payload: HookEnvelope): Promise<HookResult> {
  if (action.type === "command") {
    return executeCommandHook(action, payload);
  }

  return executeHttpHook(action, payload);
}

function mergeUpdatedInput(
  payload: HookEnvelope,
  updatedInput: Record<string, unknown> | undefined,
): void {
  if (!updatedInput) {
    return;
  }

  payload.tool_input = {
    ...payload.tool_input,
    ...updatedInput,
  };
  payload.input = payload.tool_input;
}

export async function executeHooks(
  events: HookEvent[] | undefined,
  toolName: string,
  payload: HookEnvelope,
  _context: HookContext,
): Promise<HookResult> {
  if (!events || events.length === 0) {
    return { success: true };
  }

  const mergedResult: HookResult = { success: true };

  for (const event of events) {
    if (!matchesHookMatcher(toolName, event.matcher, event.pattern)) {
      continue;
    }

    for (const hook of event.hooks) {
      const result = await executeHookAction(hook, payload);

      if (result.updatedInput) {
        mergedResult.updatedInput = {
          ...mergedResult.updatedInput,
          ...result.updatedInput,
        };
        mergeUpdatedInput(payload, result.updatedInput);
      }

      if (result.additionalContext) {
        mergedResult.additionalContext = [mergedResult.additionalContext, result.additionalContext]
          .filter((item): item is string => Boolean(item))
          .join("\n");
      }

      if (typeof result.stopHookActive === "boolean") {
        mergedResult.stopHookActive = result.stopHookActive;
      }

      if (!result.success || result.deny || result.ask) {
        return {
          ...mergedResult,
          ...result,
          updatedInput: mergedResult.updatedInput,
        };
      }
    }
  }

  return mergedResult;
}

export function buildPreToolUsePayload(
  toolName: string,
  args: Record<string, unknown>,
  context: HookContext,
): HookEnvelope {
  return {
    session_id: context.sessionID,
    sessionID: context.sessionID,
    cwd: context.worktree,
    hook_event_name: "PreToolUse",
    hook_source: "cc2oc",
    tool_name: toolName,
    tool: toolName,
    tool_input: args,
    input: args,
    tool_use_id: context.callID,
  };
}

export function buildPostToolUsePayload(
  toolName: string,
  args: Record<string, unknown>,
  output: { title: string; output: string; metadata: unknown },
  context: HookContext,
): HookEnvelope {
  return {
    session_id: context.sessionID,
    sessionID: context.sessionID,
    cwd: context.worktree,
    hook_event_name: "PostToolUse",
    hook_source: "cc2oc",
    tool_name: toolName,
    tool: toolName,
    tool_input: args,
    input: args,
    tool_use_id: context.callID,
    tool_response: output,
    output,
  };
}

export function buildNotificationPayload(
  eventName: string,
  sessionID: string,
  worktree: string,
): HookEnvelope {
  return {
    session_id: sessionID,
    sessionID,
    cwd: worktree,
    hook_event_name: "Notification",
    hook_source: "cc2oc",
    event_name: eventName,
    event: eventName,
  };
}

export function buildStopPayload(
  sessionID: string,
  worktree: string,
  stopHookActive: boolean,
): HookEnvelope {
  return {
    session_id: sessionID,
    sessionID,
    cwd: worktree,
    hook_event_name: "Stop",
    hook_source: "cc2oc",
    event_name: "session.idle",
    event: "session.idle",
    reason: "session.idle",
    stop_hook_active: stopHookActive,
  };
}

export function getSessionIDFromIdleEvent(event: EventSessionIdle): string {
  return event.properties.sessionID;
}

export function getHooksByType(
  typeConfig: HooksConfig | undefined,
  type: keyof HooksConfig,
): HookEvent[] | undefined {
  return typeConfig?.[type];
}
