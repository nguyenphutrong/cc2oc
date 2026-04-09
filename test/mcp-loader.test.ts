import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { getMcpConfigPath, loadClaudeMcpConfig } from "../src/loaders/mcp-loader.ts";

describe("MCP loader", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = join(tmpdir(), `cc2oc-mcp-${Date.now()}`);
    await mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("loads stdio MCP servers and expands env vars", async () => {
    process.env.MCP_TOKEN = "secret-token";
    await writeFile(
      join(tempDir, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          localDocs: {
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-filesystem"],
            env: {
              TOKEN: "${MCP_TOKEN}",
            },
            timeout: 1234,
          },
        },
      }),
    );

    const config = await loadClaudeMcpConfig(tempDir);

    expect(config.localDocs).toEqual({
      type: "local",
      command: ["npx", "-y", "@modelcontextprotocol/server-filesystem"],
      environment: { TOKEN: "secret-token" },
      enabled: undefined,
      timeout: 1234,
    });
    delete process.env.MCP_TOKEN;
  });

  it("loads remote MCP servers", async () => {
    await writeFile(
      join(tempDir, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          docs: {
            url: "https://example.com/mcp",
            headers: { Authorization: "Bearer token" },
            timeout: 4321,
            oauth: false,
          },
        },
      }),
    );

    const config = await loadClaudeMcpConfig(tempDir);

    expect(config.docs).toEqual({
      type: "remote",
      url: "https://example.com/mcp",
      headers: { Authorization: "Bearer token" },
      enabled: undefined,
      timeout: 4321,
      oauth: false,
    });
  });

  it("skips invalid MCP entries gracefully", async () => {
    await writeFile(
      join(tempDir, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          broken: {
            command: 123,
          },
        },
      }),
    );

    const config = await loadClaudeMcpConfig(tempDir);

    expect(config).toEqual({});
  });

  it("supports a custom MCP config path", async () => {
    await writeFile(
      join(tempDir, "custom-mcp.json"),
      JSON.stringify({
        mcpServers: {
          docs: {
            url: "https://example.com/mcp",
          },
        },
      }),
    );

    const config = await loadClaudeMcpConfig(tempDir, "custom-mcp.json");

    expect(getMcpConfigPath(tempDir, "custom-mcp.json")).toBe(join(tempDir, "custom-mcp.json"));
    expect(config.docs?.type).toBe("remote");
  });
});
