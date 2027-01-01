import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { listScanPaths } from "./discover.js";
import {
  formatScanPathsHuman,
  formatScanPathsJson,
  runScanPaths,
} from "./scan-paths.js";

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

function runCli(args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return spawnSync(tsx, [cli, ...args], { encoding: "utf8", cwd, env });
}

function writeJson(root: string, rel: string, value: unknown): string {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(value, null, 2)}\n`);
  return full;
}

function cursorConfig(name: string): unknown {
  return { mcpServers: { [name]: { command: "node", args: ["--version"] } } };
}

describe("mcp-health paths", () => {
  it("lists an existing project file and a missing candidate", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-paths-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-paths-root-"));
    const env = isolatedEnv(home);
    const existing = writeJson(root, ".cursor/mcp.json", cursorConfig("listed"));
    const missing = join(root, "mcp.json");
    const before = readFileSync(existing);
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      const listed = listScanPaths(root, {
        includeUserConfig: false,
        home,
        env,
        platform: "linux",
      });
      expect(listed).toContainEqual({
        path: existing,
        scope: "project",
        exists: true,
      });
      expect(listed).toContainEqual({
        path: missing,
        scope: "project",
        exists: false,
      });

      const human = runCli(["paths", "--no-user", root], root, env);
      expect(human.status).toBe(0);
      expect(human.stdout).toContain(existing);
      expect(human.stdout).toMatch(new RegExp(`project\\s+exists\\s+${existing.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
      expect(human.stdout).toMatch(new RegExp(`project\\s+missing\\s+${missing.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
      expect(human.stdout).not.toContain("FILE_NOT_FOUND");
      expect(human.stdout).not.toContain("NO_CONFIG");
      expect(human.stderr).toBe("");

      const json = runCli(["paths", "--no-user", "--json", root], root, env);
      expect(json.status).toBe(0);
      const parsed = JSON.parse(json.stdout) as {
        root: string;
        paths: { path: string; scope: string; exists: boolean }[];
      };
      expect(parsed.root).toBe(resolve(root));
      expect(parsed.paths).toContainEqual({
        path: existing,
        scope: "project",
        exists: true,
      });
      expect(parsed.paths).toContainEqual({
        path: missing,
        scope: "project",
        exists: false,
      });
      expect(json.stdout).not.toContain("FILE_NOT_FOUND");

      expect(readFileSync(existing)).toEqual(before);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("omits user-level paths with --no-user and labels them user otherwise", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-paths-user-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-paths-user-root-"));
    const env = isolatedEnv(home);
    writeJson(root, ".cursor/mcp.json", cursorConfig("project-server"));
    const userFile = writeJson(home, ".cursor/mcp.json", cursorConfig("user-server"));
    const before = readFileSync(userFile);

    try {
      const withUser = runCli(["paths", root], root, env);
      expect(withUser.status).toBe(0);
      expect(withUser.stdout).toContain(userFile);
      expect(withUser.stdout).toMatch(
        new RegExp(`user\\s+exists\\s+${userFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      );
      expect(withUser.stdout).toContain("user");

      const hidden = runCli(["paths", "--no-user", root], root, env);
      expect(hidden.status).toBe(0);
      expect(hidden.stdout).not.toContain(userFile);
      expect(hidden.stdout.split("\n").some((line) => line.startsWith("user"))).toBe(
        false,
      );
      expect(hidden.stdout).toContain(join(root, ".cursor/mcp.json"));

      const jsonHidden = runCli(["paths", "--no-user", "--json", root], root, env);
      const parsedHidden = JSON.parse(jsonHidden.stdout) as {
        paths: { path: string; scope: string }[];
      };
      expect(parsedHidden.paths.every((entry) => entry.scope === "project")).toBe(true);
      expect(parsedHidden.paths.some((entry) => entry.path === userFile)).toBe(false);

      const jsonUser = runCli(["paths", "--json", root], root, env);
      const parsedUser = JSON.parse(jsonUser.stdout) as {
        paths: { path: string; scope: string; exists: boolean }[];
      };
      expect(parsedUser.paths).toContainEqual({
        path: userFile,
        scope: "user",
        exists: true,
      });

      expect(readFileSync(userFile)).toEqual(before);
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("includes nested project paths only with --recursive and skips ignored directories", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-paths-rec-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-paths-rec-root-"));
    const env = isolatedEnv(home);
    const nested = writeJson(
      root,
      "services/api/.cursor/mcp.json",
      cursorConfig("nested-server"),
    );
    const decoy = writeJson(
      root,
      "node_modules/decoy/.cursor/mcp.json",
      cursorConfig("decoy-server"),
    );
    const before = [nested, decoy].map((file) => readFileSync(file));

    try {
      const shallow = runCli(["paths", "--no-user", root], root, env);
      expect(shallow.status).toBe(0);
      expect(shallow.stdout).not.toContain(nested);
      expect(shallow.stdout).not.toContain(decoy);

      const recursive = runCli(["paths", "--no-user", "--recursive", root], root, env);
      expect(recursive.status).toBe(0);
      expect(recursive.stdout).toContain(nested);
      expect(recursive.stdout).toMatch(
        new RegExp(`project\\s+exists\\s+${nested.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      );
      expect(recursive.stdout).not.toContain(decoy);
      expect(recursive.stdout).not.toContain("FILE_NOT_FOUND");

      const json = runCli(
        ["paths", "--no-user", "--recursive", "--json", root],
        root,
        env,
      );
      const parsed = JSON.parse(json.stdout) as {
        paths: { path: string; scope: string; exists: boolean }[];
      };
      expect(parsed.paths).toContainEqual({
        path: nested,
        scope: "project",
        exists: true,
      });
      expect(parsed.paths.some((entry) => entry.path === decoy)).toBe(false);

      expect([nested, decoy].map((file) => readFileSync(file))).toEqual(before);
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not start a probe or rewrite files, and documents the command", () => {
    const home = mkdtempSync(join(tmpdir(), "mcp-health-paths-help-home-"));
    const root = mkdtempSync(join(tmpdir(), "mcp-health-paths-help-root-"));
    const env = isolatedEnv(home);
    const existing = writeJson(root, ".cursor/mcp.json", cursorConfig("help-server"));
    const before = readFileSync(existing);
    const readme = readFileSync(join(repo, "README.md"), "utf8");

    try {
      const help = runCli(["paths", "--help"], root, env);
      expect(help.status).toBe(0);
      expect(help.stdout).toContain("Usage: mcp-health paths");
      expect(help.stdout).toContain("--no-user");
      expect(help.stdout).toContain("--recursive");
      expect(help.stdout).toContain("--json");
      expect(help.stdout).not.toContain("--probe");
      expect(help.stdout).not.toContain("--online");

      const top = runCli(["--help"], root, env);
      expect(top.status).toBe(0);
      expect(top.stdout).toContain("paths");

      const report = runScanPaths(root, { includeUserConfig: false });
      expect(formatScanPathsHuman(report)).toContain("exists");
      expect(formatScanPathsJson(report)).toContain('"exists": true');
      expect(readFileSync(existing)).toEqual(before);

      expect(readme).toContain("mcp-health paths");
      expect(readme).toContain("mcp-health paths --no-user");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });
});
