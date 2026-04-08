import { describe, expect, it } from "bun:test";
import { matchesPermissionPattern, isToolAllowed } from "../src/config/permissions.ts";
import type { PermissionRule } from "../src/config/settings.ts";

describe("matchesPermissionPattern", () => {
  it("matches exact tool names", () => {
    expect(matchesPermissionPattern("fs-read", "fs-read")).toBe(true);
    expect(matchesPermissionPattern("fs-read", "fs-write")).toBe(false);
  });

  it("supports wildcard prefix patterns", () => {
    expect(matchesPermissionPattern("fs-read", "fs-*")).toBe(true);
    expect(matchesPermissionPattern("fs-write", "fs-*")).toBe(true);
    expect(matchesPermissionPattern("fs-read-file", "fs-*")).toBe(true);
    expect(matchesPermissionPattern("shell-exec", "fs-*")).toBe(false);
  });

  it("supports wildcard suffix patterns", () => {
    expect(matchesPermissionPattern("fs-read", "*-read")).toBe(true);
    expect(matchesPermissionPattern("db-read", "*-read")).toBe(true);
    expect(matchesPermissionPattern("fs-write", "*-read")).toBe(false);
  });

  it("supports wildcard in middle", () => {
    expect(matchesPermissionPattern("fs-read-file", "fs-*-file")).toBe(true);
    expect(matchesPermissionPattern("fs-write-file", "fs-*-file")).toBe(true);
    expect(matchesPermissionPattern("fs-read-dir", "fs-*-file")).toBe(false);
  });

  it("supports multiple wildcards", () => {
    expect(matchesPermissionPattern("fs-read-file", "*-*-file")).toBe(true);
    expect(matchesPermissionPattern("db-write-file", "*-*-file")).toBe(true);
    expect(matchesPermissionPattern("fs-read-dir", "*-*-file")).toBe(false);
  });

  it("supports double asterisk for any path", () => {
    expect(matchesPermissionPattern("a/b/c", "**")).toBe(true);
    expect(matchesPermissionPattern("anything", "**")).toBe(true);
  });

  it("handles special regex characters in tool names", () => {
    expect(matchesPermissionPattern("tool.name", "tool.name")).toBe(true);
    expect(matchesPermissionPattern("tool+name", "tool+name")).toBe(false); // + is regex special
  });
});

describe("isToolAllowed", () => {
  it("allows all tools when no permissions specified", () => {
    expect(isToolAllowed("any-tool", undefined)).toBe(true);
    expect(isToolAllowed("fs-read", {})).toBe(true);
  });

  it("allows tools matching allow list", () => {
    const permissions: PermissionRule = { allow: ["fs-read", "fs-write"] };

    expect(isToolAllowed("fs-read", permissions)).toBe(true);
    expect(isToolAllowed("fs-write", permissions)).toBe(true);
    expect(isToolAllowed("shell-exec", permissions)).toBe(false);
  });

  it("denies tools matching deny list", () => {
    const permissions: PermissionRule = { deny: ["shell-exec", "network-*"] };

    expect(isToolAllowed("shell-exec", permissions)).toBe(false);
    expect(isToolAllowed("network-request", permissions)).toBe(false);
    expect(isToolAllowed("fs-read", permissions)).toBe(true);
  });

  it("deny takes precedence over allow", () => {
    const permissions: PermissionRule = {
      allow: ["fs-*", "shell-*"],
      deny: ["shell-exec"],
    };

    expect(isToolAllowed("fs-read", permissions)).toBe(true);
    expect(isToolAllowed("shell-list", permissions)).toBe(true);
    expect(isToolAllowed("shell-exec", permissions)).toBe(false); // Denied despite shell-* allow
  });

  it("supports wildcard patterns in allow list", () => {
    const permissions: PermissionRule = { allow: ["fs-*"] };

    expect(isToolAllowed("fs-read", permissions)).toBe(true);
    expect(isToolAllowed("fs-write", permissions)).toBe(true);
    expect(isToolAllowed("fs-read-file", permissions)).toBe(true);
    expect(isToolAllowed("shell-exec", permissions)).toBe(false);
  });

  it("supports wildcard patterns in deny list", () => {
    const permissions: PermissionRule = { deny: ["*-write", "*-delete"] };

    expect(isToolAllowed("fs-write", permissions)).toBe(false);
    expect(isToolAllowed("db-delete", permissions)).toBe(false);
    expect(isToolAllowed("fs-read", permissions)).toBe(true);
    expect(isToolAllowed("db-query", permissions)).toBe(true);
  });

  it("empty allow list denies all tools", () => {
    const permissions: PermissionRule = { allow: [] };

    expect(isToolAllowed("any-tool", permissions)).toBe(false);
  });

  it("empty deny list allows all (non-allow-restricted) tools", () => {
    const permissions: PermissionRule = { deny: [] };

    expect(isToolAllowed("any-tool", permissions)).toBe(true);
  });

  it("handles complex permission scenarios", () => {
    const permissions: PermissionRule = {
      allow: ["fs-read*", "db-*"],
      deny: ["fs-read-secret", "db-admin-*"],
    };

    expect(isToolAllowed("fs-read-file", permissions)).toBe(true);
    expect(isToolAllowed("fs-read-secret", permissions)).toBe(false); // Denied
    expect(isToolAllowed("db-query", permissions)).toBe(true);
    expect(isToolAllowed("db-admin-delete", permissions)).toBe(false); // Denied
    expect(isToolAllowed("shell-exec", permissions)).toBe(false); // Not in allow list
  });
});
