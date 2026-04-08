import type { PermissionRule } from "./settings.ts";

/**
 * Check if a tool name matches a pattern.
 * Supports exact match and wildcard patterns like "fs-*" or "*read*".
 */
export function matchesPermissionPattern(toolName: string, pattern: string): boolean {
  // Convert glob-like pattern to regex
  const regexPattern = pattern
    .replace(/\*\*/g, "<<<DOUBLESTAR>>>") // Temporarily protect **
    .replace(/\*/g, "[^/]*") // Single * matches any chars except /
    .replace(/<<<DOUBLESTAR>>>/g, ".*"); // ** matches anything

  const regex = new RegExp(`^${regexPattern}$`);
  return regex.test(toolName);
}

/**
 * Check if a tool is allowed based on permission rules.
 * Deny rules take precedence over allow rules.
 * If no rules are specified, all tools are allowed.
 */
export function isToolAllowed(toolName: string, permissions: PermissionRule | undefined): boolean {
  if (!permissions) {
    return true; // No restrictions
  }

  const { allow, deny } = permissions;

  // Check deny list first (deny takes precedence)
  if (deny && deny.length > 0) {
    for (const pattern of deny) {
      if (matchesPermissionPattern(toolName, pattern)) {
        return false;
      }
    }
  }

  // If allow list is specified (even if empty), tool must match at least one pattern
  if (allow !== undefined) {
    if (allow.length === 0) {
      return false; // Empty allow list means deny all
    }
    for (const pattern of allow) {
      if (matchesPermissionPattern(toolName, pattern)) {
        return true;
      }
    }
    // Allow list exists but tool didn't match any pattern
    return false;
  }

  // No allow list specified, and not denied -> allowed
  return true;
}
