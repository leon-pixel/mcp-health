import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  parseScanClient,
  projectCandidatesFor,
  SCAN_CLIENTS,
  scanClientNameList,
} from "./clients.js";
import { discoverConfigPaths, __testing } from "./discover.js";
import { parseStarterClient } from "./init.js";
import { runCheck } from "./run.js";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tsx = join(repo, "node_modules", ".bin", "tsx");
const cli = join(repo, "src", "cli.ts");

function isolatedEnv(home: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    APPDATA: join(home, "AppData", "Roaming"),
    LOCALAPPDATA: join(home, "AppData", "Local"),
    CODEX_HOME: join(home, ".codex"),
    GEMINI_CLI_HOME: join(home, "gemini-cli-home"),
    COPILOT_HOME: join(home, ".copilot"),
    CLAUDE_CONFIG_DIR: home,
    OPENCODE_CONFIG: join(home, ".config", "opencode", "opencode.json"),
    CLINE_MCP_SETTINGS_PATH: join(
      home,
      ".cline",
      "data",
      "settings",
      "cline_mcp_settings.json",
    ),
    CLINE_DATA_DIR: join(home, ".cline", "data"),
  };
}

function runCli(args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(tsx, [cli, ...args], { encoding: "utf8", cwd, env });
}

function writeJson(root: string, rel: string, value: unknown): string {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(value, null, 2)}\n`);
  return full;
}

function mcpServers(name: string): unknown {
  return {
    mcpServers: {
      [name]: {
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem@0.6.2", "/tmp"],
      },
    },
  };
}

describe("scan client names", () => {
  it("accepts init names and discovery clients, including later init aliases", () => {
    for (const name of [
      "cursor",
      "vscode",
      "vs-code",
      "antigravity",
      "claude",
      "claude-code",
      "devin",
      "zed",
      "codex",
    ]) {
      expect(parseStarterClient(name), name).toBeDefined();
      expect(parseScanClient(name), name).toBeDefined();
    }
    expect(parseScanClient("gemini")).toBe("gemini");
    expect(parseScanClient("gemini-cli")).toBe("gemini");
    expect(parseScanClient("Copilot")).toBe("copilot");
    expect(parseScanClient("windsurf")).toBe("windsurf");
    expect(parseScanClient("qwen-code")).toBe("qwen");
    expect(parseScanClient("nope")).toBeUndefined();
  });

  it("covers every project candidate discovery already walks", () => {
    const claimed = new Set(
      SCAN_CLIENTS.flatMap((spec) => [...projectCandidatesFor(spec.id)]),
    );
    for (const candidate of __testing.PROJECT_CANDIDATES) {
      expect(claimed.has(candidate), candidate).toBe(true);
    }
  });
});

describe("mcp-health check --client", () => {
  it("scans one client when two project configs are present", async () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-client-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-client-two-"));
    const env = isolatedEnv(home);
    try {
      writeJson(root, ".cursor/mcp.json", mcpServers("cursor-server"));
      writeJson(root, ".mcp.json", mcpServers("claude-server"));

      const both = await runCheck({
        root,
        includeUserConfig: false,
        home,
        env,
      });
      expect(both.servers.map((server) => server.name).sort()).toEqual([
        "claude-server",
        "cursor-server",
      ]);

      const cursor = runCli(["check", "--no-user", "--client", "cursor", root], root, env);
      expect(cursor.status).toBe(0);
      expect(cursor.stdout).toContain("cursor-server");
      expect(cursor.stdout).not.toContain("claude-server");
      expect(cursor.stdout).not.toContain(".mcp.json");

      const claude = runCli(
        ["check", "--no-user", "--client", "claude", root],
        root,
        env,
      );
      expect(claude.status).toBe(0);
      expect(claude.stdout).toContain("claude-server");
      expect(claude.stdout).not.toContain("cursor-server");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("includes that client's user path unless --no-user is set", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-client-user-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-client-user-"));
    const env = isolatedEnv(home);
    try {
      writeJson(root, ".cursor/mcp.json", mcpServers("cursor-server"));
      writeJson(root, ".mcp.json", mcpServers("claude-server"));
      writeJson(home, ".cursor/mcp.json", mcpServers("user-cursor"));
      writeJson(home, ".claude.json", mcpServers("user-claude"));

      const withUser = runCli(["check", "--client", "cursor", root], root, env);
      expect(withUser.status).toBe(0);
      expect(withUser.stdout).toContain("cursor-server");
      expect(withUser.stdout).toContain("user-cursor");
      expect(withUser.stdout).toContain("user");
      expect(withUser.stdout).not.toContain("claude-server");
      expect(withUser.stdout).not.toContain("user-claude");

      const noUser = runCli(
        ["check", "--client", "cursor", "--no-user", root],
        root,
        env,
      );
      expect(noUser.status).toBe(0);
      expect(noUser.stdout).toContain("cursor-server");
      expect(noUser.stdout).not.toContain("user-cursor");
      expect(noUser.stdout).not.toContain("claude-server");
      expect(noUser.stdout).not.toContain("user-claude");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("exits non-zero for an unknown client and names the accepted clients", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-client-unknown-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-client-unknown-"));
    const env = isolatedEnv(home);
    try {
      writeJson(root, ".cursor/mcp.json", mcpServers("cursor-server"));
      writeJson(root, ".mcp.json", mcpServers("claude-server"));

      const unknown = runCli(
        ["check", "--no-user", "--client", "nope", root],
        root,
        env,
      );
      expect(unknown.status).not.toBe(0);
      expect(unknown.stderr).toContain('Unknown client "nope"');
      expect(unknown.stderr).toContain(scanClientNameList());
      expect(unknown.stdout).not.toContain("cursor-server");
      expect(unknown.stdout).not.toContain("claude-server");
      expect(unknown.stdout).not.toContain("mcp-health — scanned");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("leaves the scan unchanged without --client and still applies --recursive", async () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-client-rec-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-client-rec-"));
    const env = isolatedEnv(home);
    try {
      writeJson(root, ".cursor/mcp.json", mcpServers("root-cursor"));
      writeJson(root, ".vscode/mcp.json", {
        servers: {
          "root-vscode": {
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-filesystem@0.6.2", "/tmp"],
          },
        },
      });
      writeJson(root, "pkg/.cursor/mcp.json", mcpServers("nested-cursor"));
      writeJson(root, "pkg/.vscode/mcp.json", {
        servers: {
          "nested-vscode": {
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-filesystem@0.6.2", "/tmp"],
          },
        },
      });

      const plain = await runCheck({
        root,
        includeUserConfig: false,
        home,
        env,
      });
      expect(plain.servers.map((server) => server.name).sort()).toEqual([
        "root-cursor",
        "root-vscode",
      ]);

      const recursiveAll = runCli(
        ["check", "--no-user", "--recursive", root],
        root,
        env,
      );
      expect(recursiveAll.stdout).toContain("nested-cursor");
      expect(recursiveAll.stdout).toContain("nested-vscode");

      const recursiveCursor = runCli(
        ["check", "--no-user", "--client", "cursor", "--recursive", root],
        root,
        env,
      );
      expect(recursiveCursor.status).toBe(0);
      expect(recursiveCursor.stdout).toContain("root-cursor");
      expect(recursiveCursor.stdout).toContain("nested-cursor");
      expect(recursiveCursor.stdout).not.toContain("root-vscode");
      expect(recursiveCursor.stdout).not.toContain("nested-vscode");

      const found = discoverConfigPaths(root, {
        includeUserConfig: false,
        recursive: true,
        client: "cursor",
        home,
        env,
      });
      expect(found.some((file) => file.endsWith(".cursor/mcp.json"))).toBe(true);
      expect(found.some((file) => file.endsWith(".vscode/mcp.json"))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("scans Gemini CLI, Copilot, Windsurf, and Qwen Code project files by name", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-client-later-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-client-later-"));
    const env = isolatedEnv(home);
    try {
      writeJson(root, ".cursor/mcp.json", mcpServers("cursor-server"));
      writeJson(root, ".gemini/settings.json", mcpServers("gemini-server"));
      writeJson(root, ".github/mcp.json", mcpServers("copilot-server"));
      writeJson(root, ".windsurf/mcp_config.json", mcpServers("windsurf-server"));
      writeJson(root, ".qwen/settings.json", mcpServers("qwen-server"));

      const cases = [
        ["gemini", "gemini-server"],
        ["gemini-cli", "gemini-server"],
        ["copilot", "copilot-server"],
        ["windsurf", "windsurf-server"],
        ["qwen", "qwen-server"],
        ["qwen-code", "qwen-server"],
      ] as const;
      for (const [name, server] of cases) {
        const result = runCli(
          ["check", "--no-user", "--client", name, root],
          root,
          env,
        );
        expect(result.status, name).toBe(0);
        expect(result.stdout, name).toContain(server);
        expect(result.stdout, name).not.toContain("cursor-server");
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("documents --client in help and the README", () => {
    const help = runCli(["check", "--help"], repo);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--client");
    expect(help.stdout).toContain("cursor");
    expect(help.stdout).toContain("gemini");
    expect(help.stdout).toContain("copilot");
    expect(help.stdout).toContain("windsurf");
    expect(help.stdout).toContain("qwen");

    const readme = readFileSync(join(repo, "README.md"), "utf8");
    expect(readme).toContain("mcp-health check --no-user --client cursor");
    expect(readme).toContain("--client");
    expect(readme).toContain("gemini");
    expect(readme).toContain("copilot");
  });
});
