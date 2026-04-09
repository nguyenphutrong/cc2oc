# cc2oc

> Use your existing Claude Code config inside OpenCode.

`cc2oc` is an OpenCode plugin helper that reads Claude-style config files and maps them into OpenCode.

It supports:

- `.claude/settings.json`
- `.claude/settings.local.json`
- `.claude/commands/**/*.md`
- `.mcp.json`

## Installation

Install the package:

```bash
npm install cc2oc
```

Add to your `opencode.json` or `opencode.jsonc`:

```json
{
  "plugin": ["./opencode/cc2oc.ts"]
}
```

Create `./opencode/cc2oc.ts`:

```ts
import { createClaudeCompatPlugin } from "cc2oc";

export default createClaudeCompatPlugin({
  enabled: true,
});
```

## What it loads

With `enabled: true`, `cc2oc` automatically reads:

- `~/.claude/settings.json`
- `<worktree>/.claude/settings.json`
- `<worktree>/.claude/settings.local.json`
- `~/.claude/commands/`
- `<worktree>/.claude/commands/`
- `<worktree>/.mcp.json`

Typical project layout:

```text
your-project/
├── .claude/
│   ├── settings.json
│   ├── settings.local.json
│   └── commands/
│       └── review.md
└── .mcp.json
```

## What works

- Merges Claude settings from global, project, and local files
- Enforces `permissions.allow` and `permissions.deny` before tool execution
- Bridges Claude hooks for `PreToolUse`, `PostToolUse`, `Notification`, and `Stop`
- Loads Claude markdown commands with project-over-global precedence
- Loads local and remote MCP servers from `.mcp.json`
- Expands environment variables like `${API_KEY}`

## Example command

`.claude/commands/review.md`

```md
---
description: Review the current changes
agent: build
argument-hint: <path>
---

Inspect the diff for $ARGUMENTS.
```

## Example MCP config

`.mcp.json`

```json
{
  "mcpServers": {
    "docs": {
      "url": "https://example.com/mcp"
    },
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem"],
      "env": {
        "TOKEN": "${MCP_TOKEN}"
      }
    }
  }
}
```

## Custom paths

```ts
import { createClaudeCompatPlugin } from "cc2oc";

export default createClaudeCompatPlugin({
  enabled: true,
  settingsPath: ".claude/settings.json",
  commandsPath: ".claude/commands",
  mcpsPath: ".mcp.json",
});
```

All custom paths are resolved relative to the current worktree. `settingsPath` adds an extra settings file to the normal lookup order.

## Notes

- Later settings files override earlier ones: global → project → local
- Invalid settings, command files, or MCP entries are ignored gracefully where possible
- Permission checks fail closed where safety matters
- Reload the plugin or restart the host process after editing settings or hooks

## Development

```bash
bun install
bun run check
bun run build
```

## License

MIT
