import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { VERSION } from "./version.js";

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

function runCli(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  return spawnSync(tsx, [cli, ...args], { encoding: "utf8", cwd, env });
}

function writeHealthyProject(root: string) {
  mkdirSync(join(root, ".cursor"), { recursive: true });
  writeFileSync(
    join(root, ".cursor", "mcp.json"),
    JSON.stringify({
      mcpServers: {
        filesystem: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-filesystem@0.6.2", "/tmp"],
        },
      },
    }),
  );
}

function writeUserCursorConfig(home: string) {
  mkdirSync(join(home, ".cursor"), { recursive: true });
  writeFileSync(
    join(home, ".cursor", "mcp.json"),
    JSON.stringify({
      mcpServers: {
        "user-memory": {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-memory@0.6.2"],
        },
      },
    }),
  );
}

describe("bare mcp-health command", () => {
  it("runs the same scan as check . including user-level configs and exit codes", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-bare-home-"));
    const healthy = mkdtempSync(join(tmpdir(), "mcp-health-bare-healthy-"));
    const issues = mkdtempSync(join(tmpdir(), "mcp-health-bare-issues-"));
    const empty = mkdtempSync(join(tmpdir(), "mcp-health-bare-empty-"));
    const env = isolatedEnv(home);
    try {
      writeUserCursorConfig(home);
      writeHealthyProject(healthy);
      mkdirSync(join(issues, ".cursor"), { recursive: true });
      writeFileSync(
        join(issues, ".cursor", "mcp.json"),
        JSON.stringify({
          mcpServers: {
            broken: { command: "definitely-not-a-real-mcp-binary-xyz" },
          },
        }),
      );

      const bareHealthy = runCli([], healthy, env);
      const checkHealthy = runCli(["check", "."], healthy, env);
      expect(bareHealthy.status).toBe(0);
      expect(checkHealthy.status).toBe(0);
      expect(bareHealthy.stdout).toBe(checkHealthy.stdout);
      expect(bareHealthy.stdout).toContain("filesystem");
      expect(bareHealthy.stdout).toContain("user-memory");
      expect(bareHealthy.stdout).toContain("user");
      expect(bareHealthy.stdout).not.toContain("Usage: mcp-health");

      const bareIssues = runCli([], issues, env);
      const checkIssues = runCli(["check", "."], issues, env);
      expect(bareIssues.status).toBe(2);
      expect(checkIssues.status).toBe(2);
      expect(bareIssues.stdout).toBe(checkIssues.stdout);
      expect(bareIssues.stdout).toContain("COMMAND_NOT_FOUND");

      const bareEmpty = runCli([], empty, env);
      const checkEmpty = runCli(["check", "."], empty, env);
      expect(bareEmpty.status).toBe(checkEmpty.status);
      expect(bareEmpty.stdout).toBe(checkEmpty.stdout);
      expect(bareEmpty.stdout).toContain("user-memory");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(healthy, { recursive: true, force: true });
      rmSync(issues, { recursive: true, force: true });
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("exits 1 on NO_CONFIG when the project and home directory have no MCP config", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-bare-noconfig-home-"));
    const empty = mkdtempSync(join(tmpdir(), "mcp-health-bare-noconfig-"));
    const env = isolatedEnv(home);
    try {
      const bare = runCli([], empty, env);
      const check = runCli(["check", "."], empty, env);
      expect(bare.status).toBe(1);
      expect(check.status).toBe(1);
      expect(bare.stdout).toBe(check.stdout);
      expect(bare.stdout).toContain("NO_CONFIG");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("prints help for --help, -h, and help without scanning", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-bare-help-home-"));
    const project = mkdtempSync(join(tmpdir(), "mcp-health-bare-help-"));
    const env = isolatedEnv(home);
    try {
      writeHealthyProject(project);
      for (const args of [["--help"], ["-h"], ["help"]]) {
        const result = runCli(args, project, env);
        expect(result.status, args.join(" ")).toBe(0);
        expect(result.stdout, args.join(" ")).toContain("Usage: mcp-health");
        expect(result.stdout, args.join(" ")).toContain("check");
        expect(result.stdout, args.join(" ")).not.toContain("mcp-health — scanned");
        expect(result.stdout, args.join(" ")).not.toContain("HEALTHY");
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  });

  it("prints the version for --version", () => {
    const result = runCli(["--version"], repo);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(VERSION);
    expect(result.stdout).not.toContain("mcp-health — scanned");
  });

  it("leaves explicit check and the other subcommands unchanged", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-bare-sub-home-"));
    const project = mkdtempSync(join(tmpdir(), "mcp-health-bare-sub-"));
    const env = isolatedEnv(home);
    try {
      writeHealthyProject(project);

      const check = runCli(["check", "--no-user", "."], project, env);
      expect(check.status).toBe(0);
      expect(check.stdout).toContain("filesystem");
      expect(check.stdout).not.toContain("user-memory");

      const init = runCli(["init"], project, env);
      expect(init.status).toBe(0);
      expect(init.stdout).toContain(".cursor/mcp.json");
      expect(init.stdout).not.toContain("mcp-health — scanned");

      for (const command of ["snapshot", "diff", "pr-comment", "init", "check", "paths"]) {
        const help = runCli([command, "--help"], project, env);
        expect(help.status, command).toBe(0);
        expect(help.stdout, command).toContain(`Usage: mcp-health ${command}`);
        expect(help.stdout, command).not.toContain("mcp-health — scanned");
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  });

  it("mentions the bare scan in the README", () => {
    const readme = readFileSync(join(repo, "README.md"), "utf8");
    expect(readme).toContain("npx @leon-pixel/mcp-health check --no-user .");
    expect(readme).toContain("mcp-health check --no-user .");
    expect(readme).toMatch(/bare `mcp-health` scans the current directory/);
  });
});
